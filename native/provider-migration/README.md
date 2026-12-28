# 离线历史画布预演

浏览器兼容包 0.1.7 为独立的 `jimeng`、`volcengine-ark` 保留历史参考素材语法和限制。显式声明的引用格式、模型限制仍优先。单渠道素材审核分别使用 `cli` 和 `api`，宿主按已保存的手选或旧渠道范围筛选目标，并在上传之前重新核对授权。来源投影只用于参数显示和校验，任务、回执和账号始终使用实际渠道标识。

此工具通过 `pkg/pluginmigration` 读取完整画布 JSON，要求顶层有 `nodes` 和 `edges` 两个数组。它不连接数据库或供应商。输入应当是获准导出的副本。不要传入账号配置、回执库或其他业务文件。按敏感数据保护输入和输出。

浏览器、Go 宿主与离线工具共享 `projection/rules.json` 中的历史字段映射。浏览器和 Go 还共享 `projection/nodes.json` 与 `projection/reference_profiles.json`。旧节点仅用于读写既有画布，不会进入新建目录。修改规则应另行审核并保留旧版本。模板需来自准备升级的宿主基线。

在宿主仓库根目录执行以下命令。使用 PowerShell 7 无配置会话和按[配套构建](../controllers.md)验证并缓存的 Go 模块。此例仅运行本地开发工具。

```powershell
$module = (Resolve-Path ../ordiweft-plugins/native/provider-migration).Path
$env:GOWORK = "off"
$env:GOPROXY = "off"
$styles = (Resolve-Path internal/canvas/style_templates.json).Path
$inputCopy = (Resolve-Path ../original.json).Path
$projected = Join-Path (Resolve-Path ..) projected.json
foreach ($name in 'rules.json', 'nodes.json', 'reference_profiles.json') {
    $installed = Join-Path 'web/node_modules/@ordiweft/provider-migration/projection' $name
    if ((Get-FileHash "$module/projection/$name" -ErrorAction Stop).Hash -ne (Get-FileHash $installed -ErrorAction Stop).Hash) { throw "Unknown mapping $name" }
}
rtk proxy go -C $module test -mod=readonly ./...
rtk proxy go -C $module run -mod=readonly . -input $inputCopy -styles $styles
rtk proxy go -C $module run -mod=readonly . -input $inputCopy -styles $styles -out $projected
```

第一条运行命令只给出变化节点数和两个内容摘要。第二条独占创建新文件，拒绝覆盖。工具每次都将输出再处理一次，验证第二次不再变化。无法明确识别的供应商、类型异常或归档值冲突的节点保留原值。遇到重复 JSON 键时整份拒绝。输出可能整理键顺序和空白，不能用字节差异推断业务变化。

对照节点 ID、参数、样式、版本、连线、资产引用及其他内容。旧节点保留原类型，工具不创建发布记录，不授予执行权限。原始副本是回退依据。不得用离线结果直接替换在线库。

## 浏览器的历史界面规则

0.1.6 将旧镜头控制依赖移入 `presentation.ts`。只有原渠道与原模型同时匹配时，`cameraBooleanField` 才返回关联的布尔参数。该规则不注册节点、不提供默认模型，也不改变 Go 迁移规则。旧宿主可继续使用 0.1.5。打包和宿主配对步骤见[官方插件构建指南](../../docs/official-plugin-builds.md)。
