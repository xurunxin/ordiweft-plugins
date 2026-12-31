package fishaudio

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSearchVoicesPublicAPIAndFiltering(t *testing.T) {
	calls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Method != "GET" || r.URL.Path != "/model" || r.Header.Get("Authorization") != "Bearer fixture-key" {
			t.Error("incorrect API or auth")
		}
		q := r.URL.Query()
		for k, want := range map[string]string{"title": "温柔&female", "language": "zh", "tag": "female", "sort_by": "task_count", "page_number": "2", "page_size": "20", "self": "false", "licensed": "true"} {
			if q.Get(k) != want {
				t.Errorf("%s=%q", k, q.Get(k))
			}
		}
		fmt.Fprint(w, `{"total":100,"has_more":false,"items":[
		{"_id":"public","title":"温柔","type":"tts","state":"trained","visibility":"public","licensed":true,"languages":["zh"],"tags":["female"],"description":"说明","author":{"nickname":"作者"},"samples":[{"audio":"https://platform.r2.fish.audio/sample.mp3"}]},
		{"_id":"private","title":"private","type":"tts","state":"trained","visibility":"private","licensed":true},
		{"_id":"removed","title":"removed","type":"tts","state":"trained","visibility":"public","licensed":true,"dmca_taken_down":true},
		{"_id":"unlicensed","title":"no","type":"tts","state":"trained","visibility":"public","licensed":false},
		{"_id":"unsafe-sample","title":"unsafe","type":"tts","state":"trained","visibility":"public","licensed":true,"samples":[{"audio":"https://attacker.example/sample"}]}
		]}`)
	}))
	defer server.Close()
	p := NewCatalog()
	p.baseURL = server.URL
	result, err := p.SearchVoices(context.Background(), VoiceSearch{Query: "温柔&female", Language: "zh", Tag: "female", Sort: "task_count", Page: 2, Licensed: true, Model: "drama-3"}, map[string]string{"API_KEY": "fixture-key"})
	if err != nil {
		t.Fatal(err)
	}
	if calls != 1 || result.HasMore || result.Total != 100 || len(result.Items) != 2 {
		t.Fatalf("invalid pagination or filtering: %+v", result)
	}
	if result.Items[0].ID != "public" || result.Items[0].PreviewURL == "" || result.Items[0].Author != "作者" || result.Items[0].Category == "官方" || result.Items[1].PreviewURL != "" {
		t.Fatal("metadata or sample filtering failed")
	}
}

func TestSearchVoicesFailuresAreBoundedAndPrivate(t *testing.T) {
	for _, body := range []string{`{}`, `{"total":1,"items":null}`, `{"total":-1,"items":[]}`, `not-json`} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, body) }))
		p := NewCatalog()
		p.baseURL = server.URL
		_, err := p.SearchVoices(context.Background(), VoiceSearch{Page: 1, Sort: "score"}, map[string]string{"API_KEY": "fixture-key"})
		server.Close()
		if err == nil {
			t.Fatalf("accepted invalid response %s", body)
		}
	}
	calls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { calls++; http.Error(w, "secret-provider-body", 401) }))
	defer server.Close()
	p := NewCatalog()
	p.baseURL = server.URL
	for _, q := range []VoiceSearch{{Page: 0, Sort: "score"}, {Page: 1, Sort: "unknown"}, {Page: 1, Sort: "score", Model: "voice-clone"}, {Page: 1, Sort: "score", Query: strings.Repeat("x", 201)}} {
		if _, e := p.SearchVoices(context.Background(), q, map[string]string{"API_KEY": "fixture-key"}); e == nil {
			t.Fatal("invalid filters accepted")
		}
	}
	if calls != 0 {
		t.Fatal("invalid request reached provider")
	}
	_, err := p.SearchVoices(context.Background(), VoiceSearch{Page: 1, Sort: "score"}, map[string]string{"API_KEY": "fixture-key"})
	if err == nil || strings.Contains(err.Error(), "secret-provider-body") || strings.Contains(err.Error(), "fixture-key") || calls != 1 {
		t.Fatal("upstream error exposed or repeated")
	}
}

func TestMissingVoiceOnlyOnModelNotFound(t *testing.T) {
	for _, status := range []int{200, 401, 403, 404, 429, 500} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/model/fixture" || r.Header.Get("Authorization") != "Bearer fixture-key" {
				t.Error("wrong identity")
			}
			w.WriteHeader(status)
		}))
		catalog := NewCatalog()
		catalog.baseURL = server.URL
		if catalog.MissingVoice(t.Context(), "fixture", "fixture-key") != (status == 404) {
			t.Errorf("unexpected status %d", status)
		}
		server.Close()
	}
}
