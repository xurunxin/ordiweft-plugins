# MiniMax Design 1.0.0

本插件只调用 MiniMax Design。安装后单独配置 CHANNEL_URL、CHANNEL_TOKEN 和授权账号。请求必须固定 access 为 subscription。生成、查单和取件均沿用所选账号。没有跨渠道回退或登录管理权限。

清单中的 gatewayMappings 由宿主审核。只允许查询原始回执来恢复未知任务。fixtures/verification.json 仅含合成数据。adapter.mjs、preflight.mjs 和 response.mjs 为可直接检查的运行源码，不需要安装依赖。
