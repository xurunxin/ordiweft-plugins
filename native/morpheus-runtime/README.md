# 模型会话适配器

实现 Ordiweft 的 `pkg/modelruntime.Session`。适配器负责模型目录分页、命令校验、提交、原回执读取、原会话快照、模型安装信息及 NDJSON 流。只包含客户端适配器，不含 Morpheus 服务端。按[配套构建](../controllers.md)编译。

宿主提供绑定原用户的受限传输，保留凭据、预算、审批、会话归属和命令台账。服务端使用受信链接模块，管理员不能通过上传 ZIP 增加进程内权限。已送达但未确认的命令返回原错误，不自动重发。流与快照按任务、会话、权限范围和原尝试核对诊断。

在配对工作区中执行 `rtk proxy go test -count=1 ./...`，再在宿主执行 `go test -tags ordiweft_sdk -count=1 ./internal/morpheus`。测试使用合成传输和本地 HTTP 服务。共享脚本及代码执行不通过模型会话接口。
