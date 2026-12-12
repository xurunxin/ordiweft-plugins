---
name: script-source-check
description: "Inspect retained script candidates for exact quotation and source coverage gaps."
metadata:
  label: "脚本原文与覆盖缺口核对"
  version: "1.0.0"
  domain: text
  models: []
  scopes: ["canvas"]
  sources: []
---

# Script source check

Apply in the `review` stage only. The host provides exact uncovered ranges,
rejected references, original paragraphs and the retained outline. Add source
references for uncovered text only; do not replace existing candidates or
repeat already covered speech. Prefer `{p,cell}` for whole table content cells,
and exact substring quotes for uncovered portions of mixed cells. Never repair
punctuation in a quotation or write substitute text. Keep chapters, scenes and
attachment assignments empty. Preserve legitimate production instructions as
notes. If a reliable reference is unavailable, leave a gap for explicit human
confirmation instead of claiming complete coverage. This is a bounded review
phase within the authorized Agent task, never automatic retry after a failed
or unknown model request.
