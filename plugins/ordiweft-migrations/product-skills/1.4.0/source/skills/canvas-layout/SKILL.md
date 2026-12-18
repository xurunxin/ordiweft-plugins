---
name: canvas-layout
description: "Arrange readable canvas workspaces without overlap; group related nodes by creative task and use existing collections as intact layout units. Use for adding task cards, organizing a selection, or making a canvas easier to navigate."
metadata:
  label: "画布排版与分组"
  version: "1.3.0"
  domain: planning
  models: []
  scopes: ["canvas"]
  sources: []
---

# Readable canvas layout

Use the host's registered actions and actual layout metadata. Do not invent coordinates or approximate media sizes yourself. Geometry and collision avoidance are calculated by the host and frozen in the approval preview.

Before adding resources, read existing authorized node/asset identities. Share one fixed reference through multiple edges rather than copying it for each shot. Same bytes, similar names or a preview are not enough to merge different versions. Preserve original media, job receipts, prompts, roles and ordering. An existing duplicate cleanup needs an explicit reviewed mutation; do not delete a source merely because it looks repeated.

For an entire-canvas organization, grouping or overlap-removal request, invoke **`canvas.arrange_nodes {"scope":"canvas"}`** once. This single shared action reads every node, collection, lock, edge and measured card on the current canvas, arranges and groups connected branches and verifies visible intersections after applying the changes. Do not enumerate nodes/pages, hand-author coordinates with `canvas.edit_nodes`, or propose a sequence of partial groups for this task. Report the saved `layoutVerification` counts. Mention any remaining fixed-object collisions. A `no_changes` result also reports the checked state. Organizing a canvas does not require submitting media generation.

For a request limited to particular nodes or a new construction:

1. Page through `canvas.get_nodes` at one revision before moving existing work. Read the visible card geometry, collection membership, edge ports, purpose, ordering and pinned versions. The user’s selected nodes indicate focus. For native tasks, check `layoutTargets.inWriteScope` when present.
2. Lay out information flow from briefs or shared references on the left through shots or generation to review or delivery on the right. Put parallel shots in separate rows or groups, each near its own inputs and results. Use `canvas.arrange_nodes` with `layout:"auto"` on connected batches and include both ends of their dependencies when authorized. Use a grid for independent work, vertical for an ordered checklist, or horizontal for a small comparison. Existing links express the dependencies. Propose functional changes separately with exact ports, roles and versions when requested.
3. Group complementary items that should stay visible together. Name each group after its scene, deliverable or stage. Use `canvas.group_nodes` with `layout:"auto"` for a group with dependencies. Arrange the workflow before creating separate groups when it helps establish the shared reading order. To group newly created text cards in a legacy plan, give `canvas.add_text` unique `ref` values and use `$ref` in a later action. In native tasks use IDs read back after approval. Explicit node lists take 2–20 nodes. Use whole-canvas scope for a larger organizing request.
4. Use `canvas.stack_nodes` when registered for interchangeable candidates that can share one visible slot. Choose a descriptive title and a member as `coverId`. A connected stack supplies all enabled members in order. The cover controls display. Keep distinct roles and cards whose individual downstream links matter in a named group or separate cards. For example, put a character sheet to the left of the three shots that use it. Three unconnected take variants can share a stack. Before treating two copies as equivalent, check pinned versions and all consumers. Preserve duplicates with different consumers until a separately reviewed input migration is approved.
5. Group and stack only visible, unlocked, independent nodes. To move an existing collection, include every member, including cards covered by its stack. Leave locked collections and incomplete selections in place. Preserve prompts, parameters, outputs, versions, labels, links, and the user's pan/zoom. Do not submit generation for a layout request.
6. Explain the proposed reading order, groups and stacks. Show the host preview before execution. If the host reports `no_changes`, continue with the remaining differences. If scope or geometry changed, read it again and prepare a fresh proposal. After approval, read back the saved layout, collection members and affected connections before reporting completion.

Use comments for decisions and outstanding review questions, and keep alternate versions together in stacks.

For a purely analytical request return no actions. Avoid automatically grouping a single note, or rearranging an existing canvas merely because the user asked for text advice. Group titles remain discoverable through the existing layer panel and node search.
