// SPDX-License-Identifier: Apache-2.0
package main

import (
	"encoding/json"
	"errors"
	"math"
	"strconv"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

func singleVideoOutput(media []aigc.Media) bool {
	if len(media) == 0 || media[0].Kind != "video" {
		return false
	}
	for _, output := range media[1:] {
		if output.Kind == "video" {
			return false
		}
	}
	return true
}

func decodeTaskMedia(spec modelSpec, body map[string]any, raw json.RawMessage) ([]aigc.Media, error) {
	if spec.Upstream == "MiniMax-H3-Context-IR" {
		var result struct {
			Prompt string `json:"prompt"`
		}
		if err := json.Unmarshal(raw, &result); err != nil {
			return nil, err
		}
		media := aigc.Media{Kind: "text", Data: []byte(result.Prompt)}
		if err := media.ValidatePromptText(); err != nil {
			return nil, err
		}
		return []aigc.Media{media}, nil
	}
	if spec.Upstream == "midjourney" {
		return decodeMidjourney(spec, raw)
	}
	if spec.Upstream == "acemusic" {
		return decodeAceMusic(spec.Model.ID, body, raw)
	}
	if spec.Upstream == "seed-audio-1.5" {
		media, err := decodeMedia("music.generate", raw)
		if err != nil || spec.Model.ID != "seed-audio-1.5-dubbing" {
			return media, err
		}
		var result struct {
			Video remoteMedia `json:"dubbed_video"`
		}
		if json.Unmarshal(raw, &result) != nil {
			return nil, errors.New("invalid dubbed video")
		}
		videos, _ := json.Marshal(map[string]any{"videos": []remoteMedia{result.Video}})
		extra, err := decodeMedia("video.generate", videos)
		return append(media, extra...), err
	}
	if spec.Model.Capability == "music.generate" {
		return decodeMusicResult(spec, raw)
	}
	media, err := decodeMedia(spec.Model.Capability, raw)
	if err != nil {
		return nil, err
	}
	if spec.Upstream == "seedream-5-5" && body["layer_decomposition"] == true {
		annotateSeedreamLayers(media, raw)
	}
	if body["enable_gif"] == true {
		if len(media) == 0 {
			return decodeMedia("image.generate", raw)
		}
		for i := range media {
			media[i].Kind = "image"
		}
	}
	if body["return_last_frame"] != true || spec.Model.Capability != "video.generate" || len(media) == 0 {
		return media, nil
	}
	var result struct {
		LastFrameURL string `json:"last_frame_url"`
		Videos       []struct {
			LastFrameURL string `json:"last_frame_url"`
		} `json:"videos"`
	}
	if err := json.Unmarshal(raw, &result); err != nil {
		return nil, err
	}
	address := strings.TrimSpace(result.LastFrameURL)
	if address == "" && len(result.Videos) == 1 {
		address = strings.TrimSpace(result.Videos[0].LastFrameURL)
	}
	if address != "" {
		if !httpsURL(address) {
			return nil, errors.New("APIMart returned an invalid last-frame URL")
		}
		media = append(media, aigc.Media{Kind: "image", URL: address})
	}
	return media, nil
}

func annotateSeedreamLayers(media []aigc.Media, raw json.RawMessage) {
	var result struct {
		Images []struct {
			URLs   []string          `json:"url"`
			Layers []json.RawMessage `json:"layers"`
		} `json:"images"`
	}
	if json.Unmarshal(raw, &result) != nil {
		return
	}
	layers := make(map[string]json.RawMessage)
	for _, row := range result.Images {
		if len(row.URLs) != len(row.Layers) {
			continue
		}
		for i, address := range row.URLs {
			if _, duplicate := layers[address]; duplicate {
				layers[address] = nil
				continue
			}
			layers[address] = row.Layers[i]
		}
	}
	for i := range media {
		candidate := media[i]
		candidate.ImageLayer = layers[candidate.URL]
		if candidate.ValidateImageLayer() == nil {
			media[i] = candidate
		}
	}
}

func decodeAceMusic(id string, body map[string]any, raw json.RawMessage) ([]aigc.Media, error) {
	var result struct {
		Music []struct {
			MP3  string `json:"audio_url"`
			WAV  string `json:"wav_url"`
			FLAC string `json:"flac_url"`
		} `json:"music"`
		Caption string `json:"caption"`
		Lyrics  string `json:"lyrics"`
	}
	if json.Unmarshal(raw, &result) != nil {
		return nil, errors.New("invalid ACE Music task result")
	}
	if id == "acemusic" {
		if len(result.Music) != 1 {
			return nil, errors.New("expected one ACE Music track")
		}
		track := result.Music[0]
		format, _ := body["format"].(string)
		if formats, ok := body["formats"].([]any); ok && len(formats) > 0 {
			format, _ = formats[0].(string)
		}
		address := track.MP3
		if format == "wav" {
			address = track.WAV
		} else if format == "flac" {
			address = track.FLAC
		}
		if !httpsURL(address) {
			return nil, errors.New("missing ACE Music audio format")
		}
		return []aigc.Media{{Kind: "audio", URL: address}}, nil
	}
	text := strings.TrimSpace(result.Caption + "\n\n" + result.Lyrics)
	if id == "acemusic-score-transcribe" {
		var score map[string]json.RawMessage
		if json.Unmarshal(raw, &score) != nil {
			return nil, errors.New("invalid ACE Music score")
		}
		selected := map[string]json.RawMessage{}
		for _, key := range []string{"bpm", "beats", "downbeats", "chords", "keys", "structures", "abc", "abc_melody", "melody_mid_url", "full_mid_url"} {
			if value := score[key]; len(value) > 0 && string(value) != "null" {
				selected[key] = value
			}
		}
		if len(selected) == 0 {
			return nil, errors.New("missing ACE Music score")
		}
		data, _ := json.Marshal(selected)
		text = string(data)
	}
	m := aigc.Media{Kind: "text", Data: []byte(text)}
	if err := m.ValidatePromptText(); err != nil {
		return nil, err
	}
	return []aigc.Media{m}, nil
}

func decodeQwenTranscript(raw json.RawMessage) (*aigc.Transcription, error) {
	type span struct {
		Begin   int64  `json:"begin_time"`
		End     int64  `json:"end_time"`
		Text    string `json:"text"`
		Speaker *int   `json:"speaker_id"`
		Words   []span `json:"words"`
	}
	var result struct {
		Duration   float64 `json:"duration_seconds"`
		Transcript struct {
			Text      string `json:"text"`
			Sentences []span `json:"sentences"`
		} `json:"transcription"`
	}
	if json.Unmarshal(raw, &result) != nil || strings.TrimSpace(result.Transcript.Text) == "" {
		return nil, errors.New("missing APIMart transcription")
	}
	out := &aigc.Transcription{SchemaVersion: 1, Text: result.Transcript.Text, DurationMS: int64(math.Round(result.Duration * 1000)), Granularity: "segment", Segments: []aigc.TranscriptionUnit{}, Words: []aigc.TranscriptionUnit{}}
	for _, s := range result.Transcript.Sentences {
		speaker := ""
		if s.Speaker != nil {
			speaker = strconv.Itoa(*s.Speaker)
		}
		out.Segments = append(out.Segments, aigc.TranscriptionUnit{StartMS: s.Begin, EndMS: s.End, Text: s.Text, Speaker: speaker})
		for _, w := range s.Words {
			out.Words = append(out.Words, aigc.TranscriptionUnit{StartMS: w.Begin, EndMS: w.End, Text: w.Text, Speaker: speaker})
			out.Granularity = "word"
		}
	}
	if err := out.Validate(300000); err != nil {
		return nil, err
	}
	return out, nil
}

func qwenBilledCharacters(raw json.RawMessage) int64 {
	var result struct {
		Characters int64 `json:"characters"`
	}
	if json.Unmarshal(raw, &result) != nil || result.Characters < 1 || result.Characters > 20000 {
		return 0
	}
	return result.Characters
}
