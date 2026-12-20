package codexbridge

import (
	"context"
	"errors"
	"testing"
)

func TestModelCatalogRequiresCurrentLoginAndDoesNotOpenTurnRPC(t *testing.T) {
	m, s := mockManager(t)
	if _, err := m.Models(context.Background()); !errors.Is(err, ErrAuth) {
		t.Fatal("disconnected catalog accepted", err)
	}
	s.mu.Lock()
	s.connected = true
	s.mu.Unlock()
	models, err := m.Models(context.Background())
	if err != nil || len(models) != 1 || models[0].DefaultReasoningEffort != "low" {
		t.Fatal("catalog", err)
	}
	if err = m.client.Call(context.Background(), "turn/start", map[string]any{}, nil); !errors.Is(err, ErrUnavailable) {
		t.Fatal("turn RPC must remain closed")
	}
	s.mu.Lock()
	calls := s.calls["model/list"]
	s.mu.Unlock()
	if calls != 1 {
		t.Fatal("catalog unexpectedly called while disconnected")
	}
	m.mu.Lock()
	m.pending = &DeviceCode{LoginID: "pending"}
	m.mu.Unlock()
	if _, err = m.Models(context.Background()); !errors.Is(err, ErrAuth) {
		t.Fatal("pending account switch accepted")
	}
}
