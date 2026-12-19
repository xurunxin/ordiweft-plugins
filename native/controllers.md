# 受信 Go 控制器与安装包

`tapnow` 和 `tapnow-web` 在插件仓实现控制器、账号目录、参数解析和原始回执。宿主通过 `pkg/plugincontrol` 调用原生服务。这个接口只用于审核并链接的 Go 模块，与只导出 `pkg/aigc` 和 `pkg/pluginhost` 的独立进程 SDK 发布物分开管理。不得为上传的代码提供进程内权限。

[Codex 托管账号](codex-account/README.md) 通过 `pkg/pluginhost` 的账号接口提供设备登录、账号摘要和请求头，登录实现只在受信服务端执行。签名、账号选择、启用生图包分别进行。纯净构建不加载该模块。

[部署入口](deployment/deployment.go) 由插件仓选择已审核的控制器和账号工厂，宿主读取清单并拒绝冲突的标识。扩展原生集合需重新审核并构建。

## 配套构建

以下命令在 Windows PowerShell 7 无配置文件会话中执行。两个仓库应位于同一父目录，宿主目录名为 Ordiweft。使用已经检查的本机模块缓存。工作区文件放在两个仓库之外，避免覆盖已有配置。

```powershell
Set-Location ../Ordiweft
$native = (Resolve-Path ../ordiweft-plugins/native).Path
$env:GOWORK = Join-Path (Resolve-Path ..) ("controllers-" + [guid]::NewGuid().ToString("N") + ".work")
$env:GOPROXY = "off"
$base = "gitea.nkit.top/xurx/Ordiweft"
$modules = @(".", "$native/tapnow", "$native/tapnow-web", "$native/dashscope", "$native/codex-account", "$native/morpheus-runtime", "$native/model-pricing", "$native/receipt-rules", "$native/deployment")
rtk proxy go work init @modules
rtk proxy go work edit "-replace=$base@v0.0.0=./Ordiweft"
rtk proxy go work edit "-replace=$base/pkg/channels/codexaccount@v0.0.0=$native/codex-account"
rtk proxy go test -count=1 "$native/deployment"
rtk proxy go test -p 1 -count=1 "$base/pkg/channels/tapnow" "$base/pkg/channels/tapnowweb" ./pkg/plugincontrol/...
rtk proxy go test -tags ordiweft_sdk -count=1 "$base/pkg/channels/codexaccount/..." -skip Native
rtk proxy go test -count=1 ../ordiweft-plugins/native/morpheus-runtime ../ordiweft-plugins/native/model-pricing
rtk proxy go test -count=1 -tags ordiweft_sdk ./internal/morpheus
rtk proxy go build -tags ordiweft_sdk -o ../ordiweft-sdk.exe ./cmd/ordiweft
```

`ordiweft_core` 构建省略 TapNow 控制器与原生托管登录，不注册 Codex 启动参数，不派发模型会话或联网刷新公开费率。默认构建暂留旧账号实现与已发布模块的旧启动方式，以便旧服务回滚。配套构建仅在管理员激活受信生图包后开放相应登录接口。生产制品必须先固定所有 Go 依赖与构建输入。开发工作区不能作为生产版本锁。

## 安装与恢复

回到插件仓根目录。使用已经独立验证过 SHA-256 的宿主 CLI 和空输出目录。以下命令只验证、打包，不执行包内容。

```powershell
foreach ($id in @("tapnow", "tapnow-web")) {
  $src = "plugins/ordiweft-migrations/$id/1.1.0/source"
  rtk proxy $cli verify -root $src
  if ($LASTEXITCODE) { throw "verify" }
  rtk proxy $cli pack -root $src -out (Join-Path $output "$id-1.1.0.zip")
  if ($LASTEXITCODE) { throw "pack" }
}
```

在宿主测试工作区设置 `ORDIWEFT_TEST_CONTROLLER_ZIPS` 为输出目录，`ORDIWEFT_MIGRATION_TEST_DSN` 指向一次性合成 PostgreSQL，执行 `go test -tags ordiweft_sdk -v -count=1 -run TestSDKControllerPackageContinuity ./internal/httpapi`。分别核对未安装时不可见、导入后待启用、明确开启、重启后摘要一致。测试不登录供应商。

管理员必须审核绑定的模块、包、账号与权限，按需导入、激活并启用。控制器缺失、清单不一致或包标识不匹配时不得切换。旧包和旧控制器必须保留至相关回执全部核对完毕。禁用新请求不表示旧任务已经终止。禁止重提结果未知的请求。
