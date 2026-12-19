# TapNow MCP 服务与网页渠道的区别
provider=tapnow 使用服务发现的工具 schema；provider=tapnow-web 使用网页模型目录，两者的账号、素材和提示词转换独立。

## 服务 schema
先读 service/tapnow/<tool> 文档或 catalog.get({provider:"tapnow",section:"services"})。models、inputSchema、required 和素材角色以发现结果为准；不要从工具名推断模型或照搬 Web 的 tool/mode 参数。
部分图片角色只接受原生工程里的 node_id，或明确允许 URL/node_id 二选一；必须保留版本的 ticket/providerNodeId 关联，不能把本地 /files 地址或仅有画布 nodeId 当成供应商原生节点。视频等未来引用按真实 schema 校验；不以同名 Seedance/H3 推断 Web 语法可用。

## 建议：以服务说明命名素材
使用服务明示的引用写法，明确主体、场景与动作的分工。未声明自动占位符转换时优先自然语言说明，不声称 {{Image 1}} 或 @Image1 在此通道已验证。生成前完成预算审批，提交后只读查询原票据，禁止自动再次付费。
