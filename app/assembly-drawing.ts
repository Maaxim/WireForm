import { buildAssemblyDrawingGraph, type AssemblyDrawingAccessory, type AssemblyDrawingConnector,
  type AssemblyDrawingEndpoint, type AssemblyDrawingGraph, type AssemblyDrawingRun } from "./assembly-drawing-model.ts";
import type { AssemblyRow } from "./assembly-overview.ts";
import { formatBomQuantity, type buildReportBom } from "./bom.ts";
import type { HarnessProject } from "./model.ts";
import { formatNumericProperty } from "./numeric-property.ts";
import { wrapPdfCellText } from "./report-table-layout.ts";
import type { SchematicSymbol } from "./schematic-components.ts";
import { serializeSchematicPrimitive, type SchematicPrimitive } from "./schematic-scene.ts";
import { getWireColorHex, getWireColorStripeHex } from "./wire-colors.ts";

const WIDTH = 800;
const MAX_SHEET_HEIGHT = 895;
const TOP = 77;
const BOTTOM = 34;
const ROW_GAP = 12;
const AXIS_Y = 102;
const FROM = 182;
const TO = WIDTH - FROM;
const INK = "#213744";
const MUTED = "#50636e";
const BORDER = "#94a7b3";
const PALE = "#edf3f6";

type RunBlock = { kind: "run"; height: number; run: AssemblyDrawingRun;
  owners: Array<AssemblyDrawingConnector | undefined>; endpoints: AssemblyDrawingConnector[][];
  markers: Array<{ accessory: AssemblyDrawingAccessory; index: number; x: number; dy: number; end?: "from" | "to" }> };
type Block = RunBlock | { kind: "connector"; height: number; connector: AssemblyDrawingConnector; runs: AssemblyDrawingRun[] } |
  { kind: "callout"; height: number; ownerId: string; caption: string; lines: string[] };
type PositionedBlock = Block & { y: number };
type LayoutSheet = { height: number; blocks: PositionedBlock[] };
export interface AssemblyDrawingSheet { svg: string; svgWithoutPhotos: string }

const compact = (value: string) => value.replace(/\s+/g, " ").trim();
const shorten = (value: string, limit: number) => value.length > limit ? `${value.slice(0, limit - 1).trimEnd()}…` : value;
const itemRef = (item: number | undefined) => item === undefined ? "" : `Item #${item}`;
const join = (...parts: Array<string | undefined>) => parts.filter(Boolean).join(" · ");
const mm = (value: number) => `${formatNumericProperty(value)} mm`;
// The same wrapper as PDF report tables, with a conservative allowance for SVG font substitution.
const wrap = (value: string, width: number, size = 14) => wrapPdfCellText(value, width * 0.87, size);
const runKind: Record<AssemblyDrawingRun["kind"], string> = {
  wire: "Wire", bundle: "Bundle", cable: "Multicore cable", purchased: "Purchased assembly",
};

function accessoryText(accessory: AssemblyDrawingAccessory, index: number) {
  const { placement, pieceLengthMm, unit, quantity } = accessory;
  const pieces = pieceLengthMm === undefined ? undefined : `${mm(pieceLengthMm)} each`;
  const total = quantity === undefined ? undefined : `${formatBomQuantity(quantity)} ${unit}${pieces ? " total" : ""}`;
  return join(`A${index + 1}  ${accessory.label}`, itemRef(accessory.bomItem), pieces, total, placement.description, placement.reason);
}

function placeMarkers(run: AssemblyDrawingRun) {
  const markers: RunBlock["markers"] = [];
  run.accessories.forEach((accessory, index) => {
    for (const { fraction, end } of accessory.placement.positions) {
      const x = FROM + 14 + fraction * (TO - FROM - 28);
      const dy = [0, -27, 33].find(lane => !markers.some(marker => marker.dy === lane && Math.abs(marker.x - x) < 82));
      if (dy !== undefined) markers.push({ accessory, index, x, dy, end });
    }
  });
  return markers;
}

export function layoutAssemblyDrawing(graph: AssemblyDrawingGraph): LayoutSheet[] {
  const connectors = new Map(graph.connectors.map(connector => [connector.id, connector]));
  const runs = new Map(graph.runs.map(run => [run.id, run]));
  const runsAtConnector = new Map<string, AssemblyDrawingRun[]>();
  for (const run of graph.runs) for (const id of new Set([...run.endpoints.from, ...run.endpoints.to].map(end => end.connectorId))) {
    const siblings = runsAtConnector.get(id);
    if (siblings) siblings.push(run);
    else runsAtConnector.set(id, [run]);
  }
  const placed = new Set<string>();
  const blocks: Block[] = [];
  function callout(ownerId: string, caption: string, entries: string[]) {
    // Keep normal callouts whole. Split only a callout too large to fit on an empty sheet.
    const linesPerSheet = Math.floor((MAX_SHEET_HEIGHT - TOP - BOTTOM - 48) / 18);
    let lines: string[] = [];
    let continuation = false;
    function finish() {
      if (!lines.length) return;
      blocks.push({ kind: "callout", ownerId, caption: continuation ? `${caption} (continued)` : caption, lines, height: 45 + lines.length * 18 });
      lines = [];
      continuation = true;
    }
    for (const entry of entries) {
      const wrapped = wrap(entry, WIDTH - 102);
      if (lines.length + wrapped.length > linesPerSheet) finish();
      for (let start = 0; start < wrapped.length; start += linesPerSheet) {
        if (start) finish();
        lines.push(...wrapped.slice(start, start + linesPerSheet));
      }
    }
    finish();
  }
  function connectorParts(connector: AssemblyDrawingConnector) {
    callout(connector.id, `${connector.designator} · Connector parts`, connector.parts.map(part =>
      join(compact(part.label), itemRef(part.bomItem), part.quantity, part.included ? "Included in assembly" : undefined)));
  }
  const endpoints = (ends: AssemblyDrawingEndpoint[]) => ends.flatMap(end => {
    const connector = connectors.get(end.connectorId);
    return connector ? [connector] : [];
  });
  graph.groups.forEach(({ runIds, connectorIds }) => {
    for (const runId of runIds) {
      const run = runs.get(runId)!;
      const ends = [endpoints(run.endpoints.from), endpoints(run.endpoints.to)];
      const owners = ends.map(([connector, ...others]) => {
        if (!connector || others.length || placed.has(connector.id)) return undefined;
        placed.add(connector.id);
        return connector;
      });
      const markers = placeMarkers(run);
      blocks.push({ kind: "run", height: 204, run, owners, endpoints: ends, markers });
      const endpointNames = ends.flatMap((end, index) => end.length > 1 ?
        [`${index === 0 ? "From" : "To"} connections: ${end.map(connector => connector.designator).join(", ")} · Branch routing unspecified`] : []);
      callout(run.id, `${run.designator} · Branch connections`, endpointNames);
      callout(run.id, `${run.designator} · Additional components`, run.accessories.map(accessoryText));
      if (run.conductorBomItems.length) callout(run.id, `${run.designator} · Conductor materials`,
        [`BOM items: ${run.conductorBomItems.map(number => `#${number}`).join(", ")}`]);
      for (const connector of owners) if (connector) connectorParts(connector);
    }
    for (const id of connectorIds) {
      if (placed.has(id)) continue;
      const connector = connectors.get(id)!;
      blocks.push({ kind: "connector", height: 112, connector, runs: runsAtConnector.get(id) ?? [] });
      connectorParts(connector);
    }
  });

  const sheets: LayoutSheet[] = [];
  let sheet: LayoutSheet | undefined;
  for (const [index, block] of blocks.entries()) {
    const nextY = sheet ? sheet.height - BOTTOM + ROW_GAP : TOP;
    const next = blocks[index + 1];
    const ownerId = block.kind === "run" ? block.run.id : block.kind === "connector" ? block.connector.id : undefined;
    const together = ownerId && next?.kind === "callout" && next.ownerId === ownerId ? ROW_GAP + next.height : 0;
    const height = TOP + block.height + together + BOTTOM <= MAX_SHEET_HEIGHT ? block.height + together : block.height;
    if (!sheet || nextY + height + BOTTOM > MAX_SHEET_HEIGHT) {
      sheet = { height: TOP + BOTTOM, blocks: [] };
      sheets.push(sheet);
    }
    const y = sheet.blocks.length ? nextY : TOP;
    sheet.blocks.push({ ...block, y });
    sheet.height = y + block.height + BOTTOM;
  }
  return sheets;
}

type Attrs = SchematicPrimitive["attrs"];
const primitive = (tag: SchematicPrimitive["tag"], attrs: Attrs, value?: string) =>
  serializeSchematicPrimitive({ tag, attrs, text: value });
const text = (value: string, x: number, y: number, style: Attrs = {}) =>
  primitive("text", { x, y, "font-size": 14, ...style }, value);
const rect = (x: number, y: number, width: number, height: number, style: Attrs = {}) =>
  primitive("rect", { x, y, width, height, ...style });
const line = (x1: number, y1: number, x2: number, y2: number, style: Attrs = {}) =>
  primitive("line", { x1, y1, x2, y2, stroke: BORDER, ...style });
const points = (coordinates: string, style: Attrs) => primitive("polygon", { points: coordinates, ...style });
const box = { stroke: BORDER, fill: PALE, rx: 4 };

function photoBox(photo: NonNullable<AssemblyDrawingConnector["photo"]>) {
  const { width, height } = photo;
  const scale = width > 0 && height > 0 ? Math.min(87 / width, 54 / height) : undefined;
  return scale === undefined ? [87, 54] : [width * scale, height * scale];
}

function connectorSymbol(connector: AssemblyDrawingConnector, x: number, y: number, photos: boolean) {
  if (photos && connector.photo) {
    const { dataUrl } = connector.photo;
    const [w, h] = photoBox(connector.photo);
    return `<image x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet" xlink:href="${dataUrl.replace(/\s/g, "")}"/>`;
  }
  if (connector.kind === "junction" || connector.kind === "splice") {
    return rect(x - 25, y - 10, 50, 20, { ...box, rx: connector.kind === "splice" ? 9 : 1, stroke: INK });
  }
  return rect(x - 29, y - 20, 58, 40, { ...box, stroke: INK, "stroke-width": 1.5 }) +
    rect(x - 19, y - 12, 38, 24, { ...box, fill: "white" }) +
    line(x - 35, y, x - 29, y, { stroke: INK, "stroke-width": 2 }) +
    line(x + 29, y, x + 35, y, { stroke: INK, "stroke-width": 2 });
}

function accessorySymbol(symbol: SchematicSymbol, x: number, y: number) {
  const base = { ...box, stroke: INK, "stroke-width": 1.15 };
  if (symbol === "ferrite") return rect(x - 10, y - 8, 20, 16, { ...base, fill: "#8299a6" }) + line(x, y - 7, x, y + 7, { stroke: INK });
  if (symbol === "label") return rect(x - 11, y - 10, 22, 16, { ...base, fill: "#fff7da" }) + line(x - 7, y - 4, x + 7, y - 4);
  if (symbol === "heat-shrink") return rect(x - 16, y - 5, 32, 10, { ...base, fill: "#adbdc5", rx: 5 });
  if (symbol === "sleeve") return rect(x - 20, y - 6, 40, 12, base) +
    [-12, -4, 4, 12].map(offset => line(x + offset - 3, y + 6, x + offset + 3, y - 6)).join("");
  if (symbol === "band") return rect(x - 3, y - 10, 6, 20, { ...base, fill: INK });
  return rect(x - 8, y - 7, 16, 14, base);
}

function connectorDescription(connector: AssemblyDrawingConnector) {
  return join(connector.kind !== "junction" ? `${connector.pinCount} ${connector.pinCount === 1 ? "pin" : "pins"}` : "Junction",
    itemRef(connector.bomItem));
}

function renderRunAxis(run: AssemblyDrawingRun) {
  const base = { stroke: INK, "stroke-width": 1.4 };
  if (run.kind === "wire") {
    const stripe = getWireColorStripeHex(run.color);
    return line(FROM, AXIS_Y, TO, AXIS_Y, { ...base, "stroke-width": 6 }) +
      line(FROM, AXIS_Y, TO, AXIS_Y, { stroke: getWireColorHex(run.color), "stroke-width": 4 }) +
      (stripe ? line(FROM, AXIS_Y, TO, AXIS_Y, { stroke: stripe, "stroke-width": 4, "stroke-dasharray": "9 8" }) : "");
  }
  const jacket = run.kind === "bundle" ? "" : rect(FROM, AXIS_Y - 9, TO - FROM, 18,
    { ...box, stroke: INK, fill: "white", rx: run.kind === "purchased" ? 8 : 3,
      ...(run.kind === "purchased" ? { "stroke-dasharray": "8 3" } : {}) });
  const shield = run.shieldColor
    ? rect(FROM + 2, AXIS_Y - 12, TO - FROM - 4, 24, { ...box, stroke: getWireColorHex(run.shieldColor), fill: "none", "stroke-dasharray": "4 3" }) : "";
  return jacket + shield + [-4, 0, 4].map(dy => line(FROM + 5, AXIS_Y + dy, TO - 5, AXIS_Y + dy, base)).join("");
}

function renderDimension(run: AssemblyDrawingRun) {
  const size = run.dimension;
  const center = { "text-anchor": "middle", fill: MUTED };
  if (!size) return text("Length unspecified", WIDTH / 2, 184, center);
  const range = size.min === size.max ? mm(size.min) : `${formatNumericProperty(size.min)}–${mm(size.max)}`;
  const label = !size.complete ? `Known conductor lengths: ${range}` :
    size.min !== size.max ? `Conductor lengths: ${range}` : range;
  const y = 166;
  return (size.complete ? line(FROM, y, TO, y) + line(FROM, y - 11, FROM, y + 6) + line(TO, y - 11, TO, y + 6) +
    points(`${FROM},${y} ${FROM + 8},${y - 3} ${FROM + 8},${y + 3}`, { fill: MUTED }) +
    points(`${TO},${y} ${TO - 8},${y - 3} ${TO - 8},${y + 3}`, { fill: MUTED }) : "") +
    text(label, WIDTH / 2, 184, center);
}

function renderDrawing(layout: LayoutSheet[], photos: boolean) {
  const ownerSheets = new Map<string, number>();
  const runSheets = new Map<string, number>();
  const calloutSheets = new Map<string, number[]>();
  layout.forEach((sheet, index) => {
    for (const block of sheet.blocks) {
      if (block.kind === "connector") ownerSheets.set(block.connector.id, index + 1);
      if (block.kind === "run") {
        runSheets.set(block.run.id, index + 1);
        for (const connector of block.owners) if (connector) ownerSheets.set(connector.id, index + 1);
      }
      if (block.kind === "callout") {
        const key = block.ownerId;
        const pages = calloutSheets.get(key) ?? [];
        if (!pages.includes(index + 1)) pages.push(index + 1);
        calloutSheets.set(key, pages);
      }
    }
  });
  const font = { "font-weight": "bold" };
  const center = { "text-anchor": "middle" };
  const subtle = { fill: MUTED };
  const details = (id: string, page: number, label: string) => {
    const pages = calloutSheets.get(id)?.filter(value => value !== page);
    return pages?.length ? `${label} · ${pages.length > 2 ? `S${pages[0]}–S${pages.at(-1)}` : pages.map(value => `S${value}`).join(", ")}` : undefined;
  };
  return layout.map((sheet, index) => {
    const page = index + 1;
    const contents = sheet.blocks.map(block => {
      let inner = rect(1, 0, WIDTH - 2, block.height, { ...box, fill: "white" });
      if (block.kind === "run") {
        const { run } = block;
        const kind = join(runKind[run.kind], `${run.conductorCount} ${run.conductorCount === 1 ? "conductor" : "conductors"}`,
          run.shieldColor ? "Shielded" : undefined, itemRef(run.bomItem), details(run.id, page, "Callouts"));
        inner += rect(2, 1, WIDTH - 4, 45, { fill: PALE, rx: 3 });
        inner += text(shorten(run.designator, 12), 16, 20, { ...font, "font-size": 17 });
        inner += text(shorten(compact(run.description), 74), 140, 20, subtle);
        inner += text(shorten(kind, 106), 16, 39, subtle);
        inner += renderRunAxis(run);
        if (run.pairs.length) {
          const pair = run.pairs[0];
          const pitch = pair.pitch ? `${pair.pitch} pitch` : undefined;
          const label = run.pairs.length === 1 ? join(pair.name, pitch) : join(`${run.pairs.length} twisted pairs`, pair.name, pitch);
          inner += text(shorten(label, 61), WIDTH / 2, 62, { ...center, ...subtle });
        }
        for (const [end, endpoints] of block.endpoints.entries()) {
          const x = end === 0 ? 87 : WIDTH - 87;
          const conductorX = end === 0 ? FROM : TO;
          const connector = block.owners[end];
          if (connector) {
            const halfWidth = photos && connector.photo ? photoBox(connector.photo)[0] / 2 : connector.kind === "connector" ? 35 : 25;
            inner += line(conductorX, AXIS_Y, x + (end === 0 ? halfWidth : -halfWidth), AXIS_Y, { stroke: INK, "stroke-width": 1.4 });
            inner += connectorSymbol(connector, x, AXIS_Y - 2, photos);
            inner += text(shorten(connector.designator, 16), x, 66, { ...center, ...font, "font-size": 16 });
            inner += text(connectorDescription(connector), x, 139, { ...center, ...subtle });
            const caption = connector.factoryOwner ? `Included in ${connector.factoryOwner}` :
              details(connector.id, page, "Parts") ?? (connector.parts.length ? "See connector parts" : undefined);
            const description = shorten(compact(connector.description), 38);
            for (const [i, value] of wrap(description, 154, 13).slice(0, 2).entries()) {
              inner += text(value, x, 157 + i * 15, { ...center, ...subtle, "font-size": 13 });
            }
            if (caption) inner += text(shorten(caption, 24), x, 188, { ...center, ...subtle, "font-size": 13 });
          } else {
            // A dashed leader indicates an association without suggesting a physical branch shape.
            inner += line(conductorX, AXIS_Y, x + (end === 0 ? 68 : -68), AXIS_Y, { "stroke-dasharray": "4 3" });
            const [attachment] = endpoints;
            const label = endpoints.length > 1 ? `${endpoints.length} connectors` : attachment ? shorten(attachment.designator, 16) : "Open";
            inner += rect(x - 68, 87, 136, 30, { ...box, fill: endpoints.length ? PALE : "white" });
            inner += text(label, x, 107, { ...center, ...font });
            if (attachment) {
              const reference = endpoints.length > 1 ? details(run.id, page, "Branch callout") ?? "See branch callout" :
                `Connector on S${ownerSheets.get(attachment.id)}`;
              inner += text(reference, x, 138, { ...center, ...subtle, "font-size": 13 });
            }
          }
        }
        for (const { accessory, index: marker, x, dy, end } of block.markers) {
          const y = AXIS_Y + dy;
          if (dy) inner += line(x, AXIS_Y, x, y, { stroke: MUTED, "stroke-dasharray": "3 2" });
          inner += accessorySymbol(accessory.symbol, x, y);
          const perEnd = end && accessory.pieceLengthMm !== undefined ? ` · ${mm(accessory.pieceLengthMm)}` : "";
          inner += text(`A${marker + 1}${perEnd}`, dy < 0 ? x + 23 : x, dy < 0 ? y + 4 : y + 20,
            { ...center, ...subtle, ...(dy < 0 ? { "text-anchor": "start" } : {}), "font-size": 12 });
        }
        inner += renderDimension(run);
      } else if (block.kind === "connector") {
        const { connector } = block;
        inner += connectorSymbol(connector, 70, 50, photos);
        inner += text(connector.designator, 132, 26, { ...font, "font-size": 17 });
        inner += text(join(connectorDescription(connector), connector.factoryOwner ? `Included in ${connector.factoryOwner}` : undefined,
          details(connector.id, page, "Parts")), 132, 49, subtle);
        inner += text(shorten(compact(connector.description), 82), 132, 71, subtle);
        const associations = block.runs.map(run => `${run.designator} (S${runSheets.get(run.id)})`);
        inner += text(associations.length ? `Connected to ${associations.slice(0, 3).join(", ")}${associations.length > 3 ? ` and ${associations.length - 3} more` : ""}` : "Unconnected",
          132, 93, subtle);
      } else {
        inner += line(17, 0, 17, block.height, { stroke: BORDER, "stroke-width": 2 });
        inner += text(shorten(block.caption, 95), 33, 24, font);
        inner += block.lines.map((value, i) => text(value, 34, 45 + i * 18, subtle)).join("");
      }
      return `<g transform="translate(0 ${block.y})">${inner}</g>`;
    }).join("");
    const heading = `Sheet ${page} of ${layout.length}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${WIDTH}" height="${sheet.height}" viewBox="0 0 ${WIDTH} ${sheet.height}">` +
      `<title>Harness Assembly Drawing · ${heading}</title><g font-family="Roboto, Arial, sans-serif" fill="${INK}">${rect(0, 0, WIDTH, sheet.height, { fill: "#fff" })}` +
      text(heading, 1, 24, { ...font, "font-size": 18 }) +
      text("Runs are symbolic. Repeated designators refer to the same component.", 1, 51, subtle) +
      contents + text("Not to scale", WIDTH - 2, sheet.height - 11, { ...subtle, "text-anchor": "end" }) + "</g></svg>";
  });
}

export function buildHarnessAssemblyDrawing(project: HarnessProject, assembly: AssemblyRow, bom: ReturnType<typeof buildReportBom>): AssemblyDrawingSheet[] {
  const graph = buildAssemblyDrawingGraph(project, assembly, bom);
  const layout = layoutAssemblyDrawing(graph);
  const svg = renderDrawing(layout, true);
  const fallback = graph.connectors.some(connector => connector.photo) ? renderDrawing(layout, false) : svg;
  return svg.map((value, index) => ({ svg: value, svgWithoutPhotos: fallback[index] }));
}
