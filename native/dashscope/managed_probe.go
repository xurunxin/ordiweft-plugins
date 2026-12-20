package dashscope

import (
	"bytes"
	"context"
	"encoding/json"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

// NewManagedProbe builds the in-memory exchange used by the host to check
// an immutable executable with no credentials, network or production data.
func NewManagedProbe(d pluginhost.Descriptor) ([]byte, *ManagedProbe, error) {
	if !pluginhost.ValidBailianExecutionDescriptor(d) {
		return nil, nil, pluginhost.ErrContract
	}
	const model = "qwen-image-3.0"
	var fixed *aigc.Model
	for _, candidate := range d.Generation.Models {
		if candidate.ID == model && candidate.Capability == "image.generate" {
			fixed = &candidate
		}
	}
	if fixed == nil {
		return nil, nil, pluginhost.ErrContract
	}
	parameters, err := aigc.NormalizeParameters(*fixed, nil)
	if err != nil {
		return nil, nil, err
	}
	start := pluginhost.TaskStart{HostProtocol: pluginhost.Version, APIVersion: 2,
		Generation: aigc.Generation{Provider: "dashscope", Model: model, Capability: "image.generate",
			Prompt: "isolated package verification", Parameters: parameters}, Inputs: []pluginhost.TaskInput{}}
	wire, err := json.Marshal(start)
	if err != nil || start.Validate() != nil {
		return nil, nil, pluginhost.ErrContract
	}

	return wire, &ManagedProbe{}, nil
}

const probeURL = "https://example.invalid/synthetic.png"

var probeResponse = []byte(`{"output":{"choices":[{"message":{"content":[{"image":"https://example.invalid/synthetic.png"}]}}]}}`)

type ManagedProbe struct {
	body              bytes.Buffer
	requested, staged bool
}

func (*ManagedProbe) Inputs() []pluginhost.TaskInput { return nil }
func (*ManagedProbe) Close() error                   { return nil }

func (p *ManagedProbe) Exchange(_ context.Context, call pluginhost.Call) ([]byte, error) {
	var result any = struct{}{}
	switch call.Service + "." + call.Operation {
	case "bailian.context":
		result = pluginhost.BailianExecutionContext{Region: "cn-beijing"}
	case "bailian.write":
		var block pluginhost.BailianBlock
		if p.requested || json.Unmarshal(call.Input, &block) != nil || block.Offset != p.body.Len() || p.body.Len()+len(block.Data) > 8192 {
			return nil, pluginhost.ErrContract
		}
		p.body.Write(block.Data)
	case "bailian.request":
		var request pluginhost.BailianRequest
		if p.requested || json.Unmarshal(call.Input, &request) != nil ||
			request.Method != "POST" || request.Host != "plugin-runtime.cn-beijing.maas.aliyuncs.com" ||
			request.Path != "/api/v1/services/aigc/multimodal-generation/generation" || request.Async || request.Resolve ||
			!bytes.Contains(p.body.Bytes(), []byte("isolated package verification")) {
			return nil, pluginhost.ErrContract
		}
		p.requested = true
		result = pluginhost.BailianResponse{Status: 200, Bytes: len(probeResponse)}
	case "bailian.read":
		if !p.requested {
			return nil, pluginhost.ErrContract
		}
		result = pluginhost.BailianBlock{Data: probeResponse}
	case "bailian.stage":
		var item struct{ URL string }
		if !p.requested || p.staged || json.Unmarshal(call.Input, &item) != nil || item.URL != probeURL {
			return nil, pluginhost.ErrContract
		}
		p.staged = true
		result = map[string]string{"id": "probe-result"}
	default:
		return nil, pluginhost.ErrContract
	}
	body, err := json.Marshal(result)
	if err != nil {
		return nil, err
	}
	return json.Marshal(pluginhost.Reply{Version: pluginhost.Version, ID: call.ID, Result: body})
}

func (p *ManagedProbe) Complete(_ context.Context, result pluginhost.TaskCompletion) (aigc.Result, error) {
	if !p.staged || len(result.Outputs) != 1 || result.Outputs[0] != "probe-result" {
		return aigc.Result{}, pluginhost.ErrContract
	}
	return aigc.Result{}, nil
}
