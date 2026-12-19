package fishaudio

import (
	"context"
	"net/url"
	"strconv"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/pkg/fishspeech"
	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol"
	voices "gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol/contentpack"
)

const (
	Provider     = fishspeech.Provider
	CatalogKey   = "API_KEY"
	InvalidInput = "fish_audio_input_invalid"
)

type VoiceSource interface {
	LookupVoice(context.Context, string, map[string]string) (voices.Option, bool, error)
	SearchVoices(context.Context, VoiceSearch, map[string]string) (VoiceSearchResult, error)
}

type CatalogRequest struct {
	id    string
	query VoiceSearch
}

func (r CatalogRequest) Model() string { return r.query.Model }

// ParseCatalogRequest runs before account resolution, including on malformed
// filters. A lookup cannot name a model or override the fixed API origin.
func ParseCatalogRequest(id string, values url.Values) (CatalogRequest, *plugincontrol.Error) {
	if id != "" {
		if !ValidVoiceID(id) {
			return CatalogRequest{}, plugincontrol.Err(400, "bad_request", "音色 ID 格式无效")
		}
		return CatalogRequest{id: id}, nil
	}
	q := VoiceSearch{Query: values.Get("q"), Language: values.Get("language"), Tag: values.Get("tag"), Sort: values.Get("sort"), Model: values.Get("model"), Page: 1}
	if q.Sort == "" {
		q.Sort = "score"
	}
	var err error
	if v := values.Get("page"); v != "" {
		q.Page, err = strconv.Atoi(v)
	}
	licensed := values.Get("licensed")
	if err != nil || licensed != "" && licensed != "true" && licensed != "false" || !q.Valid() {
		return CatalogRequest{}, plugincontrol.Err(400, "bad_request", "音色搜索参数无效")
	}
	q.Licensed = licensed == "true"
	return CatalogRequest{query: q}, nil
}

func (r CatalogRequest) Read(ctx context.Context, source VoiceSource, secrets map[string]string) (any, *plugincontrol.Error) {
	if secrets[CatalogKey] == "" {
		return nil, plugincontrol.Err(503, "not_configured", "请先配置 Fish Audio API Key 的环境变量引用")
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if r.id != "" {
		if source == nil {
			return nil, plugincontrol.Err(400, "unsupported", "此插件不提供音色查询")
		}
		item, found, err := source.LookupVoice(ctx, r.id, secrets)
		if err != nil {
			return nil, plugincontrol.Err(502, "provider_error", "Fish Audio 音色暂不可用，请稍后重试")
		}
		if !found {
			return nil, plugincontrol.Err(404, "not_found", "音色不存在或不可用")
		}
		return map[string]any{"item": item}, nil
	}
	if source == nil {
		return nil, plugincontrol.Err(400, "unsupported", "此插件不提供音色搜索")
	}
	result, err := source.SearchVoices(ctx, r.query, secrets)
	if err != nil {
		return nil, plugincontrol.Err(502, "provider_error", "Fish Audio 音色搜索暂不可用，请稍后重试")
	}
	return result, nil
}
