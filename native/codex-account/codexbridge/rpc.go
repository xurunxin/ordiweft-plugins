// Package codexbridge exposes only official account management over private stdio.
// No browser may forward raw methods, tokens, threads, processes or filesystem paths.
package codexbridge

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"strconv"
	"sync"

	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

var (
	ErrUnavailable = errors.New("official Codex process unavailable")
	ErrDisabled    = pluginhost.ErrAccountDisabled
	ErrVersion     = pluginhost.ErrAccountVersion
	ErrConflict    = pluginhost.ErrAccountConflict
	ErrAuth        = errors.New("ChatGPT account is not connected")
)

const CLIVersion = "0.162.0"

type reply struct {
	raw json.RawMessage
	err error
}
type notice struct {
	method string
	params json.RawMessage
}
type rpcClient struct {
	writer   io.WriteCloser
	writeMu  sync.Mutex
	mu       sync.Mutex
	seq      uint64
	pending  map[uint64]chan reply
	closed   bool
	notices  chan notice
	stop     func()
	stopOnce sync.Once
}

func newRPC(reader io.Reader, writer io.WriteCloser, stop func()) *rpcClient {
	c := &rpcClient{writer: writer, pending: map[uint64]chan reply{}, notices: make(chan notice, 16), stop: stop}
	go c.read(reader)
	return c
}
func (c *rpcClient) write(value any) error {
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	if err := json.NewEncoder(c.writer).Encode(value); err != nil {
		return ErrUnavailable
	}
	return nil
}
func (c *rpcClient) Call(ctx context.Context, method string, params any, out any) error {
	switch method {
	case "initialize", "account/read", "account/login/start", "account/login/cancel", "account/logout", "modelProvider/capabilities/read", "model/list":
	default:
		return ErrUnavailable
	}
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return ErrUnavailable
	}
	c.seq++
	id := c.seq
	ch := make(chan reply, 1)
	c.pending[id] = ch
	c.mu.Unlock()
	defer func() { c.mu.Lock(); delete(c.pending, id); c.mu.Unlock() }()
	if err := c.write(map[string]any{"id": id, "method": method, "params": params}); err != nil {
		return err
	}
	select {
	case result := <-ch:
		if result.err != nil {
			return result.err
		}
		if out != nil && json.Unmarshal(result.raw, out) != nil {
			return ErrUnavailable
		}
		return nil
	case <-ctx.Done():
		return ErrUnavailable
	}
}
func (c *rpcClient) read(reader io.Reader) {
	defer close(c.notices)
	defer c.Close()
	scanner := bufio.NewScanner(reader)
	scanner.Buffer(make([]byte, 4096), 1<<20)
	for scanner.Scan() {
		var frame struct {
			ID     json.RawMessage `json:"id"`
			Method string          `json:"method"`
			Params json.RawMessage `json:"params"`
			Result json.RawMessage `json:"result"`
			Error  json.RawMessage `json:"error"`
		}
		if json.Unmarshal(scanner.Bytes(), &frame) != nil {
			continue
		}
		if frame.Method != "" {
			if len(frame.ID) > 0 {
				// Fail closed on server requests: this host does not approve tool execution.
				_ = c.write(map[string]any{"id": frame.ID, "error": map[string]any{"code": -32601, "message": "Account management only"}})
			} else if frame.Method == "account/login/completed" || frame.Method == "account/updated" {
				select {
				case c.notices <- notice{frame.Method, append(json.RawMessage(nil), frame.Params...)}:
				default:
				}
			}
			continue
		}
		id, err := strconv.ParseUint(string(frame.ID), 10, 64)
		if err != nil {
			continue
		}
		result := reply{raw: append(json.RawMessage(nil), frame.Result...)}
		if len(frame.Error) > 0 && string(frame.Error) != "null" {
			result.err = ErrUnavailable
		}
		c.mu.Lock()
		ch := c.pending[id]
		c.mu.Unlock()
		if ch != nil {
			select {
			case ch <- result:
			default:
			}
		}
	}
}
func (c *rpcClient) Close() {
	c.stopOnce.Do(func() {
		c.mu.Lock()
		c.closed = true
		for _, ch := range c.pending {
			select {
			case ch <- reply{err: ErrUnavailable}:
			default:
			}
		}
		c.mu.Unlock()
		_ = c.writer.Close()
		if c.stop != nil {
			c.stop()
		}
	})
}
