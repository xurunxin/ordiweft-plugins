// Package session implements the trusted Application Host model protocol.
// It contains no server code and receives no credentials.
package session

import (
	"bufio"
	"context"
	"encoding/json"
	"gitea.nkit.top/xurx/Ordiweft/pkg/modelruntime"
	"net/url"
	"regexp"
	"strings"
	"unicode"
)

type adapter struct{ port modelruntime.Transport }

func New(port modelruntime.Transport) modelruntime.Session { return &adapter{port: port} }

var idPattern = regexp.MustCompile(`^[A-Za-z0-9_.:-]{1,128}$`)

func validID(id string) bool { return id != "." && id != ".." && idPattern.MatchString(id) }
func (c *adapter) ModelCatalog(ctx context.Context) ([]modelruntime.ModelMetadata, error) {
	out := []modelruntime.ModelMetadata{}
	cursor := ""
	for page := 0; page < 100; page++ {
		var value struct {
			Items []modelruntime.ModelMetadata `json:"items"`
			Next  *string                      `json:"nextCursor"`
		}
		if e := c.port.Request(ctx, "GET", "models", url.Values{"cursor": {cursor}, "limit": {"100"}}, nil, &value); e != nil {
			return nil, e
		}
		out = append(out, value.Items...)
		if value.Next == nil {
			return out, nil
		}
		if *value.Next == cursor {
			return nil, modelruntime.ErrProtocol
		}
		cursor = *value.Next
	}
	return nil, modelruntime.ErrProtocol
}

func (c *adapter) Execute(ctx context.Context, command modelruntime.Command) (modelruntime.Receipt, error) {
	var receipt modelruntime.Receipt
	if !validID(command.CommandID) || !validID(command.TaskID) || command.Operation != "task.create" && !validID(command.SessionID) {
		return receipt, modelruntime.ErrProtocol
	}
	switch command.Operation {
	case "task.create":
		if !validID(command.DefinitionID) {
			return receipt, modelruntime.ErrProtocol
		}
	case "task.prompt", "task.restart":
		if strings.TrimSpace(command.Prompt) == "" {
			return receipt, modelruntime.ErrProtocol
		}
	case "task.context.select":
		if command.TargetTokens == nil || *command.TargetTokens < 0 || *command.TargetTokens > 2097152 {
			return receipt, modelruntime.ErrProtocol
		}
	case "task.thinking.select":
		switch command.Level {
		case "off", "minimal", "low", "medium", "high", "xhigh", "max":
		default:
			return receipt, modelruntime.ErrProtocol
		}
	case "task.queue":
		if strings.TrimSpace(command.Prompt) == "" || command.Mode != "followUp" && command.Mode != "steer" {
			return receipt, modelruntime.ErrProtocol
		}
	case "task.cancel", "task.compact":
	case "task.queue.cancel", "task.queue.steer":
		if command.QueueID == "" || len(command.QueueID) > 2048 {
			return receipt, modelruntime.ErrProtocol
		}
	case "task.resolve":
		if command.InteractionID == "" || len(command.Response) == 0 {
			return receipt, modelruntime.ErrProtocol
		}
	case "task.resume":
		if !validID(command.SourceCommandID) {
			return receipt, modelruntime.ErrProtocol
		}
	case "task.reconcile":
		if command.InvocationID == "" {
			return receipt, modelruntime.ErrProtocol
		}
	default:
		return receipt, modelruntime.ErrProtocol
	}
	if err := c.port.Request(ctx, "POST", "commands", nil, command, &receipt); err != nil {
		return receipt, err
	}
	if receipt.CommandID != command.CommandID || receipt.TaskID != command.TaskID || receipt.Operation != command.Operation || !validID(receipt.SessionID) || command.SessionID != "" && receipt.SessionID != command.SessionID || !validReceipt(receipt) {
		return modelruntime.Receipt{}, modelruntime.ErrProtocol
	}
	return receipt, nil
}
func validReceipt(r modelruntime.Receipt) bool {
	return r.Status == "accepted" || r.Status == "pending" || r.Status == "rejected"
}
func (c *adapter) Receipt(ctx context.Context, commandID string) (modelruntime.Receipt, error) {
	var receipt modelruntime.Receipt
	if !validID(commandID) {
		return receipt, modelruntime.ErrProtocol
	}
	if err := c.port.Request(ctx, "GET", "receipts/"+commandID, nil, nil, &receipt); err != nil {
		return receipt, err
	}
	if receipt.CommandID != commandID || !validID(receipt.TaskID) || !validID(receipt.SessionID) || !validReceipt(receipt) {
		return modelruntime.Receipt{}, modelruntime.ErrProtocol
	}
	return receipt, nil
}

func (c *adapter) RequestInteractionRecovery(ctx context.Context, receipt modelruntime.Receipt) error {
	if receipt.Operation != "task.resolve" || receipt.Status != "accepted" || !validID(receipt.CommandID) ||
		!validID(receipt.TaskID) || !validID(receipt.SessionID) || !validID(receipt.OperationID) {
		return modelruntime.ErrProtocol
	}
	body := map[string]string{
		"commandId": receipt.CommandID, "taskId": receipt.TaskID,
		"sessionId": receipt.SessionID, "operationId": receipt.OperationID,
	}
	var result struct{ Recorded bool }
	if err := c.port.Request(ctx, "POST", "interaction-recovery", nil, body, &result); err != nil {
		return err
	}
	if !result.Recorded {
		return modelruntime.ErrProtocol
	}
	return nil
}

func (c *adapter) InstalledModel(ctx context.Context, taskID, sessionID string) (modelruntime.InstalledModel, error) {
	var installed modelruntime.InstalledModel
	if !validID(taskID) || !validID(sessionID) {
		return installed, modelruntime.ErrProtocol
	}
	if err := c.port.Request(ctx, "GET", "tasks/"+taskID+"/installed-model", url.Values{"sessionId": {sessionID}}, nil, &installed); err != nil {
		return modelruntime.InstalledModel{}, err
	}
	if installed.TaskID != taskID || installed.SessionID != sessionID || installed.Scope != c.port.Scope() ||
		strings.TrimSpace(installed.Provider) == "" || strings.TrimSpace(installed.Model) == "" ||
		installed.ContextWindow <= 0 || installed.MaxOutputTokens <= 0 || installed.MaxOutputTokens > installed.ContextWindow ||
		!validInstallation(installed.Fingerprint, installed.PackageDigest, installed.CredentialState) {
		return modelruntime.InstalledModel{}, modelruntime.ErrProtocol
	}
	return installed, nil
}

var modelInstallationDigest = regexp.MustCompile(`^[a-f0-9]{64}$`)

func validInstallation(fingerprint, digest, availability string) bool {
	return modelInstallationDigest.MatchString(fingerprint) && modelInstallationDigest.MatchString(digest) &&
		(availability == "available" || availability == "unavailable")
}

func (c *adapter) Snapshot(ctx context.Context, taskID, sessionID string) (modelruntime.Snapshot, error) {
	var snapshot modelruntime.Snapshot
	if !validID(taskID) || !validID(sessionID) {
		return snapshot, modelruntime.ErrProtocol
	}
	if err := c.port.Request(ctx, "GET", "tasks/"+taskID, url.Values{"sessionId": {sessionID}}, nil, &snapshot); err != nil {
		return snapshot, err
	}
	if !c.matchesSnapshot(snapshot, taskID, sessionID) {
		return modelruntime.Snapshot{}, modelruntime.ErrProtocol
	}
	if value := snapshot.Context; value != nil {
		if value.Window <= 0 || value.Source != "last_request" && value.Source != "unobserved" || value.Tokens != nil && *value.Tokens < 0 || value.Source == "unobserved" && value.Tokens != nil {
			return modelruntime.Snapshot{}, modelruntime.ErrProtocol
		}
	}
	if limits := snapshot.Configuration.ModelLimits; limits != nil && (limits.ContextWindow <= 0 || limits.MaxOutputTokens <= 0 || limits.MaxOutputTokens > limits.ContextWindow) {
		return modelruntime.Snapshot{}, modelruntime.ErrProtocol
	}
	if budget := snapshot.CallBudget; budget != nil && (budget.Limit < 1 || budget.Used < 0) {
		return modelruntime.Snapshot{}, modelruntime.ErrProtocol
	}
	if m := snapshot.ModelInstallation; m != nil && !validInstallation(m.Fingerprint, m.PackageDigest, m.CredentialState) {
		return modelruntime.Snapshot{}, modelruntime.ErrProtocol
	}
	for _, call := range snapshot.RecentCalls {
		if !call.ValidRunnerExit() {
			return modelruntime.Snapshot{}, modelruntime.ErrProtocol
		}
		if t := call.Termination; t != nil && (call.Kind != "model" || call.Status != "completed" || t.InvocationID != call.ID || t.OperationID != call.OperationID ||
			t.StopReason != "stop" && t.StopReason != "length" && t.StopReason != "toolUse" || t.ReasoningTokens != nil && *t.ReasoningTokens < 0) {
			return modelruntime.Snapshot{}, modelruntime.ErrProtocol
		}
	}
	switch snapshot.Task.State {
	case "idle", "queued", "running", "waiting", "completed", "failed", "canceled", "cancelled", "interrupted", "unknown":
	default:
		return modelruntime.Snapshot{}, modelruntime.ErrProtocol
	}
	if f := snapshot.OperationFailure; f != nil {
		if f.Code != "event_delivery_timeout" || snapshot.Task.State != "failed" || f.OperationID == "" ||
			f.OperationID != snapshot.Task.OperationID || strings.TrimSpace(f.InvocationID) == "" ||
			len(f.InvocationID) > 2048 || strings.IndexFunc(f.InvocationID, unicode.IsControl) >= 0 {
			snapshot.OperationFailure = nil
		} else {
			for _, call := range snapshot.RecentCalls {
				if call.ID == f.InvocationID && call.Status != "not_dispatched" && call.Status != "prepared" {
					snapshot.OperationFailure = nil
					break
				}
			}
		}
	}
	filterModelFailure(&snapshot)
	return snapshot, nil
}

// Never forward an arbitrary diagnosis from the wire. Stream updates use
// the same bound invocation and operation checks as a polled snapshot.
func filterModelFailure(snapshot *modelruntime.Snapshot) {
	if f := snapshot.ModelFailure; f != nil {
		snapshot.ModelFailure = nil
		state := snapshot.Task.State
		if f.OperationID != "" && f.OperationID == snapshot.Task.OperationID && f.InvocationID != "" {
			for _, call := range snapshot.RecentCalls {
				if call.Kind != "model" || call.ID != f.InvocationID || call.OperationID != f.OperationID {
					continue
				}
				switch f.Code {
				case "minimax_prompt_content_filter":
					if (snapshot.Configuration.Provider == "minimax" || snapshot.Configuration.Provider == "minimax-cn") && call.Status == "unknown" && (state == "unknown" || state == "failed" || state == "interrupted") {
						f.Code = modelruntime.PromptContentFilter
						f.Attempts, f.MaxAttempts = 0, 0
						snapshot.ModelFailure = f
					}
				case "model_context_limit":
					if call.Status == "unknown" && (state == "unknown" || state == "failed" || state == "interrupted") {
						f.Attempts, f.MaxAttempts = 0, 0
						snapshot.ModelFailure = f
					}
				case "model_timeout", "model_transient", "model_tool_protocol", "model_disconnect":
					historical := f.Attempts == 0 && f.MaxAttempts == 0 && f.Code == "model_tool_protocol"
					complete := f.Attempts == 3 && f.MaxAttempts == 3
					if historical && state == "completed" && call.Name == "assistant" && call.Status == "completed" &&
						call.Termination != nil && call.Termination.HasText && !call.Termination.HasToolCall {
						// A planning response can finish at the provider and still violate
						// the output protocol. Keep its terminal receipt for settlement.
						snapshot.ModelFailure = f
					}
					if state == "failed" && call.Name == "assistant" && (complete || historical) && ((f.Code == "model_tool_protocol" && call.Status == "completed") || (f.Code != "model_tool_protocol" && call.Status == "unknown" && call.IsolatedModelAttempt)) {
						snapshot.ModelFailure = f
					}
				}
				break
			}
		}
	}

}

// Watch reads the App's current, owner-scoped snapshots for the original task.
// The caller owns the stream lifetime. The ordinary HTTP timeout only applies
// to opening the stream.
func (c *adapter) Watch(ctx context.Context, taskID, sessionID string, snapshot func(modelruntime.Snapshot) bool) error {
	if !validID(taskID) || !validID(sessionID) {
		return modelruntime.ErrProtocol
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	body, err := c.port.OpenWatch(ctx, taskID, sessionID)
	if err != nil {
		return err
	}
	defer body.Close()
	lines := bufio.NewScanner(body)
	lines.Buffer(nil, 2_000_001)
	for lines.Scan() {
		var value modelruntime.Snapshot
		if json.Unmarshal(lines.Bytes(), &value) != nil || !c.matchesSnapshot(value, taskID, sessionID) {
			return modelruntime.ErrProtocol
		}
		filterModelFailure(&value)
		if !snapshot(value) {
			return nil
		}
	}
	return lines.Err()
}

func (c *adapter) matchesSnapshot(value modelruntime.Snapshot, taskID, sessionID string) bool {
	return value.Task.ID == taskID && value.Task.SessionID == sessionID && value.Task.Scope == c.port.Scope()
}
