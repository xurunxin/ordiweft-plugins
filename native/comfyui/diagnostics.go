package comfyui

import "strings"

// PublicExecutionMessage only returns reviewed constants. Workflow node names,
// URLs, response bodies and arbitrary error details must stay private.
func PublicExecutionMessage(err error) string {
	if err == nil {
		return ""
	}
	switch err.Error() {
	case "ComfyUI 服务连接失败":
		return "ComfyUI 服务连接失败，请管理员检查服务状态和网络；先核实原任务，避免重复提交。"
	case "ComfyUI 节点定义无效":
		return "ComfyUI 工作流节点定义无效，请管理员检查工作流及自定义节点版本。"
	case "ComfyUI 输入素材为空或过大", "ComfyUI 不支持此输入文件格式", "ComfyUI 输入角色不存在":
		return "ComfyUI 输入素材或角色不符合工作流要求，请检查素材格式、大小与连线。"
	case "ComfyUI 已完成但没有可保存的媒体产物", "ComfyUI 产物不是支持的图像、视频或音频", "ComfyUI 单次产物超过 16 份":
		return "ComfyUI 产物不符合保存要求，请检查工作流输出节点和产物数量，先查看原任务结果。"
	}
	if strings.HasPrefix(err.Error(), "ComfyUI 缺少节点类型：") {
		return "ComfyUI 缺少工作流需要的节点类型，请管理员安装对应自定义节点或调整工作流。"
	}
	return ""
}

func (*Plugin) PublicExecutionMessage(err error) string { return PublicExecutionMessage(err) }
