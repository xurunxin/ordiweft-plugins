# TapNow Web 预算申请与费用上限
通过已保存的实际节点只读询价，由服务端计算 Tapies 预算并交给登录用户审批；不猜价格、不提交生成或上传素材。

## 保存报价节点
先用 catalog.get 核对 tapnow-web 的 catalog.models 与当前模式；plugin models 为空不代表没有 Web 模型。节点 settings 使用 provider:"tapnow-web"、modelId:"seedance-2.5"、tool:"reference_to_video" 及当前模式 parameters。tool 是模式 ID，tapnow-video 是节点入口，二者不可混用。
通过已有 canvas:write 权限用 canvas.nodes.apply 的 node.add 保存节点、提示词和连接，或由用户在界面保存；此步骤不生成、不收费，不依赖新的生成预算。读取画布确认真实 ID，预算 items[].nodeId 使用该 ID；使用限定节点范围时把它列入 editableNodeIds。不能填写 workflow 中尚未创建的步骤别名。每个不同的时长、分辨率、输出数量或参考素材组合应有独立配置的报价节点和预算项，避免拿低价配置代表整个批次。

## 预算项格式
以下是 budget.request arguments 的单项示例；所有占位 ID 必须替换为实际值，多个片段扩展 items：
```json
{"operationId":"seedance-budget-001","canvasId":"<canvasID>","title":"Seedance 视频预算","description":"逐条生成；不自动重试收费请求","items":[{"provider":"tapnow-web","model":"seedance-2.5","tool":"reference_to_video","nodeId":"<actual-saved-nodeID>","calls":1,"outputsPerCall":1}],"durationMinutes":720,"maxNodes":14,"editableNodeIds":["<actual-saved-nodeID>"],"referenceNodeIds":["<reference-nodeID>"],"assetIds":["<actual-assetID>"],"uploadProviders":["tapnow-web"]}
```
model/tool 必须与已保存节点一致，outputsPerCall 必须与该节点的输出数量一致。省略 quoteMicros、budgetMode、budgetMicros、perJobMicros；这些不是客户端报价输入。服务端只读 estimate，自动计算 estimate/tapies：每项 quoteMicros 是报价乘一百万向上取整，总预算为各项 quoteMicros×calls 之和，单次上限为各项报价最大值。询价不创建上传、不提交生成；音视频参考若尚无已准备的远端地址，可能需要先通过独立获准的上传准备流程处理，不能借询价隐式外发。
referenceNodeIds、assetIds、uploadProviders 分别授权节点引用、具体资产、外发渠道，应覆盖实际要发出的素材；editableNodeIds 覆盖所有已保存目标。maxNodes 统计授权后新创建的节点，包括固定结果引用快照，不把已有参考节点算作新节点。有效期还受父 OAuth 授权到期时间约束。

## 审批后的 webMaxCost
把 approvalUrl 交给本人登录账号审批，budget.get 确认 approved。Agent 不需要自己决定 webMaxCost；对报价节点先执行 configure_node，使用 workflow.canvas 返回的 expectedHash，可以省略 settings。Go 主机从已批准的单次 Tapies 上限安装 webMaxCost，并从 uploadProviders 安装 webUploadConsent。已有更低的正数费用上限会保留，不能静默扩大。不要在 configure_node.settings 中填写这两个主机控制字段。
随后按已报价的配置逐个 generate；服务端执行前重新报价，超过单次或剩余总预算就停止，不透支。修改片段时长、分辨率、数量、参考等后如价格变化，应重新申请完整预算。预算申请本身不授予执行能力。

## 错误与备用次数
缺失 nodeId 返回 bad_request，field 为 items[i].nodeId，reason 为 saved_node_required；缺失模式为 mode_required；未列入 editableNodeIds 为 quote_node_not_editable；填写非零 quoteMicros 为 server_owned_field；节点与 item 配置不同为 node_configuration_mismatch；数量不同为 node_output_count_mismatch。错误只说明字段与修复方法，不返回敏感提示词或账号信息。
例如七个片段加五次备用，应提交七个真实配置的 items，并把各项 calls 合计设为12；备用次数属于用户审批的总上限，不是自动重试策略。提交断线、超时、远端状态未知时只读查询原票据，不因还有预算而重新提交。确认失败后再次付费生成仍需用户决定。
