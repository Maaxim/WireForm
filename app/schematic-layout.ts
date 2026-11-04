import type { HarnessSchematicGraph } from "./harness-schematic.ts";
import { type Point, type LayoutRect } from "./workspace-bounds.ts";

export interface HarnessSchematicLayout {
  version: 1;
  connectorPositions: Record<string, Point>;
  junctionPositions: Record<string, Point>;
  componentPresentation?: Record<string, SchematicComponentPresentation>;
}
export interface SchematicComponentPresentation {
  anchorId: string;
  symbolMode?: "inline" | "callout";
  positionOnPath?: number;
  labelOffset?: Point;
}
export const SCHEMATIC_BOX = { width: 168, height: 64 };
export const SCHEMATIC_COORDINATE_LIMIT = 1_000_000;

export function normalizeSchematicLayout(value: unknown): HarnessSchematicLayout | undefined {
  if (!value || typeof value !== "object" || !("version" in value) || value.version !== 1) return undefined;
  const positions = (value: unknown): Record<string, Point> => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).slice(0, 8_000).flatMap(([id, point]) => {
      if (!point || typeof point !== "object") return [];
      const { x, y } = point;
      return typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y)
        && Math.abs(x) <= SCHEMATIC_COORDINATE_LIMIT && Math.abs(y) <= SCHEMATIC_COORDINATE_LIMIT
        ? [[id, { x, y }]] : [];
    }));
  };
  const presentation = "componentPresentation" in value && value.componentPresentation && typeof value.componentPresentation === "object"
    ? Object.fromEntries(Object.entries(value.componentPresentation).slice(0, 128_000).flatMap(([id, raw]) => {
      if (!raw || typeof raw !== "object" || !("anchorId" in raw) || typeof raw.anchorId !== "string" || raw.anchorId.length > 1_000_000) return [];
      const t = "positionOnPath" in raw ? raw.positionOnPath : undefined;
      if (t !== undefined && (typeof t !== "number" || !Number.isFinite(t) || t < 0 || t > 1)) return [];
      const offset = "labelOffset" in raw ? positions({ point: raw.labelOffset }).point : undefined;
      if ("labelOffset" in raw && !offset) return [];
      const mode = "symbolMode" in raw ? raw.symbolMode : undefined;
      if (mode !== undefined && mode !== "inline" && mode !== "callout") return [];
      return [[id, { anchorId: raw.anchorId, ...(mode ? { symbolMode: mode } : {}), ...(t !== undefined ? { positionOnPath: t } : {}), ...(offset ? { labelOffset: offset } : {}) }]];
    })) : {};
  return { version: 1,
    connectorPositions: positions("connectorPositions" in value ? value.connectorPositions : undefined),
    junctionPositions: positions("junctionPositions" in value ? value.junctionPositions : undefined),
    ...(Object.keys(presentation).length ? { componentPresentation: presentation } : {}) };
}

/** Deterministic breadth-first layers; cycles remain edges, never recurse forever. */
export function autoLayoutSchematic(graph: HarnessSchematicGraph): HarnessSchematicLayout {
  const adjacency = new Map(graph.connectors.map(connector => [connector.id, new Set<string>()]));
  for (const group of graph.groups) for (const id of group.connectorIds) {
    for (const other of group.connectorIds) if (id !== other) adjacency.get(id)?.add(other);
  }
  const order = new Map(graph.connectors.map((connector, index) => [connector.id, index]));
  const compare = (a: string, b: string) => order.get(a)! - order.get(b)!;
  const remaining = new Set(graph.connectors.map(connector => connector.id));
  const positions = new Map<string, Point>();
  let baseY = 100;
  while ([...remaining].some(id => adjacency.get(id)!.size)) {
    const seed = [...remaining].filter(id => adjacency.get(id)!.size)
      .sort((a, b) => adjacency.get(b)!.size - adjacency.get(a)!.size || compare(a, b))[0];
    const levels: string[][] = [[seed]];
    remaining.delete(seed);
    for (let level = 0; level < levels.length; level++) {
      const next: string[] = [];
      for (const id of levels[level]) for (const neighbor of [...adjacency.get(id)!].sort(compare)) {
        if (remaining.delete(neighbor)) next.push(neighbor);
      }
      if (next.length) levels.push(next);
    }
    const rows = Math.max(...levels.map(level => level.length));
    levels.forEach((level, column) => level.forEach((id, row) => positions.set(id, {
      x: 100 + column * 340, y: baseY + (rows - level.length) * 80 + row * 160,
    })));
    baseY += rows * 160 + 120;
  }
  [...remaining].forEach((id, index) => positions.set(id, { x: 100 + (index % 4) * 280, y: baseY + Math.floor(index / 4) * 140 }));
  const junctions = new Map<string, Point>();
  graph.groups.filter(group => group.junctionId).forEach((group, index) => {
    const terminals = group.connectorIds.map(id => positions.get(id)!).filter(Boolean);
    const average = terminals.length ? {
      // Keep the hub between columns rather than weighting it toward a column
      // with many destinations, where branches would cross connector boxes.
      x: (Math.min(...terminals.map(point => point.x)) + Math.max(...terminals.map(point => point.x)) + SCHEMATIC_BOX.width) / 2,
      y: (Math.min(...terminals.map(point => point.y)) + Math.max(...terminals.map(point => point.y)) + SCHEMATIC_BOX.height) / 2,
    } : { x: 150 + (index % 4) * 280, y: baseY + Math.ceil(remaining.size / 4) * 140 + Math.floor(index / 4) * 100 };
    if (terminals.length === 1) average.x += 230;
    junctions.set(group.junctionId!, average);
  });
  return reconcileSchematicLayout(graph, { version: 1, connectorPositions: Object.fromEntries(positions), junctionPositions: Object.fromEntries(junctions) }, true);
}

/** Preserve only surviving stable keys; place additions without disturbing them. */
export function reconcileSchematicLayout(graph: HarnessSchematicGraph, saved?: HarnessSchematicLayout, generated = false): HarnessSchematicLayout {
  const defaults = generated ? saved! : autoLayoutSchematic(graph);
  const normalized = normalizeSchematicLayout(saved);
  const occupied: LayoutRect[] = [];
  const connectors: Record<string, Point> = {}, junctions: Record<string, Point> = {};
  const entries = [
    ...graph.connectors.map(node => ({ id: node.id, source: normalized?.connectorPositions, fallback: defaults.connectorPositions, target: connectors, width: SCHEMATIC_BOX.width, height: SCHEMATIC_BOX.height })),
    ...graph.groups.flatMap(group => group.junctionId ? [{ id: group.junctionId, source: normalized?.junctionPositions, fallback: defaults.junctionPositions, target: junctions, width: 24, height: 24 }] : []),
  ];
  for (const entry of entries) if (!generated && entry.source && Object.hasOwn(entry.source, entry.id)) {
    const point = entry.source[entry.id]; Object.defineProperty(entry.target, entry.id, { value: { ...point }, enumerable: true, configurable: true, writable: true });
    occupied.push({ ...point, width: entry.width, height: entry.height });
  }
  for (const entry of entries) {
    if (Object.hasOwn(entry.target, entry.id)) continue;
    const point = { ...entry.fallback[entry.id] };
    while (occupied.some(rect => point.x < rect.x + rect.width + 36 && point.x + entry.width + 36 > rect.x
      && point.y < rect.y + rect.height + 36 && point.y + entry.height + 36 > rect.y)) point.y += 120;
    Object.defineProperty(entry.target, entry.id, { value: point, enumerable: true, configurable: true, writable: true });
    occupied.push({ ...point, width: entry.width, height: entry.height });
  }
  return { version: 1, connectorPositions: connectors, junctionPositions: junctions,
    ...(!generated && normalized?.componentPresentation ? { componentPresentation: normalized.componentPresentation } : {}) };
}

export function schematicLayoutRects(layout: HarnessSchematicLayout): LayoutRect[] {
  return [...Object.values(layout.connectorPositions).map(point => ({ ...point, ...SCHEMATIC_BOX })),
    ...Object.values(layout.junctionPositions).map(point => ({ x: point.x - 20, y: point.y - 20, width: 40, height: 40 }))];
}

/** Intersect a ray with the connector boundary; fan-out ports keep parallel groups visible. */
export function schematicAttachment(box: Point, toward: Point, slot = 0): Point {
  const center = { x: box.x + SCHEMATIC_BOX.width / 2, y: box.y + SCHEMATIC_BOX.height / 2 };
  const dx = toward.x - center.x, dy = toward.y - center.y;
  if (!dx && !dy) return { x: center.x + SCHEMATIC_BOX.width / 2, y: center.y };
  const factor = 1 / Math.max(Math.abs(dx) / (SCHEMATIC_BOX.width / 2), Math.abs(dy) / (SCHEMATIC_BOX.height / 2));
  return Math.abs(dx) / SCHEMATIC_BOX.width >= Math.abs(dy) / SCHEMATIC_BOX.height
    ? { x: dx < 0 ? box.x : box.x + SCHEMATIC_BOX.width, y: Math.max(box.y + 8, Math.min(box.y + SCHEMATIC_BOX.height - 8, center.y + dy * factor + slot)) }
    : { x: Math.max(box.x + 8, Math.min(box.x + SCHEMATIC_BOX.width - 8, center.x + dx * factor + slot)), y: dy < 0 ? box.y : box.y + SCHEMATIC_BOX.height };
}
