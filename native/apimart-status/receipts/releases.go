package apimart140

import "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"

const higgsfieldRelease110 = "518dbd5f81e1d2e1162b2a6a5fc557f6a6b46fc53564fd9ede7c2627be7b1ee9"
const apimartRelease120 = "e74d4acbcd6f504c526f98800408fe0b0e74a2c46003d4feb777cef48a8a0ff2"
const apimartRelease138 = "c43293d3ee3d4367a0adaabcf14442a1be480fe0b77d6d04e35261048f068bbc"
const apimartRelease1310 = "0760ebddc69478933e92026bb404c14ccf926a5ec1d44cf390f686974e1e1657"
const apimartRelease1311 = "8f87b85749ace45ea8df9bc8bd6c7549f405b1c4dfdaaa7a655f85eec9fb96f6"
const apimartRelease1312 = "d0e9ebcc18fb736ad8846dd14d374409831e638493f515d44df29264eeea99d3"

const apimartRelease170 = "061ac935e701d44de8f32ee8c5a530d6cf9cfe67fde0fa9465ac4a4fa6fb906d"
const apimartRelease160 = "5e5505164deb4726314a0d00d2c87b77b12991a776e68e759e2cf3545cf50ecc"
const apimartRelease152 = "643ff2b1d9ab1e087bcaf2bc03399cc47d6d3ca67a3bbf0a08fdd4099cd52805"
const apimartRelease151 = "b23777ab3f0ddedb55cb985dfcf95fd7d47bdc12d831853b906f02fd9e56bcbd"
const apimartRelease150 = "fa077475431b567ddcca720616c4873b2d70280149b8d3d901ac6a6b4f39267b"
const apimartRelease142 = "9aa2535cbd409fe863aa742ddc79616be88cdba8e1a4e61cef9867708d076042"
const apimartRelease140 = "01e80737e9b0386aafbcf9f8b3c342b58de33add64c56c4e83a0425746e5bc6e"

func ReviewedDigest(profile, version string) string {
	switch {
	case profile == pluginhost.HiggsfieldStdioProfile && version == "1.1.0":
		return higgsfieldRelease110
	case profile == pluginhost.APIMartStdioProfile && version == "1.2.0":
		return apimartRelease120
	case profile == pluginhost.APIMartStdioProfile && version == "1.3.8":
		return apimartRelease138
	case profile == pluginhost.APIMartStdioProfile && version == "1.3.10":
		return apimartRelease1310
	case profile == pluginhost.APIMartStdioProfile && version == "1.3.11":
		return apimartRelease1311
	case profile == pluginhost.APIMartStdioProfile && version == "1.3.12":
		return apimartRelease1312
	case profile == pluginhost.APIMartStdioProfile && version == "1.7.0":
		return apimartRelease170
	case profile == pluginhost.APIMartStdioProfile && version == "1.6.0":
		return apimartRelease160
	case profile == pluginhost.APIMartStdioProfile && version == "1.5.2":
		return apimartRelease152
	case profile == pluginhost.APIMartStdioProfile && version == "1.5.1":
		return apimartRelease151
	case profile == pluginhost.APIMartStdioProfile && version == "1.5.0":
		return apimartRelease150
	case profile == pluginhost.APIMartStdioProfile && version == "1.4.2":
		return apimartRelease142
	case profile == pluginhost.APIMartStdioProfile && version == "1.4.0":
		return apimartRelease140
	default:
		return ""
	}
}

func Recognizes(provider, release, model string) bool {
	// A new decoder never extends the authority of historical release digests.
	if release == apimartRelease170 {
		return provider == "apimart" && Capability(model) != ""
	}
	if added170[model] {
		return false
	}
	if release == apimartRelease160 {
		return provider == "apimart" && Capability(model) != ""
	}
	if added160[model] {
		return false
	}
	if release != apimartRelease152 && release != apimartRelease151 && release != apimartRelease150 && (model == "suno-tags" || model == "suno-lyrics") {
		return false
	}
	return provider == "apimart" && (release == apimartRelease140 || release == apimartRelease142 || release == apimartRelease150 || release == apimartRelease151 || release == apimartRelease152) && Capability(model) != ""
}

func BalanceSupported(digest string) bool {
	return digest == apimartRelease142 || digest == apimartRelease150 || digest == apimartRelease151 || digest == apimartRelease152 || digest == apimartRelease160 || digest == apimartRelease170
}
