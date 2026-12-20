package deployment

import (
	"encoding/json"
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

func TestHistoricalDescriptorsRemainBoundToReviewedIDs(t *testing.T) {
	for _, p := range Controllers("", nil, 0) {
		body, err := p.Manifest()
		var m aigc.Manifest
		if err != nil || json.Unmarshal(body, &m) != nil {
			t.Fatal(err)
		}
		if pluginhost.ChannelProfile(m.ID) != pluginhost.ControllerProfile {
			t.Fatal("current profile did not upgrade", m.ID)
		}
		m.Version = "1.0.0"
		build := func(profile string) pluginhost.Descriptor {
			return pluginhost.Descriptor{FormatVersion: 1, HostProtocol: 1, License: "Apache-2.0", Version: m.Version, PackageID: "ordiweft-migrations/" + m.ID, Runtime: "data", Generation: &m, ProviderProfile: profile, Contributions: []pluginhost.Contribution{{Kind: "provider", ID: m.ID}}}
		}
		for _, profile := range []string{"tapnow-host-v1", pluginhost.ControllerProfile} {
			d := build(profile)
			if !pluginhost.ValidChannelProfileDescriptor(d) || d.ProviderProfile != profile {
				t.Fatal("wire ID changed or rejected", m.ID, profile)
			}
			d.Runtime = "process"
			if pluginhost.ValidChannelProfileDescriptor(d) {
				t.Fatal("controller profile admitted process code")
			}
		}
		m.ID = "another-provider"
		if pluginhost.ValidChannelProfileDescriptor(build("tapnow-host-v1")) {
			t.Fatal("legacy profile allowed unrelated target")
		}
		if !pluginhost.ValidChannelProfileDescriptor(build(pluginhost.ControllerProfile)) {
			t.Fatal("new controllers should require no host allowlist")
		}
	}
}
