# ComfyUI 工作流适配器

此模块维护 ComfyUI API JSON 编译、接入鉴权、素材上传、进度、单次提交和原任务读取。Ordiweft 以固定 Go 模块版本链接；只有安装并激活 ComfyUI 渠道包后，才会公布工作流目录与开放接单。

工作流连接配置包含固定 HTTP(S) 地址和可选的凭据环境变量名。直接接入可使用 HTTP；承载 Bearer 和 X-API-Key 的连接使用 HTTPS。适配器只查询节点定义进行导入预览。

## 独立构建候选（#900）

本候选只将公开 Go 契约改为精确固定的独立模块
`github.com/xurunxin/Ordiweft/sdk/aigc`；不再 require 宿主根 module。
SDK 唯一实现维护在宿主仓 `sdk/aigc`，旧宿主 import 使用别名/转发，
没有复制 DTO、校验或改变 wire。候选 SDK 版本和 checksum 见 go.mod/go.sum。

SDK 源仓当前为私有；公共 proxy/sumdb 无法解析本候选。公开发行仍需另行批准，
不得以本候选声称公开插件已可直接下载 SDK。授权消费者可使用审阅过的精确
module proxy（含 SDK 与 x/net 的 .mod/.info/.zip、inventory.json 的 SHA-256）。
这不是 npm 暂存或发布，也不改变现有不可变包。离线重复入口：

```sh
node scripts/check-comfyui-boundary.mjs /absolute/offline-proxy /absolute/new-evidence
```

入口导出已提交 ComfyUI 源码到仓外，使用全新缓存、GOWORK=off、GOENV=off、
只读 go.mod/go.sum、file module proxy 和 GOVCS=*:off，运行 build/test 并检查
模块/包闭包没有宿主根 module、宿主 internal 或 replace。Go 校验和数据库在此
离线运行关闭，源码 go.sum 和显式 proxy inventory 分别检查模块与输入字节；
缺少 SDK 必须失败，不能回退本机宿主。真实 ComfyUI/GPU 样本用例仍显式 SKIP。

本候选仍是静态链接适配器：更换此 Go 实现需要宿主 PR、重编并发布宿主新版本。
安装/激活工作流数据包不替换适配器实现，不能据此声称 A→B→A 独立执行更新已通过。
