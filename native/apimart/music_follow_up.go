// SPDX-License-Identifier: Apache-2.0
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	"net/url"
	"path"
	"strings"
	"unicode"
)

var sunoFollowUpPaths = map[string]string{
	"crop": "crop", "remove_section": "removeSection", "adjust_speed": "adjustSpeed", "fade_in": "fadeIn", "fade_out": "fadeOut", "remaster": "remaster", "sample": "sample", "add_stem": "addStem", "download": "download", "video": "generateMp4",
	"extend": "extend", "cover": "coverSong", "replace": "replaceMusic", "stem": "stems", "stems": "stemsAll",
}
var flowFollowUpPaths = map[string]string{"extend": "extendFlowMusic", "cover": "coverFlowMusic", "replace": "replaceFlowMusic", "stems": "stemsFlowMusic", "video_clip": "videoClipFlowMusic", "download_audio": "downloadAudioFlowMusic"}

func prepareMusicFollowUp(spec *modelSpec, body map[string]any, source *aigc.SourceTask) error {
	operation, _ := body["operation"].(string)
	delete(body, "operation")
	path := ""
	if spec.Upstream == "suno" {
		path = sunoFollowUpPaths[operation]
		if source != nil {
			body["task_id"], body["audio_index"] = source.Ticket, source.ItemIndex+1
		}
		switch operation {
		case "fade_in", "fade_out":
			body["duration_s"] = body["fade_seconds"]
			delete(body, "fade_seconds")
		case "download":
			body["formats"] = []any{body["audio_format"]}
			delete(body, "audio_format")
		}
		if operation == "sample" || operation == "add_stem" || operation == "cover" || operation == "extend" {
			custom := body["custom"] == "custom"
			body["custom"] = custom
			if !custom && operation != "extend" {
				description, _ := body["gpt_description"].(string)
				if strings.TrimSpace(description) == "" {
					return errors.New("Suno editing requires an inspiration description")
				}
			}
		}
	} else {
		path = flowFollowUpPaths[operation]
		if source != nil {
			body["clip_id"] = source.Ticket
		}
		if seed, ok := body["replacement_seed"]; ok {
			body["seed"] = seed
			delete(body, "replacement_seed")
		}
		instruction, _ := body["instruction"].(string)
		if body["version"] == "lyria-3-pro" {
			delete(body, "version")
		}
		if (operation == "extend" || operation == "replace" || operation == "cover") && strings.TrimSpace(instruction) == "" {
			return errors.New("Flow Music requires an editing instruction")
		}
	}
	if path == "" {
		return errors.New("invalid APIMart music operation")
	}
	if operation == "crop" || operation == "remove_section" || operation == "sample" || operation == "replace" {
		start, startOK := body["start_s"].(float64)
		end, endOK := body["end_s"].(float64)
		if !startOK || !endOK || end <= start {
			return errors.New("music selection end must follow its start")
		}
	}
	spec.Endpoint = "/v1/music/generations/" + path
	return nil
}

type musicTrack struct {
	Title    string `json:"title"`
	Stem     string `json:"stem_type"`
	URL      string `json:"url"`
	FileURL  string `json:"file_url"`
	Mime     string `json:"mime_type"`
	VideoURL string `json:"video_url"`
	AudioURL string `json:"audio_url"`
	WAVURL   string `json:"wav_url"`
	ClipID   string `json:"clip_id"`
}

func (t musicTrack) address(upstream string) string {
	if upstream == "flowmusic" && t.WAVURL != "" {
		return t.WAVURL
	}
	if t.AudioURL != "" {
		return t.AudioURL
	}
	if t.WAVURL != "" {
		return t.WAVURL
	}
	if t.FileURL != "" {
		return t.FileURL
	}
	return t.URL
}

func musicTracks(raw json.RawMessage) ([]musicTrack, error) {
	var result struct {
		Tracks []musicTrack `json:"music"`
	}
	err := json.Unmarshal(raw, &result)
	return result.Tracks, err
}

func decodeFlowMusic(raw json.RawMessage) ([]aigc.Media, error) {
	tracks, err := musicTracks(raw)
	if err != nil {
		return nil, err
	}
	if len(tracks) == 0 {
		return decodeMedia("music.generate", raw)
	}
	var result []aigc.Media
	seen := map[string]bool{}
	for _, track := range tracks {
		address := track.address("flowmusic")
		if address == "" || seen[address] {
			continue
		}
		if !httpsURL(address) {
			return nil, errors.New("APIMart returned an invalid audio URL")
		}
		seen[address] = true
		result = append(result, aigc.Media{Kind: "audio", URL: address})
	}
	return result, nil
}

func taskOrigins(spec modelSpec, task remoteTask, outputs []aigc.Media, start int) []aigc.TaskOrigin {
	if spec.Model.Capability == "video.generate" {
		if !singleVideoOutput(outputs) || start >= 16 {
			return nil
		}
		return []aigc.TaskOrigin{{SourceTask: aigc.SourceTask{Ticket: task.ID, OutputIndex: start}, CreatedAt: task.Created * 1000}}
	}
	if spec.Model.Capability == "image.generate" && len(outputs) == 1 && start < 16 {
		return []aigc.TaskOrigin{{SourceTask: aigc.SourceTask{Ticket: task.ID, OutputIndex: start}, CreatedAt: task.Created * 1000}}
	}
	if strings.HasSuffix(spec.Endpoint, "/stemsAll") || strings.HasSuffix(spec.Endpoint, "/stems") || strings.HasSuffix(spec.Endpoint, "/stemsFlowMusic") {
		return nil
	}
	tracks, err := musicTracks(task.Result)
	if spec.Model.Capability != "music.generate" || err != nil {
		return nil
	}
	var origins []aigc.TaskOrigin
	for index, output := range outputs {
		candidate := aigc.SourceTask{OutputIndex: start + index}
		for i, track := range tracks {
			if output.Kind != "audio" || output.URL == "" || track.address(spec.Upstream) != output.URL {
				continue
			}
			if candidate.Ticket != "" {
				candidate.Ticket = ""
				break
			}
			candidate.Ticket, candidate.ItemIndex = task.ID, i
			if spec.Upstream == "flowmusic" {
				if !uuidPattern.MatchString(track.ClipID) {
					candidate.Ticket = ""
					break
				}
				candidate.Ticket = track.ClipID
			}
		}
		if candidate.Valid() {
			origins = append(origins, aigc.TaskOrigin{SourceTask: candidate, CreatedAt: task.Created * 1000})
		}
	}
	return origins
}

// ZIP responses are expanded by the host only after verifying the archive
// contents. Some providers return a signed .zip URL without a MIME declaration.
func decodeFlowStems(raw json.RawMessage) ([]aigc.Media, error) {
	tracks, err := musicTracks(raw)
	if err != nil || len(tracks) == 0 {
		return nil, errors.New("missing Flow Music stems")
	}
	if len(tracks) == 1 {
		t := tracks[0]
		address := t.FileURL
		if address == "" {
			address = t.URL
		}
		if address == "" {
			address = t.AudioURL
		}
		u, e := url.Parse(address)
		mime := strings.TrimSpace(strings.ToLower(strings.SplitN(t.Mime, ";", 2)[0]))
		if e != nil || !httpsURL(address) {
			return nil, errors.New("invalid Flow Music stem URL")
		}
		ext := strings.ToLower(path.Ext(u.Path))
		archiveType := mime == "application/zip" || mime == "application/x-zip-compressed"
		unknownType := mime == "" || mime == "application/octet-stream"
		if archiveType || (unknownType && (ext == ".zip" || (ext == "" && t.FileURL != ""))) {
			return []aigc.Media{{Kind: "audio-archive", URL: address}}, nil
		}
		if t.AudioURL == "" && t.WAVURL == "" {
			return nil, errors.New("invalid Flow Music stem archive URL")
		}
	}
	return namedStems(tracks, "flowmusic")
}

func namedStems(rows []musicTrack, provider string) ([]aigc.Media, error) {
	if len(rows) == 0 || len(rows) > 32 {
		return nil, errors.New("invalid stem count")
	}
	var out []aigc.Media
	counts := map[string]int{}
	seen := map[string]bool{}
	for i, t := range rows {
		address := t.address(provider)
		if !httpsURL(address) || strings.HasPrefix(t.Mime, "application/zip") {
			return nil, errors.New("invalid stem media")
		}
		if seen[address] {
			continue
		}
		seen[address] = true
		label := strings.TrimSpace(t.Stem)
		if label == "" {
			label = strings.TrimSpace(t.Title)
			if j := strings.LastIndex(label, "("); j >= 0 && strings.HasSuffix(label, ")") {
				label = label[j+1 : len(label)-1]
			}
		}
		label = strings.TrimSpace(strings.Map(func(r rune) rune {
			if unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r) || r == 0x2028 || r == 0x2029 || r == '/' || r == '\\' {
				return -1
			}
			return r
		}, label))
		if label == "" || len(label) > 220 {
			label = fmt.Sprintf("音轨 %02d", i+1)
		}
		counts[label]++
		if counts[label] > 1 {
			label = fmt.Sprintf("%s · %d", label, counts[label])
		}
		out = append(out, aigc.Media{Kind: "audio", URL: address, TrackName: label})
	}
	return out, nil
}

func musicText(raw json.RawMessage) ([]aigc.Media, error) {
	var parts []string
	var rows []json.RawMessage
	if json.Unmarshal(raw, &rows) != nil {
		rows = []json.RawMessage{raw}
	}
	for _, row := range rows {
		var str string
		if json.Unmarshal(row, &str) != nil {
			var song struct{ Text, Lyrics, Title, Tags string }
			if err := json.Unmarshal(row, &song); err != nil {
				return nil, err
			}
			str = song.Lyrics
			if str == "" {
				str = song.Text
			}
			if str != "" && song.Title != "" {
				str = song.Title + "\n" + str
			}
			if str != "" && song.Tags != "" {
				str += "\n" + song.Tags
			}
		}
		if strings.TrimSpace(str) != "" {
			parts = append(parts, strings.TrimSpace(str))
		}
	}
	media := aigc.Media{Kind: "text", Data: []byte(strings.Join(parts, "\n\n"))}
	if err := media.ValidatePromptText(); err != nil {
		return nil, err
	}
	return []aigc.Media{media}, nil
}

func decodeMusicResult(spec modelSpec, raw json.RawMessage) ([]aigc.Media, error) {
	const prefix = "/v1/music/generations/"
	switch spec.Endpoint {
	case prefix + "stemsFlowMusic":
		return decodeFlowStems(raw)
	case prefix + "stems", prefix + "stemsAll":
		tracks, e := musicTracks(raw)
		if e != nil {
			return nil, e
		}
		return namedStems(tracks, "suno")
	case prefix + "generateMp4", prefix + "videoClipFlowMusic":
		var video struct {
			URL string `json:"videoUrl"`
		}
		if json.Unmarshal(raw, &video) == nil && httpsURL(video.URL) {
			return []aigc.Media{{Kind: "video", URL: video.URL}}, nil
		}
		return decodeMedia("video.generate", raw)
	case prefix + "download":
		var files struct {
			Files  []struct{ URL string }
			WavURL string `json:"wavUrl"`
		}
		if err := json.Unmarshal(raw, &files); err != nil {
			return nil, err
		}
		var media []aigc.Media
		for _, file := range files.Files {
			if !httpsURL(file.URL) {
				return nil, errors.New("invalid music download")
			}
			media = append(media, aigc.Media{Kind: "audio", URL: file.URL})
		}
		if len(media) > 0 {
			return media, nil
		}
		if httpsURL(files.WavURL) {
			return []aigc.Media{{Kind: "audio", URL: files.WavURL}}, nil
		}
	}
	switch spec.Model.ID {
	case "flowmusic-lyrics", "suno-lyrics", "suno-tags":
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(raw, &fields); err != nil {
			return musicText(raw)
		}
		for _, key := range []string{"lyrics", "text", "upsampled_tags"} {
			if v, ok := fields[key]; ok {
				if result, err := musicText(v); err == nil {
					return result, nil
				}
			}
		}
		return nil, errors.New("missing music text")
	}
	if spec.Upstream == "flowmusic" {
		return decodeFlowMusic(raw)
	}
	return decodeMedia("music.generate", raw)
}
