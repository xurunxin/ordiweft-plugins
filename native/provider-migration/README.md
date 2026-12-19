# 离线历史画布预演

此工具通过 `pkg/pluginmigration` 读取完整画布 JSON，要求顶层有 `nodes` 和 `edges` 两个数组。它不连接数据库或供应商。输入应当是获准导出的副本。不要传入账号配置、回执库或其他业务文件。按敏感数据保护输入和输出。

`rules.json` 是旧节点映射，发行前与宿主 `internal/canvas/legacy_provider_rules.json` 核对摘要。浏览器和 Go 宿主使用同一份冻结的映射。修改规则应另行审核并保留旧版本。模板需来自准备升级的宿主基线。

在宿主仓库根目录执行以下命令。使用 PowerShell 7 无配置会话和已缓存的 Go 模块。此例仅运行本地开发工具。

```powershell
$module = (Resolve-Path ../ordiweft-plugins/native/provider-migration).Path
$env:GOWORK = Join-Path (Resolve-Path ..) ("migration-" + [guid]::NewGuid().ToString("N") + ".work")
$env:GOPROXY = "off"
rtk proxy go work init . $module
rtk proxy go work edit "-replace=gitea.nkit.top/xurx/Ordiweft@v0.0.0=./Ordiweft"
if ((Get-FileHash "$module/rules.json").Hash -ne (Get-FileHash internal/canvas/legacy_provider_rules.json).Hash) { throw "Unknown mapping" }
rtk proxy go test $module
rtk proxy go run $module -input ../original.json -styles internal/canvas/style_templates.json
rtk proxy go run $module -input ../original.json -styles internal/canvas/style_templates.json -out ../projected.json
```

第一条运行命令只给出变化节点数和两个内容摘要。第二条独占创建新文件，拒绝覆盖。工具每次都将输出再处理一次，验证第二次不再变化。无法明确识别的供应商、类型异常或归档值冲突的节点保留原值。遇到重复 JSON 键时整份拒绝。输出可能整理键顺序和空白，不能用字节差异推断业务变化。

对照节点 ID、参数、样式、版本、连线、资产引用及其他内容。旧节点保留原类型，工具不创建发布记录，不授予执行权限。原始副本是回退依据。不得用离线结果直接替换在线库。
