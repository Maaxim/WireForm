import { naturalCompare } from "./bom.ts";
import { resolveConnectorEndpoint } from "./connection-topology.ts";
import { CABLE_KINDS, CONNECTOR_KINDS, type HarnessProject, type PortRef } from "./model.ts";

export interface SchematicConnector {
  id: string;
  designator: string;
  description: string;
  kind: string;
}
export interface SchematicGroup {
  id: string;
  kind: "cable" | "bundle" | "wire" | "logical";
  label: string;
  sourceElementIds: string[];
  memberIds: string[];
  linkIds: string[];
  connectorIds: string[];
  incomplete: boolean;
  branchStatus: "inferred" | "not-applicable";
  junctionId?: string;
}
export interface HarnessSchematicGraph {
  connectors: SchematicConnector[];
  groups: SchematicGroup[];
  diagnostics: string[];
}

const compareIds = (a: string, b: string) => naturalCompare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
const ordered = (values: Iterable<string>) => [...new Set(values)].sort(compareIds);
const identity = (prefix: string, ids: string[]) => `${prefix}:${JSON.stringify(ids)}`;

/** Derived only: source IDs trace physical ownership; no editable electrical graph. */
export function deriveHarnessSchematic(project: Pick<HarnessProject, "components" | "links">): HarnessSchematicGraph {
  const components = new Map(project.components.map(component => [component.id, component]));
  const physical = project.components.filter(component => CABLE_KINDS.includes(component.kind));
  const parents = new Map(physical.map(component => [component.id, component.id]));
  const root = (id: string): string => {
    let current = id;
    while (parents.get(current) !== current) current = parents.get(current)!;
    return current;
  };
  const diagnostics = new Set<string>();
  // The flat model has no containment. Cable-to-cable links are logical
  // continuity, never evidence that one physical component contains another.
  for (const link of project.links) {
    if (parents.has(link.from.nodeId) && parents.has(link.to.nodeId)) {
      const ids = [root(link.from.nodeId), root(link.to.nodeId)].sort(compareIds);
      parents.set(ids[1], ids[0]);
      diagnostics.add("Connected cable/wire groups have no containment metadata; their shared path is shown as logical.");
    }
  }
  const buckets = new Map<string, string[]>();
  for (const component of physical) {
    const id = root(component.id);
    buckets.set(id, [...(buckets.get(id) ?? []), component.id]);
  }
  const validCablePort = (port: PortRef) => {
    const component = components.get(port.nodeId)!;
    const ordinal = /^wire:([1-9]\d*)$/.exec(port.portId);
    return port.portId === "shield" ? component.shield : Boolean(ordinal && Number(ordinal[1]) <= component.wireCount);
  };
  const groups: SchematicGroup[] = [];
  for (const unsorted of buckets.values()) {
    const sourceElementIds = ordered(unsorted);
    const ids = new Set(sourceElementIds);
    const terminals = new Set<string>(), links = new Set<string>();
    const members = new Set<string>();
    let incomplete = false;
    const connectedMembers = new Set<string>();
    for (const link of project.links) {
      const own = [link.from, link.to].filter(port => ids.has(port.nodeId));
      if (!own.length) continue;
      links.add(link.id);
      for (const port of own) {
        if (!validCablePort(port)) {
          incomplete = true;
          diagnostics.add(`${components.get(port.nodeId)!.designator}: invalid conductor/shield reference ${port.portId}.`);
        }
        const other = port === link.from ? link.to : link.from;
        if (ids.has(other.nodeId)) continue;
        const endpoint = resolveConnectorEndpoint(components, other);
        if (endpoint.status === "connected" && endpoint.connectorId) {
          terminals.add(endpoint.connectorId);
          connectedMembers.add(JSON.stringify([port.nodeId, port.portId, port.side]));
        } else {
          incomplete = true;
          diagnostics.add(`${components.get(port.nodeId)!.designator}: unresolved endpoint ${other.nodeId}:${other.portId}.`);
        }
      }
    }
    for (const id of sourceElementIds) {
      const component = components.get(id)!;
      component.conductorIds.slice(0, component.wireCount).forEach(member => members.add(JSON.stringify([id, member])));
      for (let index = 1; index <= component.wireCount; index++) {
        const sides = ["left", "right"].filter(side => connectedMembers.has(JSON.stringify([id, `wire:${index}`, side])));
        if (sides.length < 2) incomplete = true;
      }
    }
    const connectorIds = ordered(terminals);
    const kind = sourceElementIds.length > 1 ? "logical" : components.get(sourceElementIds[0])!.kind as "wire" | "bundle" | "cable";
    const id = identity("group", sourceElementIds);
    const label = sourceElementIds.map(id => components.get(id)!.designator).sort(compareIds).join(" + ");
    groups.push({ id, kind, label: kind === "logical" ? `Logical: ${label}` : label,
      sourceElementIds, memberIds: ordered(members), linkIds: ordered(links), connectorIds, incomplete,
      branchStatus: connectorIds.length > 2 ? "inferred" : "not-applicable",
      ...(connectorIds.length !== 2 ? { junctionId: identity("junction", [id, ...connectorIds]) } : {}),
    });
  }
  // Valid pin-to-pin references are unusual but must not silently disappear.
  for (const link of project.links.filter(link => !parents.has(link.from.nodeId) && !parents.has(link.to.nodeId))) {
    const endpoints = [link.from, link.to].map(port => resolveConnectorEndpoint(components, port));
    const connectorIds = ordered(endpoints.flatMap(endpoint => endpoint.connectorId ? [endpoint.connectorId] : []));
    const id = identity("logical-link", [link.id]);
    diagnostics.add("Connections without a wire/cable owner are shown as logical links.");
    groups.push({ id, kind: "logical", label: "Logical connection", sourceElementIds: [], memberIds: [], linkIds: [link.id], connectorIds,
      incomplete: endpoints.some(endpoint => endpoint.status !== "connected"), branchStatus: "not-applicable",
      ...(connectorIds.length !== 2 ? { junctionId: identity("junction", [id, ...connectorIds]) } : {}),
    });
  }
  return {
    connectors: project.components.filter(component => CONNECTOR_KINDS.includes(component.kind))
      .map(component => ({ id: component.id, designator: component.designator, description: component.name, kind: component.kind }))
      .sort((a, b) => naturalCompare(a.designator, b.designator) || compareIds(a.id, b.id)),
    groups: groups.sort((a, b) => naturalCompare(a.label, b.label) || compareIds(a.id, b.id)),
    diagnostics: ordered(diagnostics),
  };
}
