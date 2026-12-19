package codexauth

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

type imageBroker struct{}

var errImageOAuthUnsupported = errors.New("openai_image_oauth_unsupported")

func (imageBroker) BindingFailure(err error) (code, message string, status int) {
	if errors.Is(err, errImageOAuthUnsupported) {
		return errImageOAuthUnsupported.Error(), "「使用 ChatGPT 登录」暂不支持图像生成或编辑。请使用支持图像访问的连接。", http.StatusConflict
	}
	return "openai_image_binding_unavailable", "选定的共享 OpenAI 连接未就绪或已撤销图像授权", http.StatusServiceUnavailable
}

func (imageBroker) Connections(ctx context.Context, c pluginhost.AccountDirectory) ([]pluginhost.AccountConnection, error) {
	if c == nil || c.DirectoryRuntime() != "morpheus-code" {
		return nil, pluginhost.ErrAccountDisabled
	}
	var view struct {
		Connections []pluginhost.AccountConnection `json:"connections"`
	}
	if err := c.LookupAccount(ctx, "/model-directory", &view); err != nil {
		return nil, pluginhost.ErrAccountDisabled
	}
	items := make([]pluginhost.AccountConnection, 0, len(view.Connections))
	for _, item := range view.Connections {
		if item.Auth == "oauth" && item.Provider == "openai" && aigc.IDPattern.MatchString(item.ID) {
			items = append(items, item)
		}
	}
	return items, nil
}

func (imageBroker) Binding(ctx context.Context, c pluginhost.AccountDirectory, id string) (pluginhost.AccountBinding, error) {
	var out pluginhost.AccountBinding
	if c == nil || c.DirectoryRuntime() != "morpheus-code" || !aigc.IDPattern.MatchString(id) {
		return out, pluginhost.ErrAccountDisabled
	}
	endpoint := "/model-openai-images/binding?" + url.Values{"connectionId": {id}}.Encode()
	err := c.LookupAccount(ctx, endpoint, &out)
	var rejected interface {
		error
		HTTPStatus() int
	}
	if errors.As(err, &rejected) && rejected.HTTPStatus() == http.StatusConflict && rejected.Error() == errImageOAuthUnsupported.Error() {
		return pluginhost.AccountBinding{}, errImageOAuthUnsupported
	}
	if err != nil || out.ConnectionID != id || !pluginhost.ValidDigest(out.Stamp) || !pluginhost.ValidDigest(out.AccountReference) ||
		strings.TrimSpace(out.Label) == "" || len(out.Label) > 512 || strings.ContainsAny(out.Label, "\x00\r\n") {
		return pluginhost.AccountBinding{}, pluginhost.ErrAccountDisabled
	}
	return out, nil
}

func (imageBroker) Dispatch(ctx context.Context, c pluginhost.AccountDirectory, id, stamp, operation string, body io.Reader, limit int64) (int, []byte, error) {
	if c == nil || c.DirectoryRuntime() != "morpheus-code" || !aigc.IDPattern.MatchString(id) ||
		!pluginhost.ValidDigest(stamp) || operation != "generate" && operation != "edit" ||
		body == nil || limit < 1 || limit > 256<<20 {
		return 0, nil, pluginhost.ErrAccountDisabled
	}
	endpoint := "/model-openai-images/dispatch?" + url.Values{"connectionId": {id}, "operation": {operation}}.Encode()
	return c.DispatchAccount(ctx, endpoint, stamp, body, limit)
}
