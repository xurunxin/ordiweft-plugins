package tapnowweb

import (
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/internal/plugincontrol"
)

func syncScriptForOrigin(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || u.Host == "" {
		return ""
	}
	validHTTP := u.Scheme == "http" && (u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1" || u.Hostname() == "::1")
	if u.Scheme != "https" && !validHTTP {
		return ""
	}
	origin := u.Scheme + "://" + u.Host
	if origin != raw {
		return ""
	}
	quoted, _ := jsonString(origin)
	return `(()=>{if(!['https://app.tapnow.ai','https://app.tapnow.media'].includes(location.origin)){alert('请在已登录的 TapNow 网页运行');return}const login={accessToken:localStorage.getItem('access_token')||'',refreshToken:localStorage.getItem('refresh_token')||''};if(!login.accessToken){alert('当前网页尚未登录 TapNow');return}const origin=` + quoted + `,nonce=crypto.randomUUID().replaceAll('-','');let popup;const receive=e=>{if(e.origin!==origin||e.source!==popup||e.data?.type!=='tapnow-auth-ready'||e.data?.nonce!==nonce)return;popup.postMessage({type:'tapnow-auth-sync',nonce,login},origin);cleanup()};const cleanup=()=>{removeEventListener('message',receive);login.accessToken='';login.refreshToken=''};addEventListener('message',receive);popup=open(origin+'/?providerSync='+encodeURIComponent('tapnow-web')+'&syncNonce='+nonce,'_blank');if(!popup){cleanup();alert('请允许打开画布登录同步窗口')}setTimeout(cleanup,60000)})()`
}

func jsonString(value string) (string, error) {
	b := []byte(strconv.Quote(value))
	return string(b), nil
}

func renderAccountView(status AuthStatus, origin string) plugincontrol.ConnectionView {
	view := plugincontrol.ConnectionView{
		Title:       "TapNow Web 登录",
		Description: "保存账号密码后，服务会自动刷新登录；刷新令牌失效时尝试重新登录。也可以同步已经登录的 TapNow 网页。",
		Messages:    []plugincontrol.ConnectionMessage{},
		Facts: []plugincontrol.ConnectionFact{
			{Label: "刷新方式", Value: map[bool]string{true: "支持自动刷新", false: "需要手动重新登录"}[status.Refreshable]},
			{Label: "到期", Format: "datetime", Value: formatMillis(status.ExpiresAt), EmptyValue: "未提供到期时间"},
			{Label: "存储", Value: status.Storage},
		},
		Actions: []plugincontrol.ConnectionAction{},
		Forms:   []plugincontrol.ConnectionForm{},
		Scripts: []plugincontrol.ConnectionScript{},
	}
	if status.Connected {
		view.Badge, view.BadgeTone = "连接已验证", "ok"
	} else if status.Configured {
		view.Badge, view.BadgeTone = "登录已保存，待验证", "accent"
	} else {
		view.Badge = "尚未连接"
	}
	if status.LastRefreshAt > 0 {
		view.Facts = append(view.Facts, plugincontrol.ConnectionFact{Label: "最近刷新", Format: "datetime", Value: formatMillis(status.LastRefreshAt)})
	}
	if status.RetryAt > 0 {
		view.Facts = append(view.Facts, plugincontrol.ConnectionFact{Label: "下次维护", Format: "datetime", Value: formatMillis(status.RetryAt)})
	}
	if strings.TrimSpace(status.Reason) != "" {
		view.Messages = append(view.Messages, plugincontrol.ConnectionMessage{Text: status.Reason, Tone: "muted"})
	}
	if status.CredentialsSaved {
		view.Messages = append(view.Messages, plugincontrol.ConnectionMessage{Text: "账号密码已保存，服务会在需要时自动登录；可随时删除该凭据。", Tone: "muted"})
	}
	view.Actions = append(view.Actions,
		plugincontrol.ConnectionAction{ID: "refresh", Label: "刷新登录", Method: http.MethodPost, Prefix: "admin", Path: "/auth/refresh", Variant: "ghost", Icon: "refresh", Disabled: !status.Refreshable},
	)
	if status.CredentialsSaved {
		view.Actions = append(view.Actions, plugincontrol.ConnectionAction{ID: "forget", Label: "删除已存密码", Method: http.MethodDelete, Prefix: "admin", Path: "/auth/credentials", Variant: "danger", Icon: "trash"})
	}
	view.Actions = append(view.Actions, plugincontrol.ConnectionAction{ID: "disconnect", Label: "移除服务器登录", Method: http.MethodDelete, Prefix: "admin", Path: "/auth", Variant: "danger", Icon: "logout", Disabled: !status.Configured})
	view.Forms = append(view.Forms,
		plugincontrol.ConnectionForm{
			ID: "login", ToggleLabel: "账号密码登录", Icon: "login", SubmitLabel: "登录并保存账号密码", Method: http.MethodPost, Prefix: "admin", Path: "/auth/login",
			Description: "验证成功后会保存到本机凭据，服务会自动调用而不再使用；验证失败保留原有登录。如需要验证码，请仅在官网完成验证后同步。",
			Fields: []plugincontrol.ConnectionField{
				{Key: "_accountType", Label: "账号类型", Type: "select", Control: true, Value: "email", Options: []plugincontrol.ConnectionOption{{Value: "email", Label: "邮箱"}, {Value: "phone", Label: "手机号"}}},
				{Key: "phoneRegion", Label: "国际区号", Type: "text", Required: true, InputMode: "tel", MaxLength: 8, Value: "86", VisibleWhen: map[string]string{"_accountType": "phone"}},
				{Key: "email", Label: "邮箱", Type: "email", Required: true, MaxLength: 254, Autocomplete: "off", VisibleWhen: map[string]string{"_accountType": "email"}},
				{Key: "phoneNumber", Label: "手机号", Type: "tel", Required: true, MaxLength: 254, Autocomplete: "off", VisibleWhen: map[string]string{"_accountType": "phone"}},
				{Key: "password", Label: "密码", Type: "password", Required: true, MaxLength: 1024, Autocomplete: "off"},
			},
		},
		plugincontrol.ConnectionForm{
			ID: "import", ToggleLabel: "手动导入令牌", Icon: "upload", SubmitLabel: "验证并保存", Method: http.MethodPut, Prefix: "admin", Path: "/auth",
			Description: "从 TapNow 页面打开开发者工具的 Application → Local Storage 中获取以下字段。保存后移除原有明文账号密码。",
			Fields: []plugincontrol.ConnectionField{
				{Key: "accessToken", Label: "Access token", Type: "password", Required: true, MaxLength: 32768, Autocomplete: "new-password"},
				{Key: "refreshToken", Label: "Refresh token（可选）", Type: "password", MaxLength: 32768, Autocomplete: "new-password"},
				{Key: "orgId", Label: "组织 ID（可选，默认当前身份）", Type: "text", MaxLength: 128},
			},
		},
	)
	script := syncScriptForOrigin(origin)
	view.Scripts = append(view.Scripts, plugincontrol.ConnectionScript{
		ID: "sync", Icon: "sync", ToggleLabel: "同步已登录网页",
		Paragraphs: []string{
			"1. 打开 TapNow 网页（https://app.tapnow.media），确认使用需要同步的账号，已登录时请先退出登录。",
			"2. 复制下方脚本并在该网页的开发者工具 Console 中运行；弹窗打开的本画布同意后会再次确认同步。网页必须使用同一浏览器、本机画布和登录管理员。",
			"同步脚本只读取当前网页令牌，通过窗口消息发回本服务，不读取 Cookie；同步后删除本地账号密码，服务自动刷新登录，也可使用账号密码登录。",
		},
		Text:      script,
		CopyLabel: "复制同步脚本", CopiedLabel: "已复制同步脚本",
		UnavailableText: "请通过 HTTPS 或本机地址打开画布后同步。",
	})
	return view
}

func loginSyncView() plugincontrol.LoginSyncView {
	return plugincontrol.LoginSyncView{
		Title:              "同步 TapNow 网页登录",
		Description:        "仅同步当前登录令牌，不读取密码或 Cookie。同步新账号会移除原来保存的账号密码。",
		WaitingText:        "正在等待 TapNow 网页同步…",
		AuthenticatingText: "正在验证并保存网页登录…",
		SuccessText:        "TapNow 网页登录已同步。返回管理页即可查看最新状态。",
		NotAdminText:       "请先使用此浏览器登录画布管理员，再从 TapNow 网页重新同步。",
		MissingOpenerText:  "请从 TapNow 网页运行管理页提供的同步脚本。",
		TimeoutText:        "同步已超时，请从 TapNow 网页重新运行同步脚本。",
		CloseLabel:         "完成并关闭",
		ReadyMessage:       "tapnow-auth-ready",
		SyncMessage:        "tapnow-auth-sync",
		PayloadField:       "login",
		AllowedOrigins:     []string{"https://app.tapnow.ai", "https://app.tapnow.media"},
		SaveAction:         plugincontrol.ConnectionAction{ID: "save-sync", Label: "保存网页登录", Method: http.MethodPut, Prefix: "admin", Path: "/auth"},
	}
}

func formatMillis(value int64) string {
	if value <= 0 {
		return ""
	}
	return strconv.FormatInt(value, 10)
}

var _ = fmt.Sprintf
