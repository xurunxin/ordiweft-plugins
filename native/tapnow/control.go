package tapnow

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/internal/plugincontrol"
)

// Controller owns the generic HTTP control-plane routes for this linked
// provider. The host only dispatches declared routes and supplies services.
type Controller struct {
	Client            *Client
	CharacterDownload func(context.Context, string, int64) ([]byte, error)
}

func NewController(client *Client) *Controller {
	return &Controller{Client: client}
}

// WaitsForUpstream declares that the provider polls a durable remote task
// rather than relying on the host's synchronous execution timeout.
func (c *Controller) WaitsForUpstream() bool { return true }

func (c *Controller) Profile() plugincontrol.ProviderProfile {
	return plugincontrol.ProviderProfile{
		IndependentCredits:        true,
		CreditUnit:                "tapies",
		CreditCurrencies:          []string{"POINT", "TAPNOW_POINT", "tapies"},
		CreditOriginalCurrency:    "TAPNOW_POINT",
		CreditReason:              "TapNow 渠道积分",
		CreditReferenceCurrency:   "USD",
		CreditUnitsPerReference:   "100",
		NoAPIAuditRoute:           true,
		PreserveExternalReference: true,
	}
}

func (c *Controller) Routes() []plugincontrol.Route {
	return []plugincontrol.Route{
		{Name: "status", Method: http.MethodGet, Prefix: "providers", Path: ""},
		{Name: "discover", Method: http.MethodPost, Prefix: "admin", Path: "/discover", Admin: true, RequirePlugin: true, AuditAction: "provider.discover"},
		{Name: "connect", Method: http.MethodPost, Prefix: "admin", Path: "/connect", Admin: true, AuditAction: "provider.login_start"},
		{Name: "callback", Method: http.MethodGet, Prefix: "admin", Path: "/callback", Admin: true, Lock: plugincontrol.LockBusy, AuditAction: "provider.login"},
		{Name: "disconnect", Method: http.MethodPost, Prefix: "admin", Path: "/disconnect", Admin: true, Lock: plugincontrol.LockBusy, AuditAction: "provider.disconnect"},
		{Name: "characters", Method: http.MethodGet, Prefix: "providers", Path: "/characters"},
		{Name: "character_import", Method: http.MethodPost, Prefix: "providers", Path: "/characters/{id}/import", MaxBodyBytes: 4096},
	}
}

func (c *Controller) Serve(ctx context.Context, route plugincontrol.Route, req plugincontrol.Request, host plugincontrol.Host) (plugincontrol.Response, *plugincontrol.Error) {
	switch route.Name {
	case "characters":
		return c.characters(ctx, req, host)
	case "character_import":
		return c.importCharacter(ctx, req, host)
	case "status":
		if !req.Actor.Admin {
			if c.Client == nil {
				return plugincontrol.Response{Status: 200, Body: map[string]any{"available": false, "services": []any{}}}, nil
			}
			status := c.Client.Status()
			return plugincontrol.Response{Status: 200, Body: map[string]any{"available": status.Connected, "services": status.Services}}, nil
		}
		if c.Client == nil {
			return plugincontrol.Response{Status: 200, Body: Status{Reason: "TapNow not configured", Services: []Service{}}}, nil
		}
		return plugincontrol.Response{Status: 200, Body: c.Client.Status()}, nil
	case "discover":
		if c.Client == nil {
			return plugincontrol.Response{}, plugincontrol.Err(503, "provider_missing", "TapNow not configured")
		}
		if err := c.Client.Discover(ctx); err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
		}
		return plugincontrol.Response{Status: 200, Body: c.Client.Status()}, nil
	case "connect":
		if c.Client == nil {
			return plugincontrol.Response{}, plugincontrol.Err(503, "provider_missing", "TapNow not configured")
		}
		origin := strings.TrimRight(req.PublicOrigin, "/")
		u, err := c.Client.Start(ctx, origin+"/api/admin/"+req.PluginID+"/callback", req.Actor.Label)
		if err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
		}
		return plugincontrol.Response{Status: 200, Body: map[string]string{"authorizationUrl": u}}, nil
	case "callback":
		if c.Client == nil {
			return plugincontrol.Response{}, plugincontrol.Err(503, "provider_missing", "TapNow not configured")
		}
		if err := c.Client.Complete(ctx, req.Query.Get("state"), req.Query.Get("code"), req.Actor.Label); err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(400, "oauth_failed", err.Error())
		}
		if err := c.Client.Discover(ctx); err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
		}
		return plugincontrol.Response{Status: http.StatusSeeOther, Redirect: "/"}, nil
	case "disconnect":
		if c.Client != nil {
			if err := c.Client.Disconnect(); err != nil {
				return plugincontrol.Response{}, plugincontrol.Err(500, "internal", "disconnect failed")
			}
		}
		return plugincontrol.Response{Status: 204, NoContent: true}, nil
	}
	return plugincontrol.Response{}, plugincontrol.Err(404, "not_found", "unknown control operation")
}

// DecodeBody is kept for provider-specific payload decoding at the control
// boundary without coupling the host to this package's wire structs.
func DecodeBody(raw []byte, out any) error {
	if len(raw) == 0 {
		return nil
	}
	return json.Unmarshal(raw, out)
}
