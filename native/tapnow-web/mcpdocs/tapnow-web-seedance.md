# TapNow Web Seedance 2.x 提示词与参数
仅适用 provider=tapnow-web 的 Seedance 2.x；不推广到 TapNow MCP、方舟、ComfyUI 或旧版 Seedance。

## 引用的实际转换
节点 prompt 优先 {{node/真实已连接节点ID}}；也支持 @{节点ID}、匹配当前素材的 @{assetId}。系统先投射为 {{Image 1}}/{{Video 1}}/{{Audio 1}}，Seedance Web 适配器再转成 Image1/Video1/Audio1。裸 @Image1 不参与本项目绑定校验；显示标题、未连接节点和创建步骤别名不能代替真实节点 ID。
手工编号按媒体类型分别计数，并跟随实际输入顺序；优先节点 token 避免重排错配。{{Image 2}} 必须真的对应第二张输入。每份参考明确负责角色外形、场景、风格或运镜；连线与描述两者都需要。

## 模式和参数
先 docs.search({provider:"tapnow-web",model:<当前模型ID>})，读取返回模型文档中的 modes/defaults/fields。模型 ID 可为当前目录列出的 seedance-2.x 家族成员；不可把内部 agent-video-generation-* 路由当作节点 modelId。
settings 使用 provider=tapnow-web、modelId=<目录ID>、tool=<mode.id>、parameters=<当前模式参数>。image_to_video 一张图为首帧；start_end_to_video 两图依序为首尾帧；reference_to_video 多模态参考；video_edit 只在目录允许时使用。时长 duration、比例 aspectRatio、分辨率 resolution、generateAudio、times 等必须按当前字段和联动规则设置；不要把文字里的“8秒/16:9”当成参数设置。不同版本/模式的数量和时长上限以当前运行目录为准，不在本指南复制硬编码能力表。
项目音频参考需要本地 PCM WAV，并同时有图片或视频；视频参考需要本地 MP4。修改普通画布节点与 MCP 生成共享相同校验。

自动模式在仅有一个视频时优先 video_edit，多个视频或视频加图片/音频时优先全能参考；只从当前目录实际允许的模式中选择。单视频也可手动选择全能参考，用视频参考动作、运镜和风格；兼容的手动选择保留。video_edit 的时长与比例按该模式跟随原片。Image/Video/Audio 分别编号，提示词只提到 Image 1 不表示已连接的视频没有提交。上游返回“请改用 Video Edit”时先查看原任务的具体错误，再调整方式；不自动付费重试。

## 建议：参考分工和镜头
推荐组织：参考分工→主体/场景→连贯动作→镜头→光线/材质→声音→保持条件。先查看素材，避免凭编号猜图像内容。8秒镜头可安排建立场景、完成一个主动作、自然结束，不把多段复杂剧情挤进短镜头。
官方示例也会明确不同参考控制分镜、角色、场景或道具；项目适配器的输入语法以本文为准。来源：https://seed.bytedance.com/en/blog/official-launch-of-seedance-2-0/ （官方模型能力示例；不是本项目参数接口）。本指南是写法建议，无质量保证。

## 示例：三张参考图
以下假设已连接三张图：角色、场景、灯光风格，实际8秒通过参数配置。
{{Image 1}} 定义主角的外形、材质和颜色，整段保持一致。{{Image 2}} 定义场景布局。{{Image 3}} 仅参考柔和侧光和色调，不引入其中主体。
一个连续镜头。0–2秒主角位于中央短暂停留，2–6秒缓慢转向右侧并向前移动一小段，6–8秒自然停稳。中景，镜头缓慢推进，主角完整可见。运动有重量感，背景结构稳定。轻微环境声和动作音效，无对白、旁白或背景音乐。主体数量、外形和材质不变，不增加字幕或水印。
实际提交时可把 {{Image 1}} 等替换为 {{node/对应真实节点ID}}。不存在负面提示词字段时把保持条件写在正文，不创建 negative_prompt。先核对完整预算中的 referenceNodeIds、assetIds 和 uploadProviders=[tapnow-web]，再生成；排队/运行只读等待原 execution，不自动重试收费请求。
