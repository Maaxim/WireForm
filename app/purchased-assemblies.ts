import { CONNECTOR_KINDS, type HarnessComponent, type HarnessProject, type PortRef } from "./model.ts";
import { resolveConnectorEndpoint, resolvePhysicalConnections } from "./connection-topology.ts";
import { parseLengthMeters } from "./length.ts";
import { canonicalApprovedAlternativeSet, cloneApprovedAlternativesWithNewIds } from "./approved-alternatives.ts";

export interface PurchasedAssemblyResolution {
  parent: HarnessComponent;
  includedConnectorIds: string[];
  internalConductorIds: string[];
  internalConnectionIds: string[];
  errors: string[];
}
export interface PurchasedAssemblyClassification {
  assemblies: PurchasedAssemblyResolution[];
  parentIds: Set<string>;
  connectorIds: Set<string>;
  factoryLinkIds: Set<string>;
  errors: string[];
}

export function isPurchasedAssembly(component: HarnessComponent) {
  return component.procurementType === "purchasedAssembly";
}

/** Only the existing, explicitly named intrinsic lock preset is factory equipment.
 * All other additional components remain external accessories by default. */
export function isFactoryConnectorLock(component: HarnessComponent, type?: string) {
  return CONNECTOR_KINDS.includes(component.kind) && type?.trim().toLowerCase() === "secondary lock / tpa";
}

/** Candidate discovery uses the same physical endpoint resolver as Connection Mapping,
 * including shield links, rather than designator matching or visual row positions. */
export function purchasedAssemblyCandidates(project: HarnessProject, parentId: string) {
  const nodes = new Map(project.components.map(node => [node.id, node]));
  const ids = new Set<string>();
  for (const link of project.links) {
    const other = link.from.nodeId === parentId ? link.to : link.to.nodeId === parentId ? link.from : undefined;
    if (other && resolveConnectorEndpoint(nodes, other).status === "connected") ids.add(other.nodeId);
  }
  return project.components.filter(node => ids.has(node.id));
}

export function purchasedAssemblyConnectorIssue(project: HarnessProject, parentId: string, connectorId: string) {
  const connector = project.components.find(node => node.id === connectorId);
  const owner = project.components.find(node => node.id !== parentId && isPurchasedAssembly(node) && node.purchasedAssembly?.includedConnectorIds.includes(connectorId));
  if (owner) return `Connector ${connector?.designator ?? connectorId} already belongs to purchased assembly ${owner.designator}.`;
  if (!purchasedAssemblyCandidates(project, parentId).some(node => node.id === connectorId)) return "This connector is not connected to this assembly.";
  if (project.links.some(link => [link.from, link.to].some(port => port.nodeId === connectorId) && ![link.from, link.to].some(port => port.nodeId === parentId))) return `Connector ${connector?.designator} has connections outside this assembly.`;
  return undefined;
}

export function resolvePurchasedAssemblies(project: HarnessProject): PurchasedAssemblyClassification {
  const assemblies: PurchasedAssemblyResolution[] = [];
  const parentIds = new Set<string>(), connectorIds = new Set<string>(), factoryLinkIds = new Set<string>();
  const nodes = new Map(project.components.map(node => [node.id, node]));
  const owners = new Map<string, HarnessComponent>();
  if (!project.components.some(isPurchasedAssembly)) return { assemblies, parentIds, connectorIds, factoryLinkIds, errors: [] };
  const physical = resolvePhysicalConnections(project);
  for (const parent of project.components.filter(isPurchasedAssembly)) {
    parentIds.add(parent.id);
    const data = parent.purchasedAssembly;
    const result: PurchasedAssemblyResolution = { parent, includedConnectorIds: [...(data?.includedConnectorIds ?? [])],
      internalConductorIds: physical.filter(row => row.conductor.componentId === parent.id).map(row => row.conductor.conductorId ?? ""),
      internalConnectionIds: [], errors: [] };
    assemblies.push(result);
    const error = (message: string) => result.errors.push(`${parent.designator}: ${message}`);
    if (parent.kind !== "cable" && parent.kind !== "bundle") error("Purchased Cable Assembly requires a cable or bundle.");
    if (!data?.manufacturer?.trim()) error("Assembly manufacturer is required.");
    if (!data?.mpn?.trim()) error("Assembly MPN is required.");
    if (!result.includedConnectorIds.length) error("Select at least one valid included connector.");
    if (new Set(result.includedConnectorIds).size !== result.includedConnectorIds.length) error("Included connectors must be unique.");
    if (result.internalConductorIds.length !== parent.wireCount || result.internalConductorIds.some(id => !id) || new Set(result.internalConductorIds).size !== parent.wireCount) error("Physical conductor identities are missing or ambiguous.");
    const candidates = new Set(purchasedAssemblyCandidates(project, parent.id).map(node => node.id));
    for (const id of result.includedConnectorIds) {
      const connector = nodes.get(id);
      const owner = owners.get(id);
      if (owner) error(`Connector ${connector?.designator ?? id} already belongs to purchased assembly ${owner.designator}.`);
      owners.set(id, parent); connectorIds.add(id);
      if (!connector || !CONNECTOR_KINDS.includes(connector.kind)) { error(`Included connector ${id} is missing or invalid.`); continue; }
      if (!candidates.has(id)) error(`Connector ${connector.designator} is not connected to this assembly.`);
      for (const link of project.links) {
        const own = link.from.nodeId === id ? link.from : link.to.nodeId === id ? link.to : undefined;
        if (!own) continue;
        const other = link.from === own ? link.to : link.from;
        if (other.nodeId !== parent.id) error(`Connector ${connector.designator} is also connected to ${nodes.get(other.nodeId)?.designator ?? other.nodeId} outside this assembly.`);
        else { result.internalConnectionIds.push(link.id); factoryLinkIds.add(link.id); }
      }
    }
    const seen = new Set<string>();
    for (const link of project.links.filter(link => link.from.nodeId === parent.id || link.to.nodeId === parent.id)) {
      const own = link.from.nodeId === parent.id ? link.from : link.to;
      const other = own === link.from ? link.to : link.from;
      const match = /^wire:([1-9]\d*)$/.exec(own.portId);
      const validOwn = own.portId === "shield" ? parent.shield : Boolean(match && Number(match[1]) <= parent.wireCount);
      const endpoint = resolveConnectorEndpoint(nodes, other);
      if (!validOwn || endpoint.status !== "connected" || (own.portId !== "shield" && !endpoint.physicalPin)) error(`Connection ${link.id} has a dangling or invalid conductor/connector endpoint.`);
      const key = `${own.portId}/${own.side}`;
      if (seen.has(key)) error(`Connection ${link.id} has ambiguous physical endpoint ownership.`);
      seen.add(key);
    }
    for (const id of result.includedConnectorIds) {
      const occupied = new Set<string>();
      for (const link of project.links) for (const port of [link.from, link.to]) if (port.nodeId === id) {
        if (occupied.has(port.portId)) error(`Connector ${nodes.get(id)?.designator ?? id}:${port.portId} has ambiguous physical endpoint ownership.`);
        occupied.add(port.portId);
      }
    }
  }
  const variants = new Map<string, string>();
  for (const result of assemblies) {
    const { parent } = result, data = parent.purchasedAssembly;
    if (!data) continue;
    const key = JSON.stringify([data.manufacturer.trim().toLowerCase(), data.mpn.trim().toLowerCase()]);
    const length = parseLengthMeters(parent.length);
    const connectorVariants = data.includedConnectorIds.map(id => nodes.get(id)).filter((node): node is HarnessComponent => Boolean(node))
      .map(node => JSON.stringify([node.kind, node.pinCount, node.manufacturer.trim(), node.mpn.trim()])).sort();
    const variant = JSON.stringify([length ?? parent.length.trim(), parent.wireCount, parent.gauge.trim(), connectorVariants, data.description?.trim() ?? "", canonicalApprovedAlternativeSet(data.approvedAlternatives)]);
    if (variants.has(key) && variants.get(key) !== variant) result.errors.push(`${parent.designator}: Assembly ${data.mpn} has conflicting lengths or procurement metadata.`);
    variants.set(key, variant);
  }
  return { assemblies, parentIds, connectorIds, factoryLinkIds, errors: [...new Set(assemblies.flatMap(row => row.errors))] };
}

export function requireValidPurchasedAssemblies(project: HarnessProject) {
  const result = resolvePurchasedAssemblies(project);
  if (result.errors.length) throw new Error(`Resolve Purchased Cable Assembly errors before manufacturing export:\n${result.errors.join("\n")}`);
  return result;
}

/** Safe whole-subgraph projection, exclusively for manufacturing graphics/WireViz.
 * The source topology and the Onshape resolver never consume this projection. */
export function manufacturingProject(project: HarnessProject, classification = requireValidPurchasedAssemblies(project)): HarnessProject {
  const omitted = new Set([...classification.parentIds, ...classification.connectorIds]);
  if (!omitted.size) return project;
  const visible = (port: PortRef) => !omitted.has(port.nodeId);
  return { ...project, components: project.components.filter(node => !omitted.has(node.id)),
    links: project.links.filter(link => visible(link.from) && visible(link.to)),
    twistedPairs: project.twistedPairs.filter(pair => pair.members.every(member => !omitted.has(member.kind === "wire" ? member.wireId : member.bundleId))) };
}

/** Membership is instance data: only remap connectors included in the same paste. */
export function remapPurchasedAssembly(component: HarnessComponent, ids: ReadonlyMap<string, string>) {
  return component.purchasedAssembly ? { ...structuredClone(component.purchasedAssembly),
    approvedAlternatives: cloneApprovedAlternativesWithNewIds(component.purchasedAssembly.approvedAlternatives),
    includedConnectorIds: component.purchasedAssembly.includedConnectorIds.flatMap(id => ids.has(id) ? [ids.get(id)!] : []) } : undefined;
}
