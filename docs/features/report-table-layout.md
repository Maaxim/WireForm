# Full-width report tables and automatic row heights

## Corrected width allocation

The PDF report used an A4 portrait table budget (511.28 points before table
chrome) even after the existing Connectors section selected landscape. Later
cable, termination and BOM sections inherit that landscape orientation, leaving
246.61 points unused. A separate allocator issue also left gaps when all content
columns or capped flexible columns reached their preferred maximum widths.

`getPdfPageContentArea` now derives the usable width and height from the actual
page size, selected orientation and margins. `getPdfTableContentWidth` reserves
cell padding and border lines exactly once. Every structured table receives its
section's rendering context, including the portrait mapping/schematic legend
and landscape connector/cable/TP/termination/BOM sections. The pre-existing
orientation decisions remain unchanged. Custom rendering sizes/margins are
supported by the same calculation; there are no new export profiles or project
settings.

`report-table-layout.ts` retains the existing compact/content/flex definitions.
Preferred widths consider bold headers, normal cell text and visual content
such as swatches. Flexible columns receive surplus width first. Maximum widths
are useful allocation preferences, but become soft once they would otherwise
leave the table narrower than its containing area. When no flexible column
exists, content columns absorb the surplus; a compact-only table uses its last
column after the usual compact allocation. Final rounding residuals are assigned
to a flexible/content column so borders reach the right margin exactly.

No-wrap policy is conditional on the **actual measured value** fitting its final
column, rather than the preferred width after maximum-width clamping. Oversized
MPNs and other pathological tokens can therefore wrap instead of overflowing.

Cover/connector key-value metadata retains its existing 95-point label column
and borderless design. The value column fills the complete remaining width of
its containing column, including the narrower column beside a connector photo.

## Font measurement and vertical layout

`pdf-font-metrics.ts` reuses the loaded pdfmake/Roboto font objects through a
small completed/drained probe document. Normal and bold text use actual font
advances, shaping and line heights. Repeated measurements are cached with a
bounded cache. PDF downloads always supply these metrics to the report builder;
no new font dependency, CDN, backend or canvas approximation is used.

The synchronous report builder can still be used without a loaded PDF engine
for model-level inspection/tests, using its existing deterministic width estimate.
Rendering tools should provide `fontMetrics`, as the download path does.

Normal row and header heights are **not fixed or manually assigned**. After
column allocation, pdfmake wraps the final cell contents, uses the tallest cell
to determine row height, and performs page placement. `dontBreakRows` keeps
ordinary rows intact. `headerRows: 1` and `keepWithHeaderRows: 1` repeat headers
at the same widths and keep them with a body row. Existing font sizes, padding,
borders, header backgrounds and alternating row shading remain unchanged.

`preparePdfTableRows` checks exceptionally tall rows against the usable page
height after reserving the measured header and safety space. Only those rows are
divided into bounded continuation fragments, preserving every cell's text and
swatches. Continuations identify their source row, retain its shading and reuse
the logical table's widths/header. Long single tokens break only when they
cannot fit on an empty line. This avoids dropped oversized unbreakable rows or
endless page-break attempts. The connector overview wrapper no longer forces
an arbitrarily tall metadata block to remain unbreakable.

## HTML and print

All report tables continue using the same semantic column classes with native
`table-layout: auto`, `width: 100%`, automatic cell/row heights and top alignment.
The existing centered report container and styling remain. Narrow screens can
scroll within table wrappers, without widening the entire document.

Print CSS permits controlled wrapping of otherwise atomic technical values and
color groups when printable width is constrained. It exposes all wrapped content
instead of clipping it inside a screen-oriented horizontal scrolling wrapper.
The browser repeats `thead` and handles automatic row heights during printing.

## Verification

- `npm run test:report-tables`: shared allocation, rounding/caps, wrapping/font
  metrics, all report table widths, page geometry, custom sizes/margins, no fixed
  heights, and tall-row fragment integrity.
- Real pdfmake/PDF.js regression tests generate A4 and Letter reports containing
  65 BOM rows, multiline alternatives, a 180-line row, and a 1,200-character MPN.
  They verify every ordinary row stays on one page, all content survives, headers
  repeat, tables respect horizontal margins, and text clears the footer.
- Production Chromium checks run through
  `node --experimental-strip-types scripts/browser-property-editor-smoke.mjs --report-tables`.
  They download an actual native PDF, inspect/render stress PDFs, measure HTML
  table and cell bounds, verify common bi-color groups, test narrow-screen
  scrolling and print-mode pathological strings, and generate a printed HTML PDF.
- The complete suite passed 490 tests on 2026-11-12. TypeScript, ESLint and the
  production build passed; the existing large-chunk build advisory remains.

Report models and values, project data/schema, BOM calculations, WireViz/Onshape
exports, section ordering, color semantics and diagram orientation are unchanged.
