import type {
  Column,
  Content,
  TableCell,
  TDocumentDefinitions,
} from "pdfmake/interfaces";
import { createPdfReportFontMetrics } from "./pdf-font-metrics.ts";
import {
  sortBomRows,
  type BomApprovedAlternative,
} from "./bom.ts";
import {
  REPORT_BOM_COLUMNS,
  htmlReportFilenameForTitle,
  type HarnessReportModel,
  type ReportCable,
  type ReportCableAdditionalComponent,
  type ReportConductor,
  type ReportConnector,
  type ReportConnectorAdditionalComponent,
  type ReportHarnessImage,
  type ReportPin,
  type ReportTermination,
  type ReportTwistedPair,
} from "./html-report.ts";
import {
  CONNECTION_MAPPING_TWISTED_PAIR_COLUMN,
  type ReportConnectionMappingRow,
} from "./connection-mapping.ts";
import { PURCHASED_ASSEMBLY_COLUMNS } from "./purchased-assembly-report.ts";
import { ADDITIONAL_COMPONENT_ENTRY_COLUMN } from "./report-additional-components.ts";
import { renderSchematicSvg, SCHEMATIC_LOCATION_NOTE, type HarnessSchematicScene, type PlacedSchematicAnnotation } from "./schematic-scene.ts";
import type { Bounds } from "./workspace-bounds.ts";
import { shouldIncludeAssemblyOverview, shouldIncludeHarnessAssemblyDrawing, shouldIncludeHarnessSchematic, shouldIncludeRevisionHistory, type ReportExportOptions } from "./report-export-options.ts";
import { REVISION_HISTORY_COLUMNS } from "./revision-history-report.ts";
import type { ReportAssemblyComponent, ReportAssemblyLine } from "./assembly-overview-report.ts";
import {
  PDF_COLORS,
  PDF_STYLES,
  PDF_TABLE_HORIZONTAL_PADDING,
  PDF_TABLE_LAYOUT,
  PDF_TABLE_LINE_WIDTH,
} from "./pdf-styles.ts";
import {
  getWireColorDisplay,
  parseWireColor,
} from "./wire-colors.ts";
import {
  calculatePdfColumnWidths,
  colorColumn,
  compactColumn,
  contentColumn,
  flexColumn,
  wrapPdfCellText,
  type PdfTextMetrics,
  type ReportColumnLayout,
} from "./report-table-layout.ts";

interface PdfCellContext {
  width: number;
  noWrap: boolean;
}

interface PdfColumn<Row> {
  heading: string;
  value: (row: Row, index: number) => string | number;
  measureValue?: (row: Row, index: number) => string | number;
  cell?: (row: Row, index: number, context: PdfCellContext) => Content;
  bold?: (row: Row, index: number) => boolean;
  optional?: boolean;
  numeric?: boolean;
  layout: ReportColumnLayout;
}

export interface PdfRenderOptions extends ReportExportOptions {
  includeDiagram?: boolean;
  /** Graphics fallback only; includeHarnessSchematic controls the entire section. */
  includeSchematic?: boolean;
  includeImages?: boolean;
  /** Rendering geometry/metrics; not stored in projects or exposed as new export modes. */
  pageSize?: { width: number; height: number };
  pageMargins?: readonly [number, number, number, number];
  fontMetrics?: PdfTextMetrics;
}

export interface PdfDownloadResult {
  warnings: string[];
}

export interface GeneratedPdfReport extends PdfDownloadResult {
  blob: Blob;
  filename: string;
}

const DETERMINISTIC_PDF_DATE = new Date("2000-01-01T00:00:00.000Z");
const PDF_RASTER_IMAGE = /^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/=\s]+$/;
const PDF_PAGE_MARGINS = [42, 54, 42, 44] as const;
const A4_PAGE_POINTS = { width: 595.28, height: 841.89 } as const;
const DIAGRAM_HEADING_SPACE = 40;
type PageOrientation = "portrait" | "landscape";
type PageSettings = Pick<PdfRenderOptions, "pageSize" | "pageMargins">;
interface PdfTableContext extends PageSettings { orientation: PageOrientation; fontMetrics?: PdfTextMetrics; width?: number }
const DEFAULT_TABLE_CONTEXT: PdfTableContext = { orientation: "portrait" };
export function getPdfPageContentArea(orientation: PageOrientation, settings: PageSettings = {}) {
  const size = settings.pageSize ?? A4_PAGE_POINTS;
  const margins = settings.pageMargins ?? PDF_PAGE_MARGINS;
  const short = Math.min(size.width, size.height), long = Math.max(size.width, size.height);
  return { width: (orientation === "portrait" ? short : long) - margins[0] - margins[2],
    height: (orientation === "portrait" ? long : short) - margins[1] - margins[3] };
}
export function getPdfTableContentWidth(columnCount: number, orientation: PageOrientation = "portrait", settings: PageSettings = {}, containingWidth?: number) {
  return (
    (containingWidth ?? getPdfPageContentArea(orientation, settings).width) -
    columnCount * PDF_TABLE_HORIZONTAL_PADDING * 2 -
    (columnCount + 1) * PDF_TABLE_LINE_WIDTH
  );
}

export interface PdfDiagramLayout {
  pageOrientation: "portrait" | "landscape";
  fit: [number, number];
  diagramWidth: number;
  diagramHeight: number;
  scale: number;
}

function clean(value: string | undefined) {
  return value?.trim() ?? "";
}

function svgLengthPoints(value: string | undefined) {
  const match = value?.trim().match(
    /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(px|pt|pc|in|cm|mm)?$/i,
  );
  if (!match) return undefined;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return undefined;
  const unit = match[2]?.toLowerCase() ?? "px";
  const factors: Record<string, number> = {
    px: 0.75,
    pt: 1,
    pc: 12,
    in: 72,
    cm: 72 / 2.54,
    mm: 72 / 25.4,
  };
  return amount * factors[unit];
}

export function getSvgDiagramDimensions(svg: string) {
  const openingTag = svg.match(/<svg\b[^>]*>/i)?.[0] ?? "";
  const viewBox = openingTag
    .match(/\bviewBox\s*=\s*["']([^"']+)["']/i)?.[1]
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (
    viewBox?.length === 4 &&
    viewBox.every(Number.isFinite) &&
    viewBox[2] > 0 &&
    viewBox[3] > 0
  ) {
    return { width: viewBox[2], height: viewBox[3] };
  }
  const width = svgLengthPoints(
    openingTag.match(/\bwidth\s*=\s*["']([^"']+)["']/i)?.[1],
  );
  const height = svgLengthPoints(
    openingTag.match(/\bheight\s*=\s*["']([^"']+)["']/i)?.[1],
  );
  return width && height ? { width, height } : undefined;
}

function diagramArea(orientation: PageOrientation, settings: PageSettings = {}) {
  const area = getPdfPageContentArea(orientation, settings);
  return { width: area.width, height: area.height - DIAGRAM_HEADING_SPACE };
}

export function choosePdfDiagramLayout(svg: string, settings: PageSettings = {}): PdfDiagramLayout {
  const dimensions = getSvgDiagramDimensions(svg) ?? { width: 16, height: 9 };
  const portrait = diagramArea("portrait", settings);
  const landscape = diagramArea("landscape", settings);
  const portraitScale = Math.min(
    portrait.width / dimensions.width,
    portrait.height / dimensions.height,
  );
  const landscapeScale = Math.min(
    landscape.width / dimensions.width,
    landscape.height / dimensions.height,
  );
  const pageOrientation =
    landscapeScale > portraitScale ? "landscape" : "portrait";
  const fitArea = pageOrientation === "landscape" ? landscape : portrait;
  return {
    pageOrientation,
    fit: [fitArea.width, fitArea.height],
    diagramWidth: dimensions.width,
    diagramHeight: dimensions.height,
    scale: Math.max(portraitScale, landscapeScale),
  };
}

function text(value: string | number) {
  return value === "" ? "—" : String(value);
}

function table<Row>(
  rows: readonly Row[],
  columns: ReadonlyArray<PdfColumn<Row>>,
  emptyMessage: string,
  context: PdfTableContext,
  { allowRowBreaks = false, bottomMargin = 10 } = {},
): Content {
  if (!rows.length) return { text: emptyMessage, style: "empty", margin: [0, 2, 0, 8] };
  const visible = columns.filter(
    (column) =>
      !column.optional || rows.some((row, index) => column.value(row, index) !== ""),
  );
  const allocation = calculatePdfColumnWidths(
    visible.map((column) => ({
      heading: column.heading,
      values: rows.map((row, index) =>
        (column.measureValue ?? column.value)(row, index),
      ),
      boldValues: column.bold && rows.map(column.bold),
      layout: column.layout,
    })),
    getPdfTableContentWidth(visible.length, context.orientation, context, context.width),
    { metrics: context.fontMetrics },
  );
  const body: TableCell[][] = [
    visible.map((column, columnIndex) => ({
      text: column.heading,
      style: "tableHeader",
      alignment: column.numeric ? "right" : "left",
      ...(allocation.noWrap[columnIndex] ? { noWrap: true } : {}),
    }) as TableCell),
    ...rows.map((row, index) =>
      visible.map((column, columnIndex) => {
        const value = column.value(row, index);
        return (value !== "" && column.cell
          ? column.cell(row, index, {
              width: allocation.widths[columnIndex],
              noWrap: allocation.noWrap[columnIndex],
            })
          : {
              text: text(value),
              style: "tableCell",
              ...(column.bold?.(row, index) ? { bold: true } : {}),
              alignment: column.numeric ? "right" : "left",
              ...(allocation.noWrap[columnIndex] ? { noWrap: true } : {}),
              ...(value === "" ? { color: PDF_COLORS.muted } : {}),
            }) as TableCell;
      }),
    ),
  ];
  const prepared = allowRowBreaks ? undefined : preparePdfTableRows(body, allocation.widths, context);
  return {
    table: {
      headerRows: 1,
      keepWithHeaderRows: allowRowBreaks ? 0 : 1,
      dontBreakRows: !allowRowBreaks,
      widths: allocation.widths,
      body: prepared?.body ?? body,
    },
    layout: !prepared || prepared.body.length === body.length ? PDF_TABLE_LAYOUT : {
      ...PDF_TABLE_LAYOUT,
      fillColor: (row: number) => prepared.sourceRows[row] === 0 ? PDF_COLORS.accentLight : prepared.sourceRows[row] % 2 === 0 ? PDF_COLORS.row : null,
    },
    margin: bottomMargin ? [0, 0, 0, bottomMargin] : undefined,
  };
}

/** Plan only exceptionally tall rows. pdfmake remains responsible for native text
 * wrapping, maximum cell/row heights, borders, repeated headers and page placement.
 */
export function preparePdfTableRows(body: TableCell[][], widths: number[], context: PdfTableContext = DEFAULT_TABLE_CONTEXT, headerRows = 1) {
  const plansFor = (row: TableCell[]) => row.map((cell, column) => {
    const outer = typeof cell === "object" && !Array.isArray(cell) ? cell as Record<string, unknown> : { text: String(cell) };
    const columns = outer.columns as Array<Record<string, unknown>> | undefined;
    const textIndex = columns?.findIndex(child => "text" in child) ?? -1;
    const content = textIndex >= 0 ? columns![textIndex] : outer;
    const style = typeof content.style === "string" ? PDF_STYLES[content.style] : undefined;
    const size = typeof content.fontSize === "number" ? content.fontSize : Number(style?.fontSize ?? 7.5);
    const bold = Boolean(content.bold ?? style?.bold);
    const innerWidth = Math.max(1, widths[column] - (textIndex >= 0 ? 31 : 0) - .5);
    const lineHeight = (context.fontMetrics?.lineHeight(size, bold) ?? size * 1.4) * Number(content.lineHeight ?? style?.lineHeight ?? 1);
    const value = String(content.text ?? "");
    const lines = wrapPdfCellText(value, innerWidth, size, context.fontMetrics, bold);
    const replace = (value: string): TableCell => {
      const textCell = { ...content, text: value, noWrap: false };
      return (textIndex >= 0 ? { ...outer, columns: columns!.map((child, index) => index === textIndex ? textCell : child) } : textCell) as TableCell;
    };
    return { lines, lineHeight, innerWidth, size, bold, replace, height: Math.max(textIndex >= 0 ? 10 : 0, lines.length * lineHeight) + 6.5 };
  });
  const headerHeight = body.slice(0, headerRows).reduce((sum, row) => sum + Math.max(...plansFor(row).map(plan => plan.height)), 0);
  const capacity = getPdfPageContentArea(context.orientation, context).height - headerHeight - 16;
  if (capacity < 40) throw new Error("The report page has insufficient printable height for table headers and rows.");
  const result: TableCell[][] = body.slice(0, headerRows), sourceRows = result.map((_, index) => index);
  body.slice(headerRows).forEach((row, index) => {
    const originalIndex = index + headerRows, plans = plansFor(row);
    if (plans.every(plan => plan.height <= capacity)) { result.push(row); sourceRows.push(originalIndex); return; }
    const offsets = plans.map(() => 0);
    let part = 0;
    while (plans.some((plan, column) => offsets[column] < plan.lines.length)) {
      const fragment = plans.map((plan, column) => {
        const label = part > 0 && column === 0 ? `Row ${index + 1} (continued)\n` : "";
        const labelHeight = label ? wrapPdfCellText(label.trimEnd(), plan.innerWidth, plan.size, context.fontMetrics, plan.bold).length * plan.lineHeight : 0;
        const count = Math.max(1, Math.floor((capacity - labelHeight - 14) / plan.lineHeight));
        const text = plan.lines.slice(offsets[column], offsets[column] + count).join("\n");
        offsets[column] += count;
        return plan.replace(label + text);
      });
      result.push(fragment); sourceRows.push(originalIndex); part++;
    }
  });
  return { body: result, sourceRows };
}

function heading(value: string, pageBreak?: "before" | "after") {
  return {
    text: value,
    style: "sectionHeading",
    headlineLevel: 1,
    ...(pageBreak ? { pageBreak } : {}),
  };
}

function subsection(value: string): Content {
  return {
    text: value,
    style: "subsectionHeading",
    headlineLevel: 2,
  };
}

function metadataTable(items: Array<[string, string | number]>, context: PdfTableContext): Content {
  const populated = items.filter(([, value]) => value !== "");
  const width = context.width ?? getPdfPageContentArea(context.orientation, context).width;
  // Metadata has no border/padding chrome; reserve its existing noBorders horizontal padding.
  const widths = [95, width - 95 - 8];
  const body = populated.map(([label, value]) => [
    { text: label.toUpperCase(), style: "metadataLabel" },
    { text: String(value), style: "metadataValue" },
  ]);
  const prepared = preparePdfTableRows(body, widths, context, 0);
  return {
    table: {
      widths,
      dontBreakRows: true,
      body: prepared.body,
    },
    layout: "noBorders",
    margin: [0, 0, 0, 12],
  };
}

function alternativesTable(alternatives: readonly BomApprovedAlternative[], context: PdfTableContext): Content[] {
  if (!alternatives.length) return [];
  return [
    subsection("Approved Alternatives"),
    table(
      alternatives,
      [
        {
          heading: "Manufacturer",
          value: (row) => row.manufacturer ?? "",
          optional: true,
          layout: contentColumn(),
        },
        {
          heading: "MPN",
          value: (row) => row.mpn ?? "",
          optional: true,
          layout: contentColumn(),
        },
        {
          heading: "Note",
          value: (row) => row.note ?? "",
          optional: true,
          layout: flexColumn(),
        },
      ],
      "",
      context,
    ),
  ];
}

export function pdfWireColorSwatch(code: string): Column {
  const parsed = parseWireColor(code);
  const primary = parsed.primary?.hex ?? "#70808c";
  const secondary = parsed.secondary?.hex;
  return {
    width: 28,
    canvas: [
      { type: "rect", x: 0, y: 1, w: 25, h: 9, color: primary },
      ...(secondary
        ? [{ type: "rect" as const, x: 0, y: 4, w: 25, h: 3, color: secondary }]
        : []),
      {
        type: "rect",
        x: 0,
        y: 1,
        w: 25,
        h: 9,
        lineColor: "#66777e",
        lineWidth: 0.6,
      },
    ],
  };
}

export function pdfWireColorCell(code: string, noWrap = false): Content {
  return {
    columns: [
      pdfWireColorSwatch(code),
      {
        width: "*",
        text: getWireColorDisplay(code),
        style: "tableCell",
        ...(noWrap ? { noWrap: true } : {}),
      },
    ],
    columnGap: 3,
  };
}

const ASSEMBLY_HEADING_LAYOUT = {
  hLineWidth: () => 0, vLineWidth: () => 0,
  paddingTop: () => 3, paddingBottom: () => 3, paddingLeft: () => 6, paddingRight: () => 6,
};

function assemblyLine(line: ReportAssemblyLine, primary: boolean): Content {
  const description = line.description ? ` — ${line.description}` : "";
  const facts = [line.color ? getWireColorDisplay(line.color) : "", ...line.facts].filter(Boolean);
  const label = { text: [{ text: line.label, bold: primary }, { text: description + facts.map(fact => ` · ${fact}`).join("") }] };
  const body: Content = line.color ? { columns: [pdfWireColorSwatch(line.color), { ...label, width: "*" }], columnGap: 3 } : label;
  if (!primary) return { stack: [body], margin: [6 + line.depth * 12, 1, 6, 1] };
  return {
    table: { widths: ["*"], body: [[{ stack: [body], fillColor: PDF_COLORS.note }]] },
    layout: ASSEMBLY_HEADING_LAYOUT,
    margin: [0, 4, 0, 1],
  };
}

function assemblyOverviewContent(components: readonly ReportAssemblyComponent[], context: PdfTableContext): Content[] {
  const area = getPdfPageContentArea(context.orientation, context);
  const fontSize = 9;
  const lineHeight = (context.fontMetrics?.lineHeight(fontSize) ?? fontSize * 1.4) * 1.1;
  const estimatedHeight = (line: ReportAssemblyLine) => {
    const width = Math.max(12, area.width - 16 - line.depth * 12 - (line.color ? 31 : 0));
    const text = [line.label, line.description, line.color && getWireColorDisplay(line.color), ...line.facts].filter(Boolean).join(" · ");
    return wrapPdfCellText(text, width, fontSize, context.fontMetrics, true).length * lineHeight + (line.depth ? 2 : 11);
  };
  return components.flatMap((component, index) => {
    const rows = [component.heading, ...component.children];
    const contents = rows.map((row, rowIndex) => assemblyLine(row, rowIndex === 0));
    // Let long groups flow, keeping the heading and first child together.
    const keep = rows.length <= 7 && rows.reduce((height, row) => height + estimatedHeight(row), 0) < area.height * 0.45
      ? rows.length : Math.min(rows.length, 2);
    const prefix = [...(index === 0 ? [heading("Assembly Overview")] : []), ...contents.slice(0, keep)];
    const height = rows.slice(0, keep).reduce((total, row) => total + estimatedHeight(row), index === 0 ? 34 : 0);
    // A very tall heading or child must remain breakable to retain all of its text.
    return [...(height < area.height - 16 ? [{ stack: prefix, unbreakable: true } satisfies Content] : prefix), ...contents.slice(keep)];
  });
}

function pdfConnectionMappingConductorCell(
  row: ReportConnectionMappingRow,
): Content {
  if (!row.conductor.colorCode) {
    return { text: row.conductor.display, style: "tableCell" };
  }
  return {
    columns: [
      pdfWireColorSwatch(row.conductor.colorCode),
      {
        width: "*",
        text: row.conductor.display,
        style: "tableCell",
      },
    ],
    columnGap: 3,
  };
}

const PIN_COLUMNS: Array<PdfColumn<ReportPin>> = [
  { heading: "Pin", value: (row) => row.pin, layout: compactColumn() },
  {
    heading: "Label",
    value: (row) => row.label,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "Wire / Conductor",
    value: (row) => row.wireConductor,
    optional: true,
    layout: flexColumn(),
  },
  {
    heading: "Color",
    value: (row) => row.color,
    measureValue: (row) => getWireColorDisplay(row.color),
    cell: (row, _index, context) => pdfWireColorCell(row.color, context.noWrap),
    optional: true,
    layout: colorColumn(),
  },
];

const CONNECTOR_COMPONENT_COLUMNS: Array<PdfColumn<ReportConnectorAdditionalComponent>> = [
  ADDITIONAL_COMPONENT_ENTRY_COLUMN,
  {
    heading: "Manufacturer",
    value: (row) => row.manufacturer,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "MPN",
    value: (row) => row.mpn,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "Description",
    value: (row) => row.description,
    optional: true,
    layout: flexColumn({ flexWeight: 2 }),
  },
  {
    heading: "Base",
    value: (row) => row.baseQuantity,
    numeric: true,
    layout: compactColumn(),
  },
  { heading: "Mode", value: (row) => row.quantityMode, layout: contentColumn() },
  {
    heading: "Notes",
    value: (row) => row.notes,
    optional: true,
    layout: flexColumn(),
  },
];

const CABLE_COMPONENT_COLUMNS: Array<PdfColumn<ReportCableAdditionalComponent>> = [
  ADDITIONAL_COMPONENT_ENTRY_COLUMN,
  {
    heading: "Manufacturer",
    value: (row) => row.manufacturer,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "MPN",
    value: (row) => row.mpn,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "Description",
    value: (row) => row.description,
    optional: true,
    layout: flexColumn({ flexWeight: 2 }),
  },
  {
    heading: "Placement",
    value: (row) => row.placement,
    optional: true,
    layout: flexColumn(),
  },
];

function connectorContent(
  connector: ReportConnector,
  includeImages: boolean,
  context: PdfTableContext,
): Content[] {
  const photo =
    includeImages && connector.photo && PDF_RASTER_IMAGE.test(connector.photo.dataUrl)
      ? {
          stack: [
            {
              image: connector.photo.dataUrl,
              fit: [150, 105] as [number, number],
              alignment: "right" as const,
              margin: [8, 0, 0, 4] as [number, number, number, number],
            },
            ...(connector.photo.alt
              ? [
                  {
                    text: connector.photo.alt,
                    style: "smallText",
                    alignment: "right" as const,
                    margin: [8, 0, 0, 4] as [number, number, number, number],
                  },
                ]
              : []),
          ],
        }
      : undefined;
  const overview: Content = {
    columns: [
      {
        width: "*",
        stack: [
          metadataTable([
            ["Type", connector.kind],
            ["Description", connector.name],
            ["Manufacturer", connector.manufacturer],
            ["MPN", connector.mpn],
            ["Supplier", connector.supplier],
            ["Supplier PN", connector.supplierPn],
            ["Pin count", connector.pinCount],
          ], { ...context, width: getPdfPageContentArea(context.orientation, context).width - (photo ? 175 : 0) }),
          ...(connector.notes
            ? [{
                text: connector.notes,
                style: "note",
                margin: [0, 0, 0, 8] as [number, number, number, number],
              }]
            : []),
        ],
      },
      ...(photo ? [{ width: 165, stack: photo.stack }] : []),
    ],
    columnGap: 10,
  };
  return [
    { stack: [subsection(connector.designator), overview] },
    ...alternativesTable(connector.approvedAlternatives, context),
    subsection("Pinout"),
    table(connector.pins, PIN_COLUMNS, "No pins are defined.", context),
    ...(connector.shieldTerminations.length
      ? [
          subsection("Shield Terminations"),
          table(
            connector.shieldTerminations,
            [
              {
                heading: "Label",
                value: (row) => row.label,
                layout: contentColumn(),
              },
              {
                heading: "Connected to",
                value: (row) => row.connectedTo,
                layout: flexColumn(),
              },
            ],
            "",
            context,
          ),
        ]
      : []),
    ...(connector.additionalComponents.length
      ? [
          subsection("Additional Components"),
          table(
            connector.additionalComponents,
            CONNECTOR_COMPONENT_COLUMNS,
            "",
            context,
          ),
        ]
      : []),
  ];
}

const CABLE_COLUMNS: Array<PdfColumn<ReportCable>> = [
  {
    heading: "Designator",
    value: (row) => row.designator,
    layout: contentColumn(),
  },
  { heading: "Type", value: (row) => row.kind, layout: contentColumn() },
  {
    heading: "Manufacturer",
    value: (row) => row.manufacturer,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "MPN",
    value: (row) => row.mpn,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "Description",
    value: (row) => row.description,
    optional: true,
    layout: flexColumn({ flexWeight: 2 }),
  },
  {
    heading: "Length",
    value: (row) => row.length,
    optional: true,
    layout: compactColumn(),
  },
  {
    heading: "Cond.",
    value: (row) => row.conductorCount,
    numeric: true,
    layout: compactColumn(),
  },
  {
    heading: "Size",
    value: (row) => row.gauge,
    optional: true,
    layout: compactColumn(),
  },
  {
    heading: "Color",
    value: (row) => row.color,
    measureValue: (row) => getWireColorDisplay(row.color),
    cell: (row, _index, context) => pdfWireColorCell(row.color, context.noWrap),
    optional: true,
    layout: colorColumn(),
  },
  {
    heading: "Twisted pair",
    value: (row) => row.twistedPair,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "Notes",
    value: (row) => row.notes,
    optional: true,
    layout: flexColumn(),
  },
];

const CONNECTION_MAPPING_COLUMNS: Array<
  PdfColumn<ReportConnectionMappingRow>
> = [
  {
    heading: "From",
    value: (row) => row.from.connectorDesignator,
    layout: contentColumn(),
  },
  { heading: "Pin", value: (row) => row.from.pinDisplay, layout: contentColumn() },
  {
    heading: "Wire / Conductor",
    value: (row) => row.conductor.display,
    cell: (row) => pdfConnectionMappingConductorCell(row),
    layout: flexColumn({ flexWeight: 2, visualWidth: 31 }),
  },
  CONNECTION_MAPPING_TWISTED_PAIR_COLUMN,
  {
    heading: "To",
    value: (row) => row.to.connectorDesignator,
    layout: contentColumn(),
  },
  { heading: "Pin", value: (row) => row.to.pinDisplay, layout: contentColumn() },
];

const CONDUCTOR_COLUMNS: Array<PdfColumn<ReportConductor>> = [
  {
    heading: "Conductor",
    value: (row) => row.number,
    numeric: true,
    layout: compactColumn(),
  },
  {
    heading: "Label",
    value: (row) => row.label,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "Color",
    value: (row) => row.color,
    measureValue: (row) => getWireColorDisplay(row.color),
    cell: (row, _index, context) => pdfWireColorCell(row.color, context.noWrap),
    optional: true,
    layout: colorColumn(),
  },
  {
    heading: "Size",
    value: (row) => row.gauge,
    optional: true,
    layout: compactColumn(),
  },
  { heading: "Length", value: (row) => row.length, layout: compactColumn() },
  {
    heading: "Twisted pair",
    value: (row) => row.twistedPair,
    optional: true,
    layout: contentColumn(),
  },
];

const COMPACT_CONNECTOR_COLUMNS: Array<PdfColumn<ReportConnector>> = [
  {
    heading: "Designator",
    value: (row) => row.designator,
    layout: contentColumn(),
  },
  { heading: "Type", value: (row) => row.kind, layout: contentColumn() },
  {
    heading: "Manufacturer",
    value: (row) => row.manufacturer,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "MPN",
    value: (row) => row.mpn,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "Description",
    value: (row) => row.name,
    optional: true,
    layout: flexColumn(),
  },
  {
    heading: "Pin label",
    value: (row) => row.pins[0]?.label ?? "",
    optional: true,
    layout: contentColumn(),
  },
];

function cableDetails(cable: ReportCable, context: PdfTableContext): Content[] {
  const showConductors = cable.kind === "bundle" && cable.conductors.length > 0;
  if (
    !showConductors &&
    !cable.approvedAlternatives.length &&
    !cable.additionalComponents.length
  ) return [];
  return [
    subsection(`${cable.designator} — ${cable.kind}`),
    ...(showConductors
      ? [
          subsection("Bundle Conductors"),
          table(cable.conductors, CONDUCTOR_COLUMNS, "", context),
        ]
      : []),
    ...alternativesTable(cable.approvedAlternatives, context),
    ...(cable.additionalComponents.length
      ? [
          subsection(`${cable.designator} Additional Components`),
          table(cable.additionalComponents, CABLE_COMPONENT_COLUMNS, "", context),
        ]
      : []),
  ];
}

const TWISTED_PAIR_COLUMNS: Array<PdfColumn<ReportTwistedPair>> = [
  { heading: "Pair", value: (row) => row.designator, layout: compactColumn() },
  { heading: "Member A", value: (row) => row.wireA, layout: contentColumn() },
  {
    heading: "Member A color",
    value: (row) => row.wireAColor,
    measureValue: (row) => getWireColorDisplay(row.wireAColor),
    cell: (row, _index, context) =>
      pdfWireColorCell(row.wireAColor, context.noWrap),
    optional: true,
    layout: colorColumn(),
  },
  { heading: "Member B", value: (row) => row.wireB, layout: contentColumn() },
  {
    heading: "Member B color",
    value: (row) => row.wireBColor,
    measureValue: (row) => getWireColorDisplay(row.wireBColor),
    cell: (row, _index, context) =>
      pdfWireColorCell(row.wireBColor, context.noWrap),
    optional: true,
    layout: colorColumn(),
  },
  {
    heading: "Pitch",
    value: (row) => row.pitch,
    optional: true,
    layout: compactColumn(),
  },
  {
    heading: "Direction",
    value: (row) => row.direction,
    layout: contentColumn(),
  },
  {
    heading: "Notes",
    value: (row) => row.notes,
    optional: true,
    layout: flexColumn(),
  },
];

const TERMINATION_COLUMNS: Array<PdfColumn<ReportTermination>> = [
  {
    heading: "Connector",
    value: (row) => row.connector,
    layout: contentColumn(),
  },
  { heading: "Pin", value: (row) => row.pin, layout: contentColumn() },
  {
    heading: "Label",
    value: (row) => row.pinLabel,
    optional: true,
    layout: contentColumn(),
  },
  { heading: "Wire", value: (row) => row.cable, layout: flexColumn() },
  { heading: "Cond.", value: (row) => row.conductor, layout: compactColumn() },
  {
    heading: "Signal",
    value: (row) => row.signal,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "Contact mfr.",
    value: (row) => row.contactManufacturer,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "Contact MPN",
    value: (row) => row.contactMpn,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "Seal PN",
    value: (row) => row.sealPn,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "Strip",
    value: (row) => row.stripLength,
    optional: true,
    layout: compactColumn(),
  },
  {
    heading: "Tooling",
    value: (row) => row.tooling,
    optional: true,
    layout: flexColumn(),
  },
  {
    heading: "Notes",
    value: (row) => row.notes,
    optional: true,
    layout: flexColumn(),
  },
];

function reportIntroduction(model: HarnessReportModel, context: PdfTableContext, options: PdfRenderOptions): Content[] {
  const title = clean(model.project.title) || "Untitled Harness";
  const showHistory = shouldIncludeRevisionHistory(options) && model.revisionHistory.length > 0;
  const sourceNote: Content = {
    text: "This report is generated documentation. The .wireform.json project remains the authoritative editable source.",
    style: "smallText",
    margin: showHistory ? [0, 0, 0, 10] : [0, 30, 0, 0],
  };
  return [
    { text: "WIREFORM", style: "coverSubtitle", margin: [0, showHistory ? 0 : 70, 0, 16] },
    { text: title, style: "coverTitle", margin: [0, 0, 0, 8] },
    { text: "Wiring Harness Engineering Report", fontSize: 16, color: PDF_COLORS.muted, margin: [0, 0, 0, 18] },
    {
      canvas: [
        { type: "line", x1: 0, y1: 0, x2: getPdfPageContentArea(context.orientation, context).width, y2: 0, lineWidth: 2, lineColor: PDF_COLORS.accent },
      ],
      margin: [0, 0, 0, 24],
    },
    ...(showHistory ? [sourceNote] : []),
    metadataTable([
      ["Project / Harness", title],
      ["Company", model.project.company],
      ["Revision", model.project.revision],
    ], context),
    ...(showHistory ? [
      heading("Revision History"),
      // The first description can flow from the space below the report metadata.
      // The diagram already starts on a new page. Omit trailing table space
      // so it cannot produce a blank page when the last revision fills a page.
      table(model.revisionHistory, REVISION_HISTORY_COLUMNS, "", context, { allowRowBreaks: true, bottomMargin: 0 }),
    ] : [sourceNote]),
  ];
}

function harnessImagesContent(
  images: readonly ReportHarnessImage[],
  includeImages: boolean,
): Content[] {
  if (!images.length) return [];
  return [
    heading("Additional Images", "before"),
    ...images.map((image, index) => ({
      stack: [
        ...(image.title
          ? [{ text: image.title, style: "subsectionHeading" }]
          : []),
        ...(includeImages && PDF_RASTER_IMAGE.test(image.dataUrl)
          ? [
              {
                image: image.dataUrl,
                // Leave enough vertical room for the section heading, image
                // title, caption, page header/footer, and group margins. An
                // oversized unbreakable portrait group can otherwise be
                // dropped by pdfmake instead of moved intact to the next page.
                fit: [440, 400] as [number, number],
                alignment: "center" as const,
                margin: [0, 4, 0, 8] as [number, number, number, number],
              },
            ]
          : [
              {
                text: `Harness image ${index + 1} could not be embedded.`,
                style: "empty",
                margin: [0, 4, 0, 8] as [number, number, number, number],
              },
            ]),
        ...(image.caption
          ? [
              {
                text: image.caption,
                style: "note",
                preserveLeadingSpaces: true,
              },
            ]
          : []),
      ],
      unbreakable: true,
      margin: [0, 0, 0, 18] as [number, number, number, number],
    })),
  ];
}

/** Overview plus readable vector focus views; empty distances never generate thousands of blank tiles. */
export function schematicPdfDetailViews(scene: HarnessSchematicScene, settings: PageSettings = {}): Bounds[] {
  if (choosePdfDiagramLayout(renderSchematicSvg(scene), settings).scale >= .65) return [];
  const area = diagramArea("landscape", settings);
  const width = area.width / .65, height = Math.max(100, area.height - 44) / .65;
  const views: Bounds[] = [];
  for (const rect of scene.focusRects) {
    if (views.some(view => rect.x >= view.minX + 12 && rect.y >= view.minY + 12 && rect.x + rect.width <= view.maxX - 12 && rect.y + rect.height <= view.maxY - 12)) continue;
    const centerX = rect.x + rect.width / 2, centerY = rect.y + rect.height / 2;
    const viewWidth = Math.max(width, rect.width + 32), viewHeight = Math.max(height, rect.height + 32);
    views.push({ minX: centerX - viewWidth / 2, minY: centerY - viewHeight / 2, maxX: centerX + viewWidth / 2, maxY: centerY + viewHeight / 2 });
  }
  return views;
}

function schematicContent(scene: HarnessSchematicScene, includeGraphic: boolean, context: PdfTableContext): Content[] {
  const content: Content[] = [];
  const overview = renderSchematicSvg(scene);
  const layout = choosePdfDiagramLayout(overview, context);
  content.push({ ...heading("Harness Schematic", "before"), pageOrientation: layout.pageOrientation });
  content.push({ text: SCHEMATIC_LOCATION_NOTE, style: "smallText", margin: [0, 0, 0, 8] });
  if (!scene.entities.length) content.push({ text: "No harness components are defined.", style: "empty" });
  else if (includeGraphic) {
    content.push({ svg: overview, fit: [layout.fit[0], Math.max(1, layout.fit[1] - 44)], alignment: "center" });
    const details = schematicPdfDetailViews(scene, context);
    details.forEach((view, index) => {
      const svg = renderSchematicSvg(scene, view), fit = choosePdfDiagramLayout(svg, context);
      content.push({ ...heading(`Harness Schematic — Detail ${index + 1} / ${details.length}`, "before"), pageOrientation: fit.pageOrientation });
      content.push({ text: "Detail view. Complete callouts are repeated where they fit. The overview shows full connectivity; the component legend gives complete names, scopes and part numbers.", style: "smallText", margin: [0, 0, 0, 8] });
      content.push({ svg, fit: [fit.fit[0], Math.max(1, fit.fit[1] - 44)], alignment: "center" });
    });
  } else content.push({ text: "The harness schematic could not be embedded in this PDF; component associations remain in the legend below.", style: "empty" });
  if (scene.annotations.length) {
    const columns: Array<PdfColumn<PlacedSchematicAnnotation>> = [
      { heading: "Reference / name", value: row => row.label, layout: contentColumn() },
      { heading: "Type", value: row => row.type, layout: contentColumn() },
      { heading: "Part number", value: row => row.partNumber, layout: contentColumn(), optional: true },
      { heading: "Qty", value: row => row.quantityDisplay, layout: compactColumn() },
      { heading: "Attached to / scope", value: row => row.target, layout: flexColumn() },
      { heading: "Location status", value: row => row.anchorPoint ? row.status : `Unplaced: ${row.status}`, layout: flexColumn() },
    ];
    content.push({ ...heading("Schematic Assembly Components", "before"), pageOrientation: "portrait" });
    content.push(table(scene.annotations, columns, "", context));
  }
  if (scene.annotations.some(row => !row.anchorPoint)) {
    content.push(subsection("Unplaced Components"));
    content.push({ ul: scene.annotations.filter(row => !row.anchorPoint).map(row => `${row.label} · ${row.target} · ${row.status}`), style: "smallText" });
  }
  if (scene.diagnostics.length) {
    content.push(subsection("Schematic Diagnostics"));
    content.push({ ul: scene.diagnostics, style: "smallText" });
  }
  return content;
}

export function buildHarnessPdfDocument(
  model: HarnessReportModel,
  options: PdfRenderOptions = {},
): TDocumentDefinitions {
  const includeDiagram = options.includeDiagram !== false;
  const includeImages = options.includeImages !== false;
  const title = clean(model.project.title) || "Untitled Harness";
  const revision = clean(model.project.revision);
  const headerTitle = `${title} — Wiring Harness Report${revision ? ` — Rev ${revision}` : ""}`;
  const portrait: PdfTableContext = { orientation: "portrait", pageSize: options.pageSize, pageMargins: options.pageMargins, fontMetrics: options.fontMetrics };
  const landscape: PdfTableContext = { ...portrait, orientation: "landscape" };
  const content: Content[] = reportIntroduction(model, portrait, options);
  const diagramLayout = choosePdfDiagramLayout(model.diagramSvg, options);

  content.push({
    ...heading("Harness Diagram", "before"),
    pageOrientation: diagramLayout.pageOrientation,
  });
  content.push(
    includeDiagram
      ? {
          svg: model.diagramSvg,
          fit: diagramLayout.fit,
          alignment: "center",
          margin: [0, 8, 0, 0],
        }
      : {
          text: "The harness diagram could not be embedded in this PDF.",
          style: "empty",
        },
  );

  if (includeDiagram && shouldIncludeHarnessAssemblyDrawing(options)) {
    model.assemblyDrawing.forEach((sheet, index) => {
      const svg = includeImages ? sheet.svg : sheet.svgWithoutPhotos;
      const layout = choosePdfDiagramLayout(svg, options);
      content.push({
        ...heading(index ? `Harness Assembly Drawing · Sheet ${index + 1}` : "Harness Assembly Drawing", "before"),
        pageOrientation: layout.pageOrientation,
      }, { svg, fit: layout.fit, alignment: "center" });
    });
  }

  if (model.schematic && shouldIncludeHarnessSchematic(options)) content.push(...schematicContent(model.schematic, options.includeSchematic ?? includeDiagram, portrait));

  content.push({
    ...heading("Connection Mapping", "before"),
    pageOrientation: "portrait",
  });
  content.push({
    text: "From/To indicates deterministic report ordering and does not imply electrical signal direction.",
    style: "smallText",
    margin: [0, 0, 0, 8],
  });
  content.push(
    table(
      model.connectionMapping,
      CONNECTION_MAPPING_COLUMNS,
      "No physical conductors are defined.",
      portrait,
    ),
  );

  content.push({
    ...heading("Connectors", "before"),
    pageOrientation: "landscape",
  });
  if (model.connectors.length) {
    for (const connector of model.connectors.filter((item) => !item.compact)) {
      content.push(...connectorContent(connector, includeImages, landscape));
    }
    const compactConnectors = model.connectors.filter((item) => item.compact);
    if (compactConnectors.length) {
      content.push(subsection("Simple One-Pin Connectors"));
      content.push(table(compactConnectors, COMPACT_CONNECTOR_COLUMNS, "", landscape));
    }
  } else {
    content.push({ text: "No connectors are defined.", style: "empty" });
  }

  content.push(heading("Wires / Cables / Bundles", "before"));
  content.push(table(model.cables, CABLE_COLUMNS, "No cables or wires are defined.", landscape));
  for (const cable of model.cables) content.push(...cableDetails(cable, landscape));
  if (model.purchasedAssemblies?.length) {
    content.push(heading("Purchased Cable Assemblies", "before"));
    content.push(table(model.purchasedAssemblies, PURCHASED_ASSEMBLY_COLUMNS, "", landscape));
    for (const group of model.assemblyAccessories ?? []) {
      content.push(subsection(`${group.designator} Additional Components`));
      content.push(table(group.additionalComponents, CABLE_COMPONENT_COLUMNS, "", landscape));
    }
  }

  if (model.twistedPairs.length) {
    content.push(heading("Twisted Pairs", "before"));
    content.push(table(model.twistedPairs, TWISTED_PAIR_COLUMNS, "", landscape));
  }

  if (model.terminations.length) {
    content.push(heading("Terminations", "before"));
    content.push(table(model.terminations, TERMINATION_COLUMNS, "", landscape));
  }

  content.push(heading("Bill of Materials", "before"));
  content.push(
    table(sortBomRows(model.bomRows), REPORT_BOM_COLUMNS, "No BOM items are defined.", landscape),
  );

  if (model.assemblyOverview.length && shouldIncludeAssemblyOverview(options)) {
    content.push(...assemblyOverviewContent(model.assemblyOverview, landscape));
  }

  if (model.project.notes.trim()) {
    content.push({
      ...heading("Harness Notes", "before"),
      pageOrientation: "portrait",
    });
    content.push({
      text: model.project.notes,
      style: "note",
      preserveLeadingSpaces: true,
      margin: [0, 0, 0, 8],
    });
  }

  content.push(...harnessImagesContent(model.harnessImages, includeImages));

  return {
    pageSize: options.pageSize ?? "A4",
    pageOrientation: "portrait",
    pageMargins: [...(options.pageMargins ?? PDF_PAGE_MARGINS)],
    compress: true,
    info: {
      title: `${title} — Wiring Harness Report`,
      author: model.project.company || "WireForm",
      subject: "Wiring harness engineering report",
      keywords: "WireForm, wiring harness, engineering report",
      creator: "WireForm",
      producer: "WireForm / pdfmake",
      creationDate: DETERMINISTIC_PDF_DATE,
      modDate: DETERMINISTIC_PDF_DATE,
    },
    header: {
      text: headerTitle,
      fontSize: 8,
      color: PDF_COLORS.muted,
      margin: [(options.pageMargins ?? PDF_PAGE_MARGINS)[0], 22, (options.pageMargins ?? PDF_PAGE_MARGINS)[2], 0],
    },
    footer: (currentPage, pageCount) => ({
      columns: [
        { text: "WireForm", alignment: "left" },
        { text: `Page ${currentPage} / ${pageCount}`, alignment: "right" },
      ],
      fontSize: 8,
      color: PDF_COLORS.muted,
      margin: [(options.pageMargins ?? PDF_PAGE_MARGINS)[0], 0, (options.pageMargins ?? PDF_PAGE_MARGINS)[2], 20],
    }),
    defaultStyle: {
      font: "Roboto",
      fontSize: 9,
      color: PDF_COLORS.ink,
    },
    styles: PDF_STYLES,
    content,
  };
}

export function pdfReportFilenameForTitle(title: string) {
  return htmlReportFilenameForTitle(title).replace(/\.html$/, ".pdf");
}

export function downloadGeneratedPdf({ blob, filename }: GeneratedPdfReport) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function loadPdfMake() {
  const [pdfModule, vfsModule] = await Promise.all([
    import("pdfmake/build/pdfmake.js"),
    import("pdfmake/build/vfs_fonts.js"),
  ]);
  const pdfMake = pdfModule.default;
  const vfs = vfsModule.default;
  pdfMake.addVirtualFileSystem(vfs);
  return pdfMake;
}

export async function generateHarnessPdf(
  model: HarnessReportModel,
  filename = pdfReportFilenameForTitle(model.project.title),
  options: PdfRenderOptions = {},
): Promise<GeneratedPdfReport> {
  const pdfMake = await loadPdfMake();
  const measuredOptions = { ...options, fontMetrics: options.fontMetrics ?? await createPdfReportFontMetrics(pdfMake) };
  try {
    const blob = await pdfMake.createPdf(buildHarnessPdfDocument(model, measuredOptions)).getBlob();
    return { blob, filename, warnings: [] };
  } catch (error) {
    try {
      const fallback = buildHarnessPdfDocument(model, {
        ...measuredOptions,
        includeDiagram: false,
        includeSchematic: false,
        includeImages: false,
      });
      const blob = await pdfMake.createPdf(fallback).getBlob();
      return {
        blob,
        filename,
        warnings: [
          "The diagram or an embedded image could not be rendered. The PDF contains the report text without embedded graphics.",
        ],
      };
    } catch {
      throw error;
    }
  }
}

export async function downloadHarnessPdf(
  model: HarnessReportModel,
  filename = pdfReportFilenameForTitle(model.project.title),
  options: PdfRenderOptions = {},
): Promise<PdfDownloadResult> {
  const generated = await generateHarnessPdf(model, filename, options);
  downloadGeneratedPdf(generated);
  return { warnings: generated.warnings };
}
