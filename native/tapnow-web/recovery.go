package tapnowweb

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/internal/plugincontrol"
	"gitea.nkit.top/xurx/Ordiweft/internal/queue"
	"gitea.nkit.top/xurx/Ordiweft/internal/store"
)

var _ plugincontrol.JobRecovery = (*Controller)(nil)

func decodeOut(host plugincontrol.Host, out runtimeResult) any {
	raw, _ := json.Marshal(out)
	return host.DecodeJobResult(raw)
}

func usageFailure(d runtimeFailure) store.UsageFailure {
	return store.UsageFailure{Code: d.Code, Stage: d.Stage, Summary: d.Summary, Action: d.Action, UpstreamCode: d.UpstreamCode}
}

func (c *Controller) ResolveDraftSource(ctx context.Context, req plugincontrol.DraftSourceRequest, _ plugincontrol.Host) (plugincontrol.DraftSourceResult, bool, *plugincontrol.Error) {
	if c.Client == nil || len(req.Origin) == 0 {
		return plugincontrol.DraftSourceResult{}, false, nil
	}
	var m store.ProviderDraftMedia
	if json.Unmarshal(req.Origin, &m) != nil {
		return plugincontrol.DraftSourceResult{}, true, plugincontrol.Err(409, "draft_source_unavailable", "original draft source receipt is invalid")
	}
	var ticket Ticket
	if json.Unmarshal(m.Ticket, &ticket) != nil {
		return plugincontrol.DraftSourceResult{}, true, plugincontrol.Err(409, "draft_source_unavailable", "original draft ticket is unavailable")
	}
	resolveCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	draft, err := c.Client.ResolveDraft(resolveCtx, DraftSourceRecord{JobID: req.JobID, Owner: req.Actor.Label, CanvasID: req.CanvasID,
		TaskID: m.TaskID, FileID: m.FileID, TaskIndex: m.TaskIndex, TaskOutputs: m.TaskOutputs, Ticket: ticket})
	if err != nil {
		return plugincontrol.DraftSourceResult{}, true, plugincontrol.Err(409, "draft_source_unavailable", "original draft source is unavailable for this account")
	}
	return plugincontrol.DraftSourceResult{State: draft}, true, nil
}

func (c *Controller) Recover(ctx context.Context, actor plugincontrol.Actor, id string, host plugincontrol.Host) (plugincontrol.Response, bool, *plugincontrol.Error) {
	if c.Client == nil {
		return plugincontrol.Response{}, false, nil
	}
	receipt, ok := c.Client.Receipt(id)
	if !ok {
		return plugincontrol.Response{}, false, nil
	}
	if !actor.Admin && receipt.Owner != actor.Label {
		return plugincontrol.Response{}, true, plugincontrol.Err(404, "not_found", "job recovery is unavailable")
	}
	c.recoverMu.Lock()
	defer c.recoverMu.Unlock()
	st := hostStore(host)
	q := host.Queue().(*queue.Queue)
	manager := hostAssets(host)
	usage, err := st.UsageJob(ctx, id)
	if err != nil || usage.Provider != "tapnow-web" || usage.Owner != receipt.Owner {
		return plugincontrol.Response{}, true, plugincontrol.Err(404, "not_found", "job recovery is unavailable")
	}
	v := q.Get(id)
	if st.SharedLabExecution() && v.JobID == "" {
		held, err := st.LabExecutionHeld(ctx, id)
		if err != nil {
			return plugincontrol.Response{}, true, plugincontrol.Err(503, "storage_unavailable", "cannot verify whether the original execution slot was released")
		}
		if held {
			return plugincontrol.Response{}, true, plugincontrol.Err(409, "conflict", "original execution slot is still held; wait and verify again")
		}
	}
	if usage.State == "canceled" || v.Status == queue.StateCanceled || receipt.Phase == "canceled" {
		return plugincontrol.Response{}, true, plugincontrol.Err(409, "conflict", "canceled jobs cannot be recovered")
	}
	if v.Status == queue.StateRunning || v.Status == queue.StateQueued || v.UpstreamUnconfirmed && !v.LocalExecutionReleased && !q.CanReleaseFinishedLocalExecution(id) {
		return plugincontrol.Response{Status: 200, Body: map[string]any{"terminal": false, "upstreamStatus": "running", "job": v}}, true, nil
	}
	meta := map[string]any{"by": usage.Owner, "team": usage.Team, "role": "member", "canvasId": usage.CanvasID, "nodeId": usage.NodeID, "provider": "tapnow-web", "requestId": usage.RequestID}
	if old, ok := v.Meta.(map[string]any); ok {
		meta = old
	}
	if plan, e := st.MCPPlan(ctx, id, true); e == nil {
		meta["mcpPlanId"] = plan.ID
	} else if !errors.Is(e, store.ErrNotFound) {
		return plugincontrol.Response{}, true, plugincontrol.Err(503, "storage_unavailable", "cannot verify original job write-back authority")
	}
	if runID, e := st.ExternalJobRunID(ctx, id); e == nil {
		meta["executionRunId"] = runID
	} else if !errors.Is(e, store.ErrNotFound) {
		return plugincontrol.Response{}, true, plugincontrol.Err(503, "storage_unavailable", "cannot verify original job write-back authority")
	}
	finish := func(raw runtimeResult) (plugincontrol.Response, *plugincontrol.Error) {
		if err := c.Client.ConfirmRecovered(id); err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(503, "storage_unavailable", "result is saved but the original receipt could not be updated; verify again")
		}
		now := time.Now().UnixMilli()
		value := decodeOut(host, raw)
		view := queue.View{JobID: id, Status: queue.StateDone, Result: value, Meta: meta, QueuedAt: usage.AdmittedAt, StartedAt: &usage.StartedAt, FinishedAt: &now}
		if !q.RecoverResult(id, value) && v.JobID != "" && v.Status != queue.StateDone {
			return plugincontrol.Response{}, plugincontrol.Err(409, "conflict", "job is still executing; verify again later")
		}
		host.ObserveJob(view)
		host.Broadcast("", "job", view)
		return plugincontrol.Response{Status: 200, Body: map[string]any{"terminal": true, "upstreamStatus": "completed", "job": view}}, nil
	}
	if saved, err := st.PluginReceipt(ctx, id); err == nil && saved.Provider == "tapnow-web" && saved.Owner == usage.Owner && saved.Phase == "done" {
		var recovered privateWebReceipt
		if json.Unmarshal(saved.Result, &recovered) == nil && len(recovered.Images) > 0 {
			resp, failure := finish(recovered.runtimeResult)
			return resp, true, failure
		}
	}
	if len(receipt.Ticket.TaskIDs) == 0 {
		return plugincontrol.Response{}, true, plugincontrol.Err(409, "conflict", "missing original remote task IDs; cannot query or submit again")
	}
	pollCtx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	kind := "image"
	if usage.Capability == "video.generate" {
		kind = "video"
	}
	media, err := c.Client.Poll(pollCtx, receipt.Ticket, kind)
	if err != nil {
		var failed *TaskFailedError
		if errors.As(err, &failed) {
			diagnostic := taskFailure(failed)
			raw := runtimeResult{Provider: "tapnow-web", WebTicket: &receipt.Ticket, Diagnostic: &diagnostic, Images: []runtimeImageOut{}}
			value := decodeOut(host, raw)
			if !q.RecoverFailure(id, value, failed) {
				return plugincontrol.Response{}, true, plugincontrol.Err(409, "conflict", "job is still executing; verify again later")
			}
			if err := st.ConfirmUsageFailure(pollCtx, id, "tapnow-web", receipt.Owner, usageFailure(diagnostic), actorIdentity(actor)); err != nil {
				return plugincontrol.Response{}, true, plugincontrol.Err(503, "storage_unavailable", "failure confirmation is not persisted; verify again")
			}
			if err := c.Client.ConfirmFailed(id, failed); err != nil {
				return plugincontrol.Response{}, true, plugincontrol.Err(503, "storage_unavailable", "failure confirmation is not persisted; verify again")
			}
			view := queue.View{JobID: id, Status: queue.StateError, Error: failed.Error(), Result: value, Meta: meta, QueuedAt: usage.AdmittedAt, StartedAt: &usage.StartedAt, FinishedAt: &usage.FinishedAt}
			host.Broadcast("", "job", view)
			return plugincontrol.Response{Status: 200, Body: map[string]any{"terminal": true, "upstreamStatus": "failed", "job": view}}, true, nil
		}
		return plugincontrol.Response{}, true, plugincontrol.Err(502, "upstream_unconfirmed", "cannot confirm the original remote ticket; verify again later")
	}
	if runID, err := st.AgentGenerationRunID(pollCtx, id); err == nil {
		meta["agentRunId"] = runID
	} else if !errors.Is(err, store.ErrNotFound) {
		return plugincontrol.Response{}, true, plugincontrol.Err(503, "storage_unavailable", "cannot verify original job write-back authority")
	}
	job := plugincontrol.RuntimeJob{ID: id, Meta: meta}
	out, err := c.saveResult(pollCtx, host, manager, st, job, requestPayload{Model: usage.Model}, usage.Owner, store.Identity{Label: usage.Owner, Team: usage.Team, Role: "member"}, media, receipt.Ticket, time.Now())
	if err != nil {
		return plugincontrol.Response{}, true, plugincontrol.Err(502, "upstream_unconfirmed", "remote generated outputs finished but local result persistence is unconfirmed; download and verify again")
	}
	resp, failure := finish(out)
	return resp, true, failure
}
