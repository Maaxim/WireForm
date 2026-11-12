# WireForm — Harness Schematic, Phase 2

**Status:** Phase 2 implemented
**Prerequisite:** Phase 1 Harness Schematic is implemented and working in the current branch.
**Scope:** Assembly-component overlays, component-to-topology association, consistent HTML/PDF report output.
**Out of scope:** Dimension indicators and dimension editing (Phase 3).
**Related specification:** `docs/features/harness-schematic-phase1.md`

## 1. Goal and user experience

Extend the existing **Harness Schematic** view into a practical **harness assembly drawing**. Keep the simplified, free-form topology from Phase 1 (connector boxes; one connection per cable, bundle, or appropriate logical group; movable junctions). Overlay the harness's *existing* additional components — particularly **ferrites, wire/cable labels, heat shrinks**, plus any other supported additional-component types — at meaningful, identifiable points on the topology.

Use the same presentation in the existing **HTML and PDF harness reports**, preserving the schematic's saved connector/junction layout. A user should be able to:

1. Open the Harness Schematic created in Phase 1.
2. See existing additional components assigned to connectors, cables, bundles, wires, or groups, **without manually recreating them** in another editor.
3. Distinguish a component attached to the whole cable from one attached to a specific internal wire/conductor.
4. Identify each component by existing reference/name, inspect its details, and understand its association.
5. Tidy up diagram-only symbol/label placement if needed; save and reload it.
6. Export the same useful assembly drawing into the existing HTML and PDF reports.
7. Continue using existing Harness Topology, editing, BOM, Connection Mapping, and Onshape/WireViz-related functionality unchanged.

The schematic shows **logical association and assembly sequence**, not exact real-world distances. Never present an automatically chosen graphic position as a measured installation distance.

## 2. Inspect the current implementation before modifying anything

The author of this handoff has not inspected the completed Phase 1 code. **Do not guess type names, storage shapes, renderer libraries, or exporter APIs.** In the current working branch, identify:

- Phase 1 semantic graph derivation (connector nodes, physical groups, edge segments, junctions, source IDs, inferred versus explicit branching), saved layout, and viewport/dragging behavior.
- Existing additional-component model and UI: types, instances, IDs, properties, ownership/association, display names/reference designators, optional physical location/ordering fields, per-wire versus bundle/cable scope, connector-attached components, secondary-lock/TPA distinctions, and images.
- Existing validation/issue panel: missing or stale references and warnings.
- Existing HTML report generator, PDF report path, SVG and image utilities, page-orientation/page-break logic, typography, and component legends/tables.
- Tests, sample harnesses, save/load conventions, and versioning/migration policy.

**Start with a concise implementation plan based on actual code**, but then implement the full feature. Reuse existing component definitions and report tooling. Do not create a second authoritative list of components or a separate electrical topology.

## 3. Scope and modeling requirements

### 3.1 Add an assembly-component overlay to the Phase 1 schematic

- Preserve Phase 1 topology derivation and grouping semantics. Do **not** draw individual wires inside a grouped cable just to show their additional components.
- Derive schematic annotations from the existing additional-component instances and their canonical attachments. One component instance should appear **once** in the schematic, except where an existing instance explicitly represents multiple physical pieces and this is already modeled.
- Support known component types with distinct, compact SVG symbols (see §4). Provide a coherent generic fallback for supported types with no specialized symbol.
- Show the existing short reference designator or component label, e.g. `F1`, `L2`, `HS1`, and optional hover/select detail; **do not invent a new authoritative reference**. If a reference is missing, use an appropriate existing display name and report it as missing where helpful.
- Preserve existing part-number, notes, alternative-part, images, and BOM semantics. These properties can appear in details/legend; drawing them does not mutate them.
- Components attached to multiple wires or to a selection of wires must not be accidentally rendered multiple times through per-wire iteration.

### 3.2 Resolve associations without inventing physical grouping

An additional component might be attached to:

| Canonical attachment | Schematic interpretation |
| --- | --- |
| Entire cable | Place symbol on the rendered cable's appropriate visible path. |
| Entire bundle | Place on the bundle's visible representation, or on the corresponding enclosing cable group with a clear `bundle: ...` scope identifier. |
| One individual wire/conductor inside a collapsed cable/bundle | Place one readable callout **beside** the aggregate path, with a leader/association and label identifying the actual wire; do not imply the component surrounds every conductor. |
| Several selected wires in a group | One callout/marker with its exact member scope; do not imply a whole-group attachment. |
| Standalone wire | Place on that standalone wire's rendered connection. |
| Connector/connector end | Attach a component badge/callout to that connector or its relevant termination, not an arbitrary cable span. |
| No resolvable attachment / unsupported reference | Show it in an **Unplaced components** section or equivalent visible schematic legend, with a warning; do not silently drop or guess ownership. |

The project may model these concepts differently. Use the actual schema's explicit ownership/target references. If the physical grouping is ambiguous or only logically inferred, mark the component placement as schematic/approximate, **not a verified physical location**. Do not convert logical branching into an asserted physical breakout.

### 3.3 Model component anchors independently of topology

Create a small **derived annotation layer** tied to stable Phase 1 IDs, e.g. conceptually:

```ts
interface DerivedSchematicAnnotation {
  id: string;                 // stable existing component instance ID, not a new duplicate
  sourceComponentId: string;
  type: string;               // existing canonical category/type
  scope: 'whole-group' | 'subset' | 'wire' | 'connector' | 'unplaced';
  targetSourceIds: string[];  // canonical connector/cable/bundle/wire IDs
  renderedGroupId?: string;   // resolved Phase 1 physical/logical group
  renderedPathId?: string;    // optional semantic path/branch reference
  placementConfidence: 'explicit' | 'schematic-default' | 'unresolved';
}
```

This is a **conceptual API**; align with real project patterns. A resolver should be testable without opening the UI. Keep the **source component** authoritative and the **diagram annotations** derived.

When Phase 1 represents a multibranch cable as multiple line segments, associate a component with the actual group/path/end if known. When its branch is **not** known, place it deterministically on a suitable shared/trunk segment if justified; otherwise place a neutral callout or flag it as ambiguous. Do not silently choose J2 rather than J3 for a component that could be on either branch.

### 3.4 Component placement in Phase 2 (non-dimensional)

Required:

- Choose sensible, deterministic default symbol locations based on target connector, group/path, existing association and any **already-modeled** placement hints.
- Keep order of components stable; if the existing source data gives a verified relative order, honor it. Avoid overlap with connectors, junctions, other symbols, and labels.
- Ensure displayed placement stays attached to the same semantic component target when users drag connectors/junctions or reset the topology layout.
- Provide lightweight **diagram-only adjustment** of component presentation where it improves usability (e.g. move a symbol along its permitted connection and adjust a leader/label offset), following Phase 1 interaction conventions. Do not allow diagram dragging to change the real-world component's underlying cable/wire association or measured distance.
- If the architecture already includes a robust display-offset system, reuse it. Otherwise implement only minimal positioning controls needed for legibility, rather than a full second geometry editor.
- Persist any user-adjusted schematic placement in the existing **schematic layout** section of native project JSON, indexed by stable component IDs and semantic anchor IDs. Separate it clearly from physical component data and Phase 1 connector/junction coordinates; make it backward-compatible and optional.

**Placement semantics:** A saved fractional coordinate (e.g. `t` along a semantic connection/path) is a *drawing position only*. It is **not** a length ratio, physical manufacturing position, or source-model distance. If numeric installation lengths/offsets already exist, use them only to establish meaningful ordering/annotation as reliably possible; do not overwrite or silently fabricate them.

If precise branch/path identity cannot survive a topology change, resolve safely to a new default location and surface an ambiguity if appropriate. Do not leave floating ghost symbols or map a component onto an unrelated group.

### 3.5 Support later dimensional annotation without implementing it

Future Phase 3 must be able to express:

- Overall connector-to-connector **route** length and individual cable/bundle/branch length, distinguished from each other.
- Component placement measured from a specified connector end, junction, or other defined reference point.
- Extent/length of continuous components such as sleeves and heat shrink.

Preserve reference-point and attachment provenance now so dimension rendering can be added without redesign. **Do not draw dimension lines, arrowheads, overall-length chains, or create new numeric distance editors in Phase 2.** Do not use screen coordinates to infer physical length.

## 4. Visual design

Match the existing WireForm UI and Phase 1 schematic styling. Symbols should be clear at normal zoom and when printed in grayscale. Prefer reusable, lightweight SVG primitives/components; no required icon-font files or external image dependencies.

| Component category | Suggested symbol | Semantics and caveats |
| --- | --- | --- |
| Ferrite / clamp | Small ring/rounded collar straddling a connection, labeled `F…` | Scope is explicit: whole cable vs individual wire. |
| Wire/cable label | Small rectangular flag/tag connected to the line, labeled `L…` | Show which conductor if only one member of a collapsed group. |
| Heat shrink | Short outlined or filled sleeve surrounding a small portion of the line, labeled `HS…` | Symbolic length only in Phase 2; don't imply physical coverage. |
| Sleeving / protective tube | Distinct longer outlined sleeve, if modeled as an additional component | Symbolic, not to scale. |
| Cable tie / clip / tape | Compact band/marker on the line | Distinguish from ferrite with shape and/or legend. |
| Generic additional component | Simple boxed marker with type/ref | Always maintain discoverable type and target. |
| Connector-mounted additional component | Badge or leader next to connector box | Avoid visually confusing it with a separate connector. |

Specific labels `F…`, `L…`, `HS…` above are examples, **not a request to renumber anything**. WireForm's current canonical names/refs take precedence.

UI requirements:

- Existing connector boxes and cable/bundle edges remain visually dominant; components should be readable without overwhelming the view.
- Component text is legible with zoom/pan; avoid hard clipping and excessive overlap.
- Hover/selection should show at least type, reference/name, target association, and part number if available; include notes or existing detail link when useful.
- Differentiate source-target scope in the detail/legend (whole cable, bundle, individual wire, subset, connector).
- Consider a view toggle **Show assembly components** (on by default) if consistent with the current toolbar. If components crowd large harnesses, filtering by type is optional polish, not required to complete this phase.
- Provide a visible explanation or legend that diagram-only component locations are *schematic*, not manufacturing dimensions.
- Unknown component types still appear with the generic marker. Missing/unsupported attachments are clearly surfaced in the view and report, not hidden.
- Don't interfere with existing node/junction drag, zoom, fit-to-view, or pan. Click/hover targets should be intentional and accessible.

## 5. Export: HTML harness report

The **existing HTML harness report** should contain a dedicated **Harness Schematic** section, ideally near the harness overview and before or adjacent to detailed connection/component tables. Follow the current report's navigation and section styling.

Requirements:

1. Embed a scalable SVG (inline or equivalently self-contained) generated from the **same shared schematic scene/geometry** used by the UI. Do **not** take a browser canvas screenshot or create an independently maintained second graph renderer.
2. Respect the **saved Phase 1 connector/junction layout** and Phase 2 component presentation layout; when absent, use deterministic automatic layout/default annotations. Export should not mutate the saved project just because layout was missing.
3. Exclude UI-only handles, selection outlines, tooltips, viewport controls, and drag affordances from the export; include symbols, connection labels, and a concise explanation/legend.
4. Include a compact **additional component legend/table** with reference, type, part number (if available), attached-to target/scope, and location status where ambiguous. Reuse existing report component tables where possible rather than duplicating exhaustive BOM data.
5. Preserve UTF-8 text, wire color labels if already shown, line strokes, symbol contrast, and visible labels. The graphic should be responsive/zoomable and printable without cropping.
6. Keep all necessary drawing assets inside the generated report (or reuse its existing embedded-asset convention); no required runtime app server, third-party CDN, external fonts, or extra network fetches.
7. Escape untrusted text and sanitize any SVG/HTML interpolation according to existing report practices; notes, labels, and part numbers must not inject markup/scripts.
8. If the harness has no usable schematic data, show a tidy empty-state message or omit the section according to existing report conventions — never render broken SVG.

## 6. Export: PDF harness report

Add the same schematic section to the **existing PDF report workflow**; do not implement a separate general-purpose PDF generator if one already exists.

- Reuse the same **shared export scene or SVG** as HTML so the connection grouping, component count, labels, and saved layout are identical.
- Prefer vector paths/text in PDF when the existing PDF pipeline supports them. If technical constraints require rasterization, use a resolution sufficient for legible printing and **state the limitation explicitly** in the implementation report; never claim vector output if it is raster.
- Fit the entire graphic, **including symbols, callouts, and labels**, into the actual calculated bounds. Apply appropriate margins, orientation (prefer landscape for wide diagrams), and font sizing consistent with current report behavior.
- For complex diagrams, support a clearly legible dedicated page or compatible multi-page strategy rather than shrinking a large schematic to unreadable text. When splitting is unavoidable, include clear continuation/overview context and no silent omission.
- Include the legend/component list in the same section or immediately following it, with sensible page breaks. Avoid orphaned symbols/captions and overlapping elements.
- Reuse the existing **Include Harness Schematic** option in HTML/PDF export settings. It defaults to unchecked; preserve explicit enabled/disabled selections and use one shared visibility policy for both formats.
- Maintain current report content, orientation choices, and compatibility for older harness files; avoid degrading existing PDF rendering of wire colors, long labels, photographs, tables, and other sections.

Test **actual PDF output**, not only the in-browser preview: render representative generated PDFs to images and inspect for missing symbols, clipped labels, distorted lines, blank/black glyphs, and incorrect page scaling.

## 7. Shared implementation structure

Use one logical pipeline with independent responsibilities:

```text
Canonical harness model
        |
        +--> Phase 1 derived semantic topology graph
        |
        +--> Existing additional component instances / associations
                            |
                  Component association resolver
                            |
           +----------------+----------------+
           |                                 |
   Shared schematic scene                  Warnings / unplaced list
   (topology + annotations + layout)          |
           |                                 |
      +----+----------------+                |
      |                     |                |
Interactive schematic    SVG export ---------+
                            |
                         HTML report
                            |
                         PDF pipeline
```

A shared scene builder should accept canonical harness data, saved diagram layout, and an explicit set of render/export options. It should produce deterministic drawing primitives and complete content bounds (including callouts). **Do not use the current on-screen zoom/pan as the export transform.** The exported drawing is derived from saved diagram coordinates and given its own fit-to-page/viewBox transform.

Prefer SVG/React/SVG utilities already present. If Phase 1 rendering has to be refactored for reuse, do so incrementally and preserve its interactions. Avoid introducing a heavyweight new charting/graphing library solely for exports.

### Suggested persistence extension (illustrative only)

```ts
interface HarnessSchematicLayoutV2 {
  // Existing Phase 1 geometry remains intact and backward-compatible.
  componentPresentation?: Record<string, {
    anchorPathId?: string;        // stable semantic path/target, not a DOM node ID
    positionOnPath?: number;      // 0..1; diagram-only, NOT physical distance
    labelOffset?: { x: number; y: number };
  }>;
}
```

Use the repository's existing native schema conventions. Do not require a destructive migration for old files and do not expose presentation metadata in WireViz YAML, Onshape CSV, BOM CSV, or other interchange formats.

## 8. Validation and edge cases

- **Missing targets:** Warn using existing Issue Panel patterns where appropriate; include component in the report's unplaced list. Never crash or silently omit it.
- **Duplicate or stale component IDs:** Avoid incorrect merges. If the source lacks stable IDs, derive deterministic disambiguation without changing canonical component identity silently.
- **Unknown types:** Generic marker and correct metadata; no crashes.
- **Many components on one segment:** Avoid illegibility with separation and leader lines; the legend remains complete even if graphical density is high.
- **Nested cables/bundles:** A bundle-specific component within an outer cable retains the true bundle scope; no duplicate overlay for contained conductors.
- **Branch-specific versus trunk-wide:** Respect explicit branch/wire associations; do not falsely attach to all destinations.
- **Two distinct cables between the same connectors:** Resolve components to the correct cable group; don't place on a visually adjacent but different edge.
- **Renaming, adding, deleting components:** Rebuild annotations from canonical data, reconcile saved diagram placement by stable IDs, remove stale view entries safely, and preserve positions of unaffected annotations.
- **Unconnected connectors and incomplete harnesses:** Produce useful output without component misassignment.
- **Layout reset:** Recompute sensible defaults without touching real component attributes, assignments, or saved dimensions.
- **Saving/reopening:** Preserve diagram-only adjusted positions while keeping other harness data unchanged.
- **Plain reports:** Older harnesses without component metadata/layout still generate a usable report.

## 9. Acceptance tests

Cover the following with unit tests for association resolution and shared scene generation; add integration/UI and HTML/PDF tests according to the project's testing conventions.

| ID | Case | Pass criteria |
| --- | --- | --- |
| P2-A | One 8-wire cable between J1/J2, ferrite attached to cable | Exactly **one** ferrite symbol on the aggregated cable, not eight. |
| P2-B | Label attached to only wire W3 inside that cable | Exactly one label callout indicating **W3**; no implication that all 8 wires are labeled. |
| P2-C | Heat shrink attached to an entire cable | Distinct symbolic sleeve, reference visible, no fabricated real length. |
| P2-D | Ferrite, label, and heat shrink on one connection | All identified, visually distinguishable, usable without overlap at normal zoom. |
| P2-E | Shared C1 spanning J1/J2/J3; component with known branch association | Correct branch; no duplicate on all branches. |
| P2-F | Same shared C1; component has no branch location | Conservative shared/trunk callout or explicit unresolved placement; no arbitrary destination selected. |
| P2-G | Two independent cables connecting same two connectors | Component on C2 is not shown on C1. |
| P2-H | Bundle component nested inside a cable | Scope shown accurately and component is drawn once. |
| P2-I | Component associated with connector end | Appears next to correct connector/end, not in arbitrary cable midpoint. |
| P2-J | Unknown additional-component type | Generic marker and accurate legend entry. |
| P2-K | Missing or deleted attachment target | Warning/unplaced representation; no silently missing component or crash. |
| P2-L | Drag connector or junction; zoom/pan | Overlays stay attached to semantic targets; diagram remains readable. |
| P2-M | Adjust schematic-only component/label placement; save and reload | Layout restored; physical association/data unaffected. |
| P2-N | Native project save/load + WireViz, Onshape, BOM exports | Old files load; unrelated exports unchanged and no schematic metadata leaks. |
| P2-O | HTML export with saved custom layout | Embedded self-contained scalable schematic matches UI topology, all component annotations and legend visible. |
| P2-P | PDF export with same harness/layout | All annotations and references appear, readable and correctly placed, including landscape/wide case. |
| P2-Q | Many long labels and dense components | No clipped text or hidden component entries; PDF handled via fit/pagination strategy. |
| P2-R | Edit/delete component in source data | Schematic and both reports immediately reflect updated canonical data, without stale symbols. |
| P2-S | No components / no Phase 2 layout metadata | Schematic and HTML/PDF still work without warnings or errors. |
| P2-T | HTML escaping/security | Component names/notes with `<`, `&`, quotes, and markup-like content render as text, not active HTML. |

Include at least two representative sample harness fixtures: a simple 1:1 assembly and a multi-branch assembly with whole-cable, sub-wire, connector-attached, and ambiguous/unplaced components. Prefer using existing test harnesses if available.

## 10. Explicit non-goals

Do **not** add in Phase 2:

- Overall-length/segment-length **dimension lines**, measured-distance arrows, reference-point measurements, dimension editing, or to-scale routing. All of these are Phase 3.
- A complete new component editor, manufacturing-process editor, or a second editable source of truth for additional components.
- Electrical pin-by-pin schematic mode or conductor expansion as the default representation.
- Real physical branch-location assertions inferred from graph geometry.
- New part-number IDs or references independent of the source harness data.
- Unrelated refactors of the Harness Topology canvas, Onshape export, BOM, and WireViz YAML code.

## 11. Suggested work sequence

1. **Inspect Phase 1 implementation, additional-component schema, and both report exporters.** Write down integration choices and constraints.
2. **Association resolver:** Map canonical component instances onto the Phase 1 semantic graph; test whole-group, individual-conductor, branch-specific, connector, and unresolved cases.
3. **Shared scene and symbols:** Add SVG component markers, labels, callouts, collision handling, hover/selection, and clear placement-confidence semantics.
4. **Diagram-only presentation adjustment:** Keep anchors attached during layout edits and persist optional display geometry backward-compatibly.
5. **HTML report:** Add a self-contained schematic section via the shared export renderer; include legend/unplaced entries.
6. **PDF report:** Use the same source scene, robust bounds and page sizing; check actual rendered PDF pages.
7. **Validation:** Run focused tests plus lint/typecheck/build, inspect sample reports, and report new versus pre-existing failures.

Proceed through implementation; do not stop at a design proposal unless a genuine repository-level blocker makes implementation unsafe.

## 12. Definition of done / Codex report

Phase 2 is complete when all existing supported additional components are represented once and accurately in the schematic (including explicit handling of ambiguous/unplaced components), the view supports practical inspection and tidy presentation, and the **same schematic** appears in both HTML and PDF exports without regressions.

In the final report include:

- Files changed and relevant architectural decisions.
- Exact association rules used for component kinds and scopes.
- What schematic-only placement adjustments are available and where stored.
- How HTML and PDF share the scene and whether PDF paths/text are truly vector.
- Tests run, examples inspected, screenshots/paths of report artifacts when available, and limitations.
- Remaining **Phase 3** work: connector-to-connector overall/path lengths, branch lengths, component distance-from-reference annotations, sleeve lengths, and dimension visibility controls.

## 13. Implementation notes and verification (2026-11-04)

### Architecture and source semantics

- Phase 1 remains the topology source: `deriveHarnessSchematic`, stable group IDs, connector IDs, and inferred hubs. No conductor expansion or second electrical graph was added.
- `schematic-paths.ts` supplies semantic path IDs and the original boundary/fan-out geometry. `schematic-components.ts` resolves the canonical owner’s `additionalComponents[]`; `schematic-scene.ts` builds deterministic shapes, callouts, label bounds, diagnostics, and a complete legend. `SchematicSceneDrawing.tsx` draws those same primitives in React; `renderSchematicSvg` serializes them for HTML/PDF.
- Each annotation is keyed by owner ID + existing additional-component ID. The current source has no independent reference-designator field, accessory-image field, or nested-containment metadata. Existing PN, subtype/name, type and MPN are used for visible identification without generating new F/L/HS numbers. Existing sourcing, photos, alternatives and component detail tables remain unchanged.
- Whole cable/bundle/standalone-wire attachments use their own group/path. Conductor selectors follow the existing ordinal or exact wire-label convention and resolve to stable parent-member IDs. Duplicate/unknown labels are unplaced rather than guessed. Selected members always use scoped callouts; a component on several members is still one annotation.
- From/To placement follows actual left/right owner-port sides, not report sorting or SVG coordinates. Unique ends resolve to the corresponding branch or connector. Termination scope attaches to the resolved connector(s); both-end/multi-termination instances have one callout and leaders to every known target, retaining source quantity. An unspecified end is labeled as such.
- Shared multibranch groups without a known branch use a neutral group callout. Logical/ambiguous containment keeps the owning bundle/cable scope visible rather than implying a physical sleeve around the entire logical network. Explicitly ambiguous end references and missing selections go to the unplaced list with diagnostics.
- Ferrite/clamp, label/tag, heat-shrink, sleeving/tube, and tie/clip/tape symbols are distinct SVG primitives. All other source types, including connector-specific hardware, have a generic marker/badge. Calculated quantities and units use the existing additional-component quantity helper; no BOM path was modified.
- Duplicate/missing raw IDs are disambiguated only in derived drawing keys, warned about, and cannot reuse saved graphical positions. Normal native loading retains its existing ID normalization behavior.

### Diagram-only presentation

Native schema 5 and layout version 1 are unchanged. The optional extension is:

```ts
schematicLayout.componentPresentation?: Record<ownerAndInstanceKey, {
  anchorId: string;
  symbolMode?: 'inline' | 'callout'; // preserves manual style as source density changes
  positionOnPath?: number; // 0..1 drawing coordinate, never a length ratio
  labelOffset?: { x: number; y: number };
}>;
```

Inline marker dragging projects onto its permitted semantic path. Label/callout dragging changes an offset. Defaults are deterministic, separated from connector/symbol/label bounds, and use physical offset hints only for relative ordering. Manual geometry follows connector/junction changes. Changed scope, member selection, endpoint set or path identity invalidates the old anchor; defaults are restored with a diagnostic. Stale presentation entries are ignored and removed on a later layout commit. Auto Layout resets component presentation as well as node positions. One drag creates one normal project undo/autosave action; view toggles, zoom and pan remain temporary.

### Reports and security

The optional **Include Harness Schematic** export checkbox now defaults to off.
Missing export options omit the section in both formats; explicit true/false
values are honored. The current application keeps the shared selection for the
editor session, including across HTML/PDF exports, and has no persisted report
preference store. The schematic output described below is included when enabled.

- The existing report model now carries the shared scene. HTML adds the Harness Schematic near the original diagram, an assembly-component legend, diagnostics and unplaced entries. A local CSS checkbox enables full-size scrolling without adding scripts or network dependencies.
- PDF uses the same generated SVG as vector input. The overview uses existing printable-area/orientation helpers. If its text would be too small, additional labeled focus views cover every symbol/label/connector at readable scale; the overview preserves complete connectivity. Partial context paths are allowed, but callout text crossing a focus boundary is omitted there and repeated completely in a covered view. The full legend follows with normal table pagination.
- Bounds include rotated symbols, text boxes, callouts and leaders. Labels are wrapped/shortened only in the drawing; complete canonical names, part numbers and target scopes remain in the legend and UI details.
- SVG tags/attributes are controlled primitives; all source text is escaped in SVG and HTML. There are no external assets, injected HTML, event attributes or report scripts. The existing sanitizer now accepts the standard circle radius attribute.
- Existing report validation and the graphics-failure fallback remain active. Invalid source conductor references can still block the UI report workflow; incomplete/ambiguous placement that passes normal validation remains visible as unplaced. No validation framework was weakened.
- BOM, Onshape CSV, WireViz YAML, source component properties, physical placement metadata and Harness Topology behavior remain unchanged. Project Files remain excluded from all manufacturing exports.

### Verification

- Focused tests cover P2-A–T: associations, member subsets, end/branch ordering, both-end leaders, generic fallbacks, unplaced targets, identity conflicts, saved/changed anchors, old layouts, deterministic scenes, complete bounds, escaping, shared HTML/PDF vector input, and dense focus-view coverage.
- Full regression suite, lint, type checking and production build were run. The existing annotated Harness Diagram checks now verify the unchanged original SVG plus the new schematic section.
- Final automated result: 392 passing tests, zero failures (36 project-file/storage/viewer, 30 Property Editor, 326 remaining tests). Focused schematic/viewport checks: 42 passing tests.
- `scripts/browser-property-editor-smoke.mjs --schematic-components` verifies actual production marker/path dragging, label offsets, undo/redo, connector-following anchors, visibility isolation, native save/reload, unplaced UI, HTML/PDF downloads, and the offline HTML full-size control. The existing Phase 1 and topology zoom workflows are also regression checks.
- `scripts/render-schematic-reports.mjs` produces simple (7 annotations), branched (11), and dense/wide (25) HTML/SVG/PDF fixtures. Actual pdfmake PDFs were rendered to PNG using local PDF.js and its existing optional native canvas package. Vector operators, full component metadata and landscape/detail behavior are checked. No new production dependency was added.
- Rendered examples are generated under `work/schematic-phase2-reports/`: simple (9 total pages), branched (13), and dense/wide (19). The saved custom component fraction/label offset is exercised in the simple fixture; the dense fixture includes a wide saved connector layout. Inspect `branched-page-4.png` and the dense detail/legend PNGs alongside the PDFs. Focus views keep marker/callout pairs together, with the overview and complete legend providing context.

### Known limits and Phase 3

The flat canonical model cannot establish nested containment or measured breakout positions. Some ambiguous relationships therefore remain logical callouts/unplaced entries. High density can require several PDF focus pages; manual offsets can deliberately overlap other drawing content, and leaders are association lines rather than obstacle-avoiding routes. Full descriptions remain available in the legend even when the graphic uses a short label.

Phase 3 remains unimplemented: connector-to-connector route/overall lengths, individual cable/bundle/branch lengths, distances from explicit connector/junction references, sleeve/heat-shrink extents, dimension chains and dimension visibility/editing controls. Screen lengths and saved fractions are not used to infer manufacturing distances.
