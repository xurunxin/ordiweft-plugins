# 渠道专用创作指南

这里的 [1.0.0 源包](1.0.0/source/) 是供离线审核的 `agent-skill` 数据示例。它与 [product-skills](../../../docs/product-skills.md) 分开维护，可按部署需要选择。该示例未登记到官方安装目录，不随产品内容更新。每份指南都含制作方法、风险和 `Quick rewrite` 短节。来源链接中的接口资料用于核对输入和字段，社区示例用于启发构图和叙事。实际调用仍以当前渠道、授权、参数和报价为准。

## 怎样查找

按渠道和精确型号查[审核清单](1.0.0/routes.review.json)。引用最后一段对应 `source/skills/<id>/SKILL.md`。例如要用拼图驱动一段教程，先查 [SkyReels](1.0.0/source/skills/apimart-skyreels/SKILL.md) 的单张有序网格。要把字幕压到已有镜头上，直接用剪辑和排版工具，先核实是否需要新作业。

| 渠道 | 可查的写法 | 输入与验收 |
| --- | --- | --- |
| APIMart 图像 | HY、Muse、MAI 文生图和参考图 | 区分外观、光色和布局来源，核对不同版本的尺寸字段及实际输出数量 |
| APIMart 视频 | Zoe、Seedance 1.0、Seedance 2.5 特殊入口、Midjourney、FLUX 草稿、SkyReels、HappyHorse、万相续写、Muse、Omni | 区分端点、自由参考、原片改动、草稿和续写。草稿、正式化和重新生成分开核价 |
| APIMart 音频 | Flow Music、Suno Sounds | 歌词与风格分开，单次音效与循环分别听尾音和接缝 |
| Higgsfield 图像 | Soul、广告和商品模板、AI Influencer | 确认真实入口是单图、参考改图、角色设定还是多版广告，核对标识和文件数量 |
| Higgsfield 视频 | Happy Horse、Cinema Studio、Genjutsu | 分清视频用途，按镜头检查抓握、遮挡、运动轴线和切点 |
| 百炼、Breeze、豆包语音、IndexTTS | 音色设计、合成、情绪与朗读指导 | 只改当前入口允许的描述。逐字稿、授权声源、音色标识和实际试听分别检查 |
| MiniMax | ElevenLabs Music、可灵数字人、原曲翻唱 | 使用真实驱动音轨，核对使用权、歌词和口型。模型厂商与实际接入渠道分开核实 |
| 豆包音频、火山引擎 | Seed Audio 文字场景、参考、混音与分轨 | 比较当前渠道声明的可用输入与输出，保留音轨及结算回执 |

## 审核与采用

1. 按每份文档最后一个来源核对固定版本的渠道声明，对照实际安装版本。保留 `LICENSE`、`NOTICE` 和文件清单。只有 `runtime: data`、空权限与内容贡献，不包含供应商执行器。
2. 用可信宿主 CLI 核对 `release.json` 和实际打包摘要。下列是原始命令，按仓库约定在无配置文件的 PowerShell 7 中通过 RTK 代理执行。先独立确认 CLI 的 SHA-256 与维护方给出的值一致，输出指向全新路径。

```powershell
node --test tests/channel-guides.test.mjs
& $env:ORDIWEFT_PLUGIN_CLI pack -root examples/plugin-content/channel-guides/1.0.0/source -out $channelArchive
```

测试读取 `ORDIWEFT_PLUGIN_CLI` 和 `ORDIWEFT_PLUGIN_CLI_SHA256` 核对可信工具。缺少其中一项时，实际打包与拒绝覆盖用例会跳过。宿主使用 `TestCreativeChannelGuidesArchive`，把 `ORDIWEFT_CHANNEL_GUIDES_ARCHIVE` 与 `ORDIWEFT_CHANNEL_GUIDES_ROUTES` 指向制品和审核清单绝对路径。可另指定 `ORDIWEFT_CREATIVE_SKILL_ARCHIVE` 核对主包共存。

3. 审核清单不在 ZIP 中。发布、导入、启用和绑定需分别按宿主流程办理。导入前核对 ZIP 校验值，绑定时使用宿主解析出的发布摘要而非 ZIP 校验值。审核清单列出 31 条可选规则，对应 82 个渠道和型号组合。模型名区分大小写，`metadata.models` 中的小写检索词不能替代映射。
4. 仅对需要的型号设置管理员模式绑定，或由管理员合并逐项批准的规则到宿主 `plugin_platform.agent_skill_routing.routes` 并更新修订。保留原有规则和启停状态。路由总量上限 32 条，每条最多 12 个精确型号，同一摘要引用只能出现一次。清空模式绑定会停止继承。更新主包、补充包或渠道时重审重叠项和版本。
5. 核对完整指导及快速改写。映射只提供文字方法，不提升质量评分或开放新执行模式。移除审核映射和相应自动绑定后，新请求恢复原有路线。历史快照保留旧版摘要。
