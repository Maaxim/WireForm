import { additionalComponentQuantity } from "./additional-components.ts";
import { resolveCenterPlacement, selectedPlacementConductors } from "./additional-component-placement.ts";
import { indexAssemblyRows, type AssemblyRow } from "./assembly-overview.ts";
import { type buildReportBom, formatBomQuantity, naturalCompare } from "./bom.ts";
import { getEffectiveBundleConductorLength } from "./bundle-conductors.ts";
import { resolveConnectorEndpoint } from "./connection-topology.ts";
import { parseLengthMillimeters } from "./length.ts";
import { CABLE_KINDS, isHarnessImageDataUrl, type AdditionalComponent, type ConnectorPhoto,
  type HarnessComponent, type HarnessProject, type TwistedPair } from "./model.ts";
import { formatNumericProperty } from "./numeric-property.ts";
import { schematicSymbol, type SchematicSymbol } from "./schematic-components.ts";
import { formatTwistPitchMm } from "./twist-pitch.ts";
import { getShieldColorCode } from "./wire-colors.ts";

type End = "from" | "to";
type PhysicalEnds = Record<End, AssemblyDrawingEndpoint[]>;
type ReportBom = ReturnType<typeof buildReportBom>;
export interface AssemblyDrawingEndpoint {
  connectorId: string;
  conductors: number[];
}
export interface AssemblyDrawingConnector {
  id: string;
  designator: string;
  description: string;
  pinCount: number;
  kind: "connector" | "splice" | "junction";
  bomItem?: number;
  factoryOwner?: string;
  photo?: ConnectorPhoto;
  parts: Array<{ label: string; quantity?: string; bomItem?: number; included?: boolean }>;
}
export interface AssemblyDrawingPlacement {
  status: "resolved" | "unassigned" | "ambiguous";
  description: string;
  reason?: string;
  positions: Array<{ fraction: number; end?: End }>;
}
export interface AssemblyDrawingAccessory {
  id: string;
  label: string;
  symbol: SchematicSymbol;
  placement: AssemblyDrawingPlacement;
  quantity?: number;
  unit: string;
  pieceLengthMm?: number;
  bomItem?: number;
}
export interface AssemblyDrawingRun {
  id: string;
  designator: string;
  description: string;
  kind: "wire" | "bundle" | "cable" | "purchased";
  conductorCount: number;
  endpoints: PhysicalEnds;
  dimension?: { min: number; max: number; complete: boolean };
  color?: string;
  shieldColor?: string;
  pairs: Array<{ name: string; pitch: string }>;
  bomItem?: number;
  conductorBomItems: number[];
  accessories: AssemblyDrawingAccessory[];
}
export interface AssemblyDrawingGroup {
  runIds: string[];
  connectorIds: string[];
}
export interface AssemblyDrawingGraph {
  connectors: AssemblyDrawingConnector[];
  runs: AssemblyDrawingRun[];
  groups: AssemblyDrawingGroup[];
}

const mm = (value: string) => {
  const number = Number(parseLengthMillimeters(value));
  return Number.isFinite(number) && number > 0 ? number : undefined;
};
const lengthForConductor = (node: HarnessComponent, index: number) =>
  mm(node.kind === "bundle" ? getEffectiveBundleConductorLength(node, node.conductorIds[index]) : node.length);
const formatMm = (value: number) => `${formatNumericProperty(value)} mm`;

function lengthRange(node: HarnessComponent): AssemblyDrawingRun["dimension"] {
  const lengths = node.kind === "bundle"
    ? Array.from({ length: node.wireCount }, (_, index) => lengthForConductor(node, index)) : [mm(node.length)];
  const known = lengths.filter((value): value is number => value !== undefined);
  return known.length ? { min: Math.min(...known), max: Math.max(...known), complete: known.length === lengths.length } : undefined;
}

function drawConnectorParts(source: AssemblyRow | undefined): AssemblyDrawingConnector["parts"] {
  const parts: AssemblyDrawingConnector["parts"] = [];
  const included = new Map<string, { label: string; unit: string; quantity?: number }>();
  for (const row of source?.children ?? []) {
    if (row.kind !== "accessory") continue;
    if (!row.included) {
      parts.push({ label: row.label, quantity: row.quantity, bomItem: row.bomItem });
      continue;
    }
    // Factory parts carry no BOM references. Summarize them by the visible type and unit.
    const unit = row.part?.unit ?? "";
    const key = JSON.stringify([row.label, unit]);
    const previous = included.get(key);
    const quantity = row.part?.quantity;
    included.set(key, { label: row.label, unit,
      quantity: previous ? previous.quantity === undefined || quantity === undefined ? undefined : previous.quantity + quantity : quantity });
  }
  for (const part of included.values()) parts.push({ label: part.label, included: true,
    quantity: part.quantity === undefined ? undefined : `${formatBomQuantity(part.quantity)} ${part.unit}` });
  return parts;
}

function conductorBomItems(children: readonly AssemblyRow[]): number[] {
  const items = children.flatMap(row => row.kind === "conductor" && row.bomItem !== undefined
    ? [row.bomItem] : row.kind === "pair" || row.groupType === "individual-conductors" ? conductorBomItems(row.children ?? []) : []);
  return [...new Set(items)].sort((a, b) => a - b);
}

/** Use the stored conductor-side references, independently of display order or link direction. */
export function resolveAssemblyDrawingPlacement(
  node: HarnessComponent, part: AdditionalComponent, endpoints: PhysicalEnds, names: ReadonlyMap<string, string>,
): AssemblyDrawingPlacement {
  const placement = part.placement;
  const end = placement?.end;
  if (!placement || !end) return { status: "unassigned", description: "Position unspecified", positions: [] };
  const selected = selectedPlacementConductors(node, placement.wireIds ?? []);
  const subset = selected.indexes.length > 0 || placement.scope === "wire";
  const description = end === "center" ? "Centred" : end === "both" ? "Both ends" : end === "from" ? "From end" : "To end";
  const unresolved = (reason: string): AssemblyDrawingPlacement => ({ status: "ambiguous", description, positions: [], reason });
  if (selected.warnings.length || (subset && !selected.indexes.length && node.wireCount !== 1)) return unresolved("Conductor selection unresolved");
  if (placement.pieceLengthMm !== undefined && (!Number.isFinite(placement.pieceLengthMm) || placement.pieceLengthMm < 0)) return unresolved("Invalid piece length");
  const positions = selected.indexes.length ? selected.indexes : [0];
  const available = (side: End) => endpoints[side].filter(endpoint =>
    endpoint.conductors.some(index => index >= 0 && (!subset || positions.includes(index))));
  const from = available("from"), to = available("to");
  const distinct = new Set([...from, ...to].map(endpoint => endpoint.connectorId));
  // The drawing has no branch distances, even when a conductor's endpoint can be named.
  const branched = endpoints.from.length > 1 || endpoints.to.length > 1;
  if (end === "center") {
    const center = resolveCenterPlacement(node, placement);
    if (branched || distinct.size > 2) return unresolved("Branch midpoint unspecified");
    if (!center.resolved || center.warnings.length || new Set(center.targets.map(target => target.centerMm)).size !== 1) {
      return unresolved("No unique physical midpoint");
    }
    return { status: "resolved", description: `Centred at ${formatMm(center.targets[0].centerMm!)}`, positions: [{ fraction: 0.5 }] };
  }
  const sides: End[] = end === "both" ? ["from", "to"] : [end];
  const offset = end === "both" ? 0 : placement.offsetMm ?? 0;
  if (!Number.isFinite(offset) || offset < 0) return unresolved("Invalid offset");
  if (sides.some(side => available(side).length !== 1 || endpoints[side].length !== 1)) return unresolved("Open or ambiguous end");
  if (end === "both" && from[0].connectorId === to[0].connectorId) return unresolved("Both ends reference the same connector");
  const lengths = subset ? positions.map(index => lengthForConductor(node, index)) : [mm(node.length)];
  const length = lengths[0];
  if (length !== undefined && placement.pieceLengthMm !== undefined &&
      offset + placement.pieceLengthMm > length) return unresolved("Piece extends beyond the run");
  if (offset > 0 && (branched || !length || offset > length || lengths.some(value => value !== length))) {
    return unresolved("Offset cannot be placed on a unique run");
  }
  const fraction = offset > 0 ? offset / length! : 0;
  const label = (side: End) => names.get(available(side)[0].connectorId) ?? "connector";
  return {
    status: "resolved",
    description: end === "both" ? `Both ends (${label("from")}, ${label("to")})`
      : offset > 0 ? `${formatMm(offset)} from ${label(end)} (${end === "from" ? "From" : "To"} end)`
      : `${description} · ${label(end)}`,
    positions: sides.map(side => ({ end: side, fraction: side === "from" ? fraction : 1 - fraction })),
  };
}

function graphGroups(runs: readonly AssemblyDrawingRun[], connectors: readonly AssemblyDrawingConnector[]) {
  const runById = new Map(runs.map(run => [run.id, run]));
  const connectedRuns = new Map<string, string[]>();
  const ends = (run: AssemblyDrawingRun) => [...run.endpoints.from, ...run.endpoints.to];
  for (const run of runs) for (const { connectorId } of ends(run)) {
    const existing = connectedRuns.get(connectorId);
    if (existing) existing.push(run.id);
    else connectedRuns.set(connectorId, [run.id]);
  }
  const visited = new Set<string>(), seenConnectors = new Set<string>();
  const groups: AssemblyDrawingGroup[] = [];
  for (const first of runs) {
    if (visited.has(first.id)) continue;
    const runIds = [first.id], connectorIds: string[] = [];
    visited.add(first.id);
    for (let index = 0; index < runIds.length; index++) for (const { connectorId } of ends(runById.get(runIds[index])!)) {
      if (seenConnectors.has(connectorId)) continue;
      seenConnectors.add(connectorId);
      connectorIds.push(connectorId);
      for (const next of connectedRuns.get(connectorId) ?? []) if (!visited.has(next)) { visited.add(next); runIds.push(next); }
    }
    groups.push({ runIds, connectorIds });
  }
  for (const connector of connectors) if (!seenConnectors.has(connector.id)) groups.push({ connectorIds: [connector.id], runIds: [] });
  return groups;
}

export function buildAssemblyDrawingGraph(project: HarnessProject, assembly: AssemblyRow, bom: ReportBom): AssemblyDrawingGraph {
  const nodes = new Map(project.components.map(node => [node.id, node]));
  const ordered = [...nodes.values()].sort((a, b) => naturalCompare(a.designator, b.designator) || naturalCompare(a.id, b.id));
  const names = new Map(ordered.map(node => [node.id, node.designator || node.name]));
  const tree = indexAssemblyRows(assembly);
  const assemblyRows = new Map([...tree.rows.values()].flatMap(row => row.componentId ? [[row.componentId, row] as const] : []));
  const attached = new Map<string, PhysicalEnds>();
  for (const link of project.links) for (const [own, other] of [[link.from, link.to], [link.to, link.from]]) {
    const node = nodes.get(own.nodeId);
    if (!node || !CABLE_KINDS.includes(node.kind)) continue;
    const conductor = own.portId === "shield" && node.shield ? -1 : Number(/^wire:([1-9]\d*)$/.exec(own.portId)?.[1]) - 1;
    if (!Number.isInteger(conductor) || conductor >= node.wireCount) continue;
    const endpoint = resolveConnectorEndpoint(nodes, other);
    if (endpoint.status !== "connected" || !endpoint.connectorId) continue;
    const ends = attached.get(node.id) ?? { from: [], to: [] };
    const end = ends[own.side === "left" ? "from" : "to"];
    const existing = end.find(item => item.connectorId === endpoint.connectorId);
    if (!existing) end.push({ connectorId: endpoint.connectorId, conductors: [conductor] });
    else if (!existing.conductors.includes(conductor)) existing.conductors.push(conductor);
    attached.set(node.id, ends);
  }
  const pairsByRun = new Map<string, TwistedPair[]>();
  for (const pair of project.twistedPairs) {
    for (const id of new Set(pair.members.map(member => member.kind === "wire" ? member.wireId : member.bundleId))) {
      const current = pairsByRun.get(id);
      if (current) current.push(pair);
      else pairsByRun.set(id, [pair]);
    }
  }
  const connectors: AssemblyDrawingConnector[] = [], runs: AssemblyDrawingRun[] = [];
  for (const node of ordered) {
    const source = assemblyRows.get(node.id);
    const designator = names.get(node.id) || "Component";
    if (node.kind === "connector" || node.kind === "splice" || node.kind === "junction") {
      let factoryOwner: string | undefined;
      if (source?.included) for (let parent = tree.parents.get(source.id); parent; parent = tree.parents.get(parent)) {
        const row = tree.rows.get(parent);
        if (row?.componentId) { factoryOwner = row.label; break; }
      }
      connectors.push({
        id: node.id, designator, description: node.name, pinCount: node.pinCount, kind: node.kind,
        bomItem: source?.bomItem, factoryOwner,
        photo: node.photo && isHarnessImageDataUrl(node.photo.dataUrl) ? node.photo : undefined,
        parts: drawConnectorParts(source),
      });
      continue;
    }
    const endpoints = attached.get(node.id) ?? { from: [], to: [] };
    for (const end of [endpoints.from, endpoints.to]) {
      end.sort((a, b) => naturalCompare(names.get(a.connectorId) ?? "", names.get(b.connectorId) ?? "") || naturalCompare(a.connectorId, b.connectorId));
      for (const endpoint of end) endpoint.conductors.sort((a, b) => a - b);
    }
    const kind = source?.category === "purchased" ? "purchased" : node.kind === "bundle" ? "bundle" : node.kind === "wire" && node.wireCount === 1 ? "wire" : "cable";
    const accessories = (node.additionalComponents ?? []).map((part, index): AssemblyDrawingAccessory => {
      const quantity = additionalComponentQuantity(project, node, part);
      return {
        id: JSON.stringify([node.id, part.id, index]), label: part.type?.trim() || "Additional component", symbol: schematicSymbol(part.type ?? ""),
        placement: resolveAssemblyDrawingPlacement(node, part, endpoints, names), quantity,
        unit: part.unit?.trim() || "pcs", pieceLengthMm: part.placement?.pieceLengthMm,
        bomItem: quantity !== undefined && quantity > 0 ? bom.additionalComponentItemNumber(part) : undefined,
      };
    });
    runs.push({ id: node.id, designator, kind, description: source?.description ?? node.name, conductorCount: node.wireCount, endpoints,
      dimension: lengthRange(node), color: kind === "wire" ? node.colors[0] : undefined, shieldColor: node.shield ? getShieldColorCode(node.shieldColor) : undefined,
      pairs: (pairsByRun.get(node.id) ?? []).map(pair => ({ name: pair.designator, pitch: formatTwistPitchMm(pair.twistPitch) }))
        .sort((a, b) => naturalCompare(a.name, b.name)),
      bomItem: source?.bomItem, conductorBomItems: node.kind === "bundle" && kind !== "purchased" ? conductorBomItems(source?.children ?? []) : [], accessories,
    });
  }
  return { connectors, runs, groups: graphGroups(runs, connectors) };
}
