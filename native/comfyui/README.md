# ComfyUI 工作流适配器

此模块维护 ComfyUI API JSON 编译、接入鉴权、素材上传、进度、单次提交和原任务读取。Ordiweft 以固定 Go 模块版本链接；只有安装并激活 ComfyUI 渠道包后，才会公布工作流目录与开放接单。

工作流连接配置包含固定 HTTP(S) 地址和可选的凭据环境变量名。直接接入可使用 HTTP；承载 Bearer 和 X-API-Key 的连接使用 HTTPS。适配器只查询节点定义进行导入预览。

## 配套工作流

默认配套构建通过 `native/deployment.Workflows()` 创建每个注册表专属的工作流目录。旧工作流保留原模型标识、参数范围、显示名称与禁用设置。管理员预览只验证并编译，在明确导入后宿主才会保存工作流定义并记录审计。核心构建不链接此适配器。插件同时提供工作流说明及可公开的故障提示。

在宿主配套工作区使用 `rtk proxy go test -count=1 gitea.nkit.top/xurx/Ordiweft/pkg/comfyui` 验证模块。设置隔离测试数据库后，使用 `rtk proxy go test -count=1 -run 'TestComfyImport|TestComfyWorkflowMigration|TestRemoteComfyWait' ./internal/httpapi` 验证导入、权限、重启和原任务等待。

## 独立构建候选

公开契约直接固定到 `github.com/xurunxin/ordiweft-plugins/sdk/aigc`，精确版本
和 checksum 见 go.mod/go.sum。权威实现为本仓 `sdk/aigc`；初始实现全部从
既有公开 SDK 快照按 SHA-256 核对并保留 Apache-2.0 LICENSE/NOTICE，见
`UPSTREAM.json`。不依赖宿主根 module 或宿主 checkout，不维护第二套 DTO/校验。

正常公共解析、无凭据及干净缓存的重复入口：

```sh
node scripts/check-comfyui-boundary.mjs /absolute/new-evidence
```

入口导出已提交的 ComfyUI 源码到仓外消费者，使用新 HOME、空 Git 全局配置、
GOWORK=off、GOENV=off、正常 Go proxy/sumdb、只读 go.mod/go.sum，运行
build/test 并检查依赖闭包没有宿主根 module、宿主 internal 或 replace。
`-buildvcs=false` 只关闭归档消费者不存在的 Git 元数据戳；源码 SHA 和归档摘要仍记录。

离线回放可传入额外的固定 file proxy：

```sh
node scripts/check-comfyui-boundary.mjs /absolute/reviewed-file-proxy /absolute/new-evidence
```

此模式以 inventory SHA-256 与 go.sum 检查输入，并明确关闭在线 sumdb。
移除固定 SDK 后必须失败，不得回退本机宿主。真实 ComfyUI/GPU/schema 样本
用例仍需单独显式启用，缺少样本记为 SKIP；不访问付费供应商。

此候选仍是静态链接适配器，更换其 Go 实现仍需宿主 PR、重编和新宿主版本。
工作流 data 包激活不替换执行代码，不能据此声称 A→B→A 独立更新通过。
