---
name: canvas-tool-recovery
description: "Choose the right canvas tool, check exact model and asset inputs, and recover from confirmed tool rejections."
metadata:
  label: "画布工具操作与纠错"
  version: "1.0.1"
  domain: planning
  models: []
  scopes: ["canvas"]
  sources: []
---

# 画布操作前检查

1. 先判断交付是否需要修改画布。只读文件、提取信息或在聊天交稿时，读取必要资料后直接回答。
2. 写提案使用当前范围内真实的节点、资产和工作台 ID。选模型用目录同一项的 provider 与 model。创建参考图用已核对的 assetId 和模型所需角色，宿主选择固定引用，除非任务指定必须使用某个已核对的固定图片节点。
3. 优先复用已读回的事实。有不确定的工具参数时，用 docs.get 读取 guide/canvas-agent-tools 的一个 section。part-1 选模，part-2 参考图与生成节点，part-3 脚本来源，part-4 错误回执。字段仍以当前 schema 和回执为准。
4. 收到 executed:false 时，按 repairHint 修正一个明确错误，再准备新的提案。收到等待批准或结果待确认时，按原任务回执核对。保留已经保存的结果和剩余目标。
5. 多项分工时，把缺料、失败或待核对的结果指向具体工单。需要用户补答时，说明缺什么、从哪张节点卡回复；独立且已获授权的分支可以继续。对原回执尚不明确的工单只做核对。报告时列出已确认交付的版本、仍受阻的工单和下一步。只使用当前工具目录实际提供的操作。
