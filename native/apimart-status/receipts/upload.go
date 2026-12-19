package apimart140

import (
	"encoding/json"
	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

type UploadError struct{ Code string }

func (e *UploadError) Error() string { return "APIMart reference upload halted" }

func ProcessError(provider, method string, reply aigc.WireReply, checkpointSeen bool) error {
	if provider == "apimart" && method == "execute" && !checkpointSeen &&
		reply.Kind == "result" && len(reply.Result.Media) == 0 && len(reply.Result.Metadata) <= 256 {
		var diagnostic struct {
			Code string `json:"uploadErrorCode"`
		}
		if json.Unmarshal(reply.Result.Metadata, &diagnostic) == nil {
			switch diagnostic.Code {
			case "APIMART_UPLOAD_QUOTA", "APIMART_UPLOAD_THROTTLED", "APIMART_UPLOAD_UNCONFIRMED", "APIMART_UPLOAD_INVALID":
				return &UploadError{Code: diagnostic.Code}
			}
		}
	}
	return nil
}

func (e *UploadError) Diagnostic() (summary, action string) {
	switch e.Code {
	case "APIMART_UPLOAD_QUOTA":
		summary = "APIMart 参考素材上传额度已满或付费上传待确认，未提交生成"
		action = "查看 APIMart 上传额度与重置时间"
	case "APIMART_UPLOAD_THROTTLED":
		summary = "APIMart 参考素材上传暂时受限，未提交生成"
		action = "等待渠道上传限速解除"
	case "APIMART_UPLOAD_UNCONFIRMED":
		summary = "APIMart 参考素材上传结果待核实，未提交生成"
		action = "请管理员核对上传回执"
	default:
		summary = "APIMart 参考素材格式、大小或存储配置有误，未提交生成"
		action = "核对模型素材规格与渠道配置"
	}
	return summary, action
}

func (e *UploadError) UploadCode() string { return e.Code }
