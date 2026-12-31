package dashscope

import (
	"bytes"
	"context"
	"encoding/json"
	"maps"
	"slices"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

func cloneManifest(m aigc.Manifest) aigc.Manifest {
	var copy aigc.Manifest
	b, _ := json.Marshal(m)
	_ = json.Unmarshal(b, &copy)
	return copy
}

// PortableManifest removes only values derived from a deployment's
// region. The published package describes the same complete provider schema.
func PortableManifest(native aigc.Manifest, version string) aigc.Manifest {
	m := cloneManifest(native)
	m.Models = ModelsForVersion(m.Models, version)
	m.Version = version
	for index := range m.Models {
		model := &m.Models[index]
		model.Pricing = nil
		if model.QueueLimit != nil {
			_, bucket, regional := strings.Cut(model.QueueLimit.Bucket, "/")
			if regional {
				model.QueueLimit.Bucket = bucket
			}
		}
	}
	return m
}

func ModelsForVersion(models []aigc.Model, version string) []aigc.Model {
	switch version {
	case "1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.4.1", "1.5.0":
		models = slices.DeleteFunc(models, func(m aigc.Model) bool { return m.ID == "qwen-image-3.5" })
	}
	// The first six releases carried a hidden, two-target clone operation.
	switch version {
	case "1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.4.1":
		models = slices.DeleteFunc(models, func(m aigc.Model) bool { return m.ID == Qwen4TTS || m.ID == Qwen4ASR })
		for i := range models {
			if models[i].ID == "voice-enrollment-clone" {
				models[i].Hidden = true
				models[i].Fields = maps.Clone(models[i].Fields)
				models[i].Fields["target_model"] = enum("驱动 TTS 模型", "qwen-audio-3.1-tts-flash", "qwen-audio-3.1-tts-flash", "qwen-audio-3.0-tts-plus")
			}
		}
	}
	switch version {
	case "1.0.0", "1.1.0", "1.2.0":
		return slices.DeleteFunc(models, func(model aigc.Model) bool { return IsHappyWan(model.ID) || IsKlingV4(model.ID) })
	case "1.3.0":
		return slices.DeleteFunc(models, func(model aigc.Model) bool { return IsKlingV4(model.ID) })
	default:
		return models
	}
}

func ResolveManagedManifest(native aigc.Manifest, descriptor pluginhost.Descriptor) (aigc.Manifest, error) {
	if !pluginhost.ValidBailianProfileDescriptor(descriptor) && !pluginhost.ValidBailianExecutionDescriptor(descriptor) {
		return aigc.Manifest{}, pluginhost.ErrContract
	}
	expected := PortableManifest(native, descriptor.Version)
	published := descriptor.Generation
	if len(published.Models) != len(expected.Models) {
		return aigc.Manifest{}, pluginhost.ErrContract
	}
	regional := cloneManifest(native)
	regional.Models = ModelsForVersion(regional.Models, descriptor.Version)
	regional.Version = descriptor.Version
	// A compatible release can improve the catalog labels and notes. Its
	// provider protocol, scheduling and models must still match the host.
	for index, model := range published.Models {
		expected.Models[index].Label, regional.Models[index].Label = model.Label, model.Label
		expected.Models[index].UsageNote, regional.Models[index].UsageNote = model.UsageNote, model.UsageNote
		ApplyManagedVoiceProfile(descriptor.Version, model, &expected.Models[index], &regional.Models[index])
	}
	want, _ := json.Marshal(expected)
	got, _ := json.Marshal(published)
	if !bytes.Equal(want, got) || regional.Validate() != nil {
		return aigc.Manifest{}, pluginhost.ErrContract
	}
	regional.Models = slices.DeleteFunc(regional.Models, func(model aigc.Model) bool {
		return (IsKlingV4(model.ID) || model.ID == Qwen4ASR || model.ID == Qwen4TTS) && model.Pricing == nil
	})
	if !slices.ContainsFunc(regional.Models, func(m aigc.Model) bool { return m.ID == Qwen4TTS }) {
		for i, m := range regional.Models {
			if m.ID == "voice-enrollment-clone" {
				regional.Models[i].Fields["target_model"] = enum("驱动 TTS 模型", "qwen-audio-3.1-tts-flash", "qwen-audio-3.1-tts-flash", "qwen-audio-3.0-tts-plus")
			}
		}
	}
	return regional, nil
}

// ManagedDefaults preserves the original administrator defaults for the
// first installation of a verified channel. It does not activate a release.
func (p *Plugin) ManagedDefaults() (string, map[string]bool) {
	manifest := p.Manifest()
	models := make(map[string]bool, len(manifest.Models))
	for _, model := range manifest.Models {
		models[model.ID] = model.Capability == "speech.generate" || model.Capability == "voice.design"
	}
	return manifest.ID, models
}

func ValidateManagedInput(manifest aigc.Manifest, r aigc.Request) error {
	var generation aigc.Generation
	if json.Unmarshal(r.Payload, &generation) == nil {
		switch {
		case generation.Model == Qwen4TTS || generation.Model == "voice-enrollment-clone":
			for _, m := range manifest.Models {
				if m.ID == generation.Model {
					params, err := aigc.NormalizeParameters(m, generation.Parameters)
					if err != nil {
						return err
					}
					return validateVoice(generation, params, r)
				}
			}
		case IsHappyWan(generation.Model):
			return ValidateHappyWanInput(generation, r.Inputs)
		case IsKlingV4(generation.Model):
			for _, model := range manifest.Models {
				if model.ID == generation.Model {
					return ValidateKlingV4Input(model, generation, r.Inputs)
				}
			}
		}
	}

	return nil
}

// ManagedProfile is the regional view for an immutable data release.
// Registry admission and the release digest always remain host-owned.
type ManagedProfile struct {
	*Plugin
	manifest aigc.Manifest
}

func (p *Plugin) BindManagedProfile(m aigc.Manifest) *ManagedProfile {
	return &ManagedProfile{Plugin: p, manifest: cloneManifest(m)}
}

func (p *ManagedProfile) Manifest() aigc.Manifest    { return cloneManifest(p.manifest) }
func (p *ManagedProfile) CatalogSource() aigc.Plugin { return p.Plugin }

func (p *ManagedProfile) CatalogView(c aigc.ModelCatalog) (*ManagedProfile, []string, error) {
	models, unknown, err := aigc.CatalogManifest(p.manifest, c)
	if err != nil {
		return nil, unknown, err
	}
	return &ManagedProfile{Plugin: p.Plugin, manifest: models}, unknown, nil
}

func (p *ManagedProfile) Validate(ctx context.Context, request aigc.Request) error {
	if err := aigc.ValidateGeneration(p.manifest, request); err != nil {
		return err
	}
	return p.Plugin.Validate(ctx, request)
}

func (p *ManagedProfile) Execute(ctx context.Context, request aigc.Request, checkpoint func(aigc.Result)) (aigc.Result, error) {
	if err := p.Validate(ctx, request); err != nil {
		return aigc.Result{}, err
	}
	return p.Plugin.Execute(ctx, request, checkpoint)
}
