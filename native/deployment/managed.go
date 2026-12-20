package deployment

import (
	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol"
	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
	"github.com/xurunxin/ordiweft-plugins/native/dashscope"
)

func ManagedControllers(dir string) map[string]plugincontrol.ManagedController {
	return map[string]plugincontrol.ManagedController{pluginhost.BailianProvider: dashscope.NewController(dir)}
}

func ValidateManagedInput(m aigc.Manifest, r aigc.Request) error {
	if m.ID != pluginhost.BailianProvider {
		return pluginhost.ErrContract
	}
	return dashscope.ValidateManagedInput(m, r)
}

func ManagedProbe(d pluginhost.Descriptor) ([]byte, plugincontrol.TaskServices, error) {
	if !pluginhost.ValidBailianExecutionDescriptor(d) {
		return nil, nil, pluginhost.ErrContract
	}
	return dashscope.NewManagedProbe(d)
}
