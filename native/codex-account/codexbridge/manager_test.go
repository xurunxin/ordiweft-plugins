package codexbridge

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

type mockServer struct {
	mu        sync.Mutex
	writeMu   sync.Mutex
	writer    *io.PipeWriter
	calls     map[string]int
	connected bool
	badURL    bool
	rpcError  bool
	denied    int
}

func (s *mockServer) emit(value any) {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	_ = json.NewEncoder(s.writer).Encode(value)
}
func mockManager(t *testing.T) (*Manager, *mockServer) {
	t.Helper()
	reader, serverWriter := io.Pipe()
	serverReader, writer := io.Pipe()
	server := &mockServer{writer: serverWriter, calls: map[string]int{}}
	client := newRPC(reader, writer, func() { serverReader.Close(); serverWriter.Close(); reader.Close(); writer.Close() })
	manager := &Manager{factory: func(context.Context) (*rpcClient, error) { return client, nil }}
	t.Cleanup(manager.Close)
	go func() {
		scanner := bufio.NewScanner(serverReader)
		for scanner.Scan() {
			var req struct {
				ID     json.RawMessage
				Method string
				Params json.RawMessage
				Error  json.RawMessage
			}
			if json.Unmarshal(scanner.Bytes(), &req) != nil {
				continue
			}
			if req.Method == "" {
				server.mu.Lock()
				server.denied++
				server.mu.Unlock()
				continue
			}
			if len(req.ID) == 0 {
				continue
			}
			server.mu.Lock()
			server.calls[req.Method]++
			connected, badURL, rpcError := server.connected, server.badURL, server.rpcError
			if req.Method == "account/logout" {
				server.connected = false
			}
			server.mu.Unlock()
			if rpcError {
				server.emit(map[string]any{"id": req.ID, "error": map[string]any{"code": -1, "message": "synthetic-token-secret"}})
				continue
			}
			result := any(map[string]any{})
			switch req.Method {
			case "account/login/start":
				var params map[string]any
				_ = json.Unmarshal(req.Params, &params)
				if params["type"] != "chatgptDeviceCode" {
					server.emit(map[string]any{"id": req.ID, "error": map[string]any{"code": -1}})
					continue
				}
				address := "https://auth.openai.com/codex/device"
				if badURL {
					address = "https://attacker.invalid/device"
				}
				result = map[string]any{"type": "chatgptDeviceCode", "loginId": "fixture-login-id", "userCode": "TEST-1234", "verificationUrl": address}
			case "account/read":
				var account any
				if connected {
					account = map[string]any{"type": "chatgpt", "planType": "plus", "email": "synthetic-private-email", "accessToken": "synthetic-token-secret"}
				}
				result = map[string]any{"account": account, "requiresOpenaiAuth": true}
			case "modelProvider/capabilities/read":
				result = map[string]any{"imageGeneration": true, "webSearch": false}
			case "model/list":
				result = map[string]any{"data": []map[string]any{{"id": "fixture", "model": "fixture", "displayName": "Fixture", "defaultReasoningEffort": "low", "supportedReasoningEfforts": []map[string]string{{"reasoningEffort": "low"}}}}, "nextCursor": nil}
			}
			server.emit(map[string]any{"id": req.ID, "result": result})
		}
	}()
	return manager, server
}
func TestDeviceLoginReplayStatusCancelAndLogout(t *testing.T) {
	m, s := mockManager(t)
	ctx := context.Background()
	code, err := m.Start(ctx)
	if err != nil || code.LoginID == "" {
		t.Fatal("device start failed")
	}
	again, err := m.Start(ctx)
	if err != nil || again != code {
		t.Fatal("duplicate start did not replay")
	}
	s.mu.Lock()
	starts := s.calls["account/login/start"]
	s.mu.Unlock()
	if starts != 1 {
		t.Fatalf("extra login grants: %d", starts)
	}
	if err := m.Cancel(ctx, "old-id"); !errors.Is(err, ErrConflict) {
		t.Fatal("stale cancel accepted")
	}
	if err := m.Cancel(ctx, code.LoginID); err != nil {
		t.Fatal(err)
	}
	if err := m.Cancel(ctx, code.LoginID); err != nil {
		t.Fatal("idempotent cancel failed")
	}
	s.mu.Lock()
	s.connected = true
	s.mu.Unlock()
	status, err := m.Status(ctx)
	if err != nil || !status.Connected || status.PlanType != "plus" || status.ImageGenerationCapability == nil {
		t.Fatal("account projection failed")
	}
	raw, _ := json.Marshal(status)
	for _, secret := range []string{"synthetic-token-secret", "synthetic-private-email", "accessToken"} {
		if strings.Contains(string(raw), secret) {
			t.Fatal("account secret leaked")
		}
	}
	if err := m.Refresh(ctx); err != nil {
		t.Fatal(err)
	}
	if err := m.Logout(ctx); err != nil {
		t.Fatal(err)
	}
	status, err = m.Status(ctx)
	if err != nil || status.Connected {
		t.Fatal("supplier logout failed")
	}
}
func TestExistingAccountDoesNotCompletePendingAccountSwitch(t *testing.T) {
	m, s := mockManager(t)
	s.mu.Lock()
	s.connected = true
	s.mu.Unlock()
	code, err := m.Start(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	status, err := m.Status(context.Background())
	if err != nil || !status.Connected || !status.Pending || !m.Pending() {
		t.Fatal("existing account prematurely completed new login flow")
	}
	s.emit(map[string]any{"method": "account/login/completed", "params": map[string]any{"loginId": code.LoginID, "success": true}})
	deadline := time.Now().Add(time.Second)
	for m.Pending() && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	if m.Pending() {
		t.Fatal("matching completion did not release pending flow")
	}
}

func TestRejectsForeignVerificationURLAndSanitizesRPCError(t *testing.T) {
	m, s := mockManager(t)
	ctx := context.Background()
	s.mu.Lock()
	s.badURL = true
	s.mu.Unlock()
	if _, err := m.Start(ctx); err == nil {
		t.Fatal("foreign verification URL accepted")
	}
	s.mu.Lock()
	cancels := s.calls["account/login/cancel"]
	s.rpcError = true
	s.mu.Unlock()
	if cancels != 1 {
		t.Fatal("invalid flow not canceled")
	}
	_, err := m.Status(ctx)
	if err == nil || strings.Contains(err.Error(), "synthetic-token-secret") {
		t.Fatal("raw RPC error leaked")
	}
}
func TestDeclinesServerExecutionAndIgnoresUnboundLoginNotification(t *testing.T) {
	m, s := mockManager(t)
	ctx := context.Background()
	code, err := m.Start(ctx)
	if err != nil {
		t.Fatal(err)
	}
	s.emit(map[string]any{"method": "account/login/completed", "params": map[string]any{"loginId": "unrelated-id", "success": false, "error": "synthetic-token-secret"}})
	s.emit(map[string]any{"id": "server-request", "method": "item/commandExecution/requestApproval", "params": map[string]any{"command": "never execute"}})
	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		s.mu.Lock()
		denied := s.denied
		s.mu.Unlock()
		if denied > 0 {
			break
		}
		time.Sleep(time.Millisecond)
	}
	s.mu.Lock()
	denied := s.denied
	s.mu.Unlock()
	if denied != 1 {
		t.Fatal("execution request not declined")
	}
	status, err := m.Status(ctx)
	if err != nil || !status.Pending || status.Error != "" {
		t.Fatal("unbound login notification changed state")
	}
	if err := m.Cancel(ctx, code.LoginID); err != nil {
		t.Fatal(err)
	}
	if err := m.client.Call(ctx, "turn/start", nil, nil); err == nil {
		t.Fatal("arbitrary model request allowed")
	}
}
func TestGeneratedProtocolFingerprintAndAuthEnvironmentBoundary(t *testing.T) {
	t.Setenv("OPENAI_API_KEY", "synthetic-do-not-copy")
	t.Setenv("CODEX_HOME", "synthetic-old-home")
	for _, entry := range childEnvironment("dedicated-new-home") {
		key, value, _ := strings.Cut(entry, "=")
		if key == "OPENAI_API_KEY" {
			t.Fatal("inherited API credential")
		}
		if key == "CODEX_HOME" && value != "dedicated-new-home" {
			t.Fatal("global profile inherited")
		}
	}
	var manifest struct {
		CLIVersion string `json:"cli_version"`
		Files      []struct {
			Path   string `json:"path"`
			SHA256 string `json:"sha256"`
		}
	}
	raw, err := os.ReadFile("protocol/manifest.json")
	if err != nil {
		t.Fatal(err)
	}
	if json.Unmarshal(raw, &manifest) != nil || manifest.CLIVersion != CLIVersion {
		t.Fatal("protocol version mismatch")
	}
	for _, file := range manifest.Files {
		data, err := os.ReadFile(filepath.Join("protocol", file.Path))
		if err != nil {
			t.Fatal(err)
		}
		sum := sha256.Sum256(data)
		if hex.EncodeToString(sum[:]) != file.SHA256 {
			t.Fatal("generated protocol bytes changed")
		}
	}
}

func TestExistingProfileMustBeExplicitAndWorkingDirectorySeparate(t *testing.T) {
	home, working := t.TempDir(), t.TempDir()
	if !validExistingProfile(home, working) {
		t.Fatal("existing owner-selected directory rejected")
	}
	for _, test := range []struct{ home, working string }{{"relative", working}, {home, "relative"}, {filepath.Join(home, "absent"), working}, {home, home}, {home, filepath.Join(home, "new-workspace")}} {
		if validExistingProfile(test.home, test.working) {
			t.Fatal("invalid existing profile boundary accepted")
		}
	}
	m, s := mockManager(t)
	m.profileMode = "existing"
	s.mu.Lock()
	s.connected = true
	s.mu.Unlock()
	status, err := m.Status(context.Background())
	if err != nil || status.ProfileMode != "existing" || !status.Connected || status.Pending {
		t.Fatal("existing safe-status projection failed")
	}
	s.mu.Lock()
	starts := s.calls["account/login/start"]
	s.mu.Unlock()
	if starts != 0 {
		t.Fatal("status query silently started a new grant")
	}
}
