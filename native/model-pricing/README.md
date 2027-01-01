# 公开价格适配器

实现 `pkg/pluginpricing.Catalog`，维护公开报价源、型号别名、阶梯单价、参考成本和媒体用量估算。配对版本按[受信模块说明](../controllers.md)构建。模型清单由宿主从已激活渠道读取。公开价格和现价折算不改写原任务的冻结费率、原始用量和正式账单。

画布报价与 Agent 预算共用 `pkg/pluginpricing.Estimator`。预览可以使用假设尺寸和时长，审批只接受已核实的输入。历史核算先查原回执与冻结费率，缺少证据时标记为待核实。参考成本不写入正式扣费。

[管理端价目表](editor.go)区分可复制的候选单价和只读实时查询。后者只接受已安装插件清单里的精确上游模型标识。保留 `GET /api/admin/accounting/apimart-prices/{model}` 的管理员权限及原响应字段。[订阅目录](subscription.go)维护余额标签、通知状态以及只读的 `GET /api/admin/usage/minimax-plan`。核心构建不注册这两个接口。

### APIMart 公开黄金价

[公开价目表](https://apimart.ai/zh/pricing)按精确上游 ID 从 `https://api.apimart.ai/api/pricing/model?model=…` 刷新。[已核验的字段](apimart-gold.json)与 `goldChecked` 同步维护。仅补充已审核的空表和缺档，保留已启用的自定义价格、已有插件规则及七天时效检查。每个型号整组刷新，缺项时保留上次有效记录。

- [MAGI-2.5](https://apimart.ai/model/magi-2-5) 分别计算输出秒数与实测参考视频秒数。未传时长时可用清单中声明的默认值预估。
- [Nano Banana 3 蒙版](https://apimart.ai/zh/model/nano-banana-3) 按已授权的底图面积分档。无法核实底图尺寸时不报价。
- [GPT Image 2.6](https://apimart.ai/model/gpt-image-2-6-sunburst) 的静态图片按尺寸、质量和分辨率查预扣表。自动比例取同档最高预扣，每张参考图按 1536 输入 Token 估算。未列出的像素尺寸、GIF 和 SVG 暂不套用静态图片单价。实际成本按原任务回执核对。

在配对工作区中运行 `rtk proxy go test -count=1 ./...`。单元测试使用本地模拟响应。空平台和纯离线插件不启动后台公开费率刷新，管理员主动请求刷新需单独确认网络环境。无可用报价时保留未知，禁止按零价授权。
