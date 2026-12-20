package documents

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	policy "github.com/xurunxin/ordiweft-plugins/native/receipt-rules/agentpolicy"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	runtimeagent "gitea.nkit.top/xurx/Ordiweft/pkg/modelruntime"
)

const Provider = policy.LegacyDocumentProvider

// Document recognition is a single provider request, without an Agent runtime,
// tools, conversation history or a local ledger. Go owns its approval and usage.
type Worker struct {
	profile     runtimeagent.DocumentOptions
	credential  string
	text        string
	measurement *runtimeagent.Measurement
}

func New(o runtimeagent.DocumentOptions) (*Worker, error) {
	u, err := url.Parse(o.BaseURL)
	if err != nil || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Scheme != "https" && !(o.Keyless && u.Scheme == "http" && u.Hostname() == "127.0.0.1") || o.Provider != Provider || o.MaxBytes <= 0 || !o.Keyless && o.Credential == "" {
		return nil, errors.New("invalid_document_provider")
	}
	return &Worker{profile: o, credential: o.Credential}, nil
}

func (d *Worker) Close() error { return nil }

func (d *Worker) Call(ctx context.Context, method string, params any, result any) error {
	var out any = map[string]any{}
	switch method {
	case "hello":
		out = map[string]bool{"scriptPlanning": true, "scriptNativeDocuments": true}
	case "create":
		out = map[string]int{"conversationId": 1}
	case "seed", "stop":
	case "submit":
		if d.measurement != nil {
			return errors.New("document_already_submitted")
		}
		body, err := json.Marshal(params)
		if err != nil {
			return err
		}
		var p struct {
			Document struct {
				MIME string `json:"mimeType"`
				Data string `json:"data"`
			} `json:"document"`
		}
		if json.Unmarshal(body, &p) != nil {
			return errors.New("invalid_native_document")
		}
		file, err := base64.StdEncoding.Strict().DecodeString(p.Document.Data)
		mime := p.Document.MIME
		if err != nil || len(file) == 0 || len(file) > d.profile.MaxBytes || base64.StdEncoding.EncodeToString(file) != p.Document.Data || mime != "application/pdf" && mime != "image/png" && mime != "image/jpeg" && mime != "image/webp" || mime == "application/pdf" && !bytes.HasPrefix(file, []byte("%PDF-")) {
			return errors.New("invalid_native_document")
		}
		content := map[string]any{"type": "input_image", "image_url": "data:" + mime + ";base64," + p.Document.Data}
		if mime == "application/pdf" {
			content = map[string]any{"type": "input_file", "filename": "document.pdf", "file_data": "data:" + mime + ";base64," + p.Document.Data}
		}
		limit := min(d.profile.MaxOutputTokens, 16384)
		if limit < 16 {
			return errors.New("invalid_document_output_limit")
		}
		payload, _ := json.Marshal(map[string]any{"model": d.profile.ModelID, "store": false, "stream": false, "max_output_tokens": limit, "ocr_options": map[string]string{"task": "document_parsing"}, "input": []any{map[string]any{"role": "user", "content": []any{content}}}})
		timeout := time.Duration(d.profile.TimeoutMS) * time.Millisecond
		if timeout <= 0 || timeout > 5*time.Minute {
			timeout = 5 * time.Minute
		}
		requestCtx, cancel := context.WithTimeout(ctx, timeout)
		defer cancel()
		req, err := http.NewRequestWithContext(requestCtx, "POST", strings.TrimRight(d.profile.BaseURL, "/")+"/responses", bytes.NewReader(payload))
		if err != nil {
			return errors.New("invalid_document_provider")
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+d.credential)
		d.measurement = &runtimeagent.Measurement{ID: "document", Operation: "document.recognize", State: "unknown", StartedAt: time.Now().UnixMilli()}
		client := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		response, err := client.Do(req)
		if err != nil {
			return errors.New("native_document_unconfirmed")
		}
		defer response.Body.Close()
		raw, err := io.ReadAll(io.LimitReader(response.Body, int64(d.profile.MaxBytes)+1))
		if err != nil || len(raw) > d.profile.MaxBytes || response.StatusCode != http.StatusOK {
			return errors.New("native_document_unconfirmed")
		}
		var value struct {
			Status string `json:"status"`
			Output []struct {
				Type    string `json:"type"`
				Content []struct {
					Type string `json:"type"`
					Text string `json:"text"`
				} `json:"content"`
			} `json:"output"`
			Usage struct {
				Input  *int64 `json:"input_tokens"`
				Output *int64 `json:"output_tokens"`
			} `json:"usage"`
		}
		if json.Unmarshal(raw, &value) != nil || value.Status != "completed" {
			return errors.New("native_document_incomplete")
		}
		var parts []string
		for _, message := range value.Output {
			if message.Type == "message" {
				for _, item := range message.Content {
					if item.Type == "output_text" {
						parts = append(parts, item.Text)
					}
				}
			}
		}
		d.text = strings.Join(parts, "\n")
		if strings.TrimSpace(d.text) == "" {
			return errors.New("native_document_empty")
		}
		d.measurement.State = "done"
		d.measurement.FinishedAt = time.Now().UnixMilli()
		d.measurement.InputTokens, d.measurement.OutputTokens = value.Usage.Input, value.Usage.Output
	case "snapshot":
		out = map[string]any{"busy": false, "completion": "stop", "messages": []any{map[string]string{"role": "assistant", "text": d.text}}}
	case "measurements":
		items := []runtimeagent.Measurement{}
		if d.measurement != nil {
			items = append(items, *d.measurement)
		}
		out = map[string]any{"items": items}
	default:
		return errors.New("unsupported_document_operation")
	}
	if result != nil {
		raw, _ := json.Marshal(out)
		return json.Unmarshal(raw, result)
	}
	return nil
}

func (d *Worker) Completed() bool { return d.measurement != nil && d.measurement.State == "done" }
