---
name: workflow-finished-video
description: "广告视频、宣传片、短剧、音乐视频、口播、字幕、配音、配乐、混音、剪辑、合成与导出。复用现有素材处理声画衔接，规划从镜头到完整成片。Video production, editing, captions, music video."
metadata:
  label: "短片剪辑、配音与成片交付"
  version: "1.1.0"
  domain: planning
  models: []
  scopes: ["canvas"]
  sources: ["https://github.com/MiniMax-AI/MiniMax-H3/blob/d21241f0a4b3acbb34c97dae47fa417b7065e438/skills/h3-prompt-writing/SKILL.md", "https://help.aliyun.com/zh/model-studio/wan3-video-generation-prompt-guide", "https://github.com/shinshin86/comfy-agent/blob/9af679836b047992709ab935a735cf00fd1aa6ea/docs/minimax-h3-prompting.md", "https://github.com/remotion-dev/skills/blob/95b307d6c8b2de01548b5c8f8a1e396c18c83bbd/skills/remotion-best-practices/SKILL.md"]
---

# 短片剪辑、配音与成片交付

确认交付成片、独立镜头、工程或方案。盘点视频、静帧、旁白、音乐、片尾和缺口。给实拍加字幕、变速或剪接时优先本地编辑。单镜交付按需简化。

## 按可用素材建立时间线

- 以场次和实际时码设定入点、出点、画面事件、对白、声音及字幕。口播由真实语音时长倒推镜头，音乐卡点先标节拍，画面驱动时保留旁白空间。估计读速只作暂排，不能冒充实测时长。社区的声画分轨方法用于检查同步，不触发额外操作。
- 对每个缺口分别选择已有片段、静帧加可控运动、单镜生成、原片编辑或多镜头生成。把难以一次完成的镜头拆到可独立验收的范围。先核所有必需镜头和中间图的同单位费用，比较生成一次长镜与可复用短镜的成本、剪点可控性和单镜返修代价。没有要求时不追加付费试片。
- 先产出限制后续步骤的素材，使用已确认的真实版本。首尾帧、角色、动作和音色分别绑定到支持的入口。成片需要精确对白时检查逐字、口型与说话人。模型原生声音够用就保留，另配旁白或音乐时避免双声和歌词争抢，检查是否支持关闭原声或调整混音。
- 在可用的合成或剪辑工具中按时间线拼接，调整转场、节奏、响度和字幕安全区。例，片头 2 秒、主体 6 秒、片尾 2 秒用硬切可得 10 秒。若两个接点各重叠 0.25 秒则只剩 9.5 秒，先补足可用素材或改切点再导出。交付前检查帧率换算和音频尾部。

## 落到实际工作台

核对项目与来源版本，避免重复建项。动效用 motion，剪接、声音和字幕用 sequence，排期用 schedule。交付前用 workbench_review 核对存档与缺镜。分镜直剪须对照分镜、剪辑和 shotTiming。通过宿主工具如 sequence_browser_export 导出。计划、提交、编码或上传都不足以证明交付，须取得可回读原件。

动效用 motion.validate 查结构空档和素材，按需在 workbench.review 启用 continuousPicture。复核 blend、threeD 遮挡、调速与 Shader。用原件导出，移交工程可打包带素材 ZIP。

## 一条成片的验收

逐项验收原件的尺寸、时长、可播放性、黑帧、接点、字幕、品牌、音量和声画同步。局部修复后复查相邻切点。保留原版本和成品回执，逐一对应用户要求。缺渲染能力或可核对文件时说明缺口，独立片段、工程或镜头表不能冒充完整成片。
