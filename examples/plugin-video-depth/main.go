// Command video-depth-plugin adapts the Ordiweft stdio protocol to a local GPU worker.
package main

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

const maxMediaBytes = 47 << 20
const tokenKey = "VIDEO_DEPTH_TOKEN"
const da3Prefix = "da3-"
const imageModelPrefix = "image-"
const defaultModels = "small,base,large,da2-small,da2-base,da2-large"

//go:embed models.json
var modelCatalog []byte

//go:embed resolutions.json
var resolutionCatalog []byte

var jobIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)
var workerHostPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$`)

type depthPlugin struct {
	workerURL string
	models    []aigc.Model
}

func (p depthPlugin) Manifest() aigc.Manifest {
	return aigc.Manifest{
		ID: "video-depth", Name: "视频转深度", Version: "0.4.0", APIVersion: 2,
		Runtime: "process", Auth: "api-key", Secrets: []string{tokenKey},
		Scheduling: aigc.Scheduling{
			Independent: true, Concurrency: 1, MaxQueued: 4, Cancelable: true, CooperativeCancel: true,
		},
		Nodes: []aigc.Node{
			{ID: "depth", Label: "视频转深度", Capability: "video.generate", Model: p.defaultModel("video.generate"), ToolAction: "提取深度"},
			{ID: "image-depth", Label: "图片转深度", Capability: "image.generate", Model: p.defaultModel("image.generate"), ToolAction: "提取深度"},
		},
		Models: p.models,
	}
}

func (p depthPlugin) defaultModel(capability string) string {
	var fallback string
	for _, model := range p.models {
		if model.Capability != capability {
			continue
		}
		if !model.DefaultDisabled {
			return model.ID
		}
		if fallback == "" {
			fallback = model.ID
		}
	}
	return fallback
}

func depthModels(selection string) ([]aigc.Model, error) {
	var catalog []struct {
		Name, Label, Family, UsageNote string
		DefaultDisabled                bool
	}
	if err := json.Unmarshal(modelCatalog, &catalog); err != nil {
		return nil, err
	}
	var resolutions []struct{ LongEdge int }
	if err := json.Unmarshal(resolutionCatalog, &resolutions); err != nil {
		return nil, err
	}
	if len(resolutions) == 0 {
		return nil, errors.New("missing depth resolution presets")
	}
	resize := aigc.Field{
		Type: "string", Label: "处理分辨率",
		Description:  "按原画幅限制输出长边。较小档位也会降低模型推理分辨率。",
		OptionLabels: make(map[string]string, len(resolutions)),
	}
	for _, resolution := range resolutions {
		value := strconv.Itoa(resolution.LongEdge)
		resize.Enum = append(resize.Enum, value)
		resize.OptionLabels[value] = value + " px"
	}
	resize.Default = resize.Enum[0]
	names := strings.Split(selection, ",")
	models := make([]aigc.Model, 0, len(names)*2)
	for _, entry := range catalog {
		if !slices.Contains(names, entry.Name) {
			continue
		}
		id := entry.Name
		if entry.Family == "da3" {
			id = da3Prefix + entry.Name
		}
		video := aigc.Model{
			ID: id, Label: entry.Label, Capability: "video.generate",
			UsageNote: entry.UsageNote, DefaultDisabled: entry.DefaultDisabled,
			InputKinds: []string{"video"}, OutputKinds: []string{"video"}, MaxInputs: 1,
			InputRoles: map[string]aigc.InputRole{"source": {Kind: "video", Label: "源视频", Required: true}},
			Prompt:     &aigc.PromptSpec{Label: "提示词", Required: false},
			Fields: map[string]aigc.Field{
				"max_long_edge": resize,
				"polarity": {Type: "string", Label: "深度灰度", Default: "near-white", Enum: []any{"near-white", "near-black"},
					OptionLabels: map[string]string{"near-white": "近白远黑", "near-black": "近黑远白"}},
			},
		}
		image := video
		image.ID, image.Capability = imageModelPrefix+id, "image.generate"
		image.InputKinds, image.OutputKinds = []string{"image"}, []string{"image"}
		image.InputRoles = map[string]aigc.InputRole{"source": {Kind: "image", Label: "源图片", Required: true}}
		models = append(models, video, image)
	}
	if len(models) != len(names)*2 {
		return nil, errors.New("select distinct models from small,base,large,da2-small,da2-base,da2-large")
	}
	return models, nil
}

func (p depthPlugin) Validate(_ context.Context, r aigc.Request) error {
	return aigc.ValidateGeneration(p.Manifest(), r)
}

func (p depthPlugin) Execute(ctx context.Context, r aigc.Request, _ func(aigc.Result)) (aigc.Result, error) {
	if err := p.Validate(ctx, r); err != nil {
		return aigc.Result{}, err
	}
	if len(r.Inputs) != 1 || len(r.Inputs[0].Data) == 0 || len(r.Inputs[0].Data) > maxMediaBytes {
		return aigc.Result{}, errors.New("the linked source must contain at most 47 MiB")
	}
	token := r.Secrets[tokenKey]
	if len(token) < 32 {
		return aigc.Result{}, errors.New("video depth worker authorization is missing")
	}
	var generation aigc.Generation
	if err := json.Unmarshal(r.Payload, &generation); err != nil {
		return aigc.Result{}, err
	}
	polarity, _ := generation.Parameters["polarity"].(string)
	if polarity == "" {
		polarity = "near-white"
	}
	if !jobIDPattern.MatchString(r.JobID) {
		return aigc.Result{}, errors.New("invalid job identity")
	}
	if err := ctx.Err(); err != nil {
		return aigc.Result{}, err
	}
	path, kind, sourceType, resultType := "/v1/depth/", "video", "video/mp4", "video/mp4"
	if generation.Capability == "image.generate" {
		path, kind, sourceType, resultType = "/v1/image-depth/", "image", "application/octet-stream", "image/png"
	}
	endpoint := p.workerURL + path + r.JobID
	// Keep the original response open until the worker has unwound and freed its GPU slot.
	work, done := context.WithCancel(context.WithoutCancel(ctx))
	defer done()
	req, err := http.NewRequestWithContext(work, http.MethodPost, endpoint, bytes.NewReader(r.Inputs[0].Data))
	if err != nil {
		return aigc.Result{}, err
	}
	req.GetBody = nil
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", sourceType)
	req.Header.Set("X-Depth-Polarity", polarity)
	req.Header.Set("X-Depth-Model", strings.TrimPrefix(strings.TrimPrefix(generation.Model, imageModelPrefix), da3Prefix))
	if longEdge, ok := generation.Parameters["max_long_edge"].(string); ok {
		req.Header.Set("X-Depth-Long-Edge", longEdge)
	}
	client := http.Client{
		Timeout:       12 * time.Minute,
		Transport:     &http.Transport{DisableKeepAlives: true},
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse },
	}
	go cancelWorker(ctx, work, &client, endpoint, token)
	response, err := client.Do(req)
	if err != nil {
		return aigc.Result{}, errors.New("local video depth worker unavailable")
	}
	defer response.Body.Close()
	if err := ctx.Err(); err != nil {
		return aigc.Result{}, err
	}
	if response.StatusCode != http.StatusOK || response.Header.Get("Content-Type") != resultType {
		return aigc.Result{}, fmt.Errorf("local depth worker returned %d", response.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, maxMediaBytes+1))
	if err != nil || len(data) == 0 || len(data) > maxMediaBytes {
		return aigc.Result{}, errors.New("invalid depth media response")
	}
	return aigc.Result{Media: []aigc.Media{{Kind: kind, Data: data}}}, nil
}

func cancelWorker(ctx, work context.Context, client *http.Client, endpoint, token string) {
	select {
	case <-ctx.Done():
	case <-work.Done():
		return
	}
	cancelCtx, finish := context.WithTimeout(work, 40*time.Second)
	defer finish()
	tick := time.NewTicker(100 * time.Millisecond)
	defer tick.Stop()
	for {
		req, err := http.NewRequestWithContext(cancelCtx, http.MethodDelete, endpoint, nil)
		if err != nil {
			return
		}
		req.Header.Set("Authorization", "Bearer "+token)
		res, err := client.Do(req)
		if err == nil {
			_ = res.Body.Close()
			if res.StatusCode != http.StatusNotFound {
				return
			}
		}
		select {
		case <-cancelCtx.Done():
			return
		case <-tick.C:
		}
	}
}

func run(args []string) error {
	flags := flag.NewFlagSet("video-depth-plugin", flag.ContinueOnError)
	host := flags.String("worker-host", "127.0.0.1", "trusted worker host on the local or private service network")
	port := flags.Int("port", 28743, "worker port")
	selection := flags.String("models", defaultModels, "installed checkpoints, comma separated")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if !workerHostPattern.MatchString(*host) || *port < 1 || *port > 65535 || flags.NArg() > 1 || flags.NArg() == 1 && flags.Arg(0) != "manifest" {
		return errors.New("usage: video-depth-plugin [-worker-host host] [-port port] [-models name,name,...] [manifest]")
	}
	models, err := depthModels(*selection)
	if err != nil {
		return err
	}
	plugin := depthPlugin{workerURL: "http://" + net.JoinHostPort(*host, strconv.Itoa(*port)), models: models}
	if flags.NArg() == 1 {
		return json.NewEncoder(os.Stdout).Encode(plugin.Manifest())
	}
	return aigc.Serve(context.Background(), os.Stdin, os.Stdout, plugin)
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
