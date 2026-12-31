package fishaudio

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"time"

	"io"
	"strconv"
	"strings"

	voices "gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol/contentpack"
)

type VoiceSearch struct {
	Query, Language, Tag, Sort, Model string
	Page                              int
	Licensed                          bool
}

func (q VoiceSearch) Valid() bool {
	return len(q.Query) <= 200 && len(q.Language) <= 64 && len(q.Tag) <= 64 &&
		q.Page >= 1 && q.Page <= 100 &&
		(q.Sort == "score" || q.Sort == "task_count" || q.Sort == "created_at") &&
		(q.Model == "" || q.Model == "drama-3" || q.Model == "s2.1-pro" || q.Model == "s2.1-pro-free")
}

type VoiceSearchResult struct {
	Items   []voices.Option `json:"items"`
	Total   int             `json:"total"`
	Page    int             `json:"page"`
	HasMore bool            `json:"hasMore"`
	Source  string          `json:"source"`
}

type libraryVoice struct {
	ID                                          string `json:"_id"`
	Title, Description, Type, State, Visibility string
	Languages, Tags                             []string
	Licensed                                    bool
	TakenDown                                   bool    `json:"dmca_taken_down"`
	TakedownCategory                            *string `json:"takedown_category"`
	Author                                      struct{ Nickname string }
	Samples                                     []struct{ Audio string }
}

func publicVoice(v libraryVoice) (voices.Option, bool) {
	if !voiceID.MatchString(v.ID) || strings.TrimSpace(v.Title) == "" || v.Type != "tts" || v.State != "trained" || v.Visibility != "public" || v.TakenDown || v.TakedownCategory != nil && *v.TakedownCategory != "" {
		return voices.Option{}, false
	}
	preview := ""
	for _, sample := range v.Samples {
		u, e := url.Parse(sample.Audio)
		if e == nil && u.Scheme == "https" && u.User == nil && u.Port() == "" && (u.Hostname() == "fish.audio" || strings.HasSuffix(u.Hostname(), ".fish.audio")) {
			preview = sample.Audio
			break
		}
	}
	return voices.Option{ID: v.ID, Label: v.Title, Provider: "fish-audio", Category: "公开音色", Language: strings.Join(v.Languages, " / "), CompatibleModels: []string{"drama-3", "s2.1-pro", "s2.1-pro-free"}, PreviewURL: preview, SourceURL: "https://fish.audio/app/m/" + url.PathEscape(v.ID), Description: v.Description, Tags: v.Tags, Author: v.Author.Nickname, Licensed: v.Licensed}, true
}

func ValidVoiceID(id string) bool { return voiceID.MatchString(id) }

func (p *Catalog) LookupVoice(ctx context.Context, id string, secrets map[string]string) (voices.Option, bool, error) {
	if !ValidVoiceID(id) {
		return voices.Option{}, false, errors.New("音色 ID 格式无效")
	}
	data, err := p.request(ctx, "/model/"+url.PathEscape(id), secrets["API_KEY"], 1<<20)
	if err != nil {
		return voices.Option{}, false, err
	}
	var v libraryVoice
	if json.Unmarshal(data, &v) != nil || v.ID != id {
		return voices.Option{}, false, errors.New("Fish Audio 音色响应无效")
	}
	item, ok := publicVoice(v)
	return item, ok, nil
}

// SearchVoices uses the documented public API; browser sessions are never needed.
func (p *Catalog) SearchVoices(ctx context.Context, q VoiceSearch, secrets map[string]string) (VoiceSearchResult, error) {
	out := VoiceSearchResult{Items: []voices.Option{}, Page: q.Page, Source: "fish-audio-api"}
	if !q.Valid() {
		return out, errors.New("音色搜索参数无效")
	}
	params := url.Values{"page_size": {"20"}, "page_number": {strconv.Itoa(q.Page)}, "sort_by": {q.Sort}, "self": {"false"}, "licensed": {strconv.FormatBool(q.Licensed)}}
	for k, v := range map[string]string{"title": q.Query, "language": q.Language, "tag": q.Tag} {
		if v != "" {
			params.Set(k, v)
		}
	}
	data, err := p.request(ctx, "/model?"+params.Encode(), secrets["API_KEY"], 4<<20)
	if err != nil {
		return out, err
	}
	var result struct {
		Total   *int            `json:"total"`
		HasMore *bool           `json:"has_more"`
		Items   *[]libraryVoice `json:"items"`
	}
	if json.Unmarshal(data, &result) != nil || result.Total == nil || *result.Total < 0 || result.Items == nil || len(*result.Items) > 20 {
		return out, errors.New("Fish Audio 音色搜索响应无效")
	}
	out.Total = *result.Total
	out.HasMore = q.Page*20 < out.Total
	if result.HasMore != nil {
		out.HasMore = *result.HasMore
	}
	out.HasMore = out.HasMore && q.Page < 100
	seen := map[string]bool{}
	for _, v := range *result.Items {
		item, ok := publicVoice(v)
		if !ok || q.Licensed && !v.Licensed || seen[v.ID] {
			continue
		}
		seen[v.ID] = true
		out.Items = append(out.Items, item)
	}
	return out, nil
}

type Catalog struct {
	Client  *http.Client
	baseURL string
}

func NewCatalog() *Catalog {
	return &Catalog{Client: &http.Client{Timeout: 10 * time.Second}, baseURL: "https://api.fish.audio"}
}

var errMissingVoice = errors.New("Fish Audio 音色不存在")

// Only an explicit missing model may select zero-shot synthesis. A scoped
// key may allow TTS without reading models. Keep the original route then.
func (p *Catalog) MissingVoice(ctx context.Context, id, key string) bool {
	if !ValidVoiceID(id) {
		return false
	}
	_, err := p.request(ctx, "/model/"+url.PathEscape(id), key, 1<<20)
	return errors.Is(err, errMissingVoice)
}

func (p *Catalog) request(ctx context.Context, path, key string, limit int64) ([]byte, error) {
	if strings.TrimSpace(key) == "" || strings.ContainsAny(key, "\r\n") {
		return nil, errors.New("请配置 FISH_AUDIO_API_KEY 环境变量引用")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, p.baseURL+path, nil)
	if err != nil {
		return nil, errors.New("Fish Audio 请求配置无效")
	}
	req.Header.Set("Authorization", "Bearer "+key)
	client := *p.Client
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	res, err := client.Do(req)
	if err != nil {
		return nil, errors.New("Fish Audio 音色目录暂不可用")
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotFound && strings.HasPrefix(path, "/model/") {
		return nil, errMissingVoice
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return nil, errors.New("Fish Audio 音色目录请求失败")
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil || int64(len(data)) > limit {
		return nil, errors.New("Fish Audio 音色目录响应读取失败或超出限制")
	}
	return data, nil
}
