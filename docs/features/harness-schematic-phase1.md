# WireForm — Harness Schematic, Phase 1

**Status:** Phase 1 implemented and verified
**Scope:** Simplified harness topology, interactive layout, and persistent diagram geometry
**Future phases:** Assembly components and export (Phase 2); dimensions (Phase 3)

Phase 2 assembly overlays and report integration are now implemented; see
[`harness-schematic-phase2.md`](harness-schematic-phase2.md). The restrictions below
describe the original Phase 1 scope.

## 1. Purpose

Add a **Harness Schematic** view alongside the existing **Harness Topology** view. It should provide a clear, simplified, free-form representation of how a harness connects its connectors, in the style of an assembly/topology drawing rather than an electrical pin-by-pin schematic.

The schematic is **derived from the existing harness design**. It is not a second independent harness editor. Users may rearrange the diagram, but must not create, delete, or alter electrical connectivity from this new view in Phase 1.

### Primary visual language

- Each connector is a rectangular **box**, labeled with its existing reference designator (for example, `J1`); a short descriptive label may be shown when available.
- A wire, cable, or bundle is represented as **one simplified connection**, independent of its conductor/pin count.
- Connections are straight line segments between connector boxes and, where justified, junctions.
- For connections to multiple destinations, show separate paths or a branching connection according to the **actual grouping information** in the harness model.
- A junction can be moved for legibility. Its drawn position is not automatically a real-world breakout location.
- Diagram orientation and element positions are **free-form**; do not constrain users to a fixed left-to-right flow.

Simplified conceptual example:

```text
                      +------+
                +-----|  J2  |
                |     +------+
+------+        o
|  J1  |--------+-----+------+
+------+        |     |  J3  |
                |     +------+
                |
                +------------+------+
                             |  J4  |
                             +------+
```

This ASCII art is illustrative only: the actual layout may use different coordinates and a mixture of direct lines and true/shared-group branch junctions.

## 2. First action: inspect the existing code

**Do not guess WireForm's current type names, component hierarchy, or persistence conventions.** Before modifying code, inspect the actual branch and identify:

1. The canonical harness/connector/wire/cable/bundle model, including how nested bundles, conductor ownership, and source/destination relationships are represented.
2. The code producing the Harness Topology view and its interaction model (dragging, coordinate transforms, zoom, pan, grid, selection).
3. Existing stable identifiers or canonical references for connectors, physical groups, and individual connections.
4. The JSON save/load/autosave, undo/redo (if any), migrations/defaults, and WireViz YAML export paths.
5. The existing tabs/navigation, view-level state, test conventions, and layout libraries already used by the repository.

Then choose an implementation aligned with the actual architecture. The types and file layout below are **conceptual**, not mandates to introduce duplicate classes or dependencies.

Provide a short architectural summary in the implementation report explaining the chosen integration points, including any limitations of inferred physical topology.

## 3. In scope — Phase 1

### 3.1 A separate view

- Add a clearly named **Harness Schematic** view/tab in the appropriate existing navigation.
- Keep the current Harness Topology view unchanged in behavior and geometry.
- Render an editable **diagram layout** with **read-only connectivity**.
- Show the same underlying connectors and connectivity represented by the current harness model; do not maintain a separate copy of electrical connections.

### 3.2 Canonical connector nodes

- One box per relevant connector, labeled with the existing connector reference (`J1`, `J2`, etc.).
- Connector IDs in the derived graph must be stable across rebuilds and project save/reload.
- Include unconnected connectors where they are present in the harness design, so an incomplete project is not misleadingly shown as complete.
- Give connector boxes reasonable size, padding, readable text, and visible line attachment points.
- Do not expand individual pins or render per-pin wires in this view.

### 3.3 Connection grouping rules (critical)

The key requirement is **one schematic connection per meaningful physical/logical connection group**, not one stroke per conductor. Derive these groups from actual harness relationships.

Use the following precedence when possible:

1. **Known physical cable:** Prefer the outer relevant cable grouping; hide the individual conductors inside it. If multiple wires within a cable reach several connectors, treat it as one shared cable group with multiple terminal endpoints.
2. **Known physical bundle:** Use a bundle grouping for wires not already represented by an enclosing physical cable group. Avoid separately drawing each nested member as a duplicate connection.
3. **Standalone wire:** Show a single line for one standalone wire. Multiple standalone wires between exactly the same connector endpoints *may* be aggregated for readability **only if** the representation makes it explicit that this is a logical grouping rather than a physical cable. Do not silently claim they are bundled.
4. **Independent groups:** Two distinct cables/bundles between the same two connectors must remain two distinct schematic connections, even though they share endpoints.
5. **Mixed or ambiguous containment:** Never lose conductors, duplicate the same group, or invent physical structure. Use an explicit logical/fallback connection and, when useful, a diagnostic or explanatory indicator.

If the current data model cannot reliably identify physical membership, prefer a conservative, honest representation. Do not reconstruct physical breakout geometry from pin mappings alone.

Use source-model IDs and membership/provenance references to track what each rendered connection represents; do not save a parallel editable electrical graph.

### 3.4 Direct and branched topologies

- **1:1:** A physical group with two connector endpoints is one connection line between those connectors.
- **1:n within one shared physical group:** Show a common connection with one or more junctions leading to its connector endpoints. The junction geometry may be inferred for legibility; it does **not** imply a verified physical breakout position.
- **1:n through independent physical groups:** Show independent connections from the connector, **not** a fabricated shared-cable junction.
- **Unknown grouping:** Use a visibly logical abstraction instead of implying a physical common trunk.
- Handle multi-branch and non-tree cases without crashing; prefer a comprehensible fallback and documented limitation to silently omitted or falsely deduced connections.
- Handle disconnected connectors, partially defined connections, and malformed/incomplete references gracefully.

A junction generated solely for rendering should carry a semantic flag such as `inferred` (conceptually). If the current model already has real, explicit branch information, preserve the distinction. A subtle legend/help text can explain that inferred junction locations are schematic only.

### 3.5 Interactive layout

- **Automatic initial placement:** Generate reasonable, deterministic initial connector and branch positions. Aim for few crossings and readable spacing, without assuming that drawing order encodes a physical measurement.
- **Free-form adjustments:** Allow dragging connector boxes and inferred junctions. Incident lines update live as objects move.
- **Pan and zoom:** Follow WireForm's current input conventions where practical; in particular, support **Ctrl + mouse wheel zoom** as used/requested for Harness Topology, and provide Fit to View or Reset View where existing UI patterns allow.
- Support zooming without changing the data-model positions unexpectedly; keep dragging correct at arbitrary zoom levels.
- Use legible hover/selected states and sufficiently sized drag targets. Prefer existing styling, dark/light theme conventions, and canvas utilities.
- No editing of connector identities, electrical mapping, cable membership, or connectivity from this view in Phase 1.
- Auto-layout should not run on every render. Offer a deliberate **Reset/Auto Layout** action that can replace saved manual positions.

### 3.6 Persistent, separate layout geometry

Persist **only presentation geometry** (and minimal view settings, if genuinely needed). Do not persist an authoritative duplicate of the derived schematic graph.

Conceptual representation (adapt to real project schema):

```ts
interface HarnessSchematicLayoutV1 {
  version: 1;
  connectorPositions: Record<string, { x: number; y: number }>;
  junctionPositions: Record<string, { x: number; y: number }>;
}
```

Requirements:

- Keep schematic coordinates distinct from those used by Harness Topology.
- Store the layout in the native WireForm project/harness JSON using the repository's existing extension/defaulting conventions.
- Existing saved harness files **without** schematic layout must load without warnings/errors and auto-layout on first use.
- Existing native save/load and autosave behavior should persist edits. Respect undo/redo conventions if already used for canvas layout changes.
- Handle additions, deletions, and renames in the source model: preserve positions of surviving elements where IDs remain stable, place new elements without unnecessarily rearranging saved positions, and ignore/remove obsolete layout keys safely.
- Junction identities must be deterministic for a given derived logical group/topology when possible. If topology changes so a junction cannot be matched, create a new initial position rather than relocating arbitrary old nodes.
- Don't leak WireForm-specific schematic-layout metadata into the standard WireViz YAML export or other unrelated interchange formats.
- Keep the existing project format backward compatible and ensure ordinary project exports/imports retain the schematic layout.

### 3.7 Basic visible identification

- Display connector reference labels.
- Display a short connection identifier when one is available (e.g. cable/bundle/wire reference); avoid overcrowding.
- If the connection is a logical aggregation rather than a verified cable/bundle, visually identify that distinction through label, line style, legend, or hover description.
- Tooltips/selection info may show the source element IDs and connector endpoints, using existing UI conventions.
- Do **not** implement ferrite/label/heat-shrink symbols or placement UI in Phase 1.

## 4. Architecture guidelines

Separate these responsibilities so the implementation can be reused in Phase 2:

1. **Derivation:** Pure logic from the canonical harness data to a simplified semantic schematic graph (connectors, groups, terminal attachments, optional junctions). It should be deterministic and easy to unit-test.
2. **Layout:** Initial graph coordinates, reconciliation with saved geometry, and explicit auto-layout/reset.
3. **Rendering/interactions:** SVG or a library already used in the app, with connector boxes, straight edges, junction handles, zoom/pan, and drag updates.
4. **Persistence:** Existing project JSON mechanism, storing layout only.

A conceptual derived model might include:

```ts
type SchematicNodeKind = 'connector' | 'junction';
type SchematicGroupKind = 'cable' | 'bundle' | 'wire' | 'logical';

interface DerivedSchematicGroup {
  id: string;                     // stable; derived from canonical source references
  kind: SchematicGroupKind;
  sourceElementIds: string[];     // traceability, not a duplicated electrical definition
  connectorIds: string[];        // logical endpoints represented by the group
  branchStatus?: 'explicit' | 'inferred' | 'not-applicable';
}
```

This is illustrative; implement exact types based on repository conventions. In particular, edge segments and grouping metadata may need separate structures for multi-terminal cable groups.

**Future extensibility, without implementing it now:** Retain stable group identifiers and meaningful attachment/branch references so Phase 2 can place ferrites, labels, heat shrinks, sleeves, and other additional components along connections; Phase 3 can display overall and component-placement dimensions with explicit reference points. Do not encode real lengths as pixel lengths or assert that a derived junction has a measured location.

## 5. Explicit non-goals in Phase 1

Do **not** implement:

- Editing electrical connections, pin mappings, wire membership, cable definitions, or connector properties from the schematic.
- Rendering individual pins or individual conductors inside an aggregated cable/bundle.
- Additional-component symbols or locations (ferrites, heat shrink, labels, sleeves, etc.).
- Manufacturing distance annotations, overall dimensions, component dimensions, to-scale geometry, or dimension editing.
- HTML/PDF/SVG export integration — this is **Phase 2**, although the architecture should make later SVG-based reuse straightforward.
- A new standalone harness file format, an independent schematic connectivity store, or speculative physical-breakout metadata unsupported by the source model.
- A new large graph/UI dependency unless it materially helps and is justified against existing dependencies.

## 6. Expected UX

1. Open an existing harness.
2. Switch to **Harness Schematic**.
3. See connectors as boxes and the harness simplified to cable/bundle/wire connections, with logically appropriate shared or separate paths.
4. Drag connectors and junctions into a readable free-form arrangement; zoom and pan as needed.
5. Save the harness/project, reload it, return to Harness Schematic, and see the same arrangement.
6. Modify the real harness in Harness Topology, then return to Harness Schematic: connectivity updates from the real design, while compatible manual diagram positions remain.
7. Use **Reset/Auto Layout** to regenerate a reasonable starting arrangement if desired.

## 7. Acceptance criteria and test cases

Implement focused tests for derivation, reconciliation, and serialization, plus a UI-level/integration test or documented manual verification where automated UI testing is not available.

| ID | Input/operation | Required outcome |
| --- | --- | --- |
| A | `J1` ↔ `J2` through one 8-conductor cable `C1` | One connection representing `C1`, not eight conductor lines. |
| B | Two physically distinct cables `C1` and `C2` both join `J1` ↔ `J2` | Two identifiable separate connections, not merged into one. |
| C | One shared cable `C1` has conductors reaching `J1`, `J2`, `J3` | A shared grouped topology with inferred junction(s), not one wire per conductor; no invented physical breakout distance. |
| D | `J1` connects independently to `J2`, `J3`, `J4` through three separate cables | Three independent connections; no artificial common-trunk junction. |
| E | Bundle nested in cable | No double depiction of both container and contained members. |
| F | Standalone wires and ambiguous membership | All supported connectivity remains visible; logical aggregation is identified as logical, not physical. |
| G | Unconnected connector / incomplete connector reference | No crash; defined connectors remain inspectable; missing references reported/handled gracefully. |
| H | Drag a connector and a junction, save, reload | Exact corresponding schematic layout is restored (within normal serialization precision). |
| I | Move a connector in Harness Topology | Does not alter Harness Schematic layout, and vice versa. |
| J | Load an older project without any schematic field | Opens normally and generates a usable initial layout. |
| K | Add/delete a connector or group, reopen schematic | Graph reflects current harness; surviving element positions remain; no ghost elements from stale layout. |
| L | Save/reload and standard WireViz export | Existing project content is preserved and standard WireViz output is not polluted by schematic fields. |
| M | Repeated load/derive/auto-layout of unchanged harness | Stable IDs and deterministic generated layout (subject to fixed renderer/font metrics where relevant). |
| N | Zoom, pan, and drag at non-default scale | Correct movement and connection attachment; no coordinate drift. |

Include a representative **1:n harness** in tests or fixtures. Run project lint/typecheck/tests/build as available, and identify any existing failures separately from new regressions.

## 8. Suggested work sequence

1. **Architecture reconnaissance:** Inspect code, map the canonical source data and current rendering/persistence paths, briefly summarize decisions.
2. **Semantic graph derivation:** Implement the grouping rules and test them in isolation before building a UI.
3. **Initial layout and view:** Add the Harness Schematic UI and render the graph with connector boxes, lines, and inferred junctions.
4. **Interaction:** Add node/junction dragging, zoom/pan, and deliberate reset/auto-layout.
5. **Persistence:** Integrate layout save/load with backward-compatible defaults and graph reconciliation.
6. **Validation:** Cover representative topologies and regression checks; document any unrepresentable source cases and UX compromises.

Do not stop after architectural analysis; proceed through a working Phase 1 implementation unless a genuinely blocking ambiguity in the repository prevents it.

## 9. Definition of done / Codex final report

Phase 1 is complete when the new schematic view is usable on a real harness, displays the correct grouped connectivity, lets users arrange it, and saves/restores positions without affecting Harness Topology or existing exports.

In your final implementation report, include:

- Major modules/files modified or added.
- Exact grouping and inferred-branch rules implemented, including known limitations.
- Location and versioning of schematic layout data in native project JSON.
- Automated verification run and results.
- Any manual verification steps for complex harnesses.
- Remaining items explicitly deferred to Phase 2 (component symbols and export) and Phase 3 (dimension indicators and measured overall lengths).

## 10. Phase 1 implementation (2026-11-04)

- The current canonical model is flat: connector/splice/junction components, cable/wire/bundle components, and per-port links. It has no reliable nested cable/bundle containment. Each physical component is shown once; separate cables/bundles between the same connectors are retained. Standalone wires are not aggregated into an implied cable.
- Derivation (`app/harness-schematic.ts`) uses existing `resolveConnectorEndpoint` validation, including numbered pins and dedicated shield terminals. Group IDs come from stable source IDs; member/link provenance stays derived. Unexpected cable-to-cable continuity becomes one explicitly logical group with diagnostics rather than asserted physical containment. Pin-to-pin links without a physical owner are also visibly logical. All defined connectors, including unconnected connectors, remain visible.
- More than two unique connector endpoints in one group produce one inferred drawing hub. Independent groups never share an invented hub. A same-connector return path has two local legs; open groups retain a movable endpoint. Hubs are presentation geometry only.
- `app/schematic-layout.ts` provides deterministic breadth-first initial placement, collision spacing, boundary attachment points, and reconciliation. Manual positions survive source renames and changes by stable ID. New elements are placed around surviving geometry; stale keys are ignored and removed on the next layout commit. Junction IDs include the group and connector set, so incompatible topology changes get new initial geometry.
- Native schema 5 gains only optional `project.schematicLayout = { version: 1, connectorPositions, junctionPositions }`. Missing/invalid/unknown-version layout falls back to generation without changing harness data. No schema migration, view state, connectivity, dimensions, or source component positions are added to the saved layout. The normal native save, IndexedDB autosave, and shared undo/redo history persist layout changes.
- `app/HarnessSchematic.tsx` renders SVG boxes, straight grouped paths, movable hubs, source tooltips/selection information, diagnostics, free-form dragging, background pan, Ctrl+wheel, toolbar zoom, Fit, and Auto Layout. Drag previews are local; pointer-up creates one history entry. Pan/zoom never autosave. The topology canvas remains mounted with its own geometry and viewport.
- Shared world-coordinate and wheel helpers are reused. No new dependency, schematic export, additional-component symbol, or measured length interpretation is introduced. HTML/PDF reports, BOM, Onshape CSV, and WireViz YAML are unchanged by schematic geometry.

### Verification

- `npm run test:schematic`: grouping A–G, deterministic layout, reconciliation, optional normalization, native round trips, cycles/return paths, attachment geometry, and existing viewport tests.
- `npm test`: 377 passing tests, zero failures (36 project-file/storage/viewer, 30 Property Editor, and 311 remaining tests). `npm run lint`, type checking, and the production build also pass. This includes byte-identical manufacturing export isolation.
- Production Chrome workflow: `node --experimental-strip-types scripts/browser-property-editor-smoke.mjs --schematic` with the existing isolated browser harness. Exercises an eight-core shared 1:n cable, a second independent cable, a bundle, a standalone wire, a floating connector, TP and shield source data; live connector/junction dragging at non-default zoom, pointer zoom, pan/Fit, reset, shared undo/redo, topology-coordinate isolation, and actual native download/reopen.
- The existing `--topology-zoom` production Chrome regression also passes on an 85-component harness. In schematic mode the electrical palette/inspector are hidden, diagram Delete/copy/paste cannot mutate topology, and the schematic uses the available workspace width.

### Known limits / deferred scope

- There is no canonical nested-containment or measured breakout information to infer. The logical fallback explicitly exposes this limitation; no cable enclosure is guessed.
- Initial placement is a deterministic heuristic, not an obstacle-avoiding route optimizer. Dense/non-tree graphs can still have crossings and require manual positioning. Straight lines may cross boxes after manual moves. Parallel groups use separate attachment slots. A group with some unresolved/open conductors is marked open while retaining all known connectors.
- Diagram zoom uses the existing topology limits (25–125%). Fit centers very large diagrams within those limits; remaining extents are reachable by panning.
- Phase 2 additional-component symbols and schematic exports remain deferred. Phase 3 dimensions, real breakout distances and measured overall lengths remain deferred. No corresponding UI or schema has been implemented.
