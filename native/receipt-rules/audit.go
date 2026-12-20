package receipts

import "strings"

// AuditPolicy applies only to reconstructing historical reference costs.
// Missing evidence is not permission to reinterpret a subscription as an API call.
type AuditPolicy struct {
	ImplicitAPI, ExcludeAPI, ExcludeAgent bool
}

func HistoricalAudit(provider string) AuditPolicy {
	switch provider {
	case "openai-codex":
		return AuditPolicy{ExcludeAPI: true, ExcludeAgent: true}
	case "codex":
		return AuditPolicy{ExcludeAgent: true}
	case "gpt-image", "dashscope", "dashscope-asr", "doubao-speech", "fish-audio", "breeze-tts-api", "apimart":
		return AuditPolicy{ImplicitAPI: true}
	}
	return AuditPolicy{}
}

// FrameEstimateKey is reserved for the trusted meter. It must not be
// accepted from a user-supplied generation parameter.
const FrameEstimateKey = "seedance_output_estimation"
const FrameEstimateValue = "media-v1"

// These unit IDs are persisted in tariff snapshots and must not be normalized.
const LowImageUnit = "seedream_low_image"
const HighImageUnit = "seedream_high_image"

type AdmissionFailure struct {
	Code, Summary, Action, UpstreamCode string
}

// MatchAdmission preserves the precedence of moderation and access responses.
// It never includes free-form text from a response in an administrative report.
func MatchAdmission(message string) (AdmissionFailure, bool) {
	for _, rule := range []struct{ match, code, summary, action string }{
		{"未通过审核", "content_review", "请求未通过审核", "检查提示词与参考素材"},
		{"未通过内容审核", "content_review", "生成内容未通过审核", "调整提示词与参考素材"},
		{"2153", "model_access", "账号无音乐 API 访问资格", "向渠道申请开通"},
		{"2061", "model_access", "当前订阅不支持此能力", "使用已开通的模型或音色"},
		{"违规", "content_review", "请求涉及内容限制", "调整涉及的提示词或参考素材"},
		{"ModelNotOpen", "model_access", "账号未开通此模型", "核对模型开通资格"},
		{"ModelIDAccessDisabled", "model_access", "模型调用权限受限", "核对渠道账号权限"},
		{"InvalidEndpointOrModel.NotFound", "model_access", "模型或接入点不可用", "核对模型 ID 与权限"},
	} {
		if strings.Contains(message, rule.match) {
			f := AdmissionFailure{Code: rule.code, Summary: rule.summary, Action: rule.action}
			if rule.code == "model_access" {
				f.UpstreamCode = rule.match
			}
			return f, true
		}
	}
	return AdmissionFailure{}, false
}
