package codexbridge

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"sync"

	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

type ProfileController = pluginhost.AccountProfileController

type Profiles struct {
	mu                              sync.Mutex
	mode, dedicated, existing, path string
	current                         Controller
	factory                         func(string) Controller
	closed                          bool
}

func NewProfiles(binary, dedicated, existing, working, path, initial string) (*Profiles, error) {
	if !filepath.IsAbs(dedicated) || !filepath.IsAbs(working) || !filepath.IsAbs(path) || (existing != "" && !filepath.IsAbs(existing)) {
		return nil, ErrUnavailable
	}
	if existing != "" && !validExistingProfile(existing, working) {
		return nil, errors.New("已有 Codex profile 必须是存在的本机目录，并与服务工作目录分离")
	}
	p := &Profiles{mode: initial, dedicated: dedicated, existing: existing, path: path}
	p.factory = func(mode string) Controller {
		if mode == "existing" {
			return NewExisting(binary, existing, working)
		}
		return New(binary, dedicated)
	}
	if b, e := os.ReadFile(path); e == nil {
		var record struct {
			Mode string `json:"mode"`
		}
		d := json.NewDecoder(bytes.NewReader(b))
		d.DisallowUnknownFields()
		if d.Decode(&record) != nil || d.Decode(new(any)) != io.EOF {
			return nil, errors.New("Codex 登录方式配置无效")
		}
		p.mode = record.Mode
	} else if !os.IsNotExist(e) {
		return nil, errors.New("Codex 登录方式配置不可读")
	}
	if p.mode != "dedicated" && p.mode != "existing" || p.mode == "existing" && existing == "" {
		return nil, errors.New("Codex 登录方式未由服务器启用")
	}
	p.current = p.factory(p.mode)
	return p, nil
}
func (p *Profiles) home(mode string) string {
	if mode == "existing" {
		return p.existing
	}
	return p.dedicated
}
func (p *Profiles) ProfileHome() string { p.mu.Lock(); defer p.mu.Unlock(); return p.home(p.mode) }
func (p *Profiles) Status(ctx context.Context) (Status, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return Status{}, ErrUnavailable
	}
	s, e := p.current.Status(ctx)
	s.ProfileMode = p.mode
	s.CanSelectProfile = true
	s.ExistingAvailable = p.existing != ""
	return s, e
}
func (p *Profiles) SelectProfile(ctx context.Context, mode string) (string, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return "", ErrUnavailable
	}
	if mode != "dedicated" && mode != "existing" || mode == "existing" && p.existing == "" {
		return "", ErrDisabled
	}
	if p.current.Pending() {
		return "", ErrConflict
	}
	candidate := p.current
	if mode != p.mode {
		candidate = p.factory(mode)
	}
	if _, e := candidate.Status(ctx); e != nil {
		if candidate != p.current {
			candidate.Close()
		}
		return "", e
	}
	b, _ := json.Marshal(struct {
		Mode string `json:"mode"`
	}{mode})
	if e := p.save(b); e != nil {
		if candidate != p.current {
			candidate.Close()
		}
		return "", e
	}
	old := p.current
	p.current = candidate
	p.mode = mode
	if old != candidate {
		old.Close()
	}
	return p.home(mode), nil
}
func (p *Profiles) save(b []byte) error {
	if os.MkdirAll(filepath.Dir(p.path), 0700) != nil {
		return errors.New("保存 Codex 登录方式失败")
	}
	f, e := os.OpenFile(p.path+".tmp", os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0600)
	if e != nil {
		return errors.New("保存 Codex 登录方式失败")
	}
	_, e = f.Write(b)
	if e == nil {
		e = f.Sync()
	}
	closeErr := f.Close()
	if e != nil || closeErr != nil || os.Rename(p.path+".tmp", p.path) != nil {
		return errors.New("保存 Codex 登录方式失败")
	}
	return nil
}
func (p *Profiles) Start(ctx context.Context) (DeviceCode, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return DeviceCode{}, ErrUnavailable
	}
	return p.current.Start(ctx)
}
func (p *Profiles) Cancel(ctx context.Context, id string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return ErrUnavailable
	}
	return p.current.Cancel(ctx, id)
}
func (p *Profiles) Logout(ctx context.Context) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return ErrUnavailable
	}
	return p.current.Logout(ctx)
}
func (p *Profiles) Refresh(ctx context.Context) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return ErrUnavailable
	}
	return p.current.Refresh(ctx)
}
func (p *Profiles) Pending() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return !p.closed && p.current.Pending()
}
func (p *Profiles) Close() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.closed {
		p.closed = true
		p.current.Close()
	}
}
