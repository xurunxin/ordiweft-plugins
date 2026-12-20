package dashscope

import (
	"context"
	"encoding/json"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	contract "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

func (s *ManagedExecutor) happyWanUploadBody(ctx context.Context) ([]byte, error) {
	request, err := HappyWanRequest(s.model, s.generation, s.original, func(index int, asset aigc.Input) (string, error) {
		return s.native.UploadHappyWanReference(ctx, s.secrets, s.model.ID, s.inputs[index].Asset.Mime, asset.Data)
	})
	if err != nil {
		return nil, err
	}
	return json.Marshal(request)
}

func (s *ManagedExecutor) happyWanStageKind(item aigc.Media) (string, error) {
	if len(s.media) == 0 && item.Kind == "" && item.URL != "" && item.URL == s.happyWanVideo {
		return "video", nil
	}
	if len(s.media) == 1 && s.outputCount == 2 && item.Kind == "image" && item.URL != "" &&
		item.URL == s.happyWanFrame && item.URL != s.happyWanVideo {
		return "image", nil
	}
	return "", contract.ErrUnavailable
}

func (s *ManagedExecutor) happyWanOutputIDs() []string {
	if s.outputCount == 2 {
		return []string{"bailian-result-0", "bailian-result-1"}
	}
	return []string{"bailian-result-0"}
}
