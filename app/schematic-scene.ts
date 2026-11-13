import type { HarnessProject } from "./model.ts";
import { deriveHarnessSchematic, type HarnessSchematicGraph } from "./harness-schematic.ts";
import { reconcileSchematicLayout, SCHEMATIC_BOX, type HarnessSchematicLayout, type SchematicComponentPresentation } from "./schematic-layout.ts";
import { buildSchematicPaths, pointOnSchematicPath, type SchematicPath } from "./schematic-paths.ts";
import { resolveSchematicComponents, type SchematicAnnotation } from "./schematic-components.ts";
import { expandBounds, getContentBounds, type Bounds, type Point, type LayoutRect } from "./workspace-bounds.ts";
import { estimatePdfTextWidth } from "./report-table-layout.ts";

export interface SchematicPrimitive {
  tag: "line" | "rect" | "circle" | "text" | "polygon";
  attrs: Record<string, string | number>;
  text?: string;
}
export interface SchematicSceneEntity {
  id: string;
  kind: "group" | "connector" | "junction" | "annotation";
  title: string;
  primitives: SchematicPrimitive[];
  labelPrimitives?: SchematicPrimitive[];
  pathIds?: string[];
  position?: Point;
  inferred?: boolean;
  labelBounds?: LayoutRect;
}
export interface PlacedSchematicAnnotation extends SchematicAnnotation {
  anchorPoint?: Point;
  associationPoints?: Point[];
  markerPoint?: Point;
  inline: boolean;
  presentation: SchematicComponentPresentation;
}
export interface HarnessSchematicScene {
  graph: HarnessSchematicGraph;
  layout: HarnessSchematicLayout;
  paths: SchematicPath[];
  annotations: PlacedSchematicAnnotation[];
  entities: SchematicSceneEntity[];
  backgroundPrimitives: SchematicPrimitive[];
  bounds: Bounds;
  focusRects: LayoutRect[];
  diagnostics: string[];
}
export const SCHEMATIC_LOCATION_NOTE = "Component locations, sleeves and junctions are schematic only, not manufacturing dimensions. Dashed connections are logical. See the component legend for exact scope and unresolved placements.";
const INK = "#263b44", ACCENT = "#216d75";
const primitive = (tag: SchematicPrimitive["tag"], attrs: SchematicPrimitive["attrs"], text?: string): SchematicPrimitive => ({ tag, attrs, ...(text !== undefined ? { text } : {}) });
const line = (a: Point, b: Point, attrs = {}) => primitive("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: ACCENT, "stroke-width": 2, ...attrs });
const box = (rect: LayoutRect, attrs = {}) => primitive("rect", { ...rect, fill: "#ffffff", stroke: INK, "stroke-width": 1, rx: 3, ...attrs });
const circle = (point: Point, r: number) => primitive("circle", { cx: point.x, cy: point.y, r, fill: "#ffffff", stroke: ACCENT, "stroke-width": 2 });
const text = (point: Point, value: string, size = 12, attrs = {}) => primitive("text", { x: point.x, y: point.y, fill: INK, "font-size": size, "font-family": "Roboto", ...attrs }, value);
const short = (value: string, limit = 100) => value.length > limit ? `${value.slice(0, limit - 1)}…` : value;
const intersects = (a: LayoutRect, b: LayoutRect) => a.x < b.x + b.width + 8 && a.x + a.width + 8 > b.x && a.y < b.y + b.height + 8 && a.y + a.height + 8 > b.y;
function wrapped(value: string, width = 240) {
  const lines: string[] = []; let current = "";
  for (const char of short(value).replace(/\s+/g, " ")) {
    if (estimatePdfTextWidth(current + char, 12) * 1.25 > width && current) { lines.push(current); current = ""; }
    current += char;
  }
  if (current) lines.push(current);
  return lines;
}
function symbol(annotation: SchematicAnnotation, point: Point, angle: number): SchematicPrimitive[] {
  const transform = `translate(${point.x} ${point.y}) rotate(${angle})`;
  const rect = (x: number, y: number, width: number, height: number, attrs = {}) => primitive("rect", { x, y, width, height, rx: 2, fill: "#ffffff", stroke: INK, "stroke-width": 1.7, transform, ...attrs });
  if (annotation.symbol === "ferrite") return [rect(-15, -12, 30, 24), rect(-7, -12, 14, 24, { fill: "#d4dde0" })];
  if (annotation.symbol === "heat-shrink") return [rect(-19, -8, 38, 16, { fill: "#e5eaec" }), primitive("line", { x1: -12, y1: -7, x2: 12, y2: 7, stroke: INK, transform })];
  if (annotation.symbol === "sleeve") return [rect(-27, -10, 54, 20), ...[-18, -6, 6, 18].map(x => primitive("line", { x1: x, y1: -9, x2: x + 9, y2: 9, stroke: INK, transform }))];
  if (annotation.symbol === "label") return [primitive("polygon", { points: "-14,-10 7,-10 17,0 7,10 -14,10", fill: "#ffffff", stroke: INK, "stroke-width": 1.7, transform })];
  if (annotation.symbol === "band") return [rect(-5, -14, 10, 28), rect(2, -20, 12, 6)];
  return [rect(-14, -10, 28, 20), primitive("line", { x1: -8, y1: 0, x2: 8, y2: 0, stroke: INK, transform })];
}

/** One deterministic geometry pipeline for React interactions and both report formats. */
export function buildHarnessSchematicScene(project: HarnessProject, options: { layout?: HarnessSchematicLayout; graph?: HarnessSchematicGraph; showComponents?: boolean } = {}): HarnessSchematicScene {
  const graph = options.graph ?? deriveHarnessSchematic(project);
  const layout = options.layout ?? reconcileSchematicLayout(graph, project.schematicLayout);
  const paths = buildSchematicPaths(graph, layout);
  const entities: SchematicSceneEntity[] = [], backgroundPrimitives: SchematicPrimitive[] = [], focusRects: LayoutRect[] = [], allRects: LayoutRect[] = [], occupied: LayoutRect[] = [];
  const rect = (value: LayoutRect, focus = true) => { allRects.push(value); if (focus) focusRects.push(value); return value; };
  for (const group of graph.groups) {
    const groupPaths = paths.filter(path => path.groupId === group.id);
    const position = group.junctionId ? layout.junctionPositions[group.junctionId] : pointOnSchematicPath(groupPaths[0], .5);
    const label = short(`${group.label}${group.incomplete ? " · open" : ""}`);
    const labelRect = rect({ x: position.x - estimatePdfTextWidth(label, 12) * .65, y: position.y - 28, width: estimatePdfTextWidth(label, 12) * 1.3 + 12, height: 18 });
    occupied.push(labelRect);
    const primitives = groupPaths.flatMap(path => {
      rect({ x: Math.min(path.from.x, path.to.x) - 3, y: Math.min(path.from.y, path.to.y) - 3, width: Math.abs(path.to.x - path.from.x) + 6, height: Math.abs(path.to.y - path.from.y) + 6 }, false);
      return [line(path.from, path.to, { stroke: group.kind === "bundle" ? "#527f9b" : group.kind === "wire" || group.kind === "logical" ? "#596b73" : ACCENT,
        ...(group.kind === "logical" ? { "stroke-dasharray": "7 5" } : {}) }), circle(path.from, 3), ...(groupPaths.length === 1 ? [circle(path.to, 3)] : [])];
    });
    primitives.push(box(labelRect, { stroke: "none" }), text({ x: position.x, y: position.y - 13 }, label, 12, { "text-anchor": "middle" }));
    entities.push({ id: group.id, kind: "group", title: `${group.label} (${group.kind}) · Sources: ${group.sourceElementIds.join(", ")}${group.incomplete ? " · Includes open/unresolved ends" : ""}`, primitives, pathIds: groupPaths.map(path => path.id) });
  }
  for (const node of graph.connectors) {
    const point = layout.connectorPositions[node.id], dimensions = rect({ ...point, ...SCHEMATIC_BOX }); occupied.push(dimensions);
    entities.push({ id: node.id, kind: "connector", position: point, title: `${node.designator} · ${node.description}\nSource: ${node.id}`,
      primitives: [box(dimensions, { "stroke-width": 1.5 }), text({ x: point.x + 84, y: point.y + (node.description ? 26 : 38) }, short(node.designator, 22), 15, { "font-weight": "bold", "text-anchor": "middle" }),
        ...(node.description ? [text({ x: point.x + 84, y: point.y + 46 }, short(node.description, 25), 10, { "text-anchor": "middle", class: "schematic-description" })] : [])] });
  }
  for (const group of graph.groups.filter(group => group.junctionId)) {
    const point = layout.junctionPositions[group.junctionId!]; occupied.push(rect({ x: point.x - 16, y: point.y - 16, width: 32, height: 32 }));
    entities.push({ id: group.junctionId!, kind: "junction", position: point, inferred: group.branchStatus === "inferred",
      title: group.branchStatus === "inferred" ? "Inferred drawing junction; not a measured breakout location." : group.incomplete ? "Open/unconnected group endpoint." : "Return path to the same connector.", primitives: [circle(point, 6)] });
  }
  const annotations = resolveSchematicComponents(project, graph, paths);
  const placed: PlacedSchematicAnnotation[] = [];
  const presentation: Record<string, SchematicComponentPresentation> = {};
  const diagnostics = [...graph.diagnostics];
  const sorted = [...annotations].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const peerCounts = new Map<string, number>(), peerRanks = new Map<string, number>();
  for (const annotation of sorted) peerCounts.set(annotation.anchorId, (peerCounts.get(annotation.anchorId) ?? 0) + 1);
  for (const annotation of sorted) {
    const saved = layout.componentPresentation?.[annotation.id];
    const compatible = annotation.presentationStable && saved?.anchorId === annotation.anchorId;
    if (saved && !compatible) diagnostics.push(`${annotation.label}: saved presentation no longer matches its attachment; default placement restored.`);
    if (compatible) Object.defineProperty(presentation, annotation.id, { value: saved, enumerable: true });
    diagnostics.push(...annotation.warnings);
    const path = paths.find(path => path.id === annotation.pathId);
    const rank = peerRanks.get(annotation.anchorId) ?? 0, peerCount = peerCounts.get(annotation.anchorId)!;
    peerRanks.set(annotation.anchorId, rank + 1);
    const fraction = (rank + 1) / (peerCount + 1);
    const nearStart = !annotation.nearConnectorId || path?.connectorIds[0] === annotation.nearConnectorId;
    const initialT = annotation.nearConnectorId ? nearStart ? .08 + fraction * .25 : .92 - fraction * .25 : .12 + fraction * .76;
    // A saved graphical adjustment must never turn relative Center into a fixed position.
    const t = annotation.centered ? .5 : compatible ? saved.positionOnPath ?? initialT : initialT;
    const group = graph.groups.find(group => group.id === annotation.groupId);
    const associationPoints = annotation.connectorIds?.map(id => ({ x: layout.connectorPositions[id].x + SCHEMATIC_BOX.width, y: layout.connectorPositions[id].y + SCHEMATIC_BOX.height / 2 }));
    const anchor = annotation.placementConfidence === "unresolved" ? undefined : associationPoints?.length ? {
      x: associationPoints.reduce((sum, point) => sum + point.x, 0) / associationPoints.length,
      y: associationPoints.reduce((sum, point) => sum + point.y, 0) / associationPoints.length,
    } : path ? pointOnSchematicPath(path, t)
      : annotation.connectorId ? { x: layout.connectorPositions[annotation.connectorId].x + SCHEMATIC_BOX.width, y: layout.connectorPositions[annotation.connectorId].y + SCHEMATIC_BOX.height / 2 }
      : group?.junctionId ? layout.junctionPositions[group.junctionId] : group ? pointOnSchematicPath(paths.find(path => path.groupId === group.id)!, .5) : undefined;
    const inline = Boolean(path && (annotation.scope === "whole-group" || annotation.scope === "wire")
      && (annotation.centered || (compatible && saved.symbolMode ? saved.symbolMode === "inline" : Math.hypot(path.to.x - path.from.x, path.to.y - path.from.y) >= peerCount * 60)));
    const offset = compatible && saved.labelOffset ? { ...saved.labelOffset } : { x: 38, y: -72 };
    const labelLines = [...wrapped(annotation.label), ...wrapped(annotation.target)];
    const width = Math.max(100, ...labelLines.map(value => estimatePdfTextWidth(value, 12) * 1.25 + 20));
    const height = labelLines.length * 16 + 12;
    let marker: Point | undefined, labelRect: LayoutRect | undefined;
    if (anchor) {
      const locate = () => {
        marker = inline ? anchor : { x: anchor.x + offset.x, y: anchor.y + offset.y };
        labelRect = { x: inline ? anchor.x + offset.x : marker.x + 28, y: inline ? anchor.y + offset.y : marker.y - 18, width, height };
      };
      locate();
      if (!compatible) {
        const collides = () => occupied.some(other => intersects(labelRect!, other) || (!inline && intersects({ x: marker!.x - 28, y: marker!.y - 28, width: 56, height: 56 }, other)));
        for (let ring = 0; collides(); ring++) {
          const candidates = [38, -width - 66, width + 100, -2 * width - 132].flatMap(x => [-72 - ring * (height + 66), 66 + ring * (height + 66)].map(y => ({ x, y })))
            .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
          for (const candidate of candidates) { Object.assign(offset, candidate); locate(); if (!collides()) break; }
        }
      }
    }
    const resolvedPresentation: SchematicComponentPresentation = { anchorId: annotation.anchorId, symbolMode: inline ? "inline" : "callout", ...(path ? { positionOnPath: t } : {}), labelOffset: offset };
    placed.push({ ...annotation, ...(anchor ? { anchorPoint: anchor, markerPoint: marker, ...(associationPoints ? { associationPoints } : {}) } : {}), inline, presentation: resolvedPresentation });
    if (!anchor || options.showComponents === false) continue;
    const label = rect(labelRect!, false); occupied.push(label);
    const markerBounds = rect({ x: marker!.x - 30, y: marker!.y - 30, width: 60, height: 60 }, false); occupied.push(markerBounds);
    focusRects.push({ x: Math.min(label.x, markerBounds.x), y: Math.min(label.y, markerBounds.y),
      width: Math.max(label.x + label.width, markerBounds.x + markerBounds.width) - Math.min(label.x, markerBounds.x),
      height: Math.max(label.y + label.height, markerBounds.y + markerBounds.height) - Math.min(label.y, markerBounds.y) });
    for (const association of associationPoints ?? [anchor]) rect({ x: Math.min(association.x, label.x), y: Math.min(association.y, label.y), width: Math.abs(association.x - label.x) + 3, height: Math.abs(association.y - label.y) + 3 }, false);
    const angle = inline && path && annotation.symbol !== "label" && annotation.symbol !== "generic" ? Math.atan2(path.to.y - path.from.y, path.to.x - path.from.x) * 180 / Math.PI : 0;
    const title = `${annotation.label} · ${annotation.type}\n${annotation.target}\nPart: ${annotation.partNumber || "—"} · Quantity: ${annotation.quantityDisplay}\n${annotation.status}${annotation.notes ? `\n${annotation.notes}` : ""}`;
    for (const association of associationPoints ?? [anchor]) backgroundPrimitives.push(line(association, inline ? { x: label.x, y: label.y + label.height / 2 } : marker!, { stroke: "#65777f", "stroke-width": 1, "stroke-dasharray": "3 3" }));
    entities.push({ id: annotation.id, kind: "annotation", title, position: marker, labelBounds: label,
      primitives: symbol(annotation, marker!, angle),
      labelPrimitives: [box(label, { stroke: "#adbcc3" }), ...labelLines.map((value, index) => text({ x: label.x + 10, y: label.y + 18 + index * 16 }, value, 12, index === 0 ? { "font-weight": "bold" } : {}))] });
  }
  const cleanLayout = { ...layout }; delete cleanLayout.componentPresentation;
  if (Object.keys(presentation).length) cleanLayout.componentPresentation = presentation;
  return { graph, layout: cleanLayout, paths, annotations: placed, entities, backgroundPrimitives,
    bounds: expandBounds(getContentBounds(allRects) ?? { minX: 0, minY: 0, maxX: 400, maxY: 200 }, 32), focusRects,
    diagnostics: [...new Set(diagnostics)] };
}

const xml = (value: string | number) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
export function serializeSchematicPrimitive(primitive: SchematicPrimitive) {
  // Element/attribute names come only from this module, never from source text.
  const attrs = Object.entries(primitive.attrs).map(([key, value]) => `${key}="${xml(value)}"`).join(" ");
  return primitive.tag === "text" ? `<text ${attrs}>${xml(primitive.text ?? "")}</text>` : `<${primitive.tag} ${attrs}/>`;
}
export function renderSchematicSvg(scene: HarnessSchematicScene, bounds = scene.bounds) {
  const detail = bounds !== scene.bounds;
  const contains = (rect: LayoutRect) => rect.x >= bounds.minX && rect.y >= bounds.minY && rect.x + rect.width <= bounds.maxX && rect.y + rect.height <= bounds.maxY;
  const drawing = scene.entities.map(entity => {
    if (detail && entity.kind === "group" && entity.labelBounds && !contains(entity.labelBounds)) return "";
    if (detail && entity.kind === "connector" && !contains({ ...entity.position!, ...SCHEMATIC_BOX })) return "";
    if (detail && entity.kind === "annotation" && (!contains(entity.labelBounds!) || !contains({ x: entity.position!.x - 30, y: entity.position!.y - 30, width: 60, height: 60 }))) return "";
    // Focus pages retain partial connection paths as context, but never cut a
    // callout's text in half. Every complete label has its own covered view.
    const shapes = entity.primitives;
    const labels = entity.labelPrimitives ?? [];
    return `<g>${shapes.map(serializeSchematicPrimitive).join("")}${labels.map(serializeSchematicPrimitive).join("")}</g>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${bounds.maxX - bounds.minX}" height="${bounds.maxY - bounds.minY}" viewBox="${bounds.minX} ${bounds.minY} ${bounds.maxX - bounds.minX} ${bounds.maxY - bounds.minY}"><title>Harness Schematic</title>${scene.backgroundPrimitives.map(serializeSchematicPrimitive).join("")}${drawing}</svg>`;
}
