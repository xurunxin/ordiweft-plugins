package codexbridge

import (
	"context"
	"time"
)

type Model struct {
	ID                        string `json:"id"`
	Model                     string `json:"model"`
	DisplayName               string `json:"displayName"`
	Hidden                    bool   `json:"hidden"`
	DefaultReasoningEffort    string `json:"defaultReasoningEffort"`
	SupportedReasoningEfforts []struct {
		ReasoningEffort string `json:"reasoningEffort"`
	} `json:"supportedReasoningEfforts"`
	InputModalities []string `json:"inputModalities"`
}
type ModelLister interface {
	Models(context.Context) ([]Model, error)
}

// Discovery only: does not enable thread, tool or turn RPC methods.
func (m *Manager) Models(ctx context.Context) ([]Model, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if err := m.ensure(ctx); err != nil {
		return nil, err
	}
	account, err := m.readAccount(ctx, false)
	if err != nil {
		return nil, err
	}
	if !account.Connected || account.Pending {
		return nil, ErrAuth
	}
	var out []Model
	var cursor *string
	for page := 0; page < 8; page++ {
		var response struct {
			Data       []Model `json:"data"`
			NextCursor *string `json:"nextCursor"`
		}
		if err = m.client.Call(ctx, "model/list", map[string]any{"limit": 100, "includeHidden": false, "cursor": cursor}, &response); err != nil {
			return nil, err
		}
		for _, model := range response.Data {
			if !model.Hidden && model.Model != "" {
				out = append(out, model)
			}
		}
		if response.NextCursor == nil || *response.NextCursor == "" {
			return out, nil
		}
		cursor = response.NextCursor
	}
	return nil, ErrUnavailable
}
func (p *Profiles) Models(ctx context.Context) ([]Model, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return nil, ErrUnavailable
	}
	source, ok := p.current.(ModelLister)
	if !ok {
		return nil, ErrUnavailable
	}
	return source.Models(ctx)
}
