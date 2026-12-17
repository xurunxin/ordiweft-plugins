---
name: script-table-structure
description: "Bind ordered document and table batches to exact script body references."
metadata:
  label: "脚本表格与正文整理"
  version: "1.0.0"
  domain: text
  models: []
  scopes: ["canvas"]
  sources: []
---

# Script table and body batches

Apply in the `body` stage only. Reuse the retained outline and source-order
scene hints. Chapters and scenes must be empty in the returned addition.
Process every supplied paragraph in order. Table cells are script content,
not disposable attachments: bind every shooting/broadcast cell with `{p,cell}`
to action, narration, dialogue or caption in its original shooting scene.
Production tables and explanatory rows can be kept as a single full-row note
reference `{p}` instead of expanding each column into a separate note.
For mixed interview questions and answers, use exact substrings to separate
notes from actual speech; preserve malformed quotes as source data rather than
silently repairing punctuation. Reference only the current batch's paragraphs
and listed attachment identifiers. Reuse known entity IDs, never overwrite
retained entities. All output remains a candidate until whole-task approval.
