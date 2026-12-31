package breezetts

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

// Each stdio call runs in its own process. Writers serialize catalog changes,
// while readers hold shared pins until the asynchronous speech job finishes.
type voicePool struct {
	dir          string
	recoverable  map[string]bool
	backedClones map[string]bool
}

func (p *Plugin) pool(r aigc.Request, key string) (*voicePool, error) {
	root := os.Getenv("ORDIWEFT_PLUGIN_STATE_DIR")
	if root == "" {
		root = filepath.Join(os.TempDir(), "ordiweft-breeze")
	}
	base, err := p.base()
	if err != nil {
		return nil, err
	}
	dir := filepath.Join(root, fmt.Sprintf("%x", sha256.Sum256([]byte(base+"\x00"+key))))
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, fmt.Errorf("Breeze 无法打开音色锁目录")
	}
	return &voicePool{dir: dir, recoverable: backedIDs(r.Options["recoverableDesignIds"]), backedClones: backedIDs(r.Options["recoverableCloneIds"])}, nil
}

func backedIDs(value any) map[string]bool {
	backed := map[string]bool{}
	// Only host-confirmed local designs are candidates. Never trust names or
	// editable tags as proof that another private voice can be discarded.
	ids, _ := json.Marshal(value)
	var list []string
	if json.Unmarshal(ids, &list) == nil {
		for _, id := range list {
			backed[id] = true
		}
	}
	return backed
}

func (v *voicePool) lock(ctx context.Context, id string, exclusive, wait bool) (*os.File, error) {
	name := "slots.lock"
	if id != "" {
		name = fmt.Sprintf("voice-%02x.lock", sha256.Sum256([]byte(id))[0])
	}
	file, err := os.OpenFile(filepath.Join(v.dir, name), os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, fmt.Errorf("Breeze 音色锁不可用")
	}
	for ctx.Err() == nil {
		ok, err := tryVoiceLock(file, exclusive)
		if ok {
			return file, nil
		}
		if err != nil || !wait {
			file.Close()
			if err != nil {
				return nil, fmt.Errorf("Breeze 音色锁不可用")
			}
			return nil, nil
		}
		select {
		case <-ctx.Done():
		case <-time.After(50 * time.Millisecond):
		}
	}
	file.Close()
	return nil, ctx.Err()
}

type personalVoice struct {
	ID          string `json:"voice_id"`
	Origin      string `json:"origin"`
	Type        string `json:"voice_type"`
	Created     int64  `json:"created_at_unix"`
	Favorite    bool   `json:"is_favorited"`
	Publication string `json:"publication_status"`
}

type catalog struct {
	voices []personalVoice
	limit  int
	// Cache only the plugin's automatic clones. A private user-created clone
	// must never become an eviction candidate.
	clones map[string]string
}

func (p *Plugin) catalog(ctx context.Context, key string, v *voicePool) (*catalog, error) {
	var plan struct {
		Limit *int `json:"saved_voice_limit"`
	}
	if err := p.jsonRequest(ctx, "GET", "/v1/entitlements", key, nil, &plan); err != nil {
		return nil, err
	}
	c := &catalog{limit: 5, clones: map[string]string{}}
	if plan.Limit != nil {
		c.limit = min(c.limit, *plan.Limit)
	}
	seen := map[string]bool{}
	for page := 1; ; page++ {
		var result struct {
			Voices []personalVoice `json:"voices"`
			Page   int             `json:"page"`
			Total  *int            `json:"total"`
			More   bool            `json:"has_more"`
		}
		path := fmt.Sprintf("/v1/voices?voice_type=personal&sort=created_at_unix&sort_direction=asc&page_size=100&page=%d", page)
		if err := p.jsonRequest(ctx, "GET", path, key, nil, &result); err != nil {
			return nil, err
		}
		if result.Page != page || result.Total == nil || result.Voices == nil || *result.Total > 10000 || len(result.Voices) > 100 || result.More && len(result.Voices) == 0 {
			return nil, fmt.Errorf("Breeze 个人音色目录不完整")
		}
		for _, voice := range result.Voices {
			if !identifier.MatchString(voice.ID) || seen[voice.ID] || voice.Type != "personal" {
				return nil, fmt.Errorf("Breeze 个人音色目录异常")
			}
			seen[voice.ID] = true
			c.voices = append(c.voices, voice)
		}
		if len(c.voices) > *result.Total || result.More != (len(c.voices) < *result.Total) {
			return nil, fmt.Errorf("Breeze 个人音色目录已变化")
		}
		if !result.More {
			break
		}
	}
	raw, _ := os.ReadFile(filepath.Join(v.dir, "clones.json"))
	var cache map[string]string
	if json.Unmarshal(raw, &cache) == nil {
		for _, voice := range c.voices {
			if digest := cache[voice.ID]; voice.Origin == "cloned" && digestPattern.MatchString(digest) {
				c.clones[voice.ID] = digest
			}
		}
	}
	slices.SortFunc(c.voices, func(a, b personalVoice) int {
		if a.Created < b.Created {
			return -1
		}
		if a.Created > b.Created {
			return 1
		}
		return strings.Compare(a.ID, b.ID)
	})
	return c, nil
}

func (v *voicePool) remember(clones map[string]string) error {
	b, _ := json.Marshal(clones)
	f, err := os.CreateTemp(v.dir, "cache-")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(b)
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), filepath.Join(v.dir, "clones.json"))
}

func (c *catalog) reserve(ctx context.Context, v *voicePool) (string, *os.File, error) {
	var busy string
	if len(c.voices) < c.limit {
		return "", nil, nil
	}
	if c.limit > 0 && len(c.voices) == c.limit {
		for _, voice := range c.voices {
			if voice.Favorite || voice.Publication != "" || voice.Created <= 0 {
				continue
			}
			design := voice.Origin == "designed" && v.recoverable[voice.ID]
			clone := voice.Origin == "cloned" && (v.backedClones[voice.ID] || c.clones[voice.ID] != "")
			if !design && !clone {
				continue
			}
			if busy == "" {
				busy = voice.ID
			}
			pin, err := v.lock(ctx, voice.ID, true, false)
			if err != nil {
				return "", nil, err
			}
			if pin != nil {
				return voice.ID, pin, nil
			}
		}
	}
	if busy != "" {
		// A running speech job can free its pin without the catalog lock.
		pin, err := v.lock(ctx, busy, true, true)
		return busy, pin, err
	}
	return "", nil, fmt.Errorf("Breeze 音色槽已满，没有可安全回收的音色，请释放一个私有音色槽")
}

func (p *Plugin) voiceExists(ctx context.Context, key, id string) (bool, error) {
	resp, err := p.request(ctx, http.MethodGet, "/v1/voices/"+id, key, "", nil)
	if err != nil {
		return false, err
	}
	if resp.StatusCode == http.StatusNotFound {
		resp.Body.Close()
		return false, nil
	}
	data, err := readResponse(resp, 1<<20)
	if err != nil {
		return false, err
	}
	var voice personalVoice
	if json.Unmarshal(data, &voice) != nil || voice.ID != id {
		return false, fmt.Errorf("Breeze 音色查询结果不匹配，未提交合成")
	}
	return true, nil
}

type savedVoice struct {
	ID   string `json:"voice_id"`
	Name string `json:"name"`
}

func (p *Plugin) storePreview(ctx context.Context, r aigc.Request, previewID, description string, params map[string]any, key string, meta map[string]any, fn func(aigc.Result)) (savedVoice, error) {
	v, err := p.pool(r, key)
	if err != nil {
		return savedVoice{}, err
	}
	writer, err := v.lock(ctx, "", true, true)
	if err != nil {
		return savedVoice{}, err
	}
	defer writer.Close()
	c, err := p.catalog(ctx, key, v)
	if err != nil {
		return savedVoice{}, err
	}
	old, pin, err := c.reserve(ctx, v)
	if err != nil {
		return savedVoice{}, err
	}
	if pin != nil {
		defer pin.Close()
	}
	return p.saveLocked(ctx, old, c, previewID, description, params, key, meta, fn)
}

func (p *Plugin) saveLocked(ctx context.Context, old string, c *catalog, previewID, description string, params map[string]any, key string, meta map[string]any, fn func(aigc.Result)) (savedVoice, error) {
	var saved savedVoice
	if old != "" {
		// A shared slot may belong to a different canvas user. Never expose
		// that voice ID in this job’s receipt.
		meta["evictingSlot"] = true
		checkpoint(fn, meta)
		resp, err := p.request(ctx, "DELETE", "/v1/voices/"+old, key, "", nil)
		if err != nil {
			return saved, err
		}
		if _, err = readResponse(resp, 1<<20); err != nil {
			return saved, err
		}
		delete(c.clones, old)
		delete(meta, "evictingSlot")
		meta["evictedSlot"] = true
		checkpoint(fn, meta)
	}
	body, _ := json.Marshal(map[string]any{"voice_name": params["voice_name"], "voice_description": description, "language_code": params["language_code"]})
	meta["state"] = "saving"
	checkpoint(fn, meta)
	if err := p.onlineJSON(ctx, "/v1/voice-previews/"+previewID+"/save", key, "application/json", body, meta, fn, &saved); err != nil {
		return savedVoice{}, err
	}
	if !identifier.MatchString(saved.ID) {
		return savedVoice{}, fmt.Errorf("Breeze 保存音色票据无效，请检查已保留的试听")
	}
	meta["voiceId"] = saved.ID
	meta["state"] = "saved"
	checkpoint(fn, meta)
	return saved, nil
}

func (p *Plugin) speechVoice(ctx context.Context, r aigc.Request, params map[string]any, key string, meta map[string]any, fn func(aigc.Result)) (string, *os.File, error) {
	v, err := p.pool(r, key)
	if err != nil {
		return "", nil, err
	}
	id := onlineVoice(r, params)
	if id != "" {
		meta["sourceVoiceId"] = id
		if !strings.HasPrefix(id, "ow_preview_") {
			pin, err := v.lock(ctx, id, false, true)
			if err != nil {
				return "", nil, err
			}
			exists, err := p.voiceExists(ctx, key, id)
			if err == nil && exists {
				meta["voiceRoute"] = "id"
				return id, pin, nil
			}
			pin.Close()
			if err != nil {
				return "", nil, err
			}
		}
	}
	if len(r.Inputs) != 1 {
		return "", nil, fmt.Errorf("Breeze 音色已失效，未找到授权试听，请连接原音色节点或提供 至少 3 秒参考音频")
	}
	sample := r.Inputs[0].Data
	if err := validateWAV(sample, false); err != nil {
		return "", nil, err
	}
	if len(sample) > 5_000_000 || wavDuration(sample) < 3 {
		return "", nil, fmt.Errorf("Breeze 复刻需要 至少 3 秒、不超过 5 MB 的授权试听")
	}
	// Recheck the account catalog under the writer lock. Concurrent jobs using
	// the same recording share one paid clone, never a previous speech job.
	writer, err := v.lock(ctx, "", true, true)
	if err != nil {
		return "", nil, err
	}
	defer writer.Close()
	c, err := p.catalog(ctx, key, v)
	if err != nil {
		return "", nil, err
	}
	digest := fmt.Sprintf("%x", sha256.Sum256(sample))
	for cached, d := range c.clones {
		if d != digest || cached == id {
			continue
		}
		exists, err := p.voiceExists(ctx, key, cached)
		if err != nil {
			return "", nil, err
		}
		if exists {
			meta["voiceRoute"] = "cached_clone"
			pin, err := v.lock(ctx, cached, false, true)
			return cached, pin, err
		}
	}
	// Don't charge for a clone when all slots are protected.
	old, pin, err := c.reserve(ctx, v)
	if err != nil {
		return "", nil, err
	}
	cloneParams := map[string]any{"voice_name": "Ordiweft " + digest[:10], "language_code": params["language_code"], "remove_background_noise": false}
	const description = "Ordiweft 试听复刻"
	meta["voiceRoute"] = "clone"
	saved, err := func() (savedVoice, error) {
		// Release the candidate before pinning a new ID on the same stripe.
		if pin != nil {
			defer pin.Close()
		}
		preview, err := p.clonePreview(ctx, r, description, cloneParams, key, meta, fn)
		if err != nil {
			return savedVoice{}, err
		}
		return p.saveLocked(ctx, old, c, preview, description, cloneParams, key, meta, fn)
	}()
	if err != nil {
		return "", nil, err
	}
	c.clones[saved.ID] = digest
	if err := v.remember(c.clones); err != nil {
		meta["cloneCacheUnavailable"] = true
	}
	pin, err = v.lock(ctx, saved.ID, false, true)
	return saved.ID, pin, err
}
