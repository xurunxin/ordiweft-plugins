package dashscope

import (
	"encoding/base64"
	"encoding/binary"
	"strconv"
	"strings"
	"unicode"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

const Qwen4ASR = "qwen-audio-4-asr"
const asrMaxMS = 300000
const asrMaxBytes = 44 + 32*asrMaxMS
const TranscriptOutput = "bailian-transcript"

func qwen4ASRModel() aigc.Model {
	languages := strings.Fields("zh en ja ko vi th id ms tl hi ar fr de es pt ru it nl sv da fi no el pl cs hu ro bg hr sk tr fa mr ml ne ky az ka hy sl sq et lv lt ca eu gl or dv as kmr tig fy ba be tt ia mhr tok")
	return aigc.Model{
		ID: Qwen4ASR, Label: "Qwen-Audio-4-ASR", Capability: "speech.transcribe", Hidden: true,
		InputKinds: []string{"audio"}, MaxInputs: 1,
		InputRoles:    map[string]aigc.InputRole{"source_audio": {Kind: "audio", Required: true, Label: "固定源音频"}},
		Transcription: &aigc.TranscriptionSpec{MaxDurationMS: asrMaxMS, MaxBytes: asrMaxBytes, WordTimestamps: true, SpeakerDiarization: true, Languages: languages},
		Fields: map[string]aigc.Field{
			"language":           enum("识别语言", "", append([]string{""}, languages...)...),
			"source_duration_ms": {Type: "integer", Required: true, Label: "源音频时长（毫秒）", Minimum: ptr(1), Maximum: ptr(asrMaxMS)},
		},
	}
}

// ASR inputs are host-normalized, mono 16 kHz PCM. Bind duration to the
// original bytes even when the request comes from an isolated process.
func asrRequest(params map[string]any, inputs []aigc.Input) (map[string]any, error) {
	if len(inputs) != 1 || inputs[0].Kind != "audio" || inputs[0].Role != "source_audio" {
		return nil, aigc.ErrTranscription
	}
	w := inputs[0].Data
	u32, u16 := binary.LittleEndian.Uint32, binary.LittleEndian.Uint16
	if len(w) < 46 || len(w) > asrMaxBytes || len(w)%2 != 0 || string(w[:4]) != "RIFF" || int(u32(w[4:])) != len(w)-8 ||
		string(w[8:16]) != "WAVEfmt " || u32(w[16:]) != 16 || u16(w[20:]) != 1 || u16(w[22:]) != 1 || u32(w[24:]) != 16000 ||
		u32(w[28:]) != 32000 || u16(w[32:]) != 2 || u16(w[34:]) != 16 || string(w[36:40]) != "data" || int(u32(w[40:])) != len(w)-44 ||
		params["source_duration_ms"] != float64((len(w)-44+31)/32) {
		return nil, aigc.ErrTranscription
	}
	options := map[string]any{"format": "wav", "sample_rate": "16000", "diarization_enabled": true}
	if lang := text(params["language"]); lang != "" {
		options["language_hints"] = []string{lang}
	}
	audio := map[string]string{"data": "data:audio/wav;base64," + base64.StdEncoding.EncodeToString(w)}
	content := []map[string]any{{"type": "input_audio", "input_audio": audio}}
	messages := []map[string]any{{"role": "user", "content": content}}
	return map[string]any{"model": Qwen4ASR, "input": map[string]any{"messages": messages}, "parameters": options}, nil
}

type asrUnit struct {
	Begin       *int64 `json:"begin_time"`
	End         *int64 `json:"end_time"`
	Speaker     *int   `json:"speaker_id"`
	Text        string `json:"text"`
	Punctuation string `json:"punctuation"`
}
type asrSentence struct {
	asrUnit
	Words []asrUnit `json:"words"`
}
type asrResponse struct {
	Text      *string       `json:"text"`
	Sentence  *asrSentence  `json:"sentence"`
	Sentences []asrSentence `json:"sentences"`
}

func (u asrUnit) unit(speaker string) (aigc.TranscriptionUnit, error) {
	if u.Begin == nil || u.End == nil {
		return aigc.TranscriptionUnit{}, aigc.ErrTranscription
	}
	if u.Speaker != nil {
		speaker = strconv.Itoa(*u.Speaker)
	}
	return aigc.TranscriptionUnit{StartMS: *u.Begin, EndMS: *u.End, Speaker: speaker, Text: u.Text + u.Punctuation}, nil
}

func asrResult(out response, params map[string]any) (aigc.Result, error) {
	ms, ok := params["source_duration_ms"].(float64)
	if !ok || ms < 1 || ms > asrMaxMS || out.Code != "" || out.Text == nil && len(out.Sentences) == 0 && out.Sentence == nil {
		return aigc.Result{}, aigc.ErrTranscription
	}
	t := aigc.Transcription{SchemaVersion: 1, DurationMS: int64(ms), Granularity: "segment", Segments: []aigc.TranscriptionUnit{}, Words: []aigc.TranscriptionUnit{}}
	if safeID.MatchString(out.RequestID) {
		t.RequestID = out.RequestID
	}
	sentences := out.Sentences
	if len(sentences) == 0 && out.Sentence != nil {
		sentences = []asrSentence{*out.Sentence}
	}
	// With diarization the service returns the speaker spans in sentences,
	// but may put all word timestamps on the separate sentence object.
	var body strings.Builder
	for _, sentence := range sentences {
		if sentence.Text == "" && len(sentence.Words) == 0 {
			continue
		}
		seg, err := sentence.unit("")
		if err != nil {
			return aigc.Result{}, err
		}
		t.Segments = append(t.Segments, seg)
		body.WriteString(seg.Text)
		for _, word := range sentence.Words {
			u, err := word.unit(seg.Speaker)
			if err != nil {
				return aigc.Result{}, err
			}
			t.Words = append(t.Words, u)
		}
	}
	t.Text = body.String()
	if out.Text != nil && *out.Text != t.Text {
		// Preserve spaces between speaker turns, without changing the words
		// or manufacturing timing for text missing from a segment.
		remaining := strings.TrimSpace(*out.Text)
		t.Text = remaining
		for i, segment := range t.Segments {
			part := strings.TrimSpace(segment.Text)
			tail, ok := strings.CutPrefix(remaining, part)
			if !ok {
				return aigc.Result{}, aigc.ErrTranscription
			}
			next := strings.TrimLeftFunc(tail, unicode.IsSpace)
			t.Segments[i].Text = remaining[:len(remaining)-len(next)]
			remaining = next
		}
		if remaining != "" {
			return aigc.Result{}, aigc.ErrTranscription
		}
	}
	if len(t.Words) == 0 && out.Sentence != nil {
		for _, word := range out.Sentence.Words {
			u, err := word.unit("")
			if err != nil {
				return aigc.Result{}, err
			}
			t.Words = append(t.Words, u)
		}
	}
	if len(t.Words) > 0 {
		t.Granularity = "word"
	}
	if err := t.Validate(t.DurationMS); err != nil {
		return aigc.Result{}, err
	}
	return aigc.Result{Transcription: &t, Metadata: metadata(out, Qwen4ASR, multimodalPath, "")}, nil
}
