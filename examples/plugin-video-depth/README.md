# 图片与视频转深度

在画布空白处右键，从「图像工具」选择「图片转深度」，或从「视频工具」选择「视频转深度」。也可以按节点名称搜索。连接一份同类素材或一个固定版本，再选择 Depth Anything V2（DA2）或 Depth Anything 3（DA3）的已开启模型、处理分辨率和灰度方向。图片输出灰度 PNG，视频输出静音灰度 MP4。两种结果都可在画布预览、下载、固定版本和连线。

## 构建独立安装包

在源码机器上运行 PowerShell 7。包包含受信进程插件、专用 GPU 服务源码、权重下载器、模型校验清单和帧对齐检查脚本。标准包提供六个检查点，默认启用 DA3 Small、DA3 Base 和 DA2 Small。DA3 Large 1.1、DA2 Base 和 DA2 Large 的图片、视频开关默认关闭，可在「渠道与模型」中分别开启。启用前按模型卡片上的许可说明确认用途。权重在部署时下载，保存在仓库、安装包和镜像之外。

```powershell
pwsh -NoProfile -File scripts/package-video-depth.ps1 -OutDir ./release-video-depth -TargetOS linux
# 只安装三个默认开启的检查点时使用 -Models small,base,da2-small
```

可选目标为 Linux 或 Windows amd64。输出目录须为新目录，生成 ZIP 及其 SHA-256 文件。解压后，将 `video-depth/` 放入 Ordiweft 的 `data_dir/plugins/` 或 `-plugins-dir` 指定目录。Linux 上执行 `chmod +x video-depth/provider`。宿主通过 `plugin.json` 校验可执行文件的 SHA-256。0.4.0 需要支持图片与视频 `toolAction`、`defaultDisabled` 和 `cooperativeCancel` 的 Ordiweft 构建。

## 部署 GPU 服务

在同一主机运行适配器和 GPU 服务。原生部署默认监听回环。容器部署可用下文的独立 GPU 容器。运行用户需能读取权重、执行 GPU 计算，以及写入并清理独立的临时目录。

在解压后的包根目录创建 Python 3.12 虚拟环境。安装支持 CUDA 12.8 的 NVIDIA 驱动，使用以下版本的 PyTorch。使用启动 GPU 服务的同一 Python 环境运行安装命令。

```powershell
python -m pip install torch==2.8.0 torchvision==0.23.0 --index-url https://download.pytorch.org/whl/cu128
python -m pip install -r gpu-worker/requirements.txt
git clone https://github.com/ByteDance-Seed/Depth-Anything-3.git depth-anything-3
git -C depth-anything-3 checkout --detach 3d835ec1a5802d64a8b8b15f817a1ab54809bfe4
git clone https://github.com/DepthAnything/Depth-Anything-V2.git depth-anything-v2
git -C depth-anything-v2 checkout --detach a561b849ebae10a6f5ef49e26c83cbbcd36c71bf
```

部署时以 GPU 服务运行用户执行以下命令，下载标准包的六个官方权重。通过 `--models` 指定打包时选择的同一组检查点。下载器读取包内 `gpu-worker/models.json` 固定的下载地址和 SHA-256，校验通过后写入目标路径。已有权重通过校验后直接复用。离线环境可提前执行同一命令，将权重目录带到部署主机。

```powershell
python gpu-worker/download_weights.py --weights-dir weights --models small,base,large,da2-small,da2-base,da2-large
```

| 模型 | `-Models` 标识 | 默认开关 | 权重许可 |
| --- | --- | --- | --- |
| DA3 Small | `small` | 开 | Apache 2.0 |
| DA3 Base | `base` | 开 | Apache 2.0 |
| DA3 Large 1.1 | `large` | 关 | Apache 2.0。可按许可条款商用，分发时须保留所需声明。 |
| DA2 Small | `da2-small` | 开 | Apache 2.0 |
| DA2 Base | `da2-base` | 关 | CC BY-NC 4.0。仅限非商业使用。 |
| DA2 Large | `da2-large` | 关 | CC BY-NC 4.0。商用须另获权利人授权。 |

固定权重的许可见 [DA3 Large 1.1 模型卡](https://huggingface.co/depth-anything/DA3-LARGE-1.1/blob/0e109ae307c5982f319a67cf6f9f99ccdc0ec97c/README.md) · [DA2 Base 模型卡](https://huggingface.co/depth-anything/Depth-Anything-V2-Base) · [DA2 Large 模型卡](https://huggingface.co/depth-anything/Depth-Anything-V2-Large)

GPU 服务在就绪前再次校验权重。模型首次使用时加载，每次在 GPU 上驻留一个模型。

通过进程环境向 Ordiweft 和 GPU 服务注入同一个随机的 `VIDEO_DEPTH_TOKEN`，至少 32 个 ASCII 字符。在各自的服务管理器中指定固定安装目录、运行用户和重启策略。GPU 服务重启后，新的请求走现有队列，已中断作业须由用户查看回执。

```powershell
python gpu-worker/worker.py --upstream depth-anything-3 --da2-upstream depth-anything-v2 --weights-dir weights --models small,base,large,da2-small,da2-base,da2-large --port 28743
```

`--models` 和 `--port` 应与构建包时的选择相同。只需提供已启用模型对应的上游源码目录。启动服务后，在另一个终端运行健康检查，HTTP 204 表示权重校验与 CUDA 探测已完成。

```powershell
python -c "from urllib.request import urlopen; print(urlopen('http://127.0.0.1:28743/healthz').status)"
```

重启 Ordiweft 后，在「渠道与模型」启用插件，将凭据映射到服务端环境变量 `VIDEO_DEPTH_TOKEN`。上传大样片时，将 `max_upload_mb` 设到足以读取原文件。

### 独立 GPU 容器

插件用 `-worker-host` 指定的固定服务名连接。容器名带版本号或重建网络时，在应用共用的 Docker 网络上保留 `--network-alias ordiweft-video-depth-worker`，Compose 用该网络的 `aliases`。从实际运行的后端容器访问 `http://ordiweft-video-depth-worker:28743/healthz` 应返回 204。只在 GPU 容器内访问 localhost 无法验证宿主解析。检查时无需提交转换任务。

为 Linux 宿主插件打包时传入 `-WorkerHost ordiweft-video-depth-worker`。先按上文准备部署时下载的权重和固定版本的两个上游源码目录。包内 Dockerfile 默认使用 CUDA 12.6 的 PyTorch wheel，目标 GPU 架构须受所选 wheel 支持。CUDA 算力低于 7.0 时使用 FP32 推理。

```powershell
docker build -t ordiweft-video-depth:0.4.0 gpu-worker
docker run -d --name ordiweft-video-depth-worker --network <ordiweft-private-network> --gpus all --restart unless-stopped --env-file <private-env-file> --mount type=bind,source=<weights>,target=/weights,readonly --mount type=bind,source=<da3-source>,target=/da3,readonly --mount type=bind,source=<da2-source>,target=/da2,readonly ordiweft-video-depth:0.4.0 --listen 0.0.0.0 --upstream /da3 --da2-upstream /da2 --weights-dir /weights --models small,base,large,da2-small,da2-base,da2-large
```

在私有环境文件内提供 `VIDEO_DEPTH_TOKEN`，同值在 Ordiweft 插件凭据中配置。GPU 服务只与应用容器共享受信的 Docker 网络，运行命令无需发布宿主机端口。将权重只读挂载，并确认容器用户 `10001:10001` 可读取。先检查容器内健康接口，再启用插件。

## 队列、取消和输出

- 图片和视频共享调度后台的「视频转深度」插件队列，默认并发为 1，最多等待四个任务。单个 GPU 服务每次执行一个任务，后台并发使用默认值。节点显示队列位置，可在提交前取消排队。
- 运行中的取消作用于该次作业。读取、推理批次之间和编码阶段检查取消，GPU 工作退出前保持执行槽。转换中止后会丢弃临时文件，保留此前已完成的视频版本。
- 图片接受单张 PNG、JPEG、WebP，文件上限为 47 MiB，像素上限为 16777216，画幅范围为 1:4–4:1。按 EXIF 方向处理，输出为 8 位灰度 PNG。
- 视频处理上限为 47 MiB、30 秒、900 帧和 5 亿个缩放后像素，取最先达到的一项。接受帧显示时间递增、旋转元数据为零的兼容 MP4 或 QuickTime 视频，画幅范围为 1:4–4:1。
- 节点参数菜单中的「处理分辨率」提供 1280、960、640、480 px 四档长边上限，默认 1280 px。转换时按原画幅缩小。视频输出尺寸取偶数以兼容 H.264。四档分别使用 322、266、210、168 px 的推理长边。降档能缩短 GPU 推理耗时，也可能损失边缘和小物体细节。
- 输出为静音灰度 H.264/yuv420p MP4，按原显示时间逐帧写入，默认近白远黑。DA3 使用 12 帧窗口和 4 帧重叠。相邻窗口按重叠帧深度比例对齐后融合。DA2 对每帧独立推理，可能出现帧间深度波动。两个系列都用整段视频的深度范围统一映射灰度。

升级到 0.4.0 时，请用同一安装包中的插件和 GPU 服务文件一起更新。既有视频节点的模型 ID 保留，新增的图片模型 ID 带 `image-` 前缀。

```powershell
python gpu-worker/check_alignment.py source.mov depth.mp4
```

对齐检查使用 FFprobe 对照全部帧的显示时间戳和视频轨道时长。GPU 服务日志记录实际推理和输出尺寸、模型加载、GPU 前向、推理墙钟、CUDA 峰值分配和编解码耗时。Spool 文件及服务凭据存放在部署环境，提交验收证据时仅保留脱敏的时间和媒体指标。
