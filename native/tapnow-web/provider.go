package tapnowweb

import (
	"context"
	"encoding/json"
	"errors"

	"gitea.nkit.top/xurx/Ordiweft/internal/plugincontrol"
)

var _ plugincontrol.WalletQuote = (*Controller)(nil)
var _ plugincontrol.DynamicCatalog = (*Controller)(nil)

func (c *Controller) Profile() plugincontrol.ProviderProfile {
	return plugincontrol.ProviderProfile{
		IndependentCredits:      true,
		CreditUnit:              "tapies",
		CreditCurrencies:        []string{"POINT", "TAPNOW_POINT", "tapies"},
		CreditOriginalCurrency:  "TAPNOW_POINT",
		CreditReason:            "TapNow 渠道积分",
		CreditReferenceCurrency: "USD",
		CreditUnitsPerReference: "100",
		RequiresWalletQuote:     true,
		NoAPIAuditRoute:         true,
	}
}

func (c *Controller) Quote(ctx context.Context, req plugincontrol.QuoteRequest, host plugincontrol.Host) (plugincontrol.QuoteResult, error) {
	result := plugincontrol.QuoteResult{Supported: true}
	if c.Client == nil {
		return result, errors.New("TapNow Web not configured")
	}
	var p requestPayload
	if err := json.Unmarshal(req.Payload, &p); err != nil {
		return result, errors.New("invalid generation payload")
	}
	request := p.webRequest()
	if draft, ok := req.Draft.(*DraftContinuation); ok && draft != nil {
		request.Draft = draft
	}
	resolve := materialResolver(hostAssets(host), hostStore(host), actorIdentity(req.Actor), true)
	wrapped := func(ctx context.Context, u string) (Material, error) {
		if req.Materials != nil {
			if m, ok := req.Materials[u]; ok {
				return Material{Bytes: m.Bytes, Mime: m.Mime, Duration: m.Duration}, nil
			}
		}
		return resolve(ctx, u)
	}
	var q Quote
	var err error
	if req.Preview {
		q, err = c.Client.PreviewQuote(ctx, request, wrapped, req.Refresh)
	} else {
		q, err = c.Client.Quote(ctx, request, wrapped)
	}
	if err != nil {
		if reason, _, ok := KnownFailure(err); ok {
			result.Reason = reason
		}
		return result, err
	}
	result.Known = true
	result.EstimatedCost = q.EstimatedCost
	result.ObservedAt = q.ObservedAt
	result.Available = q.Wallet.Available
	result.Currency = "tapies"
	result.Source = "tapnow.credit.estimate"
	result.ParameterPriced = true
	return result, nil
}

func (c *Controller) AccountScope(ctx context.Context, _ plugincontrol.Host) (any, error) {
	if c.Client == nil {
		return nil, errors.New("TapNow Web not configured")
	}
	return c.Client.Identity(ctx)
}

func (c *Controller) PrepareQuotePayload(raw json.RawMessage) error {
	if c.Client == nil {
		return errors.New("TapNow Web not configured")
	}
	var p requestPayload
	if err := json.Unmarshal(raw, &p); err != nil {
		return err
	}
	_, _, err := c.Client.Prepare(p.webRequest())
	return err
}

func (c *Controller) DynamicAccountingModels() []plugincontrol.DynamicAccountingModel {
	if c.Client == nil {
		return nil
	}
	status := c.Client.Status()
	out := make([]plugincontrol.DynamicAccountingModel, 0, len(status.Catalog.Models))
	for _, m := range status.Catalog.Models {
		if m.ID == "" {
			continue
		}
		out = append(out, plugincontrol.DynamicAccountingModel{
			ID: m.ID, Name: m.Name, Hidden: m.Hidden, Available: status.Connected,
			Kind: "credits", Acquisition: "quote_and_invoice",
		})
	}
	return out
}

func (c *Controller) LayoutCatalog(_ []string, models []string) map[string]any {
	if c.Client == nil || len(models) == 0 {
		return nil
	}
	wanted := map[string]bool{}
	for _, id := range models {
		wanted[id] = true
	}
	status := c.Client.Status()
	selected := []Model{}
	for _, model := range status.Catalog.Models {
		if wanted[model.ID] {
			selected = append(selected, model)
		}
	}
	if len(selected) == 0 {
		return nil
	}
	return map[string]any{"webModels": selected}
}

func (c *Controller) SnapshotCatalog() map[string]any {
	if c.Client == nil {
		return nil
	}
	return map[string]any{"webModels": c.Client.Status().Catalog.Models}
}

func (c *Controller) MCPCatalogEntry() map[string]any {
	if c.Client == nil {
		return nil
	}
	return map[string]any{"catalog": c.Client.Status().Catalog}
}

func (c *Controller) ToolModels(pluginID, approvedID string) []plugincontrol.DynamicToolModel {
	if c.Client == nil {
		return nil
	}
	status := c.Client.Status()
	if approvedID == "" && !status.Connected {
		return nil
	}
	var models []plugincontrol.DynamicToolModel
	for _, m := range status.Catalog.Models {
		if m.Hidden || m.Kind != "image" && m.Kind != "video" || approvedID != "" && m.ID != approvedID {
			continue
		}
		raw, _ := json.Marshal(m)
		models = append(models, plugincontrol.DynamicToolModel{Provider: pluginID, ModelID: m.ID, Label: m.Name, Capability: m.Kind + ".generate", NativeSchema: raw})
	}
	return models
}
