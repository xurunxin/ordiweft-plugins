package transport

import "encoding/json"

// These identities apply only to the verified historical transport. A newly
// installed package cannot claim the original completion or review ledger.
const (
	VideoCompletionProvider = "volcengine"
	JimengProvider          = "jimeng"
	ArkProvider             = "volcengine-ark"
	ReviewProvider          = "volcengine"
	ReviewPurpose           = "ark-api"
	SubmissionPath          = "/v1/tasks"
	CompletedVideoPath      = "/v1/completed-video/"
	ReviewUploadLimit       = 30_000_000
	ReviewUploadError       = "即梦参考图片须小于30MB"
	PortraitReviewHint      = "方舟参考人像需要处理。请从上游图片右键执行方舟素材入库与审核；先核实原任务，不会自动重新生成。"
)

func ReviewLabel(route string) string {
	if route == "cli" {
		return "即梦素材状态"
	}
	return "方舟素材入库与审核"
}

func RequiresPortraitReview(body []byte, jobID string) bool {
	var response struct{ ID, Route, ErrorCode string }
	return json.Unmarshal(body, &response) == nil && response.ID == jobID && response.Route == "api" &&
		(response.ErrorCode == "portrait_input_restricted" || response.ErrorCode == "portrait_review_required")
}

func ArkReview(provider string) bool { return provider == ReviewProvider || provider == ArkProvider }
func SupportsVideoCompletion(provider string) bool {
	return ArkReview(provider) || provider == JimengProvider
}
func ValidCompletionRoute(provider, route string) bool {
	return SupportsVideoCompletion(provider) && CompletionRoute(route) && (DedicatedRoute(provider) == "" || DedicatedRoute(provider) == route)
}
func VideoReferenceURL(provider, kind string) bool {
	return SupportsVideoCompletion(provider) && kind == "video"
}

type ResultLimits struct {
	Outputs int
	Frames  int64
}

func AdditionalLimits(provider string, parameters map[string]any) ResultLimits {
	var limits ResultLimits
	if SupportsVideoCompletion(provider) {
		limits.Frames = 3600
		if ArkReview(provider) && parameters["layer_decomposition"] == true {
			limits.Outputs = 100
		}
	}
	return limits
}

type VideoCompletion struct {
	ID, State, Submission, Model, Route, CommandDigest, ReceiptDigest, MediaURL string
}

func CompletionRoute(route string) bool {
	return route == "api" || route == "cli"
}

// The host checks both digests and verifies the downloaded bytes against the
// original canvas attachment. A parsed response alone cannot confirm delivery.
func DecodeCompletion(raw []byte, jobID, model string) (VideoCompletion, bool) {
	var value VideoCompletion
	if json.Unmarshal(raw, &value) != nil || value.ID != jobID || value.Model != model ||
		value.State != "done" || value.Submission != "accepted" || !CompletionRoute(value.Route) || value.MediaURL == "" {
		return VideoCompletion{}, false
	}
	return value, true
}

var imageReviewMessages = map[string]string{
	"review_capacity_busy":            "素材容量已满，可安全回收的素材不足。请等待原任务结束，或联系管理员核对库占用。",
	"review_rate_limited":             "方舟 Entry 每分钟最多入库3个素材，请稍后再提交。",
	"portrait_authorization_required": "请先在方舟完成真人认证，并由管理员为此渠道配置已授权的真人素材组。",
	"review_account_changed":          "审核渠道的账号或项目已变化，请重新查询并确认上传。",
	"review_not_configured":           "该素材渠道尚未配置，请联系管理员。",
}

func ReviewFailure(code string) string { return imageReviewMessages[code] }

func ReviewMessage(status string) string {
	switch status {
	case "approved":
		return "图片已入库并通过审核；仅适用于当前渠道与账号空间，不保证提示词或最终视频通过。"
	case "expired":
		return "原审核已到期或远端素材已回收。请重新完成素材入库与审核。"
	case "pending", "processing":
		return "正在处理原素材，请稍后查询；不会重复提交。"
	case "rejected":
		return "图片未通过渠道内容审核，请检查或更换素材。"
	case "rejected_invalid":
		return "图片格式或人像一致性不符合要求，请检查素材及肖像授权。"
	case "unsupported":
		return "当前即梦 CLI 未提供独立的人像审核接口；资源就绪不代表审核通过。"
	case "ready":
		return "即梦资源已就绪；此状态不代表已通过人像审核，不适用于方舟或其他团队空间。"
	default:
		return "尚无可确认的审核结果；已提交的素材只查询原记录。"
	}
}
