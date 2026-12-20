package codexbridge

import (
	"context"
	"encoding/json"
	"net/url"
	"regexp"
	"sync"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

type Status = pluginhost.AccountStatus
type DeviceCode = pluginhost.AccountDeviceCode
type Controller = pluginhost.AccountController

type processFactory func(context.Context) (*rpcClient, error)
type Manager struct {
	profileMode string
	mu          sync.Mutex
	factory     processFactory
	client      *rpcClient
	pending     *DeviceCode
	lastError   string
	closed      bool
}

func New(binary, home string) *Manager {
	return &Manager{profileMode: "dedicated", factory: func(ctx context.Context) (*rpcClient, error) { return startNative(ctx, binary, home, "", false) }}
}

// NewExisting uses only the owner-selected local profile; no path comes from HTTP.
func NewExisting(binary, home, working string) *Manager {
	return &Manager{profileMode: "existing", factory: func(ctx context.Context) (*rpcClient, error) { return startNative(ctx, binary, home, working, true) }}
}
func (m *Manager) ensure(ctx context.Context) error {
	if m.closed {
		return ErrUnavailable
	}
	if m.client != nil {
		m.client.mu.Lock()
		closed := m.client.closed
		m.client.mu.Unlock()
		if !closed {
			return nil
		}
		m.client = nil
		m.pending = nil
	}
	client, err := m.factory(ctx)
	if err != nil {
		return err
	}
	m.client = client
	go m.notifications(client)
	if err := client.Call(ctx, "initialize", map[string]any{"clientInfo": map[string]string{"name": "ordiweft", "title": "Ordiweft", "version": "1"}, "capabilities": map[string]bool{"experimentalApi": false}}, nil); err != nil {
		client.Close()
		m.client = nil
		return err
	}
	if err := client.write(map[string]any{"method": "initialized"}); err != nil {
		return err
	}
	return nil
}
func plan(value string) string {
	switch value {
	case "free", "go", "plus", "pro", "business", "team", "enterprise", "edu", "unknown":
		return value
	default:
		return "unknown"
	}
}
func (m *Manager) readAccount(ctx context.Context, refresh bool) (Status, error) {
	status := Status{Enabled: true, ProfileMode: m.profileMode, Pending: m.pending != nil, Error: m.lastError}
	var result struct {
		Account *struct {
			Type     string `json:"type"`
			PlanType string `json:"planType"`
		} `json:"account"`
	}
	if err := m.client.Call(ctx, "account/read", map[string]bool{"refreshToken": refresh}, &result); err != nil {
		return status, err
	}
	if result.Account != nil && result.Account.Type == "chatgpt" {
		status.Connected = true
		status.PlanType = plan(result.Account.PlanType)
		// During account switching, account/read can still return the old account.
		// Only the bound completion notification or explicit cancel ends that flow.
	}
	return status, nil
}
func (m *Manager) Status(ctx context.Context) (Status, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if err := m.ensure(ctx); err != nil {
		return Status{Enabled: true, ProfileMode: m.profileMode, Error: "official_process_unavailable"}, err
	}
	status, err := m.readAccount(ctx, false)
	if err != nil {
		return status, err
	}
	var bounds struct {
		ImageGeneration *bool `json:"imageGeneration"`
	}
	// Capabilities are a reported bound, not a promise that the legacy image path works.
	if m.client.Call(ctx, "modelProvider/capabilities/read", map[string]any{}, &bounds) == nil {
		status.ImageGenerationCapability = bounds.ImageGeneration
	}
	return status, nil
}

var loginID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)
var userCode = regexp.MustCompile(`^[A-Za-z0-9-]{1,64}$`)

func validDevice(code DeviceCode) bool {
	u, err := url.Parse(code.VerificationURL)
	return err == nil && u.Scheme == "https" && u.Host == "auth.openai.com" && u.Path == "/codex/device" && u.User == nil && u.RawQuery == "" && u.Fragment == "" && loginID.MatchString(code.LoginID) && userCode.MatchString(code.UserCode)
}
func (m *Manager) Start(ctx context.Context) (DeviceCode, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	if err := m.ensure(ctx); err != nil {
		return DeviceCode{}, err
	}
	if m.pending != nil {
		return *m.pending, nil
	}
	var result struct {
		Type string `json:"type"`
		DeviceCode
	}
	if err := m.client.Call(ctx, "account/login/start", map[string]string{"type": "chatgptDeviceCode"}, &result); err != nil {
		// An unconfirmed start must not leave a hidden grant watcher alive.
		m.client.Close()
		m.client = nil
		m.pending = nil
		return DeviceCode{}, err
	}
	if result.Type != "chatgptDeviceCode" || !validDevice(result.DeviceCode) {
		if loginID.MatchString(result.LoginID) {
			_ = m.client.Call(ctx, "account/login/cancel", map[string]string{"loginId": result.LoginID}, nil)
		}
		m.client.Close()
		m.client = nil
		return DeviceCode{}, ErrUnavailable
	}
	code := result.DeviceCode
	m.pending = &code
	m.lastError = ""
	return code, nil
}

func (m *Manager) Pending() bool { m.mu.Lock(); defer m.mu.Unlock(); return m.pending != nil }
func (m *Manager) Cancel(ctx context.Context, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.pending == nil {
		return nil
	}
	if id != m.pending.LoginID {
		return ErrConflict
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if err := m.client.Call(ctx, "account/login/cancel", map[string]string{"loginId": id}, nil); err != nil {
		return err
	}
	m.pending = nil
	m.lastError = ""
	return nil
}
func (m *Manager) Logout(ctx context.Context) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if err := m.ensure(ctx); err != nil {
		return err
	}
	if m.pending != nil {
		if err := m.client.Call(ctx, "account/login/cancel", map[string]string{"loginId": m.pending.LoginID}, nil); err != nil {
			return err
		}
		m.pending = nil
	}
	if err := m.client.Call(ctx, "account/logout", map[string]any{}, nil); err != nil {
		return err
	}
	m.lastError = ""
	return nil
}
func (m *Manager) Refresh(ctx context.Context) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	if err := m.ensure(ctx); err != nil {
		return err
	}
	status, err := m.readAccount(ctx, true)
	if err != nil {
		return err
	}
	if !status.Connected {
		return ErrAuth
	}
	return nil
}
func (m *Manager) notifications(c *rpcClient) {
	for event := range c.notices {
		m.mu.Lock()
		if m.client != c {
			m.mu.Unlock()
			continue
		}
		if event.method == "account/login/completed" {
			var info struct {
				LoginID string `json:"loginId"`
				Success bool   `json:"success"`
			}
			if json.Unmarshal(event.params, &info) == nil && m.pending != nil && info.LoginID == m.pending.LoginID {
				m.pending = nil
				if !info.Success {
					m.lastError = "login_failed"
				}
			}
		}
		m.mu.Unlock()
	}
}
func (m *Manager) Close() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.closed = true
	m.pending = nil
	if m.client != nil {
		m.client.Close()
	}
}
