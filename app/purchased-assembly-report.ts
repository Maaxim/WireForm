import type { HarnessProject } from "./model.ts";
import type { PurchasedAssemblyClassification } from "./purchased-assemblies.ts";
import { compactColumn, contentColumn, flexColumn } from "./report-table-layout.ts";
import { formatApprovedAlternatives } from "./approved-alternatives.ts";
import { naturalCompare, type BomRow } from "./bom.ts";
import { wrapPdfCellText } from "./report-table-layout.ts";
import type { HarnessSchematicScene, SchematicSceneEntity } from "./schematic-scene.ts";
import { serializeSchematicPrimitive } from "./schematic-scene.ts";
import { formatDiagramAdditionalComponentEntry, type ReportAdditionalComponentEntry } from "./report-additional-components.ts";

export interface ReportPurchasedAssembly {
  designator: string; manufacturer: string; mpn: string; description: string;
  length: string; includedConnectors: string; quantity: number; unit: string; approvedAlternatives: string;
}

export function buildPurchasedAssemblyReport(project: HarnessProject, classification: PurchasedAssemblyClassification): ReportPurchasedAssembly[] {
  return classification.assemblies.map(({ parent }) => ({
    designator: parent.designator, manufacturer: parent.purchasedAssembly!.manufacturer, mpn: parent.purchasedAssembly!.mpn,
    description: parent.purchasedAssembly!.description ?? "", length: parent.length,
    includedConnectors: parent.purchasedAssembly!.includedConnectorIds.map(id => project.components.find(node => node.id === id)!.designator).sort(naturalCompare).join(", "),
    quantity: 1, unit: "pcs", approvedAlternatives: formatApprovedAlternatives(parent.purchasedAssembly!.approvedAlternatives),
  })).sort((a, b) => naturalCompare(a.designator, b.designator));
}

/** One sizing/content definition consumed by both report renderers. */
export const PURCHASED_ASSEMBLY_COLUMNS = [
  { heading: "Designator", value: (row: ReportPurchasedAssembly) => row.designator, layout: contentColumn() },
  { heading: "Manufacturer", value: (row: ReportPurchasedAssembly) => row.manufacturer, layout: contentColumn() },
  { heading: "MPN", value: (row: ReportPurchasedAssembly) => row.mpn, layout: contentColumn() },
  { heading: "Description", value: (row: ReportPurchasedAssembly) => row.description, layout: flexColumn(), optional: true },
  { heading: "Length", value: (row: ReportPurchasedAssembly) => row.length, layout: compactColumn(), optional: true },
  { heading: "Included Connectors", value: (row: ReportPurchasedAssembly) => row.includedConnectors, layout: contentColumn() },
  { heading: "Qty", value: (row: ReportPurchasedAssembly) => row.quantity, layout: compactColumn() },
  { heading: "Unit", value: (row: ReportPurchasedAssembly) => row.unit, layout: compactColumn() },
  { heading: "Approved alternatives", value: (row: ReportPurchasedAssembly) => row.approvedAlternatives, layout: flexColumn(), optional: true },
];

/** Procurement callouts, with no electrical ports/edges or synthetic topology. */
export function addPurchasedAssemblyCallouts(scene: HarnessSchematicScene, rows: ReportPurchasedAssembly[], accessories: {
  designator: string;
  additionalComponents: (ReportAdditionalComponentEntry & { mpn: string })[];
}[], bomRows: readonly BomRow[]) {
  if (!rows.length) return scene;
  let y = scene.bounds.maxY + 24;
  const x = scene.bounds.minX + 20, width = 480;
  const entities: SchematicSceneEntity[] = [], focusRects = [];
  for (const row of rows) {
    const owners = [row.designator, ...row.includedConnectors.split(", ")];
    const lines = [`${row.designator} — Purchased Cable Assembly`, `${row.manufacturer} / ${row.mpn}`, row.description,
      `Length: ${row.length || "Not specified"} · Included Connectors: ${row.includedConnectors}`,
      ...accessories.filter(group => owners.includes(group.designator)).flatMap(group => group.additionalComponents.map(part => {
        const partNumber = part.mpn ? ` (${part.mpn})` : "";
        const bomUnit = part.bomItemNumber === undefined ? undefined : bomRows[part.bomItemNumber - 1]?.unit;
        const entry = formatDiagramAdditionalComponentEntry(part.type, part.calculatedQuantity, part.unit, part.bomItemNumber, bomUnit);
        return `External accessory on ${group.designator}${partNumber}: ${entry}`;
      }))]
      .filter(Boolean).flatMap(line => wrapPdfCellText(line, width - 24, 12));
    const height = lines.length * 18 + 24;
    const rect = { x, y, width, height }; focusRects.push(rect);
    entities.push({ id: `purchased:${row.designator}`, kind: "group", title: `${row.designator} Purchased Cable Assembly`, labelBounds: rect,
      primitives: [{ tag: "rect", attrs: { x, y, width, height, rx: 5, fill: "#f0f6f6", stroke: "#216d75" } },
        ...lines.map((text, index) => ({ tag: "text" as const, attrs: { x: x + 12, y: y + 21 + index * 18, fill: "#263b44", "font-family": "Arial, sans-serif", "font-size": 12 }, text }))] });
    y += height + 24;
  }
  return { ...scene, entities: [...scene.entities, ...entities], focusRects: [...scene.focusRects, ...focusRects],
    bounds: { ...scene.bounds, maxX: Math.max(scene.bounds.maxX, x + width + 20), maxY: y } };
}

/** Reuse the exact schematic callout primitives below the manufacturing Graphviz
 * drawing. These procurement boxes have no ports and create no electrical edges. */
export function addPurchasedAssemblyDiagramSvg(svg: string, scene: HarnessSchematicScene) {
  const callouts = scene.entities.filter(entity => entity.id.startsWith("purchased:"));
  if (!callouts.length) return svg;
  const root = /<svg\b[^>]*>/i.exec(svg)?.[0];
  const box = root && /viewBox="([^"]+)"/i.exec(root)?.[1].trim().split(/\s+/).map(Number);
  if (!root || !box || box.length !== 4 || !box.every(Number.isFinite)) throw new Error("The manufacturing diagram has no usable SVG viewBox.");
  const bounds = callouts.map(entity => entity.labelBounds!);
  const left = Math.min(...bounds.map(rect => rect.x)), top = Math.min(...bounds.map(rect => rect.y));
  const width = Math.max(...bounds.map(rect => rect.x + rect.width)) - left;
  const height = Math.max(...bounds.map(rect => rect.y + rect.height)) - top;
  const newWidth = Math.max(box[2], width + 16), newHeight = box[3] + height + 48;
  const nextRoot = root.replace(/\s(?:width|height|viewBox)="[^"]*"/gi, "").replace(/>$/, ` width="${newWidth}" height="${newHeight}" viewBox="${box[0]} ${box[1]} ${newWidth} ${newHeight}">`);
  const drawing = callouts.flatMap(entity => entity.primitives).map(serializeSchematicPrimitive).join("");
  return svg.replace(root, nextRoot).replace(/<\/svg>\s*$/i,
    `<g transform="translate(${box[0] + 8 - left} ${box[1] + box[3] + 24 - top})">${drawing}</g></svg>`);
}
