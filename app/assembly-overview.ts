import { additionalComponentModeLabel, additionalComponentQuantity, formatAdditionalComponentPlacement } from "./additional-components.ts";
import { selectedPlacementConductors } from "./additional-component-placement.ts";
import { bomPartIdentity, buildReportBom, formatBomQuantity, naturalCompare } from "./bom.ts";
import { getEffectiveBundleConductorLength } from "./bundle-conductors.ts";
import { resolveConnectorEndpoint } from "./connection-topology.ts";
import { connectorShieldLabel, findConnectorShieldTermination } from "./connector-shields.ts";
import { CABLE_KINDS, CONNECTOR_KINDS, connectorShieldPortId, type AdditionalComponent, type HarnessComponent,
  type HarnessProject, type PortRef, type TerminationPart, type TopologyLink, type TwistedPair } from "./model.ts";
import { isFactoryConnectorLock, isPurchasedAssembly, resolvePurchasedAssemblies, type PurchasedAssemblyClassification } from "./purchased-assemblies.ts";
import { hasTerminationPartDetails } from "./termination.ts";
import { formatTwistPitchMm } from "./twist-pitch.ts";
import { isTwistedPairWire } from "./twisted-pair.ts";
import { getShieldColorCode, getWireColorDisplay } from "./wire-colors.ts";

export const ASSEMBLY_CATEGORIES = {
  connectors: "Connectors", wires: "Single wires", bundles: "Bundles",
  cables: "Cables", purchased: "Purchased cable assemblies",
} as const;
export type AssemblyCategory = keyof typeof ASSEMBLY_CATEGORIES;
type AssemblyKind = "harness" | "group" | "pair" | "conductor" | "accessory" | "pin" | "shield" | HarnessComponent["kind"];
export interface AssemblyReference { id: string; label: string }
export interface AssemblyRow {
  id: string;
  kind: AssemblyKind;
  label: string;
  category?: AssemblyCategory;
  groupType?: "individual-conductors" | "accessories" | "factory-connectors";
  componentId?: string;
  description?: string;
  manufacturer?: string;
  mpn?: string;
  quantity?: string;
  bomItem?: number;
  details?: string[];
  extended?: string[];
  comments?: string;
  color?: string;
  related?: AssemblyReference[];
  included?: boolean;
  count?: number;
  children?: AssemblyRow[];
  placements?: string[];
  pair?: { name: string; pitch: string; mate?: string };
  part?: { key: string; quantity?: number; unit: string };
}

type LinkEnd = { link: TopologyLink; own: PortRef; other: PortRef };
type BomLookup = ReturnType<typeof buildReportBom>;
const rowId = (...parts: string[]) => JSON.stringify(parts);
const componentRowId = (id: string) => rowId("component", id);
const conductorRowId = (node: HarnessComponent, index: number) => rowId("conductor", node.id, node.conductorIds[index] ?? String(index));
const text = (value: string | undefined) => value?.trim() ?? "";
const quantityText = (value: number, unit: string) => `${formatBomQuantity(value)} ${unit}`;
const commentsText = (...values: Array<string | undefined>) => [...new Set(values.map(text).filter(Boolean))].join("\n\n");

function group(id: string, label: string, children: AssemblyRow[], kind: AssemblyKind = "group"): AssemblyRow {
  return { id, label, kind, count: children.length, children };
}
function compareRows(a: AssemblyRow, b: AssemblyRow) {
  return naturalCompare(a.label, b.label) || naturalCompare(a.id, b.id);
}
function categoryOf(node: HarnessComponent): AssemblyCategory {
  if (isPurchasedAssembly(node)) return "purchased";
  if (CONNECTOR_KINDS.includes(node.kind)) return "connectors";
  if (node.kind === "bundle") return "bundles";
  return isTwistedPairWire(node) ? "wires" : "cables";
}

/** Group counted parts by the same identity as the BOM, retaining each differing detail. */
function groupAccessories(ownerId: string, parts: readonly AssemblyRow[], byPlacement = false) {
  const grouped = new Map<string, AssemblyRow[]>();
  for (const entry of parts) {
    const placementKey = byPlacement ? [String(entry.part?.quantity !== undefined), ...(entry.placements ?? [])] : [];
    const key = entry.part ? rowId(entry.part.key, String(Boolean(entry.included)), ...placementKey) : entry.id;
    const siblings = grouped.get(key);
    if (siblings) siblings.push(entry);
    else grouped.set(key, [entry]);
  }
  return [...grouped].map(([key, unordered]) => {
    const entries = unordered.sort(compareRows);
    const first = entries[0];
    if (entries.length === 1) return byPlacement ? first : { ...first, id: rowId("parts", ownerId, key) };
    const children = entries.flatMap(row => row.children ?? [{ ...row, bomItem: undefined, kind: "pin" as const }]).sort(compareRows);
    const sum = entries.every(entry => entry.part?.quantity !== undefined)
      ? entries.reduce((sum, entry) => sum + entry.part!.quantity!, 0) : undefined;
    const quantity = sum !== undefined && first.part ? quantityText(sum, first.part.unit) : undefined;
    const uniformDetails = entries.every(entry => entry.details?.join("\n") === first.details?.join("\n"));
    return { ...first, id: rowId("parts", ownerId, key), quantity, count: children.length, children,
      bomItem: entries.find(entry => entry.bomItem !== undefined)?.bomItem,
      part: first.part && { ...first.part, quantity: sum },
      placements: [...new Set(entries.flatMap(entry => entry.placements ?? []))],
      details: uniformDetails ? first.details : undefined, related: undefined,
      extended: undefined,
      comments: commentsText(...entries.map(entry => entry.comments)) };
  });
}

export function groupAssemblyReportAccessories(ownerId: string, parts: readonly AssemblyRow[]) {
  return groupAccessories(ownerId, parts, true);
}

function accessory(owner: HarnessComponent, part: AdditionalComponent, project: HarnessProject, bom?: BomLookup, included = false): AssemblyRow {
  const quantity = additionalComponentQuantity(project, owner, part);
  const category = "Additional component";
  const unit = text(part.unit) || "pcs";
  const placement = formatAdditionalComponentPlacement(owner, part.placement && { ...part.placement, note: undefined });
  return {
    id: rowId("accessory", owner.id, part.id), kind: "accessory", label: text(part.type) || category,
    description: part.subtype, manufacturer: part.manufacturer, mpn: text(part.mpn) || text(part.pn),
    quantity: quantity === undefined ? "Unresolved" : quantityText(quantity, unit),
    bomItem: !included && quantity !== undefined && quantity > 0 ? bom?.additionalComponentItemNumber(part) : undefined,
    details: [additionalComponentModeLabel(part.qtyMultiplier), placement].filter(Boolean),
    extended: [part.placement?.note, part.notes].filter((value): value is string => Boolean(value)),
    comments: part.comments, included,
    placements: placement ? [placement] : undefined,
    part: { key: bomPartIdentity(part, category), unit, quantity },
  };
}

function pitchDetails(pair: TwistedPair, pitch: string) {
  return [pitch ? `Pitch ${pitch}` : "",
    pair.twistDirection === "unspecified" ? "" : `Direction ${pair.twistDirection}`, pair.note ?? ""].filter(Boolean);
}

export function buildAssemblyOverview(project: HarnessProject, options: { bom?: BomLookup; classification?: PurchasedAssemblyClassification } = {}) {
  const classification = options.classification ?? resolvePurchasedAssemblies(project);
  const bom = classification.errors.length ? undefined : options.bom ?? buildReportBom(project);
  const nodes = new Map(project.components.map(node => [node.id, node]));
  const ordered = [...nodes.values()].sort((a, b) => naturalCompare(a.designator, b.designator) || naturalCompare(a.id, b.id));
  const links = new Map<string, LinkEnd[]>();
  for (const link of project.links) {
    for (const [own, other] of [[link.from, link.to], [link.to, link.from]]) {
      if (own.nodeId === other.nodeId || !nodes.has(own.nodeId) || !nodes.has(other.nodeId)) continue;
      const end = { link, own, other };
      const ends = links.get(own.nodeId);
      if (ends) ends.push(end);
      else links.set(own.nodeId, [end]);
    }
  }
  const memberWirePairs = new Map<string, TwistedPair>();
  const bundlePairs = new Map<string, TwistedPair[]>();
  for (const pair of [...project.twistedPairs].sort((a, b) => naturalCompare(a.designator, b.designator) || naturalCompare(a.id, b.id))) {
    if (pair.members.length !== 2) continue;
    const [first, second] = pair.members;
    if (first.kind === "wire" && second.kind === "wire" && first.wireId !== second.wireId &&
      isTwistedPairWire(nodes.get(first.wireId)) && isTwistedPairWire(nodes.get(second.wireId))) {
      if (!memberWirePairs.has(first.wireId) && !memberWirePairs.has(second.wireId)) {
        memberWirePairs.set(first.wireId, pair);
        memberWirePairs.set(second.wireId, pair);
      }
    } else if (first.kind === "bundle-conductor" && second.kind === "bundle-conductor" &&
      first.bundleId === second.bundleId && first.conductorId !== second.conductorId) {
      const siblings = bundlePairs.get(first.bundleId);
      if (siblings) siblings.push(pair);
      else bundlePairs.set(first.bundleId, [pair]);
    }
  }

  const ownerByConnector = new Map<string, string>();
  for (const assembly of [...classification.assemblies].sort((a, b) => naturalCompare(a.parent.id, b.parent.id))) {
    for (const id of assembly.includedConnectorIds) {
      const node = nodes.get(id);
      if (node && !isPurchasedAssembly(node) && CONNECTOR_KINDS.includes(node.kind) && !ownerByConnector.has(id)) {
        ownerByConnector.set(id, assembly.parent.id);
      }
    }
  }
  const refs = (ends: readonly LinkEnd[], includePin: boolean): AssemblyReference[] => {
    const related = new Map<string, AssemblyReference>();
    for (const { other } of ends) {
      const node = nodes.get(other.nodeId)!;
      const endpoint = includePin ? resolveConnectorEndpoint(nodes, other) : undefined;
      const label = endpoint?.status === "connected" ? `${node.designator}:${endpoint.pinDisplay}` : node.designator;
      related.set(rowId(node.id, label), { id: componentRowId(node.id), label });
    }
    return [...related.values()].sort((a, b) => naturalCompare(a.label, b.label) || naturalCompare(a.id, b.id));
  };

  const connectorParts = (node: HarnessComponent, ends: LinkEnd[], included: boolean) => {
    const parts = (node.additionalComponents ?? []).map(part => accessory(node, part, project, bom, included && isFactoryConnectorLock(node, part.type)));
    const representedShields = new Set<string>();
    const addPinPart = (part: TerminationPart, category: string, end: LinkEnd, details: string[], comments: string) => {
      const factory = classification.factoryLinkIds.has(end.link.id);
      const pin = resolveConnectorEndpoint(nodes, end.own);
      const row = { id: rowId("pin-part", node.id, end.link.id, category), kind: "pin" as const,
        label: pin.physicalPin ? `Pin ${pin.pinDisplay}` : pin.pinDisplay || end.own.portId,
        details, comments, related: refs([end], false), included: factory };
      parts.push({
        ...row, id: rowId("part", row.id), kind: "accessory", label: text(part.type) || category,
        manufacturer: part.manufacturer, mpn: text(part.mpn) || text(part.pn), description: part.subtype,
        quantity: "1 pcs", bomItem: factory ? undefined : bom?.partItemNumber(part, category),
        children: [row],
        part: { key: bomPartIdentity(part, category), quantity: 1, unit: "pcs" },
      });
    };
    for (const end of ends) {
      const other = nodes.get(end.other.nodeId)!;
      if (!CABLE_KINDS.includes(other.kind) || (!end.other.portId.startsWith("wire:") && end.other.portId !== "shield")) continue;
      if (resolveConnectorEndpoint(nodes, end.own).status !== "connected") continue;
      const termination = end.link.termination;
      const details = [termination?.stripLength ? `Strip ${termination.stripLength}` : "", termination?.tooling, termination?.notes]
        .filter((value): value is string => Boolean(value));
      for (const [part, category] of [[termination?.contact, "Crimp contact"], [termination?.seal, "Wire seal"]] as const) {
        if (hasTerminationPartDetails(part)) addPinPart(part, category, end, details, commentsText(part.comments, termination?.comments));
      }
      const shield = findConnectorShieldTermination(node, end.own.portId);
      if (shield && (text(shield.manufacturer) || text(shield.mpn))) {
        representedShields.add(shield.id);
        addPinPart(shield, "Connector shield termination", end,
          [connectorShieldLabel(shield), ...details, shield.note ?? ""].filter(Boolean), commentsText(shield.comments, termination?.comments));
      }
    }
    const shields = [...(node.shieldTerminations ?? [])].filter(shield => !representedShields.has(shield.id)).map(shield => ({
      id: rowId("shield", node.id, shield.id), kind: "accessory" as const, label: connectorShieldLabel(shield),
      description: "Shield termination", manufacturer: shield.manufacturer, mpn: shield.mpn, comments: shield.comments,
      details: [shield.stripLength ? `Strip ${shield.stripLength}` : "", shield.note ?? ""].filter(Boolean), included,
      related: refs(ends.filter(end => end.own.portId === connectorShieldPortId(shield.id)), false),
    }));
    return [...groupAccessories(node.id, parts).sort(compareRows), ...shields.sort(compareRows)];
  };

  const cableParts = (node: HarnessComponent, ends: LinkEnd[], assembly: boolean): AssemblyRow[] => {
    const showConductors = node.kind !== "wire" || node.wireCount !== 1;
    const extras: AssemblyRow[] = [];
    const conductorExtras = new Map<number, AssemblyRow[]>();
    const shared = new Map<number, AssemblyReference[]>();
    for (const part of node.additionalComponents ?? []) {
      const row = accessory(node, part, project, bom);
      const indexes = showConductors && part.placement?.wireIds?.length
        ? selectedPlacementConductors(node, part.placement.wireIds).indexes : [];
      if (indexes.length === 1) {
        const index = indexes[0];
        conductorExtras.set(index, [...(conductorExtras.get(index) ?? []), row]);
      } else {
        if (indexes.length > 1) {
          row.related = indexes.map(index => ({ id: conductorRowId(node, index), label: `Conductor ${index + 1}` }));
          for (const index of indexes) shared.set(index, [...(shared.get(index) ?? []), { id: row.id, label: row.label }]);
        }
        extras.push(row);
      }
    }

    const rows: AssemblyRow[] = [];
    if (showConductors) {
      const endsByPort = new Map<string, LinkEnd[]>();
      for (const end of ends) {
        const existing = endsByPort.get(end.own.portId);
        if (existing) existing.push(end);
        else endsByPort.set(end.own.portId, [end]);
      }
      const conductors = Array.from({ length: node.wireCount }, (_, index): AssemblyRow => ({
        id: conductorRowId(node, index), kind: "conductor", label: `Conductor ${index + 1}`,
        description: node.wireLabels[index], manufacturer: node.kind === "bundle" ? node.manufacturer : undefined,
        mpn: node.kind === "bundle" ? node.mpn : undefined,
        color: node.colors[index],
        details: [node.gauge, node.kind === "bundle" && node.conductorIds[index]
          ? getEffectiveBundleConductorLength(node, node.conductorIds[index]) : node.length].filter(Boolean),
        bomItem: !assembly && node.kind === "bundle" ? bom?.componentItemNumber(node, index) : undefined,
        included: assembly,
        related: [...refs(endsByPort.get(`wire:${index + 1}`) ?? [], true), ...(shared.get(index) ?? [])],
        children: conductorExtras.get(index)?.sort(compareRows),
      }));
      const indexById = new Map(node.conductorIds.slice(0, node.wireCount).map((id, index) => [id, index]));
      const paired = new Set<number>();
      for (const pair of bundlePairs.get(node.id) ?? []) {
        const indexes = pair.members.map(member => member.kind === "bundle-conductor" ? indexById.get(member.conductorId) : undefined);
        if (indexes.some(index => index === undefined || paired.has(index))) continue;
        const members = (indexes as number[]).sort((a, b) => a - b);
        for (const index of members) paired.add(index);
        const pitch = formatTwistPitchMm(pair.twistPitch);
        rows.push({ ...group(rowId("pair", node.id, pair.id), pair.designator || "Twisted pair",
          members.map(index => conductors[index]), "pair"), description: "Twisted pair",
          details: pitchDetails(pair, pitch), pair: { name: pair.designator, pitch }, included: assembly });
      }
      const individual = conductors.filter((_, index) => !paired.has(index));
      if (individual.length) rows.push({ ...group(rowId("conductors", node.id), "Individual conductors", individual), groupType: "individual-conductors" });
    }
    if (extras.length) rows.push({ ...group(rowId("accessories", node.id), "Additional components", extras.sort(compareRows)), groupType: "accessories" });
    if (node.shield) rows.push({
      id: rowId("cable-shield", node.id), kind: "shield", label: "Shield", color: getShieldColorCode(node.shieldColor),
      related: refs(ends.filter(end => end.own.portId === "shield"), true), included: assembly,
    });
    return rows;
  };

  const includedByAssembly = new Map<string, HarnessComponent[]>();
  const categories = new Map<AssemblyCategory, AssemblyRow[]>();
  for (const node of ordered) {
    const owner = ownerByConnector.get(node.id);
    if (!owner) continue;
    const included = includedByAssembly.get(owner);
    if (included) included.push(node);
    else includedByAssembly.set(owner, [node]);
  }
  const component = (node: HarnessComponent, included: boolean): AssemblyRow => {
    const ends = links.get(node.id) ?? [];
    const category = categoryOf(node);
    const connector = category === "connectors";
    const assembly = category === "purchased";
    const single = category === "wires";
    const procurement = assembly ? node.purchasedAssembly : undefined;
    const children = connector ? connectorParts(node, ends, included) : cableParts(node, ends, assembly);
    const owned = includedByAssembly.get(node.id) ?? [];
    if (owned.length) children.push({ ...group(rowId("included-connectors", node.id), "Factory-included connectors",
      owned.map(child => component(child, true))), groupType: "factory-connectors" });
    const pair = memberWirePairs.get(node.id);
    const pitch = formatTwistPitchMm(pair?.twistPitch);
    let mateDesignator: string | undefined;
    const related = refs(ends, single);
    if (pair) {
      const mate = pair.members.find(member => member.kind === "wire" && member.wireId !== node.id);
      const target = mate?.kind === "wire" ? nodes.get(mate.wireId) : undefined;
      if (target) {
        mateDesignator = target.designator;
        related.push({ id: componentRowId(target.id), label: `${pair.designator} / ${target.designator}` });
      }
    }
    const details = connector ? [`${node.pinCount} ${node.pinCount === 1 ? "pin" : "pins"}`]
      : [node.gauge, node.length, single ? "" : `${node.wireCount} conductors`, node.shield ? "Shielded" : ""];
    if (pair) details.push(pair.designator, ...pitchDetails(pair, pitch));
    const quantity = included || (node.kind === "bundle" && !assembly)
      ? undefined : connector || assembly ? "1 pcs" : node.length;
    return {
      id: componentRowId(node.id), kind: node.kind, label: node.designator || node.name, category, componentId: node.id,
      description: procurement?.description || node.name,
      manufacturer: procurement ? procurement.manufacturer : node.manufacturer,
      mpn: procurement ? procurement.mpn : node.mpn,
      quantity,
      bomItem: !included && (!assembly || procurement) ? bom?.componentItemNumber(node) : undefined,
      details: details.filter(Boolean),
      pair: pair && { name: pair.designator, pitch, mate: mateDesignator },
      color: single ? node.colors[0] : undefined,
      comments: commentsText(node.comments, procurement?.comments), included, children,
      count: children.length, related,
    };
  };
  for (const node of ordered) {
    if (ownerByConnector.has(node.id)) continue;
    const row = component(node, false);
    const category = row.category!;
    const siblings = categories.get(category);
    if (siblings) siblings.push(row);
    else categories.set(category, [row]);
  }
  const children = (Object.keys(ASSEMBLY_CATEGORIES) as AssemblyCategory[]).flatMap(category => {
    const rows = categories.get(category);
    return rows?.length ? [{ ...group(rowId("category", category), ASSEMBLY_CATEGORIES[category], rows), category }] : [];
  });
  const root = { ...group(rowId("harness", project.projectId), project.title || "Untitled Harness", children, "harness"),
    count: ordered.length };
  return { root, bomRows: bom?.rows ?? [], bomErrors: classification.errors };
}

export function indexAssemblyRows(root: AssemblyRow) {
  const rows = new Map<string, AssemblyRow>();
  const parents = new Map<string, string>();
  const visit = (row: AssemblyRow) => {
    rows.set(row.id, row);
    for (const child of row.children ?? []) {
      parents.set(child.id, row.id);
      visit(child);
    }
  };
  visit(root);
  return { rows, parents };
}

export function filterAssemblyRows(root: AssemblyRow, search: string, category: AssemblyCategory | ""): AssemblyRow {
  const query = search.trim().toLowerCase();
  const match = (row: AssemblyRow): AssemblyRow | undefined => {
    const children = (row.children ?? []).flatMap(child => match(child) ?? []);
    const values = [row.label, row.description, row.manufacturer, row.mpn, row.comments,
      row.color && getWireColorDisplay(row.color), ...(row.details ?? []), ...(row.extended ?? [])];
    return children.length || values.some(value => value?.toLowerCase().includes(query)) ? { ...row, children } : undefined;
  };
  const children = (root.children ?? []).filter(child => !category || child.category === category);
  return { ...root, children: query ? children.flatMap(child => match(child) ?? []) : children };
}

export function visibleAssemblyRows(root: AssemblyRow, expanded: ReadonlySet<string>) {
  const rows: Array<{ row: AssemblyRow; depth: number }> = [];
  const visit = (row: AssemblyRow, depth: number) => {
    rows.push({ row, depth });
    if (expanded.has(row.id)) for (const child of row.children ?? []) visit(child, depth + 1);
  };
  visit(root, 0);
  return rows;
}
