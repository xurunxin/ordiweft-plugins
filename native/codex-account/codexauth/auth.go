// Package codexauth 读取并维护本机 Codex 登录凭据（~/.codex/auth.json）。
//
// 服务复用本机 Codex 的 ChatGPT 订阅登录，不需要用户再配一份 API key。
//
// ## 并发刷新是这个包唯一真正难的地方
//
// Codex 的 refresh_token 是**轮换**的：刷新一次，旧 token 立即作废。
// 因此同一时刻若有 N 个请求都发现 token 过期，它们必须串行地刷新，
// 且后到的那个要在拿到锁之后**重新读一次文件**——因为前一个可能刚刷好。
// 少了这一步，N 个并发请求会让 N-1 个拿着已作废的 refresh_token 去刷新，
// 全部 400，服务从此无法生成。这是本包必须存在互斥锁的原因。
package codexauth

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const (
	// CodexOAuthClientID 是 Codex CLI 的公开 OAuth 客户端。
	CodexOAuthClientID = "app_EMoamEEZ73f0CkXaXp7hrann"
	// CodexTokenURL 是令牌端点。
	CodexTokenURL = "https://auth.openai.com/oauth/token"
	// CodexScopes 与 Codex CLI 一致。
	CodexScopes = "openid profile email offline_access"

	// RefreshSkew 提前这么多秒就认为 token 需要刷新。
	// 提前刷而不是卡点刷：一次生图要 15–30 秒，等请求发出去才发现过期就来不及了。
	RefreshSkew = 90 * time.Second
)

// ErrNoAuth 表示本机没有可用的 Codex 登录态。
var ErrNoAuth = errors.New("no codex credentials")

type tokens struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	IDToken      string `json:"id_token"`
	AccountID    string `json:"account_id"`
}

type authFile struct {
	Tokens      tokens  `json:"tokens"`
	AuthMode    *string `json:"auth_mode"`
	LastRefresh string  `json:"last_refresh"`
}

// Credentials 是一次请求可直接使用的凭据。
type Credentials struct {
	AccessToken string
	AccountID   string
	AuthMode    string
	ExpiresAt   time.Time // 零值表示不是 JWT，无法判断到期
	Refreshed   bool
}

// Store 负责 auth.json 的读取与写回。
type Store struct {
	home   string
	homeMu sync.RWMutex

	// mu 串行化「读文件 → 判断过期 → 刷新 → 写回」整段。
	// 只锁写是不够的：两个请求可能都读到同一个过期 token，然后依次用同一个
	// 已轮换掉的 refresh_token 去刷新。
	mu sync.Mutex

	httpClient     *http.Client
	managedRefresh func(context.Context) error
}

// NewStore 建立 Store。codexHome 为空时按 CODEX_HOME / ~/.codex 解析。
func NewStore(codexHome string) *Store {
	if codexHome == "" {
		if env := os.Getenv("CODEX_HOME"); env != "" {
			codexHome = env
		} else {
			home, err := os.UserHomeDir()
			if err != nil {
				home = "."
			}
			codexHome = filepath.Join(home, ".codex")
		}
	}
	return &Store{
		home: codexHome,
		httpClient: &http.Client{
			Timeout: 30 * time.Second,
		},
	}
}

// Home 返回 Codex 主目录。
func (s *Store) Home() string { s.homeMu.RLock(); defer s.homeMu.RUnlock(); return s.home }

// Selection is serialized with credential resolution. The controller callback is invoked
// only by Resolve/ForceRefresh, never while switching an approved profile.
func (s *Store) SetManagedProfile(home string, refresh func(context.Context) error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.homeMu.Lock()
	s.home = home
	s.homeMu.Unlock()
	s.managedRefresh = refresh
}

// NewManagedStore consumes this application's dedicated official CLI profile.
// OAuth acquisition/rotation belongs to app-server, never to the image adapter.
func NewManagedStore(home string, refresh func(context.Context) error) *Store {
	s := NewStore(home)
	s.managedRefresh = refresh
	return s
}

// AuthPath 返回 auth.json 的完整路径。
func (s *Store) AuthPath() string { return filepath.Join(s.Home(), "auth.json") }

func (s *Store) read() (authFile, error) {
	var af authFile
	raw, err := os.ReadFile(s.AuthPath())
	if errors.Is(err, os.ErrNotExist) {
		return af, fmt.Errorf("%w：未找到 %s，请先运行 `codex login`（需要 ChatGPT 订阅登录，不是 OPENAI_API_KEY）",
			ErrNoAuth, s.AuthPath())
	}
	if err != nil {
		return af, fmt.Errorf("读取 %s: %w", s.AuthPath(), err)
	}
	if err := json.Unmarshal(raw, &af); err != nil {
		return af, fmt.Errorf("%w：解析 %s 失败：%v", ErrNoAuth, s.AuthPath(), err)
	}
	if af.Tokens.AccessToken == "" {
		return af, fmt.Errorf("%w：%s 中没有 tokens.access_token。该 CLI 期待 ChatGPT 订阅登录（codex login），不是 API key 登录",
			ErrNoAuth, s.AuthPath())
	}
	return af, nil
}

// write 原子写回：同目录临时文件 + rename。
//
// 必须原子：Codex 自己也会读写这个文件，非原子写在崩溃时会留下半截 JSON，
// 之后**所有**请求都会失败，而且没有任何办法从服务侧恢复。
func (s *Store) write(af authFile) error {
	path := s.AuthPath()
	tmp := fmt.Sprintf("%s.%d.tmp", path, os.Getpid())
	body, err := json.MarshalIndent(af, "", "  ")
	if err != nil {
		return err
	}
	if err := os.WriteFile(tmp, body, 0o600); err != nil {
		return fmt.Errorf("写入临时凭据文件: %w", err)
	}
	if err := os.Rename(tmp, path); err != nil {
		os.Remove(tmp)
		return fmt.Errorf("替换凭据文件: %w", err)
	}
	return nil
}

// decodeExp 从 JWT 里取 exp，**不验签**。
// 这里只需要它来决定是否刷新；签名每次请求都由服务端校验。
func decodeExp(token string) (time.Time, bool) {
	parts := strings.Split(token, ".")
	if len(parts) < 2 {
		return time.Time{}, false
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return time.Time{}, false
	}
	var claims struct {
		Exp json.Number `json:"exp"`
	}
	if err := json.Unmarshal(raw, &claims); err != nil {
		return time.Time{}, false
	}
	secs, err := claims.Exp.Int64()
	if err != nil || secs <= 0 {
		return time.Time{}, false
	}
	return time.Unix(secs, 0), true
}

// Resolve 返回可用的 access token，必要时刷新。
func (s *Store) Resolve(ctx context.Context, allowRefresh bool) (Credentials, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.resolveLocked(ctx, allowRefresh, "")
}

func (s *Store) resolveLocked(ctx context.Context, allowRefresh bool, original string) (Credentials, error) {
	af, err := s.read()
	if err != nil {
		return Credentials{}, err
	}

	if original != "" && s.identity(af.Tokens.AccountID) != original {
		return Credentials{}, ErrNoAuth
	}

	// 拿到锁之后重新判断，而不是沿用调用方看到的状态：
	// 等锁期间前一个 goroutine 可能已经刷好了。
	exp, hasExp := decodeExp(af.Tokens.AccessToken)
	needsRefresh := hasExp && time.Until(exp) <= RefreshSkew

	if needsRefresh {
		if !allowRefresh {
			return Credentials{}, fmt.Errorf("access token 已于 %s 过期，且已禁用自动刷新",
				exp.Format(time.RFC3339))
		}
		if s.managedRefresh != nil {
			if err := s.managedRefresh(ctx); err != nil {
				return Credentials{}, fmt.Errorf("%w: official Codex refresh unavailable", ErrNoAuth)
			}
			af, err = s.read()
			if err != nil {
				return Credentials{}, err
			}
		} else if err := s.refreshLocked(ctx, &af); err != nil {
			return Credentials{}, err
		}
		exp, hasExp = decodeExp(af.Tokens.AccessToken)
	}

	creds := Credentials{
		AccessToken: af.Tokens.AccessToken,
		AccountID:   af.Tokens.AccountID,
		Refreshed:   needsRefresh,
	}
	if af.AuthMode != nil {
		creds.AuthMode = *af.AuthMode
	}
	if hasExp {
		creds.ExpiresAt = exp
	}
	return creds, nil
}

// ForceRefresh 强制刷新一次。用于收到 401 之后的重试。
func (s *Store) ForceRefresh(ctx context.Context) (Credentials, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	af, err := s.read()
	if err != nil {
		return Credentials{}, err
	}
	if s.managedRefresh != nil {
		if err := s.managedRefresh(ctx); err != nil {
			return Credentials{}, fmt.Errorf("%w: official Codex refresh unavailable", ErrNoAuth)
		}
		af, err = s.read()
		if err != nil {
			return Credentials{}, err
		}
	} else if err := s.refreshLocked(ctx, &af); err != nil {
		return Credentials{}, err
	}
	exp, hasExp := decodeExp(af.Tokens.AccessToken)
	creds := Credentials{
		AccessToken: af.Tokens.AccessToken, AccountID: af.Tokens.AccountID, Refreshed: true,
	}
	if af.AuthMode != nil {
		creds.AuthMode = *af.AuthMode
	}
	if hasExp {
		creds.ExpiresAt = exp
	}
	return creds, nil
}

// refreshLocked 调用方必须持有 mu。
func (s *Store) refreshLocked(ctx context.Context, af *authFile) error {
	if af.Tokens.RefreshToken == "" {
		return fmt.Errorf("%w：没有 refresh_token，请运行 `codex login` 重新登录", ErrNoAuth)
	}

	form := url.Values{}
	form.Set("grant_type", "refresh_token")
	form.Set("client_id", CodexOAuthClientID)
	form.Set("refresh_token", af.Tokens.RefreshToken)
	form.Set("scope", CodexScopes)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, CodexTokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("刷新 token 失败: %w", err)
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf(
			"刷新 token 失败（HTTP %d）。Codex 会轮换 refresh_token，并发刷新可能让本进程手上的这一个失效；"+
				"请运行 `codex login` 后重试。%s",
			resp.StatusCode, truncate(string(body), 400))
	}

	var out struct {
		AccessToken  string `json:"access_token"`
		RefreshToken string `json:"refresh_token"`
		IDToken      string `json:"id_token"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return fmt.Errorf("令牌端点返回非 JSON：%s", truncate(string(body), 200))
	}
	if out.AccessToken == "" {
		return fmt.Errorf("令牌端点未返回 access_token：%s", truncate(string(body), 200))
	}

	af.Tokens.AccessToken = out.AccessToken
	// 某些签发方刷新时不回 refresh_token，保留旧的那个而不是清空。
	if out.RefreshToken != "" {
		af.Tokens.RefreshToken = out.RefreshToken
	}
	if out.IDToken != "" {
		af.Tokens.IDToken = out.IDToken
	}
	af.LastRefresh = time.Now().UTC().Format(time.RFC3339)

	return s.write(*af)
}

// Health 是不发网络请求的凭据自检结果。
type Health struct {
	OK                bool
	AuthMode          string
	AccountID         string
	ExpiresAt         time.Time
	HasExpiry         bool
	Expired           bool
	ExpiresWithinSkew bool
	Note              string
	Error             string
}

// Check 读取凭据并判断能否使用。
//
// 刻意不发网络请求：服务启动不该因为一次鉴权探测而卡住或失败。
// 缺 token / 非 JWT / 已过期这三种情况都会在真正发请求时立刻暴露。
func (s *Store) Check() Health {
	s.mu.Lock()
	defer s.mu.Unlock()
	af, err := s.read()
	if err != nil {
		return Health{OK: false, Error: err.Error(), Note: s.AuthPath()}
	}
	h := Health{OK: true, AccountID: af.Tokens.AccountID}
	if af.AuthMode != nil {
		h.AuthMode = *af.AuthMode
	}
	if exp, ok := decodeExp(af.Tokens.AccessToken); ok {
		h.HasExpiry = true
		h.ExpiresAt = exp
		h.Expired = !time.Now().Before(exp)
		h.ExpiresWithinSkew = time.Until(exp) <= RefreshSkew
	} else {
		// 非 JWT 时无法判断到期，不是「永不过期」，是「看不出来」。
		h.Note = "access_token 不是 JWT，无法判断到期时间"
	}
	return h
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}
