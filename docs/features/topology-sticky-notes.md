# Topology Sticky Notes

In **Harness Topology**, choose **Add Note**, type plain multiline text and choose **Done** (or click outside). New notes appear near the current viewport center in yellow at 14 px. Escape discards the current edit; cancelling a blank draft never creates an empty project object.

Click a sticker to select it, double-click its body to edit, or use its compact controls for text editing, 10–32 px font size, yellow/blue/green/pink backgrounds, duplication and deletion. A duplicate gets a new ID and a 25-world-unit offset. Deletion uses the existing browser-confirmation convention. Textareas retain native text selection, Ctrl+A and local text undo; completed edits use the ordinary project history.

## Model and persistence

`HarnessProject.topologyNotes?: TopologyStickyNote[]` stores only `id`, `text`, `x`, `y`, `fontSize`, `color`. Positions are topology world coordinates. Missing collections remain absent; schema-4 and existing schema-5 projects remain valid without a migration/version bump. Native save, Save As, reopen, autosave and project clones retain the annotations. No component, conductor or connection identities change.

The data module centralizes limits and appearance defaults: 100–400 world-unit sticker width, 14 px initial font, 10–32 px font controls, 10,000 characters per note, 500 notes, and the same ±1,000,000 coordinate range used by native component layouts. Malformed note data is rejected visibly on project load/save; missing/duplicate annotation IDs are regenerated independently of electrical IDs. Imported calculated dimensions/HTML fields are discarded.

## Rendering and interaction

`TopologyNotesLayer` is an HTML layer inside the existing scaled `.canvas`, above topology components and connections. It owns temporary selection, edit drafts, pointer drag preview and measured sizes. It does not introduce another viewport, pan state, grid or undo stack.

CSS intrinsic width, normal-flow text, `white-space: pre-wrap` and `overflow-wrap: anywhere` determine actual layout. A matching text mirror sizes the textarea during editing, including trailing line breaks. `ResizeObserver` reports actual unscaled DOM width/height for content bounds; neither size nor rendered markup enters project data. Zoom scales the entire sticker once. The existing topology zoom limits (25–125%) remain unchanged; coordinate helpers also cover 200% for future viewport ranges.

Header dragging converts pointers through the authoritative viewport/world transform and reuses grid snapping with temporary Alt bypass. Drag preview and typing never write to the project. Pointer-up/Done publishes one normal project update; cancelled gestures do not create history/autosave entries. Relative component/connector geometry remains untouched. Measured notes extend dynamic workspace bounds and participate in existing Fit to View. Observers, pointer capture and outside-click listeners are cleaned up when notes/layers are removed.

The editor preview's existing Graphviz request is keyed by its serialized rendering inputs, so annotation-only edits and their undo/redo never re-run Graphviz. This changes no layout rules or rendering payload semantics.

## Export separation

Sticky notes are editor-only engineering annotations. Harness Notes remain the separate existing report-visible field. Notes do not enter shared report models, HTML/PDF, Harness Schematic/Diagram SVGs, BOM CSV, Connection Mapping, Onshape CSV or WireViz YAML. Only the native project contains them. No backend, external preview service or dependency is added.

## Verification

- Model/geometry tests cover creation, stable IDs, all colors, Unicode/multiline text, optional schema compatibility, native round trips, cloning, validation, dimensions exclusion, duplication and coordinate behavior at 50/100/200%.
- Export regression tests compare full report models, HTML/PDF definitions, BOM/Onshape CSV and WireViz YAML before and after adding distinctive private note text; outputs are identical while native save retains the notes.
- Production Chrome uses actual DOM geometry to verify compact/long/wrapped/unbroken/multiline content, shrinking, font changes, draft cancellation, safe text, local textarea undo, outside-click commits, drag at 50/100/125%, snapping/Alt, pan/wheel/fit/resize, 60 measured notes, autosave/history, native reopen and actual HTML/PDF/BOM/Onshape/WireViz downloads. Note-only operations generate zero Graphviz render requests.

Notes do not attach semantically to a connector: they stay at freely chosen world coordinates when connectors are rearranged. The current topology's zoom limits and scrolling conventions are preserved.
