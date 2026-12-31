package dashscope

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol/assets"
	contract "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

// No catalog, arbitrary asset path or delete operation crosses the process boundary.
type voiceHost interface {
	OwnedVoiceIDs(context.Context) (map[string]bool, error)
	HoldVoice(context.Context, string, bool) (func() error, error)
	VoicePreview(context.Context, string, string, bool) ([]byte, string, string, error)
}

const voiceLimit = 1000

type voiceEntry struct {
	ID      string       `json:"voice_id"`
	Created string       `json:"gmt_create"`
	Status  string       `json:"status"`
	Target  string       `json:"target_model"`
	List    []voiceEntry `json:"voice_list"`
}

func voiceLockKey(name string) string {
	return fmt.Sprintf("%x", sha256.Sum256([]byte("dashscope/voice/"+name)))
}

// Inventory stays in the trusted controller. In particular, never copy other
// users' descriptions, previews or IDs into a job receipt.
func (s *ManagedExecutor) inspect(ctx context.Context, input map[string]any) (voiceEntry, bool, error) {
	var empty voiceEntry
	if s.task.RecoveryID != "" || s.task.Host.Authorize(ctx) != nil {
		return empty, false, contract.ErrUnavailable
	}
	if err := s.native.waitSubmission(ctx, ManagedUploadModel); err != nil {
		return empty, false, err
	}
	data, err := json.Marshal(map[string]any{"model": ManagedUploadModel, "input": input})
	if err != nil {
		return empty, false, err
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.env.Endpoint+customizationPath, bytes.NewReader(data))
	if err != nil {
		return empty, false, err
	}
	req.Header.Set("Authorization", "Bearer "+s.secrets["API_KEY"])
	req.Header.Set("Content-Type", "application/json")
	res, err := s.native.Client.Do(req)
	if err != nil {
		return empty, false, contract.ErrUnavailable
	}
	defer res.Body.Close()
	b, err := io.ReadAll(io.LimitReader(res.Body, (2<<20)+1))
	var out struct {
		Code   string
		Output *voiceEntry
	}
	if err != nil || len(b) > 2<<20 || json.Unmarshal(b, &out) != nil {
		return empty, false, contract.ErrUnavailable
	}
	if input["action"] == "query_voice" && (res.StatusCode == 400 || res.StatusCode == 404) && out.Code != "" {
		// A missing endpoint, permission problem or malformed input is not
		// evidence that a voice disappeared. Verify against the full inventory.
		if out.Code == "VoiceNotFound" || out.Code == "InvalidParameter" || out.Code == "VoiceNotExist" {
			all, err := s.inventory(ctx)
			if err == nil && !slices.ContainsFunc(all, func(v voiceEntry) bool { return v.ID == input["voice_id"] }) {
				return empty, true, nil
			}
		}
	}
	if res.StatusCode != 200 || out.Code != "" || out.Output == nil {
		return empty, false, contract.ErrUnavailable
	}
	return *out.Output, false, nil
}

func (s *ManagedExecutor) inventory(ctx context.Context) ([]voiceEntry, error) {
	const size = 100
	var all []voiceEntry
	seen := map[string]bool{}
	for page := 0; page < voiceLimit/size; page++ {
		out, _, err := s.inspect(ctx, map[string]any{"action": "list_voice", "page_index": page, "page_size": size})
		if err != nil || out.List == nil || len(out.List) > size {
			return nil, contract.ErrUnavailable
		}
		for _, v := range out.List {
			if !voiceID.MatchString(v.ID) || seen[v.ID] {
				return nil, contract.ErrUnavailable
			}
			seen[v.ID] = true
			all = append(all, v)
		}
		if len(out.List) < size {
			break
		}
	}
	return all, nil
}

func suitablePreview(data []byte) bool {
	if _, _, err := audioSample(data); err != nil {
		return false
	}
	_, seconds, err := assets.AudioInfo(data)
	return err == nil && seconds >= 5 && seconds <= 60
}

func customTarget(id string) string {
	for _, target := range []string{"qwen-audio-3.1-tts-flash", "qwen-audio-3.0-tts-plus", Qwen4TTS} {
		if strings.HasPrefix(id, target+"-") {
			return target
		}
	}
	return ""
}

// The caller holds the shared enrollment lock until create_voice returns.
// Only a locally recoverable design or an automatic TTS clone is disposable.
func (s *ManagedExecutor) makeRoom(ctx context.Context) error {
	all, err := s.inventory(ctx)
	if err != nil || len(all) < voiceLimit {
		return err
	}
	h, ok := s.task.Host.(voiceHost)
	if !ok {
		return contract.ErrUnavailable
	}
	owned, err := h.OwnedVoiceIDs(ctx)
	if err != nil {
		return err
	}
	slices.SortStableFunc(all, func(a, b voiceEntry) int { return strings.Compare(a.Created, b.Created) })
	for _, v := range all {
		target := customTarget(v.ID)
		if target == "" || v.Status != "OK" || v.Created == "" {
			continue
		}
		sourceID := v.ID
		if !owned[sourceID] {
			if !strings.HasPrefix(v.ID, target+"-cv") {
				continue
			}
			b, err := os.ReadFile(s.restorePath(target, v.ID))
			if err != nil || !voiceID.Match(b) || !owned[string(b)] {
				continue
			}
			sourceID = string(b)
		}
		sample, kind, source, err := h.VoicePreview(ctx, sourceID, target, true)
		if err != nil {
			return err
		}
		if sourceID != v.ID {
			// Confirm both directions of the private cache entry and the exact bytes.
			key := ManagedCloneKey(s.secrets, s.env.Region, s.task.Owner, target, sample)
			b, err := os.ReadFile(filepath.Join(s.cacheDir(), key+".json"))
			var cached aigc.Voice
			if err != nil || json.Unmarshal(b, &cached) != nil || cached.ID != v.ID || cached.Kind != "clone" || cached.Provider != "dashscope" || !slices.Equal(cached.CompatibleModels, []string{target}) {
				continue
			}
		} else if !(kind == "design" && source == ManagedUploadModel || kind == "clone" && source == target) {
			continue
		}
		if !suitablePreview(sample) {
			continue
		}
		release, err := h.HoldVoice(ctx, voiceLockKey(v.ID), true)
		if err != nil {
			return err
		}
		if release == nil {
			continue
		}
		defer release()
		detail, missing, err := s.inspect(ctx, map[string]any{"action": "query_voice", "voice_id": v.ID})
		if err != nil {
			return err
		}
		if missing {
			return nil
		}
		if detail.ID != v.ID || detail.Target != target || detail.Status != "OK" {
			return contract.ErrUnavailable
		}
		return s.retire(ctx, v.ID)
	}
	return contract.ErrUnavailable
}

func (s *ManagedExecutor) retire(ctx context.Context, id string) error {
	if s.task.RecoveryID != "" {
		return contract.ErrUnavailable
	}
	data, _ := json.Marshal(map[string]any{"model": ManagedUploadModel, "input": map[string]any{"action": "delete_voice", "voice_id": id}})
	uri := s.env.Endpoint + customizationPath
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, uri, bytes.NewReader(data))
	if err != nil {
		return err
	}
	req.GetBody = nil
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+s.secrets["API_KEY"])
	auth := contract.ManagedCall{CallID: "bailian-retire-voice", Slot: "retire-voice", RequestDigest: fmt.Sprintf("%x", sha256.Sum256(append([]byte(uri+"\x00"+s.secrets["API_KEY"]+"\x00"), data...)))}
	if err := s.native.waitSubmission(ctx, ManagedUploadModel); err != nil {
		return err
	}
	status, b, err := s.task.Host.ExchangeHTTP(ctx, auth, s.native.Client, req, data)
	var reply struct {
		Code   string
		Output map[string]any
	}
	if err != nil || status != 200 || json.Unmarshal(b, &reply) != nil || reply.Code != "" || reply.Output == nil || len(reply.Output) != 0 {
		return contract.ErrUnconfirmed
	}
	return nil
}

// Pin before querying. On a cache miss the caller may enroll once, under the
// existing per-owner/sample/model cache lock. Never clone a moderated voice.
func (s *ManagedExecutor) pin(ctx context.Context, id string) (bool, error) {
	h, ok := s.task.Host.(voiceHost)
	if !ok || s.releaseVoice != nil || !voiceID.MatchString(id) {
		return false, contract.ErrUnavailable
	}
	release, err := h.HoldVoice(ctx, voiceLockKey(id), false)
	if err != nil || release == nil {
		return false, contract.ErrUnavailable
	}
	detail, missing, err := s.inspect(ctx, map[string]any{"action": "query_voice", "voice_id": id})
	if missing || err != nil {
		return missing, errors.Join(err, release())
	}
	s.releaseVoice = release
	if detail.ID != "" && detail.ID != id || detail.Target != "" && detail.Target != s.model.ID || detail.Status != "OK" && detail.Status != "DEPLOYING" {
		return false, contract.ErrUnavailable
	}
	if detail.Status == "OK" {
		s.readyID = id
	}
	return false, nil
}

func (s *ManagedExecutor) prepareVoice(ctx context.Context) error {
	if s.model.Capability != "speech.generate" || len(s.original) != 0 || !strings.HasPrefix(s.model.ID, "qwen-audio-") {
		return nil
	}
	v := s.env.Voice
	if v == nil {
		id := strings.TrimSpace(text(s.generation.Parameters["voice"]))
		if customTarget(id) != s.model.ID {
			return nil
		}
		v = &aigc.Voice{Provider: "dashscope", ID: id, Kind: "clone", CompatibleModels: []string{s.model.ID}}
	} else if v.Kind == "official" {
		return nil
	}
	if !slices.Equal(v.CompatibleModels, []string{s.model.ID}) || v.Provider != "dashscope" {
		return contract.ErrUnavailable
	}
	missing, err := s.pin(ctx, v.ID)
	if err != nil {
		return err
	}
	if !missing {
		s.env.Voice = v
		return nil
	}
	data, _, _, err := s.task.Host.(voiceHost).VoicePreview(ctx, v.ID, s.model.ID, false)
	if err != nil || !suitablePreview(data) {
		return contract.ErrUnavailable
	}
	// Keep the backup private. The process sees only the replacement ID in
	// its normal context receipt, including during read-only recovery.
	s.original = []aigc.Input{{Kind: "audio", Role: "speaker", Data: data}}
	defer func() { s.original = nil }()
	if _, err = s.cloneCache(ctx, nil); err != nil {
		return err
	}
	if s.clone == nil {
		if err = s.restoreClone(ctx, data); err != nil {
			return err
		}
	}
	// A restored clone has no separate library node. Keep the original ID
	// alongside the private cache so a future enrollment can recycle it too.
	if err := os.WriteFile(s.restorePath(s.model.ID, s.clone.ID), []byte(v.ID), 0600); err != nil {
		return err
	}
	s.env.Voice = copyBailianVoice(s.clone)
	return nil
}

func (s *ManagedExecutor) cacheDir() string {
	if s.native.VoiceCacheDir != "" {
		return s.native.VoiceCacheDir
	}
	return s.task.CacheDir
}
func (s *ManagedExecutor) restorePath(target, id string) string {
	key := ManagedCloneKey(s.secrets, s.env.Region, s.task.Owner, target, []byte("restore/"+id))
	return filepath.Join(s.cacheDir(), key+".source")
}

func (s *ManagedExecutor) restoreClone(ctx context.Context, data []byte) error {
	prefix := fmt.Sprintf("cv%x", sha256.Sum256(data))[:10]
	var input map[string]any
	inline := s.model.ID == Qwen4TTS
	if inline {
		var err error
		input, err = qwen4CloneInput(data, prefix)
		if err != nil {
			return err
		}
	} else {
		if _, err := s.upload(ctx); err != nil {
			return err
		}
		input = map[string]any{"action": "create_voice", "prefix": prefix, "target_model": s.model.ID, "url": s.uploadURL}
	}
	b, err := json.Marshal(map[string]any{"model": ManagedUploadModel, "input": input, "parameters": map[string]any{}})
	if err != nil || s.body.Len() != 0 {
		return contract.ErrUnavailable
	}
	s.body.Write(b)
	_, err = s.request(ctx, contract.BailianRequest{Method: http.MethodPost, Host: contract.BailianBridgeWorkspace + "." + s.env.Region + ".maas.aliyuncs.com", Path: "/api/v1" + customizationPath, Resolve: !inline})
	if err != nil {
		return err
	}
	var out response
	if s.responseStatus != 200 || json.Unmarshal(s.response, &out) != nil || out.Code != "" || out.Output.TargetModel != "" && out.Output.TargetModel != s.model.ID || out.Output.VoiceID == "" || out.Output.VoiceID != s.createdVoice {
		return contract.ErrUnconfirmed
	}
	_, err = s.cloneCache(ctx, &aigc.Voice{ID: s.createdVoice, Kind: "clone", Provider: "dashscope", Label: "试听复刻音色", CompatibleModels: []string{s.model.ID}})
	return err
}
