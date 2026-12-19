# 旧回执规则

受信构建静态绑定历史渠道的回执格式、能力、结果查询路径、拒绝原因和媒体输入约束。仅限[配套构建](../controllers.md)。此模块不访问账号、任务或数据库，不能通过普通插件上传或更换用户配置修改。

宿主核对任务、所有者、原发布、效果记录、协商能力、请求和响应摘要以及原始回执。显示诊断本身不能取消任务、释放预算或证明没有扣款。没有充分依据时保留待核实。更换规则前核对历史释放条件，禁止按名称模糊匹配。

在宿主执行 `node scripts/verify-provider-pair.mjs ../ordiweft-plugins`。在合成 PostgreSQL 配对工作区运行 `go test -tags ordiweft_sdk -v -count=1 ./internal/store -run "ConfirmChannelOriginalRejection|TransportDiagnosis|UnconfirmedChannelReceipts|ReviewedReceipt"`，确认没有因缺少数据库而跳过。

## 媒体输入和预算

`media.json` 按原始渠道及模型精确匹配公开素材地址、视频输入时长、预估方式和人民币预算额外要求的供应商积分证明。它随受信模块一起审核、编译。上传的插件包不能修改这些权限。增加公开地址范围需要独立审核素材授权、传输和最终请求。宿主仍负责原始素材的访问控制、时长测量、价格核对和最终结算。
