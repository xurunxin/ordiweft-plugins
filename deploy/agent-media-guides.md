# 模型指南与原始响应诊断

## 选择已审模型指南

[agent-media-guides.json](../native/receipt-rules/agent-media-guides.json) 提供一份可审查的完整清单，按渠道和模型执行 ID 精确匹配。管理员核对目标宿主已经安装的产品技能目录，选取部署需要的条目，写入部署配置并调整 revision。保留既有 routes 与 disabled 配置。示例如下。

```yaml
plugin_platform:
  agent_skill_routing:
    revision: image-review-1
    mediaGuides:
      - provider: codex
        models: [gpt-image-2]
        skill: prompt-gpt-image
```

每个渠道与模型组合只能出现一次。minimumVersion 指技能的最低版本，用于回滚后的内容兼容检查。配置只引用已审的 canvas 模型技能，不能授予插件权限或修改模型能力。模型绑定仍优先。清单与版本需一起审查，修改后应重新读取指南并核对所选模型、模式和权限。

mediaGuides 整表替换。空数组取消所有预设映射。省略时兼容使用升级前的冻结表。新部署可以使用空数组，按实际安装的供应商逐项开启。

## 原始响应诊断

[Codex](../examples/plugin-go/codex-image/connection.profile.json) 与 [GPT Image](../examples/plugin-go/gpt-image/connection.profile.json) 的连接审查输入包含 responseDiagnostics。该字段需宿主支持，旧宿主保留原有策略，不直接导入新文件。新字段参与连接摘要计算，应随新版本独立核验绑定。已有版本及原任务继续使用原策略和原回执。

每个连接最多声明 32 条规则。规则精确匹配 HTTP 状态和 error.code、error.type。serverError 仅用于有明确错误类型的 5xx 响应。宿主不输出服务端 message，拒绝重复键和混合结果。分类只提供有限的诊断提示。单凭插件错误或新增规则不会确认上游终态、解除任务占用、结算或重发。HTTP 520 等传输问题仍需查询原回执。

验证时使用宿主 pkg/pluginhost.DecodeConnectionPolicy 读取两个 JSON 文件，并运行 go test ./pkg/pluginhost ./internal/agentskills ./internal/store ./internal/httpapi 的诊断和指南用例。不要在验证中调用真实供应商。
