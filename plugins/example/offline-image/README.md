# Ordiweft 离线工作室

在独立开发实例中安装 `example/offline-image` 1.1.0，即可给画布增加“离线风景”图片节点。供日常开发、插件升级和 SDK 回归使用，不读取账号，不接入第三方服务。首次安装 Ordiweft 时不自动安装本包。

## 一键运行隔离演示

在插件仓库根目录运行。宿主源码位于同级的 `Ordiweft`，应先审阅该工作树和插件代码。需要 PowerShell 7、RTK、Node 24、Go、已缓存的宿主 Go 依赖，以及本地 Docker 中预先核验的 Linux amd64 镜像。使用受信 CLI 路径和通过独立渠道取得的 SHA-256，不要用下载文件自身的哈希冒充可信摘要。以下示例通过交互输入这两项，后续可复用变量。

```powershell
$cli = Read-Host '受信 ordiweft-plugin 可执行文件路径'
$trustedDigest = Read-Host '受信 CLI SHA-256（64 个十六进制字符）'
$imageId = rtk proxy docker image inspect node:24-bookworm-slim --format '{{.Id}}'
$pgImageId = rtk proxy docker image inspect postgres:17.6-alpine --format '{{.Id}}'
$out = Join-Path .. ("demo-" + [guid]::NewGuid().ToString("N"))
rtk proxy node scripts/run-offline-demo.mjs --host ../Ordiweft --host-cli $cli --cli-sha256 $trustedDigest --node-image $imageId --postgres-image $pgImageId --out $out
```

先检查命令退出码和 `PASS`，再打开 `$out/canvas.png`。脚本先做 SDK 验收和打包，再用临时 PostgreSQL 运行宿主的 `TestOfflineDemoPackageThroughCanvas`。此测试通过真实宿主安装服务和管理员接口导入、激活、开启插件，通过画布和任务队列执行成功、额度不足、上游结果未知三个场景，核验版本绑定、画布写回和 256×144 PNG。测试使用进程内 HTTP 处理器和合成账号，结束后没有可登录的 Web 服务。输出目录保留用于开发安装的 `offline-image.zip`。需要交互操作时按下文安装。

命令仅支持本机 Docker 默认 Unix socket 或 Docker Desktop 本机命名管道，不接受服务器 URL、外部数据库或账号。设置了 `DOCKER_HOST`、`DOCKER_CONTEXT` 或 `ORDIWEFT_MIGRATION_TEST_DSN` 时会拒绝运行。请在单独的本地开发终端执行。数据库使用随机密码、临时内存存储和绑定到 `127.0.0.1` 的随机端口。正常退出或测试失败时删除本次数据库容器。进程被强制结束后，可用 `rtk proxy docker ps -a --filter label=ordiweft_demo` 检查残留，逐项核实归属后再处理。失败时只报告阶段，先检查环境、缓存和源码，再换新目录重试。可用下列命令单独回归非本机目标及敏感输出的拒绝路径。

```powershell
rtk proxy node --test tests/run-offline-demo.test.mjs
```

## 仅构建与验收

使用 PowerShell 7、RTK、Node 24、Docker 和受信的 `ordiweft-plugin`。提前在本地准备固定 Linux amd64 Node 24 镜像，不在验收中拉取镜像。用可信渠道提供的 CLI 摘要和镜像 ID 替换以下变量。在插件仓库根目录运行。

```powershell
$newZip = Join-Path .. ("demo-" + [guid]::NewGuid().ToString("N") + ".zip")
pwsh -NoProfile -File scripts/test-offline-demo.ps1 -HostCli $cli -HostCliSHA256 $trustedDigest -NodeImage $imageId -NewZip $newZip
```

该命令先在独立测试阶段对合成输入执行隔离验收，随后用宿主 CLI 打包到新路径。运行时仅只读挂载示例源目录，禁网、非 root、限制内存与进程数。校验和打包阶段不会执行包代码。独立执行各项命令时可使用以下形式。

```powershell
$root = 'plugins/example/offline-image/1.1.0/source'
rtk proxy node scripts/registry.mjs check
rtk proxy $cli verify -root $root
rtk proxy $cli pack -root $root -out $newZip
$env:ORDIWEFT_PLUGIN_CLI = $cli
$env:ORDIWEFT_PLUGIN_CLI_SHA256 = $trustedDigest
$env:ORDIWEFT_PLUGIN_SANDBOX_IMAGE = $imageId
rtk proxy node --test tests/offline-demo.test.mjs
```

验收脚本要求环境完整。单独执行 Node 测试时，缺少镜像或 CLI 的项目会标为 SKIP。测试覆盖实际 PNG 解压与 CRC、旧版像素、比例和数量、提示词和参考图、预算与审批、错误及原回执、拒绝篡改和覆盖。注册表检查只覆盖已登记的版本。1.1.0 供本地导入，未签名或登记官方目录。对外发布前必须固定实际源提交、维护受信来源规则和发布配方，并走独立发布流程。不得覆盖 1.0.1。

## 在已有本地开发实例安装和使用

1. 仅使用已确认服务、数据库、资产目录和用户均为本地隔离测试环境的实例。配置 `plugin_platform.node_image` 为上面的镜像 ID，`plugin_platform.runner_id` 为该开发实例独占的稳定标识。以测试管理员进入「插件中心 → 维护 → 本地安装与版本」，导入刚生成的 ZIP，核对包名 `example/offline-image`、版本 `1.1.0` 和发布摘要 `30118a43f87cbd677d1a8d93e145b87744e99b942faf94ca1dddaa6031efbc95`（非 ZIP 文件哈希）。不匹配时停止。确认后激活，打开已安装插件 `isolated-image` 并开启渠道。保留旧模型 `pixel` 和原节点，无需填写 API 密钥。
2. 新建“离线风景”节点或选择模型 `studio`，输入“晨光”，选择 16:9、长边 512、数量 2。生成两张不同的 512×288 PNG。输入文字和按顺序连接的参考图片字节决定色彩与山形。同一组素材和参数可重复得到相同图像。
3. 选择长边 256、512 或 768，比例 1:1、16:9 或 9:16，数量 1 到 4。最多使用两张图片，每张最大 2 MiB。参考图作为种子，不进行语义理解或风格迁移。
4. 将模拟耗时调至 10000 毫秒，提交多个独立任务，可在宿主观察排队及取消。插件声明独立并发 1、最大等待 5、可取消。宿主负责调度、取消、资产保存和已有任务恢复。
5. 停用或卸载后检查旧画布、结果、引用和其他节点的编辑，重新安装兼容版本后再次检查。先在合成实例中验证停用、升级和回滚，勿对正常业务实例执行本步骤。

## 模拟点数与回执

每张模拟点数为（长边 ÷ 256）² 加参考图数量，按数量汇总为 `quoted`。成功时 `settled` 与报价一致。关闭“模拟授权已通过”或预算不足时不出图。模拟授权仅是测试输入，不能授予真实权限。点数局限于本地回执的 `demo` 单位，插件不写真实余额或账本。

| 场景 | 回执 | 结算 |
| --- | --- | --- |
| success | completed | 模拟点数 |
| timeout | timeout | 0 |
| quota | quota_exceeded | 0 |
| moderation | moderation_blocked | 0 |
| unknown | upstream_unconfirmed | 未知，保留 null |

需要独立检查 SDK 输出时，用全新目录运行一次。已有目录始终拒绝再次执行。读取命令只核对保存的原始 PNG 摘要和回执，无需 Docker，不创建新任务。

```powershell
rtk proxy node scripts/offline-demo.mjs run ../demo-ok --image $imageId --prompt 晨光 --count 2
rtk proxy node scripts/offline-demo.mjs read ../demo-ok
rtk proxy node scripts/offline-demo.mjs run ../demo-unknown --image $imageId --scenario unknown
rtk proxy node scripts/offline-demo.mjs read ../demo-unknown
```

这套脚本使用本地合成任务目录，便于调试 SDK 协议。未知任务不会被转为成功，读取原回执也不会重新提交。画布与队列联调请使用本文开头的一键命令。该命令不覆盖浏览器交互、真实审批、账本结算或重启后的任务恢复。
