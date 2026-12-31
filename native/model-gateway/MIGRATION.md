# 旧模型与物理渠道迁移对照

本表按原清单顺序记录 59 条声明。56 条普通模型含别名，合并重复 ID 后，四包声明 66 条物理映射。另有 3 个型号只处理原任务。表中「可映射」指本地清单核验和合成转换已通过，实际开启仍需来源、版本、授权、价格、计量与回执兼容检查。没有执行真实供应商生成。

- `jimeng/cli` 与 `minimax-design/subscription` 分属两个订阅空间。方舟的 `volcengine-ark/api` 使用 `ark-api`。表中「图音」和「视频」均为 `minimax-api/api`，分别要求 `minimax-image-audio` 和 `minimax-video` 授权。转写只用独立 minimax-asr 授权。五包基线均为 1.0.0。
- 「默认」列依次写原渠道枚举默认值和原 `input_mode`。没有该字段的模型只列渠道。旧自动节点只能在表中原范围选路。渠道固定时只保留对应一项。范围不明时请保留原节点供核对。原任务操作只用原插件版本、账号及产物。后续新建草稿按实际签发服务处理。
- 新包目标型号沿用旧具体 ID。MiniMax 别名去掉末尾 `-auto`，`seedream-5.5-auto` 和 `seedance-2.5-auto` 分别对应 `doubao-seedream-5-5-261028` 和 `doubao-seedance-2-5-260628`。如一行列出两个标准键，按目标列顺序对应，禁止跨键回退。
- 价格核对以每行的原包版本、旧型号、原计量参数及已有有效产品价表为依据。旧作业沿用冻结价格。新映射要以标准键及计价参数对照用户积分，采购成本按目标渠道独立核验。缺价、成本未知、同档规则冲突不自动开放。别名和同账号的多种模式不增加可用额度。
- 每行保留原字段语义，按 `Translate` 投影后再次校验目标清单；订阅和官方账户分开授权。转换代码见 [视频](video.go)、[图片与语音](image_speech.go)、[旧版图片](classic.go)、[单渠道及音乐](direct.go)、[跨供应商](cross.go) 与 [原范围](legacy.go)。

## [volcengine 2.2.11](../../plugins/ordiweft-migrations/volcengine/2.2.11/source/release.json)

| 旧型号 | 默认 | 目标及权限 | 标准键 | 迁移与参数边界 |
| --- | --- | --- | --- | --- |
| `seedream-5.5-auto` | auto | 即梦、方舟 | `seedream-5.5` | 转具体 5.5，保留 1.5K 与 1:1 |
| `seedance-2.5-auto` | auto · text | 即梦、方舟 | `seedance-2.5` | 转具体 2.5，声音三态 |
| `doubao-seedream-5-5-261028` | auto | 即梦、方舟 | `seedream-5.5` | 按尺寸和拆层或组图能力筛选 |
| `doubao-seedream-5-0-pro-260628` | auto | 即梦、方舟 | `seedream-5.0-pro` | 按尺寸和拆层或组图能力筛选 |
| `doubao-seedream-5-0-flash-260915` | auto | 即梦、方舟 | `seedream-5.0-flash` | 按尺寸和拆层或组图能力筛选 |
| `doubao-seedream-5-0-260128` | auto | 即梦、方舟 | `seedream-5.0-jimeng`、`seedream-5.0-lite` | 即梦档位待证，旧自动需核对 |
| `doubao-seedream-4-5-251128` | auto | 即梦、方舟 | `seedream-4.5` | 按尺寸和拆层或组图能力筛选 |
| `doubao-seedream-4-0-250828` | auto | 即梦、方舟 | `seedream-4.0` | 按尺寸和拆层或组图能力筛选 |
| `doubao-seedance-2-6-261215` | cli · text | 即梦 | `seedance-2.6` | 仅即梦，禁用跨渠道草稿 |
| `doubao-seedance-2-6-flash` | cli · text | 即梦 | `seedance-2.6-flash` | 仅即梦，禁用跨渠道草稿 |
| `doubao-seedance-2-5-260628` | auto · text | 即梦、方舟 | `seedance-2.5` | 保留档位、时长、帧角色和音频 |
| `doubao-seedance-2-5-flash-261115` | auto · text | 即梦、方舟 | `seedance-2.5-flash` | 保留档位、时长、帧角色和音频 |
| `doubao-seedance-2-0-260128` | auto · text | 即梦、方舟 | `seedance-2.0` | 保留档位、时长、帧角色和音频 |
| `doubao-seedance-2-0-fast-260128` | auto · text | 即梦、方舟 | `seedance-2.0-fast` | 保留档位、时长、帧角色和音频 |
| `doubao-seedance-2-0-mini-260615` | auto · text | 即梦、方舟 | `seedance-2.0-mini` | 保留档位、时长、帧角色和音频 |
| `seedance-2.5-final` | 原任务 | 即梦、方舟 | 不进目录 | 仅续作，保持原任务绑定 |
| `seed-audio-1.0` | api · text | 方舟 | `seed-audio-1.0-music` | 仅音乐能力 |
| `doubao-seed-audio-1-5-261128` | api · text | 即梦、方舟 | `seed-audio-1.5-jimeng`、`seed-audio-1.5` | 计量待证，分轨留原任务 |
| `kling-4.5-preview` | cli | 即梦 | `kling-4.5-preview` | 预览独立，草稿留原渠道 |
| `kling-4.5-preview-final` | 原任务 | 即梦 | 不进目录 | 仅续作，保持原任务绑定 |
| `happywan` | cli · text | 即梦 | `happywan` | 保留普通或 Prime 及素材模式 |

## [minimax 2.2.10](../../plugins/ordiweft-migrations/minimax/2.2.10/source/release.json)

| 旧型号 | 默认 | 目标及权限 | 标准键 | 迁移与参数边界 |
| --- | --- | --- | --- | --- |
| `speech-2.8-hd` | api | 图音 | `speech-2.8-hd` | 保留原音色，数字 channel 为声道 |
| `speech-2.8-hd-auto` | auto | Design、图音 | `speech-2.8-hd` | 保留原音色，数字 channel 为声道 |
| `speech-2.8-turbo` | api | 图音 | `speech-2.8-turbo` | 保留原音色，数字 channel 为声道 |
| `speech-2.8-turbo-auto` | auto | Design、图音 | `speech-2.8-turbo` | 保留原音色，数字 channel 为声道 |
| `speech-2.6-hd` | api | 图音 | `speech-2.6-hd` | 保留原音色，数字 channel 为声道 |
| `speech-2.6-hd-auto` | auto | Design、图音 | `speech-2.6-hd` | 保留原音色，数字 channel 为声道 |
| `speech-2.6-turbo` | api | 图音 | `speech-2.6-turbo` | 保留原音色，数字 channel 为声道 |
| `speech-2.6-turbo-auto` | auto | Design、图音 | `speech-2.6-turbo` | 保留原音色，数字 channel 为声道 |
| `music-3.0` | api | 图音 | `music-3.0` | 默认纯音乐 |
| `music-3.0-auto` | auto | Design、图音 | `music-3.0` | 默认有人声 |
| `voice-design` | api | 图音 | `voice-design` | 私有音色仍限定原账号 |
| `voice-design-auto` | auto | Design、图音 | `voice-design` | 私有音色仍限定原账号 |
| `MiniMax-H3-Image` | api | 图音 | `MiniMax-H3-Image` | 保留速度档，订阅限一张 |
| `MiniMax-H3-Image-auto` | auto | Design、图音 | `MiniMax-H3-Image` | 保留速度档，订阅限一张 |
| `MiniMax-H3-Image-Highspeed` | api | 图音 | `MiniMax-H3-Image-Highspeed` | 保留速度档，订阅限一张 |
| `MiniMax-H3-Image-Highspeed-auto` | auto | Design、图音 | `MiniMax-H3-Image-Highspeed` | 保留速度档，订阅限一张 |
| `MiniMax-H3` | api · text | 视频 | `MiniMax-H3` | 新再生成草稿仅官方视频账号 |
| `MiniMax-H3-auto` | auto · text | Design、视频 | `MiniMax-H3` | 新再生成草稿仅官方视频账号 |
| `MiniMax-H3-Highspeed` | api · text | 视频 | `MiniMax-H3-Highspeed` | 独立速度档与画质 |
| `MiniMax-H3-Highspeed-auto` | auto · text | Design、视频 | `MiniMax-H3-Highspeed` | 独立速度档与画质 |
| `MiniMax-H3-Lite` | api · text | 视频 | `MiniMax-H3-Lite` | 独立速度档与画质 |
| `MiniMax-H3-Lite-auto` | auto · text | Design、视频 | `MiniMax-H3-Lite` | 独立速度档与画质 |
| `MiniMax-H3-Max` | api · text | 视频 | `MiniMax-H3-Max` | 5–15 秒，扩写模式独立校验 |
| `MiniMax-H3-Max-auto` | auto · text | Design、视频 | `MiniMax-H3-Max` | 5–15 秒，扩写模式独立校验 |
| `MiniMax-H3-Regeneration` | 原任务 | 视频 | 不进目录 | 仅续作，保持原任务绑定 |
| `nano_banana_2_flash` | subscription | Design | `nano_banana_2_flash` | 版本待证，与 APIMart 隔离 |
| `nano_banana_2` | subscription | Design | `nano_banana_2` | 版本待证，与 APIMart 隔离 |
| `midjourney-8.2` | subscription | Design | `midjourney-8.2` | 独立四图，与拼图隔离 |
| `elevenlabs-music-v2` | subscription | Design | `elevenlabs-music-v2` | 仅原渠道及原能力 |
| `asr-1.0` | api | minimax-asr/api | `asr-1.0` | 仅管理员选定转写入口 |
| `happywan` | subscription · reference | Design | `happywan` | 保留普通或 Prime 及素材模式 |
| `happywan-prime` | subscription · reference | Design | `happywan-prime` | 保留普通或 Prime 及素材模式 |
| `wan3.0-video` | subscription · text | Design | `wan3.0-video` | 保留分辨率与输入视频计量 |
| `wan3.0-video-prime` | subscription · text | Design | `wan3.0-video-prime` | 保留分辨率与输入视频计量 |
| `kling-v3-omni-video` | subscription · text | Design | `kling-v3-omni-video` | 仅可验证的文生及参考图交集 |
| `kling-avatar` | subscription | Design | `kling-avatar` | 仅原渠道及原能力 |
| `seed-audio-1.0` | subscription | Design | `seed-audio-1.0-speech` | 仅语音能力 |
| `music-cover` | subscription | Design | `music-cover` | 仅原渠道及原能力 |

## 跨供应商状态

| 对照 | 可路由的交集 | 保留单渠道或待证 |
| --- | --- | --- |
| 一期 HappyWan、H3、Speech、Seedance 2.5、Seedream 5.5 | 原键、原别名、原三态及新物理渠道 | 尾帧输出、透明背景、音色与素材权限按具体实现筛选 |
| Seedream 4.0、4.5、5.0 Lite、Pro、Flash | 逐档比对分辨率、像素取整及参考图数量 | Lite 不推断即梦同档。拆层、组图和自定义像素无法无损表达时只留原能力 |
| Seedance 2.0、Fast、Mini、2.5 Flash | 2.0 跨厂 4–15 秒，2.5 Flash 按参考、首尾帧、编辑和延长区分 | 排除人脸专用模式、不可用分辨率及原任务续作 |
| H3 Image、Image Highspeed、视频 Max | 图片数量、提示词优化或视频时长与分辨率均可匹配的部分模式 | 视频 Highspeed、Lite 和 Music 3.0 只在两套 MiniMax 插件之间比较 |
| Qwen Image 3.0、Pro | APIMart 与百炼按 1K、2K 正方形精确映射。0–3 张参考，1–6 张输出，显式保留提示词改写 | 自适应及非正方形像素不猜测。代理改写不支持参考图 |
| Wan 2.7 Image、Pro | 百炼最多 9 张参考，APIMart 最多 10 张。普通最多 4 张输出，组图最多 12 张 | 4K 仅限 Pro 无参考非组图。框选与配色留 APIMart |
| Wan 3.0 Video、Prime | 分开普通和 Prime，交集 2–30 秒。保留默认分辨率和音频开关 | 百炼只接图像参考。文档、视频编辑、自动时长不推断为通用模式 |
| 可灵 3 Omni、4、4 全能参考、4.5 预览 | 独立键。保留音频、画质、时长默认值及素材角色 | 原声、主体音色及中间帧无对应字段时排除该候选。Flash、正式片保持独立 |
| APIMart Gemini 与 Nano Banana | 5 组已声明的计费变体分别按 `api`、`api-official`、`api-extended` 审核。所有均付费，扩展接口禁用内部自动回退 | Design 品牌名不足以证明版本。Midjourney 分图与拼图保持独立。其他来源未核实不合并 |

原清单或渠道发生变化后，重新运行 [隔离验证](README.md#隔离验证)。`TestMigrationCoverage` 逐条检查旧枚举及四包声明，`TestPhysicalMapping` 核对旧路由与物理 ID，`TestPinnedManifests` 验证每条可接受投影的目标字段和枚举。
