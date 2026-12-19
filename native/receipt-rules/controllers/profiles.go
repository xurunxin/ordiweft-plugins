// Package pluginhost contains frozen controller protocol aliases. The offline
// SDK distributes this file verbatim beside the wire contract. It must remain
// free of imports, initialization hooks, configuration, and mutable state.
package pluginhost

// LegacyControllerProfile returns the original wire profile for a reserved ID.
func LegacyControllerProfile(id string) string {
	switch id {
	case "tapnow", "tapnow-web":
		return "tapnow-host-v1"
	}
	return ""
}

// IsLegacyControllerProfile classifies historical data-only descriptors.
// Descriptor validation separately checks the exact ID/profile pair.
func IsLegacyControllerProfile(profile string) bool {
	return profile == "tapnow-host-v1"
}

const (
	BreezeStdioProfile     = "breeze-stdio-v1"
	ComfyWorkflowProfile   = "comfy-workflows-v1"
	HiggsfieldStdioProfile = "higgsfield-stdio-v1"
	HiggsfieldPackage      = "ordiweft-migrations/higgsfield"
	APIMartStdioProfile    = "apimart-stdio-v1"
)

func ReservedChannelProfile(id string) string {
	switch id {
	case "breeze-tts-api", "breeze-tts-local":
		return BreezeStdioProfile
	case "comfyui":
		return ComfyWorkflowProfile
	case "higgsfield":
		return HiggsfieldStdioProfile
	case "apimart":
		return APIMartStdioProfile
	default:
		// Preserve the reservation even in a core build with no linked adapter.
		if LegacyControllerProfile(id) != "" {
			return "sdk-controller-v1"
		}
		return ""
	}
}

// These values participate in original release bytes, capability offers and
// receipt identities. No deployment or uploaded package can extend them.

const (
	BailianProvider            = "dashscope"
	BailianPackage             = "ordiweft-migrations/dashscope"
	BailianProfile             = "dashscope-v1"
	BailianExecutionProfile    = "dashscope-exec-v1"
	BailianBlockBytes          = 48 << 10
	BailianMaxRequestBytes     = 256 << 20
	BailianMaxResponseBytes    = 32 << 20
	BailianBridgeWorkspace     = "plugin-runtime"
	LegacyManagedService       = "bailian"
	LegacyCredentialCapability = "connections.codex-profile"
	LegacySpeechCapability     = "connections.fish-audio-tts"
	LegacySpeechProvider       = "fish-audio"
)

type ControllerBinding struct {
	PackageID, Provider, Runtime, GenerationRuntime string
	Managed                                         bool
}

func ReservedControllerBinding(profile string) (ControllerBinding, bool) {
	switch profile {
	case BailianProfile:
		return ControllerBinding{PackageID: BailianPackage, Provider: BailianProvider, Runtime: "data", GenerationRuntime: "builtin"}, true
	case BailianExecutionProfile:
		return ControllerBinding{PackageID: BailianPackage, Provider: BailianProvider, Runtime: "process", GenerationRuntime: "builtin", Managed: true}, true
	}
	return ControllerBinding{}, false
}

func LegacyManagedOperations() []string {
	return []string{"context", "write", "request", "read", "upload-audio", "clone-get", "clone-put", "checkpoint", "stage"}
}

func LegacyCredentialRelease(pkg, version, runtime, provider, auth string, apiVersion int) bool {
	return pkg == "ordiweft-migrations/codex" && version == "2.0.0" && runtime == "process" &&
		provider == "codex" && auth == "codex-profile" && apiVersion == 2
}

func LegacySpeechRoute(mode, origin, method, path, effect, contentType string) bool {
	return (mode == "speech" || mode == "zero-shot") && origin == "https://api.fish.audio" &&
		method == "POST" && path == "/v1/tts" && effect == "submit" && contentType == "application/json"
}

// These prefixes are frozen parts of the migration receipt and probe identity.
const (
	MigrationCommandPrefix  = "dashscope-profile-"
	ExecutionProofPrefix    = "bailian-executable-v1:"
	ExecutionProbeDirectory = "bailian-probes"
)

// ChannelPolicy describes signed profiles independently of process availability.
// Unknown profiles confer no execution or persistent state privileges.
type ChannelPolicy struct {
	Workflow, Pinned, PrivateState, LinkedProcess bool
}

func ReviewedChannel(profile string) ChannelPolicy {
	switch profile {
	case ComfyWorkflowProfile:
		return ChannelPolicy{Workflow: true}
	case HiggsfieldStdioProfile:
		return ChannelPolicy{Pinned: true}
	case APIMartStdioProfile:
		return ChannelPolicy{Pinned: true, PrivateState: true}
	case BreezeStdioProfile:
		return ChannelPolicy{LinkedProcess: true}
	}
	return ChannelPolicy{}
}

func RetiredProcess(id string) bool { return id == "breeze-tts-local" }
