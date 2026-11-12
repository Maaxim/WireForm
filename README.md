# WireForm

WireForm is a desktop-first visual editor for generating WireViz-compatible
wiring harness YAML. It runs completely in the browser: harness data, YAML
generation, WireViz, Python, and Graphviz rendering remain on the user's
machine.

[Open the WireForm editor](https://garth-42.github.io/WireForm/)

![WireForm visual harness editor](docs/images/wireform-editor.png)

## Features

- Draggable topology canvas with connectors, cables, individual wires, bundles,
  splices, and junctions
- Auto-growing workspace bounds with signed world coordinates, pannable large
  layouts, and content-based Zoom to Fit
- Explicit pin and conductor terminations
- Editable connector pin labels that keep the numeric physical pin identity stable
- Per-wire-end contact, seal, strip-length, tooling, and termination notes
- Solid and bi-color/striped WireViz wire colors, labels, gauge, length,
  shields, loops, and BOM fields
- Generic cable/wire additional components with heat-shrink, physical wire-label,
  ferrite, and generic presets
- Generic connector additional components with Secondary Lock / TPA and generic
  accessory presets
- Approved alternative manufacturer/MPN lists for connectors, single wires,
  cables, and bundles
- Project-level twisted-pair relationships between two independent single wires
- Project-wide plain-text harness notes with offline HTML report inclusion
- Project-level Harness Images with embedded, normalized JPEG/PNG documentation
  photos in HTML and PDF reports
- Project Files for original engineering-reference PDFs, spreadsheets, documents,
  images, archives and arbitrary binaries embedded in the native project only
- Hold and drag to select multiple components
- Move, copy, paste, and delete a component selection
- Undo and redo
- Live validation and deterministic YAML generation
- Always-visible topology validation details for every blocking issue and warning
- Versioned editable project files with schema migration
- IndexedDB autosave and recovery, with a local-storage fallback
- Existing WireViz YAML import with a compatibility report
- Persistent named user libraries with template management, duplicate policies,
  selected-template export, and full backup/restore
- Connector photo upload with embedded project/library storage and display on
  both the topology canvas and WireViz-derived preview
- YAML download and component-library import/export
- Native, deterministic BOM CSV export directly from the project model
- Native Onshape Cable/Wire Routing CSV export with physical pin references,
  ordered bi-color names, and connector/contact part numbers and strip lengths
  at both ends of each conductor
- Self-contained HTML harness report export with an inline vector diagram,
  connector pinouts, termination data, BOM, and print styling
- Native page-oriented PDF engineering report export with vector diagrams,
  repeated table headers, document headers/footers, and page numbering
- In-browser preview through vendored WireViz, Pyodide, and Graphviz WebAssembly
- Static deployment with no account, database, application server, or telemetry

## Using the editor

1. Add a connector, cable, wire, bundle, splice, or junction from the left
   panel.
2. Select a component and edit its properties in the right inspector. A
   single-wire inspector provides primary and optional secondary/stripe color
   selectors, a visual preview, and the resulting WireViz code. Connector
   inspectors provide one editable display label per physical pin.
3. Select one port and then a compatible port to connect them.
4. Drag on empty canvas space to select several components. Drag any selected
   header to move the group; use <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>C</kbd> and
   <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>V</kbd> to copy and paste. The workspace
   expands automatically as components move in any direction; use **Zoom to
   fit harness** in the canvas toolbar to frame the complete layout. In
   **Harness topology**, hold <kbd>Ctrl</kbd> and scroll to zoom around the
   pointer using the same 25–125% range as the toolbar. Ordinary wheel scrolling
   and browser zoom outside the topology viewport remain unchanged. Zoom and
   pan do not modify or autosave the project.
5. Optionally upload a connector photo from the connector inspector. WireForm
   resizes it locally and embeds it in the editable project, user-library
   templates, topology canvas, and local WireViz preview.
6. For a selected connector, expand **Pin terminations** to assign the contact
   and optional seal or manufacturing data for each connected pin. Deleting the
   connection also deletes its termination data.
7. Use the top-bar file controls to create, open, or download an editable
   `.wireform.json` project, or import an existing `.yml`/`.yaml` WireViz file.
8. For a selected cable or wire, use **Additional components** to add cable
   accessories. Quantity modes map to WireViz's fixed, `wirecount`,
   `terminations`, `length`, and `total_length` rules; the inspector previews
   the same effective quantity used by the native BOM.
9. For a selected connector, use **Additional components** to add a Secondary
   Lock / TPA or another connector accessory. Choose a fixed quantity or the
   WireViz-compatible per-populated-position mode. Accessories saved in a User
   Library connector template are independently cloned when inserted.
10. In **BOM & sourcing**, keep the preferred part in Manufacturer and
   Manufacturer part number, then add any validated substitutes under
   **Approved alternatives**. Alternatives are available for connectors,
   single wires, cables, and bundles and do not add BOM quantity.
11. Create twisted pairs either by shift-selecting two independent,
   single-conductor **Wire** components or by selecting two conductor rows in a
   **Bundle** inspector. The pair editor supports a designator, optional pitch,
   S/Z/unspecified direction, and notes. Each wire or bundle conductor can
   belong to only one pair. Bundle conductor identities remain stable when
   labels or colors change, and bundle templates preserve their local pairs.
   The harness diagram places the same compact vector `TPx` badge directly on
   each member conductor near its cable or wire-box entry;
   the same annotated SVG is used in the editor, HTML report, and PDF report.
   Twisted-pair relationships are stored in `.wireform.json`, shown in HTML and
   PDF reports, and intentionally omitted from standard WireViz YAML and BOMs.
12. Choose **Harness notes** in the left panel to edit project-wide assembly and
   revision documentation. Notes do not require a component selection and are
   stored in the editable `.wireform.json` project.
13. Choose **Harness images** to add one or more JPEG or PNG assembly, routing,
    or installation photos. Add optional titles and captions, replace or delete
    an image, and use the arrow controls to set their report order. No component
    selection is required.
14. Choose the spreadsheet icon in the top bar to export a native BOM CSV. It
   includes component housings, modeled wire/cable quantities, contacts, seals,
   and manual connector accessories.
15. Choose the document icon to export a self-contained HTML engineering report.
   The report opens offline and includes the vector diagram and embedded
    connector and harness photos.
16. Choose the PDF icon to export a native page-oriented PDF report. WireForm
   generates the PDF directly with pdfmake; it does not invoke browser printing.
17. Review the generated WireViz preview or YAML in the lower panel.
18. Resolve validation errors and choose **Download YAML**.

WireForm autosaves the current editable project in the browser. Download a
`.wireform.json` project for a portable backup. YAML import deliberately shows
a compatibility report before replacing the canvas because comments, aliases,
formatting, and unsupported WireViz fields cannot all be represented visually.
Connector photos remain embedded in WireForm project and library files; a YAML
download does not contain binary image data.

Harness Images are project-level documentation. They are embedded in the
WireForm project and do not require external image files after import. JPEG and
PNG inputs are decoded in the browser, orientation-normalized, resized to a
maximum 1920-pixel edge without upscaling, and re-encoded to limit project and
report size. Re-encoding also avoids retaining source EXIF metadata such as GPS
coordinates. Their explicit UI order is preserved at the bottom of both HTML
and PDF reports. Harness Images are separate from connector photos and are not
stored in component User Libraries. Because image bytes live in project JSON,
large collections still increase autosave, IndexedDB, project, HTML, and PDF
size.

WireForm stores selected contacts on the exact connector-pin/conductor-end
connection. WireViz has no per-pin contact assignment, so YAML export groups
identical contacts and seals into each connector's `additional_components` with
explicit quantities. Strip length, tooling, and termination notes remain
WireForm-native manufacturing data and are retained in `.wireform.json` files.

Connector pin labels are optional connector-marking metadata. The physical pin
number remains the stable electrical and topology identity: renaming physical
pin 3 from `B1` to `B01` does not modify its connection, signal, contact, seal,
strip length, or tooling. Blank labels fall back to the physical number in the
editor, while detailed views and HTML/PDF reports retain both the number and
label for traceability. Signals remain separate conductor identification text.
Connector copy/paste and User Library templates preserve labels. WireViz export
uses its standard positional `pinlabels` array (including empty placeholders
for partial labeling), while connections continue to reference numeric pins.

Connectors may also define dedicated shield, shell, or chassis terminations.
These are stable physical endpoints stored separately from numbered pins, so an
8-pin connector with a Shield termination remains an 8-pin connector. Cable
shields can connect either to a real numbered pin or to a dedicated connector
shield endpoint. The editor, diagram, hover details, Terminations table, native
BOM, HTML/PDF reports, copy/paste, and User Libraries preserve this distinction.
Because standard WireViz has no connector-shell endpoint, dedicated shield
metadata and links remain WireForm-native and are not emitted as custom YAML;
ordinary numbered-pin shield connections continue to export normally.

Cable and wire shields can use the same solid or bi-color WireViz color codes
as conductors. Shield color is stored on the cable itself, preserved by copy
and User Library templates, and shown consistently in the editor and native
HTML/PDF diagram. Legacy shields without a stored color retain the dark `BK`
appearance. Shield edges are deliberately thinner than conductor edges while
keeping a wide invisible hover target. Because WireViz has no standard shield
color field, this visual metadata remains WireForm-native and does not add
custom YAML.

Wire colors use the standard combined WireViz code as their authoritative
stored and exported representation. A solid blue wire is `BU`; `BUWH` means a
Blue primary wire with a White secondary stripe, while `WHBU` means a White
primary wire with a Blue stripe. Order therefore matters. The topology canvas,
User Library thumbnails, HTML report, and native PDF report show a striped
swatch plus searchable color name/code text. WireViz YAML import and export
preserve supported combined codes without adding custom color fields.

Cable accessories use the same generic additional-component model as connector
accessories. Standard part and quantity fields round-trip through WireViz cable
`additional_components`. Placement scope, end, offset, piece length, selected
conductors, and placement notes are WireForm-only: they remain in project files
and native HTML reports and are deliberately omitted from YAML. Conductor
`wirelabels` are identification text; a **Wire label** additional component is
the separately purchased physical labeling product.

Connector additional components are user-authored connector accessories. Their
standard part, quantity, and `qty_multiplier: populated` fields round-trip
through WireViz connector `additional_components`, contribute once to the
native BOM, appear in each connector's HTML report section, and remain part of
User Library templates. Crimp contacts and seals remain per-termination data
and are aggregated automatically for BOM and WireViz export; WireForm never
stores those generated aggregates in the connector accessory list.

Primary manufacturer/MPN identifies the preferred part. **Approved
Alternatives** lists acceptable substitutes for that same physical connector,
wire, cable, or bundle; alternatives are not additional BOM items. Project JSON,
autosave, copy/paste, and User Libraries retain these lists. The native BOM CSV
and HTML report expose them as metadata, and BOM rows aggregate only when their
approved sets match. WireViz YAML intentionally exports only the primary part,
so a WireForm â†’ WireViz â†’ WireForm round trip loses approved alternatives.

Native BOM export runs entirely in the browser and does not use WireViz YAML,
Python, Graphviz, or a backend. Cable and wire lengths are normalized to meters;
multiconductor cable length is counted once, while loose bundle conductors are
summed. Strip length, tooling, and termination notes are manufacturing metadata
and do not become purchasing line items.

The HTML report is generated documentation and works independently after it is
downloaded; it contains no external styles, scripts, images, or runtime service
dependencies. Continue editing the corresponding `.wireform.json` project,
which remains the authoritative editable source.

The native PDF report is also generated entirely in the browser and works
offline. HTML and PDF consume the same normalized report data and native BOM
rows, while the PDF uses its own page-oriented engineering layout instead of
printing or rasterizing HTML. The WireViz diagram is passed to pdfmake as SVG so
it remains vector-based where supported. The PDF engine and bundled Roboto font
data are lazy-loaded only when PDF export is requested.

HTML and PDF reports include a **Connection Mapping** overview immediately
after the Harness Diagram. It is derived from the authoritative project
topology and is not manually maintained. Each physical standalone wire or
cable/bundle conductor appears once, with both physical connector pins, an
optional pin label in parentheses, conductor identification and color code, and
the twisted-pair designator when applicable. One-ended and unused conductors
are shown as `OPEN`; From/To is deterministic report ordering and does not imply
electrical signal direction. The Cables / Wires summary intentionally omits
condensed From/To endpoint lists; exact routing belongs in Connection Mapping.
The native PDF automatically selects portrait or landscape for the Harness
Diagram according to which printable page area produces the larger readable
SVG scale, while later report sections retain their normal orientation.

Report tables fill their available content width in both orientations. Shared
compact/content/flexible column policies use the remaining width for readable
text; PDF downloads measure the bundled fonts and keep ordinary rows together.
Headers repeat across PDF pages, and exceptionally tall rows use labeled
continuations. HTML tables size naturally and wrap safely when printed. See
[report table layout](docs/features/report-table-layout.md).

Harness Notes are user-authored documentation for the complete project. They
are autosaved, included in project JSON, and rendered as escaped plain text in
the HTML report with line breaks preserved. Validation is an
editor/design-checking feature: issues and warnings remain visible in WireForm
but are intentionally excluded from exported HTML documentation.
Component-specific engineering notes remain attached to their connector, cable,
wire, termination, or BOM context.

Twisted-pair relationships are WireForm project metadata stored in the editable
`.wireform.json` file. Member wires keep their own sourcing, dimensions,
connections, terminations, accessories, and BOM contribution; pair membership
adds no BOM item. The HTML report documents pair membership. WireViz export
remains standard and contains the two ordinary member wires, so WireViz YAML
does not retain pair pitch or direction and WireViz import cannot reconstruct
the relationship. Individual User Library wire templates likewise do not embed
half of a project-level pair.

## Copy / Apply Part Identity

**Copy / Apply Part Identity:** use **Copy Identity** in a connector, wire, cable,
or bundle inspector, then **Apply Identity from …** on another part of the same
type. The preview replaces complete part configuration while preserving the
destination designator, IDs, connections and position. Unsafe structural changes
are blocked; one Undo restores the complete change. In **Tools → Property Editor**,
use a row’s **Copy Identity** action, select same-type destinations and choose
**Apply Identity**. Hidden selected rows are included, the source is excluded,
and one incompatible destination blocks the entire batch. Standalone wires use
the **Conductors** table; cable/bundle conductor rows do not accept whole-part
identities. See [mapping rules](docs/features/part-identity-phase1.md) and
[multi-target workflow](docs/features/part-identity-phase2.md).

## Harness Schematic

Switch from **Harness Topology** to **Harness Schematic** in the canvas toolbar
for a grouped assembly view. Each cable, bundle, or standalone wire appears once;
shared multi-connector groups use movable inferred junctions. Separate physical
groups stay separate. Dashed logical links and diagnostics identify relationships
whose physical grouping cannot be determined from the flat source model.

Drag connector boxes or junctions to arrange the drawing. Drag the background to
pan; use **Ctrl + wheel**, the zoom buttons, or **Fit** to navigate. **Auto Layout**
replaces manual positions with a deterministic starting layout. Layout changes
use the existing project undo/redo and autosave. Opening, zooming, and panning
do not change the project. Connectivity is derived and cannot be edited in this
view; return to Harness Topology for electrical edits.

Only presentation coordinates are stored in optional
`project.schematicLayout` (layout version 1), independently of topology positions.
Old projects need no new fields. Surviving source IDs retain manual positions;
new elements receive initial positions and stale keys are ignored. Schematic
geometry is used by the schematic sections in HTML/PDF reports and is excluded
from BOM, Onshape CSV, and WireViz YAML.

Junction positions and drawn line lengths are not physical measurements. The
initial layout is a heuristic; dense graphs may need manual rearrangement.
Nested containment is not stored by the current model, so ambiguous connected
cable/bundle groups are identified as logical. Phase 2 adds the assembly overlays
and report integration described below. Dimension annotations remain deferred.

See [the Phase 1 specification and implementation notes](docs/features/harness-schematic-phase1.md).
Run `npm run test:schematic` for focused checks; the production-browser workflow
is `node --experimental-strip-types scripts/browser-property-editor-smoke.mjs --schematic`.

### Assembly components and reports

Existing connector/cable/bundle/wire **Additional components** appear automatically
in the schematic. Ferrites, labels, heat shrinks, sleeves and ties have distinct
symbols; other types use a generic marker. The existing PN/name/type supplies
the label, with no new reference numbering. Selected-conductor components use
scoped callouts rather than sleeves around the whole cable. Connector-owned and
termination-scoped components attach to the resolved connector(s). Both-end
instances remain one callout with their source quantity. Unknown or ambiguous
targets appear in **Unplaced components** and the report legend.

Drag an inline marker along its path, or drag a label/callout to adjust its display
offset. These changes never edit the source association, quantity, installation
offset or piece length. Optional `schematicLayout.componentPresentation` records
use owner + existing instance IDs and validated semantic anchor IDs; compatible
positions survive source renames and connector moves. Changed targets reset to
defaults. **Auto Layout** also resets symbol presentation. **Show assembly
components** is a temporary editor toggle; reports include the complete assembly.

When enabled, HTML and native PDF include a **Harness Schematic** section and a compact legend
with names, types, part numbers, calculated quantities/units, targets and location
status. They share the editor's scene geometry and SVG primitives, using saved
layout independently of current screen zoom/pan. HTML provides a script-free
full-size/scroll view. PDF retains vector paths/text and adds labeled focus pages
when the overview would become too small; complete labels are covered by at least
one focus view and full text remains in the legend. Existing export validation
continues to reject invalid harness data.

The **Report export options** control beside the HTML/PDF toolbar buttons has
an **Include Harness Schematic** checkbox, unchecked by default. Leaving it off
omits the whole section, contents link, legend and PDF detail pages. The same
choice applies to both formats and survives closing/reopening the options menu
for the current editor session. There is no saved report-preferences store;
reloading WireForm restores the unchecked default. Users can enable it manually,
and explicit selections remain shared by both exports during the session. This
setting does not modify the project or its schematic layout.

Use `node --experimental-strip-types scripts/browser-property-editor-smoke.mjs
--schematic-components` for the production UI/export regression, and
`node --experimental-strip-types scripts/render-schematic-reports.mjs` to generate
sample HTML/PDF/SVG reports and render actual PDF pages locally for inspection.
The latter uses PDF.js's locally installed optional canvas package for verification.
See [the Phase 2 specification and implementation notes](docs/features/harness-schematic-phase2.md).

## Harness Property Editor

Wire, bundle and multicore-cable inspectors also expose **Insulation Thickness**
in millimeters beside Gauge. It is the radial insulation around each conductor,
excluding the outer jacket, bundle covering or sleeving. The optional numeric
`insulationThicknessMm` has no default: blank means unspecified; explicit `0`
means deliberately bare. Positive finite values retain their decimal precision.
Negative, malformed and nonfinite values are rejected. Schema-4 projects and old
libraries remain compatible without migration or inserted measurements.

The same **Insulation Thickness (mm)** column is editable for Cables, Bundles,
and standalone wires in Conductors, including typed bulk Set/Clear and the
existing atomic undo/redo. Bundle/cable conductor rows inherit their parent's
value read-only; no individual overrides exist. Clear removes the optional
field rather than setting zero. Templates, duplication and native save/load
preserve it. Reports, BOM, diagrams, Connection Mapping and standard WireViz
YAML do not include this property.

Open **Tools → Property Editor** for a near-fullscreen spreadsheet view of the
current project. Connectors, Cables, Bundles and Conductors share one column and
editing system. The Conductors table also includes standalone wires. Search is
case-insensitive, filters match a selected column's value, and header buttons
sort in either direction using natural designator or numeric length/count/size
ordering. Large tables render a window of rows rather than mounting every cell.

- Connectors: edit Manufacturer, MPN, Description and multiline Notes.
- Cables: edit the same metadata, cable Length and shared Wire size.
- Bundles: edit the same metadata, Default length and shared Wire size.
- Conductors: edit Label/Signal and Color with the existing solid/bi-color picker.
  Bundle length edits set an override; **Use bundle default** removes it.
  Standalone wire length and size are editable. Physical cable conductor lengths
  and shared cable/bundle conductor sizes remain read-only.

Designators, component types, pin/conductor counts, parent/conductor identities,
length source and twisted-pair membership remain read-only. Designators still
use the existing inspector; there is no separate validated rename action to
reuse here. Individual cable/bundle gauges are not invented: their parent owns
the single gauge field. Supported sizes include AWG 0–40, 1/0–4/0 and positive
metric areas such as `0.5 mm²`/`0.5 mm2`. Length inputs reuse the existing positive
length parser and supported units; empty optional fields remain empty.

Click to focus a cell; double-click or Enter to edit. Enter saves a single-line
value, Escape cancels, and Tab/Shift+Tab commits and moves to the next/previous
editable cell. Notes allow Enter for line breaks and Ctrl/⌘+Enter to save.
Arrow keys move the selection, Home/End move across a row, and Ctrl+Home/End
move to the first/last cell. Full text is available in cell tooltips and the
editing control. Invalid drafts show an inline error and are not committed.

Each changed cell uses the existing project update action: one commit is one
undo step and participates in the normal autosave, inspectors, diagram, reports
and BOM. Use the dialog's Undo/Redo buttons or Ctrl/⌘+Z outside a text editor.
Opening, searching, filtering, sorting, scrolling and cancelling do not modify
the project. There is no spreadsheet database, schema field or separate history.
Project Files remain untouched.

Use row checkboxes (or Shift-click a range) to select stable component/conductor
identities. The header checkbox selects **all filtered rows**, including those
outside the virtualized viewport. Sorting/filtering keeps the selection, and the
toolbar reports selected, visible and hidden counts. Clear Selection removes
the whole selection; switching categories clears it to prevent cross-category
updates. Deleted objects are removed from the current selection.

**Edit Selected** supports multiple properties together. Every field explicitly
starts at **Leave unchanged**; choose **Set value** or **Clear value** as needed.
Blank Set inputs require an explicit Clear action, and required colors cannot
be cleared. Properties must be editable for every selected row: for example,
mixed physical-cable/bundle conductor selections cannot edit length. Typed
controls use the same color, wire-size and length rules as single-cell edits.

**Preview Changes** shows old/new values, affected objects and actual changes.
No-ops are excluded. The preview is paginated at 50 changes per page and requires
an explicit Apply confirmation. A successful bulk update uses one project
mutation, one undo entry and the existing autosave. Cancelling, selecting and
previewing never modify or save the project. Errors reject the entire operation.

Bulk bundle default-length changes preserve conductor overrides. In the
Conductors category, **Set individual override** creates an explicit override
even when it equals the current inherited length; **Use bundle default** removes
it. This distinction is visible in the preview and restored by undo/redo.

**Find & Replace** offers editable text properties only (Manufacturer, MPN,
Description, Notes and conductor labels), using literal whole-cell or substring
matching with optional case sensitivity. Replacement text is literal too; `$&`
and similar characters have no special meaning. It can use selected rows,
including hidden selections, or all currently filtered rows. Scope identities
are fixed when the dialog opens. Color/numeric fields, IDs, topology and embedded
Project Files are never searched or replaced. Empty replacement is allowed for
optional text. Review matches before confirming the replacement.

The shared `PropertyEditTransaction` layer validates every target/property/value,
skips no-ops, and stages only affected components before publishing them. It
does not clone/serialize attachments for intermediate edits. At confirmation it
resolves identities again and checks reviewed previous values, override source
and project identity. Stale previews are blocked; **Refresh Preview** recomputes
the operation against the same scope for another review. Single-cell editing
still uses the original update path. No separate history or schema is added.

Multi-cell/Excel paste, grouped/pivot views, advanced filters and saved table
configurations remain outside the current feature.

`npm run test:property-editor` covers shared edits, queries, selection and atomic
transactions (including stale data and literal replacement).
`scripts/browser-property-editor-smoke.mjs` verifies production UI integration,
autosave/history, save/reopen and a 1,200-conductor table with isolated Chrome/CDP.
Add `--bulk` to that command for multi-field updates, explicit clears, scoped
replacement, stale-preview rejection, single-step undo/redo and a 300-conductor
bulk update from a filtered 1,200-row table. The bulk flow is implemented in
`scripts/browser-property-bulk-smoke.mjs`.

## Project Files

Choose **Project Files** in the left navigation to add internal engineering
references. **Add Files** accepts multiple files; files can also be dropped into
the dialog. Search by filename or description. Each file can be downloaded,
renamed, described, replaced or deleted (with confirmation). Duplicate filenames
are allowed; stable attachment IDs keep their contents separate.

Original binary bytes, filenames and MIME types are stored as Base64 inside the
native `.wireform.json` file. Images in Project Files are never resized or
recompressed. Save/download the native project to move all references to another
computer. Save As and project/history clones preserve them. Schema-4 projects
without attachments continue loading normally; no schema-version migration is
required. Use the current WireForm release when editing attachment-bearing
projects, since older releases do not preserve this new optional collection.

Upload limits are **10 MiB per file** and **50 MiB total original bytes** (shown as
MB in the editor); Base64 adds roughly one third to the native JSON size. Existing
valid over-limit files are preserved when opened, with warnings and options to
download, remove or replace them. Malformed embedded data stops the load with a
clear error instead of silently dropping files. Native project JSON may be up to
180 million characters so attachments and existing Harness Images can coexist.

Attachment-bearing projects autosave through the existing **IndexedDB** store,
without a duplicate localStorage copy. An autosave failure displays **Not saved
locally** and instructs you to download the native project; the previous good
autosave remains intact. Small projects without attachments retain localStorage
fallback support. Failed/corrupt recovery is left untouched until you explicitly
open or start a project. Base64 is encoded once on upload; layout edits do not
decode or re-encode reference files.

PNG/JPEG/WebP previews use a near-fullscreen viewer with initial fit, wheel zoom
at the cursor, double-click zoom, drag/pinch navigation, Fit, 100% and Reset.
PDFs use locally bundled Mozilla PDF.js and its worker, with lazy page rendering,
page navigation, Fit Page/Width, Ctrl+wheel zoom, scroll/drag navigation and
high-DPI canvas rendering. Only nearby pages retain canvases; each canvas is
capped at 12 megapixels/8192 pixels per side to bound extreme zoom memory.
Password-protected PDFs prompt locally; passwords and viewer state are never
stored in the project. Escape closes the viewer; +/− zoom, 0 resets and PDF
Page Up/Down navigate. Viewing never modifies the project or triggers autosave.
UTF-8 text/CSV previews render escaped monospaced plain text (capped at 1 MiB),
with optional wrapping. Office documents, ZIPs, SVG/HTML and unknown binaries
remain download-only. Download Original File is always available, including
when preview fails. Nothing is evaluated as attachment code; temporary Blob
URLs, PDF render tasks, workers and canvas buffers are released on close.
SHA-256 is stored and checked on download where browser Web Crypto is available.

Project Files are separate from **Harness Images**: they never enter HTML/PDF
reports, BOM CSV, Onshape CSV, WireViz YAML, diagrams, notes, or component User
Libraries. Harness Images retain their existing report behavior. All file storage,
previews and downloads are local; no external preview service or backend is used.

Run `npm run test:project-files` for binary-integrity, management, preview,
storage-failure and export-isolation tests. The optional
`scripts/browser-project-files-smoke.mjs` drives an isolated local Chrome/CDP
session for the complete UI/save/reload/download workflow.
`scripts/browser-project-file-viewer-smoke.mjs` exercises the production image
viewer and local PDF worker with a high-resolution image, a 20-page PDF,
password/error handling, zoom/pan, downloads and autosave isolation.

## Onshape CSV export

Choose **Export Onshape CSV** in the top bar, review the
conductor counts and validation messages, and download the CSV. Import it as an
Onshape document tab and select the columns needed by Cable/Wire Routing.
WireForm produces one comprehensive file with these 14 columns:

```csv
Wire ID,From Ref,From Pin,To Ref,To Pin,Gauge,Color,From Part No,To Part No,From Contact PN,To Contact PN,From Strip Length (mm),To Strip Length (mm),Insulation
```

Each eligible standalone wire, bundle conductor, or multicore conductor exports
once using its existing stable Wire ID. From/To use physical connector pins in
the same deterministic order as Connection Mapping. Colors use lowercase English
names, preserving primary/secondary order (`BUWH` → `blue/white`).

`From Part No` and `To Part No` contain the corresponding connector's primary
MPN. `From Contact PN` and `To Contact PN` contain `contact.mpn` from that exact
conductor-end connection. Alternatives, seals, and generic additional components
are not substituted. The two strip-length columns use the same per-end
termination metadata, converted to numeric millimeters without a unit suffix.
Contacts and strip lengths stay attached to their physical endpoints when
From/To order changes. Original part-number formatting is preserved.

`Insulation` appends radial conductor insulation thickness as a plain numeric
millimeter value: `0.5`, `0.127` or explicit `0`, without a unit suffix. Every
bundle/cable member inherits its parent's value; unspecified values export blank.
Configure the Onshape mapping to interpret Insulation in millimeters. The
original thirteen columns, IDs, endpoint association and color/gauge conversions
are unchanged. No other geometric or jacket properties are exported.

Missing optional values are empty cells and do not block export. Invalid strip
lengths are left empty with a warning. The preview shows routing fields plus
Insulation to remain compact; every download includes all 14 columns. The four contact/strip-length
fields are additional manufacturing metadata; WireForm does not claim that
Onshape consumes them for routing. There are no export modes or separate files.

Connected shield terminations remain excluded with a factual warning, and
twisted-pair member conductors export normally. Invalid project data remains
visible in the export dialog and blocks download when it would produce an
invalid CSV. The user has verified the exporter with Onshape. See
[the exporter handoff](ONSHAPE_EXPORT_HANDOFF.md) for the mapping and validation
contract.

`npm run test:insulation` covers numeric validation, native/library round-trips,
parent inheritance, property/bulk edits and CSV compatibility. The isolated
Chrome production check is `node --experimental-strip-types
scripts/browser-property-editor-smoke.mjs --insulation`.

## Local development

Requirements: Node.js 22.13 or newer and npm.

```bash
npm ci
npm run dev
```

The development server prints the local URL. To build and inspect the same
static files that GitHub Pages serves:

```bash
npm run build
npm run preview
```

Before submitting a change:

```bash
npm run vendor:verify
npm run lint
npm test
npm audit --audit-level=high
```

## GitHub Pages deployment

The production build contains only static files and uses relative asset URLs, so
it works under a GitHub Pages project path such as
`https://USERNAME.github.io/REPOSITORY/`.

The included deployment workflow builds and publishes `dist/` whenever `main`
changes. After creating the repository:

1. Push this project to the repository's `main` branch.
2. Open **Settings → Pages**.
3. Set **Source** to **GitHub Actions** if it is not already selected.
4. Follow the **Deploy GitHub Pages** workflow in the Actions tab.

The application does not require GitHub API access after the page loads.

## Browser support and privacy

WireForm targets current desktop releases of Chrome, Edge, Firefox, and Safari.
Web Workers and WebAssembly must be enabled. Directly opening `dist/index.html`
with a `file://` URL is not supported; use `npm run preview` or another static
HTTP server.

Harness autosaves and user libraries are stored in browser-local IndexedDB
(with a local-storage fallback when available). WireForm does not include
analytics or telemetry and does not send project data or photos to a backend.

## Planned features

- Wire-list/table editor
- Verified WireViz updater command
- Optional GitHub repository integration
- Installable offline PWA
- Manufacturer connector catalogs and distributable image packs

The [WireViz updater integration plan](docs/plans/wireviz-updater.md) defines
the proposed command, supply-chain checks, compatibility gates, CI discovery,
and rollback behavior.

## Documentation

- [Architecture](ARCHITECTURE.md)
- [Contributing](CONTRIBUTING.md)
- [Code of conduct](CODE_OF_CONDUCT.md)
- [Security policy](SECURITY.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)
- [Vendored dependency manifest](vendor/manifest.json)

## License

Copyright © 2026 Garth Benson.

WireForm is licensed under the
[GNU General Public License version 3](LICENSE), identified by the SPDX
expression `GPL-3.0-only`. It vendors and integrates WireViz and other
third-party components under the licenses documented in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
