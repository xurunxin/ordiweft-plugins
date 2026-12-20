package tapnow

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol"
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
		{Name: "connection", Method: http.MethodGet, Prefix: "providers", Path: "/connection"},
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
	case "connection":
		return plugincontrol.Response{Status: 200, Body: c.connectionView(req)}, nil
	case "characters":
		return c.characters(ctx, req, host)
	case "character_import":
		return c.importCharacter(ctx, req, host)
	case "status":
		if !req.Actor.Admin {
			if c.Client == nil {
				return plugincontrol.Response{Status: 200, Body: map[string]any{"available": false, "services": []any{}}}, nil
			}
			status := c.Client.catalogStatus()
			return plugincontrol.Response{Status: 200, Body: map[string]any{"available": status.Connected, "services": status.Services}}, nil
		}
		if c.Client == nil {
			return plugincontrol.Response{Status: 200, Body: Status{Reason: "TapNow not configured", Services: []Service{}}}, nil
		}
		return plugincontrol.Response{Status: 200, Body: c.Client.catalogStatus()}, nil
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

func (c *Controller) connectionView(req plugincontrol.Request) plugincontrol.ConnectionView {
	view := plugincontrol.ConnectionView{Title: "TapNow \u8fde\u63a5", Messages: []plugincontrol.ConnectionMessage{}, Actions: []plugincontrol.ConnectionAction{}}
	if c.Client == nil {
		view.Messages = append(view.Messages, plugincontrol.ConnectionMessage{Text: "TapNow \u5c1a\u672a\u914d\u7f6e\u3002", Tone: "warning"})
	} else {
		status := c.Client.Status()
		if status.Fixture {
			view.Messages = append(view.Messages, plugincontrol.ConnectionMessage{Text: "\u5f53\u524d\u5728 fixture \u6a21\u5f0f\uff0c\u4ec5\u5408\u6210\u5a92\u4f53\uff0c\u4e0d\u8fde\u63a5\u771f\u5b9e\u4f9b\u5e94\u5546\u3002", Tone: "warning"})
		}
		if status.Connected {
			view.Messages = append(view.Messages, plugincontrol.ConnectionMessage{Text: "\u5df2\u8fde\u63a5\u5230\u670d\u52a1\u5668\u7ba1\u7406\u7684\u8d26\u53f7\uff0c\u751f\u6210\u53ef\u4f7f\u7528\u6b64\u8d26\u53f7\u79ef\u5206\u3002", Tone: "success"})
		} else {
			reason := status.Reason
			if reason == "" {
				reason = "\u53ef\u70b9\u51fb\u767b\u5f55\u6309\u94ae\u5b8c\u6210 OAuth \u6388\u6743\u3002"
			}
			view.Messages = append(view.Messages, plugincontrol.ConnectionMessage{Text: reason, Tone: "warning"})
		}
		view.Messages = append(view.Messages, plugincontrol.ConnectionMessage{Text: fmt.Sprintf("\u53ef\u6267\u884c\u670d\u52a1 %d \u4e2a\u3002\u670d\u52a1\u6765\u81ea MCP tools/list\u3002", len(status.Services))})
		if status.VideoInputReason != "" {
			view.Messages = append(view.Messages, plugincontrol.ConnectionMessage{Text: status.VideoInputReason, Tone: "muted"})
		}
	}
	if req.Actor.Admin {
		view.Actions = []plugincontrol.ConnectionAction{
			{ID: "connect", Label: "\u767b\u5f55 / \u91cd\u65b0\u6388\u6743", Method: http.MethodPost, Prefix: "admin", Path: "/connect", Variant: "primary", Icon: "link", RedirectField: "authorizationUrl"},
			{ID: "discover", Label: "\u5237\u65b0\u670d\u52a1", Method: http.MethodPost, Prefix: "admin", Path: "/discover", Variant: "ghost", Icon: "refresh"},
			{ID: "disconnect", Label: "\u65ad\u5f00", Method: http.MethodPost, Prefix: "admin", Path: "/disconnect", Variant: "danger", Icon: "unplug"},
		}
	} else {
		view.Messages = append(view.Messages, plugincontrol.ConnectionMessage{Text: "\u8bf7\u7ba1\u7406\u5458\u914d\u7f6e\u4f9b\u5e94\u5546\u8d26\u53f7\u3002", Tone: "muted"})
	}
	return view
}
