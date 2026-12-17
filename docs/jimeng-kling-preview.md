# 即梦 Kling 4.5 Preview 核价与开放条件

2026-12-16 核对。[即梦短剧 12 月 15 日公告](https://www.sina.cn/news/detail/5376184259969488.html)列出文生视频、首帧、尾帧、首尾帧和最长 45 秒。公告只给出限时低至 12 积分/秒。[工作室](https://jimeng.jianying.com/ai-tool/novel)横幅标注限时 5.6 折，[积分规则](https://lf26-cdn-tos.draftstatic.com/obj/ies-hotsoon-draft/dreamina/bbb8a810-1fd5-4962-a24a-9b01acd3dec4.html)没有按规格拆价。不能由此推算原价、账号价或人民币成本。

| 规格 | 5 秒 CLI 核价 | 当前处理 |
| --- | --- | --- |
| 480p 样片 | 模型不可用 | 未知，禁止提交 |
| 1080p 直接生成 | 模型不可用 | 未知，禁止提交 |
| 原样片转正片 | CLI 未声明 Kling 票据协议 | 不提供入口 |

[官方安装入口](https://jimeng.jianying.com/novel-cli)指向 1.0.22，Windows amd64 ZIP 与包内 checksums.txt 一致。解包后的 EXE SHA-256 为 4c35fde2119f88043bebec77ffb562c48fb4b5f0d347c123c4aafcc74decc5d9。未替换线上 CLI。1.0.22 和渠道侧 1.0.16 的个人空间目录中均仅有 kling_4.0。1.0.22 对候选键 kling_4.5 的描述和 kling_4.5_preview 的积分预估均返回 INVALID_ARGUMENT。该结果仅代表检查时的空间和目录。

## 只读重查

在 PowerShell 7 无配置会话中，从已校验的安装包取得 CLI 绝对路径和受信任的 EXE 摘要。指定授权空间，个人空间为 0。以下命令不创建节点。两档均有实时价格时退出码为 0，有未知项时为 2。

~~~powershell
& $exe model list --type video --team-id 0 --full -j
& $exe generate-video --help
rtk proxy node scripts/quote-jimeng-kling.mjs $exe $sha 0 5
rtk proxy node scripts/quote-jimeng-kling.mjs $exe $sha 0 45
rtk proxy node --test channels/ark-jimeng-channel/*.test.mjs examples/plugin-projects/ark-jimeng/test/catalog.test.mjs
rtk proxy node scripts/registry.mjs check
~~~

## 接入边界

- 插件中的 kling-4.5-preview 是内部标识。先由 model list 唯一匹配 Preview 名称，再以 model describe 校验同一空间、模型键、比例、时长和分辨率。当前候选的 3–45 秒和四种画幅是本地限制，实际可用范围取与目录的交集。目录变更后须复核键名、样片是否独立、最短时长、比例和提示词上限，再决定是否移除 hidden。
- 仅在 CLI 明确列出对应规格时使用分辨率区分样片、正片。1.0.22 的 generate-video 帮助只对 Seedance 2.5 声明 --draft，不能推断 Kling 使用相同的转正参数和有效期。单独的 node create 可设首尾帧，当前 generate-video 无对应参数，禁止用普通参考图代替。
- credit estimate 必须返回同空间、同模型且输出和计费秒数一致的 available 报价。平台使用 JIMENG_CREDIT 总额，按原规格和模型键绑定 60 秒，沿用 credit get 校验余额。每秒均价只用于本次核对。未知金额不记零，不回退到方舟或 Kling 4.0，不将预估作为实扣。
- 开放前需要独立授权的真实生成验收，分别核对两档输出、任务回执和积分明细。当前仅验证了真实目录拒绝和合成成功路径。未执行生成、转正、打包发布或部署。
