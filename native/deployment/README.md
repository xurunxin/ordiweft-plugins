# 原生部署组件

`runtime-assets.json` 仅声明经过审核、需要随镜像发布的运行时脚本。每个条目指定配套 Go 模块、模块内相对路径和文件原始字节的 SHA-256。输出保留文件名，固定放到现有的 `/opt/ordiweft/scripts/`。只将生产脚本列入清单，不包含测试和安装钩子。

修改脚本时同步审查并更新清单摘要和模块版本。设置 GOWORK=off 并准备固定的文件模块仓库，在宿主根目录运行 `go test ./cmd/ordiweft-runtime-assets` 和 `go run ./cmd/ordiweft-runtime-assets -out <新目录>`。发布时使用固定版本和已验证的模块缓存。构建工具只复制验证通过的脚本，不执行脚本，不启用插件。
