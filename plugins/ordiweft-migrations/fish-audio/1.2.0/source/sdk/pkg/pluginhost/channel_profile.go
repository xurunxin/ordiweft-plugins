package pluginhost

const (
	TapNowHostProfile      = "tapnow-host-v1"
	BreezeStdioProfile     = "breeze-stdio-v1"
	ComfyWorkflowProfile   = "comfy-workflows-v1"
	HiggsfieldStdioProfile = "higgsfield-stdio-v1"
	HiggsfieldPackage      = "ordiweft-migrations/higgsfield"
	APIMartStdioProfile    = "apimart-stdio-v1"
)

// ChannelProfile identifies the fixed provider bridge permitted for a channel.
// Other packages cannot claim these targets through an executable release.
func ChannelProfile(id string) string {
	switch id {
	case "tapnow", "tapnow-web":
		return TapNowHostProfile
	case "breeze-tts-api", "breeze-tts-local":
		return BreezeStdioProfile
	case "comfyui":
		return ComfyWorkflowProfile
	case "higgsfield":
		return HiggsfieldStdioProfile
	case "apimart":
		return APIMartStdioProfile
	default:
		return ""
	}
}

func PinnedStdioProfile(profile string) bool {
	return profile == HiggsfieldStdioProfile || profile == APIMartStdioProfile
}

const (
	StdioLinuxAdapter    = "bin/linux-amd64"
	StdioWindowsAdapter  = "bin/windows-amd64.exe"
	BreezeLinuxAdapter   = StdioLinuxAdapter
	BreezeWindowsAdapter = StdioWindowsAdapter
)

func ValidChannelProfileDescriptor(d Descriptor) bool {
	if d.Generation == nil {
		return false
	}
	id := d.Generation.ID
	profile := ChannelProfile(id)
	if profile == "" || d.ProviderProfile != profile || d.PackageID != "ordiweft-migrations/"+id ||
		d.Runtime != "data" || d.Generation.Version != d.Version ||
		len(d.Contributions) != 1 || d.Contributions[0] != (Contribution{ID: id, Kind: "provider"}) ||
		len(d.Requirements) != 0 || len(d.Dependencies) != 0 || len(d.Definitions) != 0 ||
		d.Sandbox != nil || d.Compatibility != nil {
		return false
	}
	if profile == ComfyWorkflowProfile {
		return d.Generation.Runtime == "builtin" && len(d.Generation.Models) == 0 && len(d.Generation.Nodes) == 0
	}
	if profile == TapNowHostProfile {
		return d.Generation.Runtime == "builtin"
	}
	var linux, windows bool
	for _, f := range d.Files {
		linux = linux || f.Path == StdioLinuxAdapter && f.Bytes > 0
		windows = windows || f.Path == StdioWindowsAdapter && f.Bytes > 0
	}
	return d.Generation.Runtime == "process" && linux && windows
}

func ValidHostDataProviderDescriptor(d Descriptor) bool {
	return ValidBailianProfileDescriptor(d) || ValidChannelProfileDescriptor(d)
}
