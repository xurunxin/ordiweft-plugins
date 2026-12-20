package dashscope

import (
	"path/filepath"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol"
	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

func NewController(dir string) plugincontrol.ManagedController {
	p := New()
	if dir != "" {
		p.VoiceCacheDir = filepath.Join(dir, ManagedCacheDir)
	}
	return p
}

func (p *Plugin) ResolveProfile(d pluginhost.Descriptor) (aigc.Manifest, error) {
	return ResolveManagedManifest(p.Manifest(), d)
}
func (p *Plugin) BindProfile(m aigc.Manifest) plugincontrol.ManagedView {
	return p.BindManagedProfile(m)
}
func (p *Plugin) TaskCache() string    { return p.VoiceCacheDir }
func (p *Plugin) InputID(i int) string { return ManagedInputID(i) }
func (p *Plugin) OpenTask(t pluginhost.ManagedTask, r aigc.Request) (plugincontrol.TaskServices, error) {
	return p.NewManagedTask(t, r)
}
func (p *ManagedProfile) WithCatalog(c aigc.ModelCatalog) (plugincontrol.ManagedView, []string, error) {
	return p.CatalogView(c)
}
