import {
  CONNECTOR_KINDS, connectorShieldPortId, createAdditionalComponentId,
  createApprovedPartAlternativeId, createConnectorShieldTerminationId, createConductorId,
  createConductorUuidMap, createTwistedPairId, type HarnessComponent, type HarnessProject,
  type TopologyLink, type TwistedPair, type WireTermination,
  validateProjectConductorUuids,
} from "./model.ts";
import { isPhysicalTerminationLink, validateTerminationMetadata } from "./termination.ts";
import { validateAdditionalComponents } from "./additional-components.ts";
import { validateConnectorShieldTerminations, connectorShieldLabel } from "./connector-shields.ts";
import { validateBundleConductorLengths } from "./bundle-conductors.ts";
import { allocateTwistedPairDesignator, twistedPairMemberKey, validateTwistedPairs } from "./twisted-pair.ts";
import { validateApprovedAlternatives } from "./approved-alternatives.ts";
import { isOptionalNonNegativeNumber } from "./numeric-property.ts";
import { validateWireSize } from "./wire-size.ts";
import { parseLengthMeters } from "./length.ts";
import { validateWireColors } from "./wire-colors.ts";
import { resolveConnectorEndpoint } from "./connection-topology.ts";
import { resolvePurchasedAssemblies } from "./purchased-assemblies.ts";

export type IdentityComponentType = "connector" | "wire" | "cable" | "bundle";
export function supportsPartIdentity(kind: HarnessComponent["kind"]): kind is IdentityComponentType {
  return ["connector", "wire", "cable", "bundle"].includes(kind);
}

/** Exhaustive ownership registry: a new model field requires an explicit decision here.
 * Physical pin/wire ordinals are authoritative ports in the current model; labels are not IDs.
 * The adapters below specialize child references and structural checks for each kind.
 */
export const PART_IDENTITY_FIELDS = {
  id: "instance", kind: "instance", designator: "instance", x: "instance", y: "instance",
  conductorIds: "members", conductorUuids: "instance", conductorLengthOverrides: "members",
  name: "identity", pinCount: "identity", wireCount: "identity", pinLabels: "identity",
  wireLabels: "identity", colors: "identity", gauge: "identity", insulationThicknessMm: "identity",
  length: "identity", shield: "identity", shieldColor: "identity", loops: "identity",
  manufacturer: "identity", mpn: "identity", supplier: "identity", spn: "identity", notes: "identity", comments: "identity",
  photo: "identity", additionalComponents: "children", approvedAlternatives: "children",
  shieldTerminations: "shields",
  procurementType: "instance", purchasedAssembly: "instance",
} as const satisfies Record<keyof HarnessComponent, "instance" | "identity" | "members" | "children" | "shields">;
type IdentityKey = { [K in keyof typeof PART_IDENTITY_FIELDS]: typeof PART_IDENTITY_FIELDS[K] extends "instance" ? never : K }[keyof typeof PART_IDENTITY_FIELDS];
export type PartConfiguration = Pick<HarnessComponent, IdentityKey>;
export interface PartIdentitySnapshot {
  componentType: IdentityComponentType;
  sourceId: string;
  sourceDesignator: string;
  projectId: string;
  identity: PartConfiguration;
  assemblyComments?: string;
  /** Connector pin/shield port, or wire ordinal + physical left/right side. */
  terminations: Record<string, WireTermination | undefined>;
  localPairs: TwistedPair[];
  issues: string[];
}
export interface IdentityChange {
  targetId: string; designator: string; property: string; before: unknown; after: unknown;
}
export interface IdentityTargetResult {
  targetId: string; designator: string; changeCount: number; errors: string[]; warnings: string[];
}
export interface PartIdentityPreview {
  projectId: string; source: PartIdentitySnapshot; targetIds: string[];
  fingerprint: string; changes: IdentityChange[]; errors: string[]; warnings: string[];
  globalErrors: string[]; targets: IdentityTargetResult[];
  /** Only changed model records are staged; attachments and project metadata are never copied. */
  components: HarnessComponent[]; links: TopologyLink[]; addedPairs: TwistedPair[]; updatedPairs: TwistedPair[];
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value)
    .filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, canonical(entry)]));
  return value;
}
function equal(a: unknown, b: unknown) { return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b)); }
function withoutId<T extends { id: string }>(item: T) {
  const { id: _id, ...fields } = item; return fields;
}
function copyChildren<T extends { id: string }>(source: readonly T[] | undefined, target: readonly T[] | undefined, newId: () => string) {
  const available = [...(target ?? [])];
  return source?.map(item => {
    const index = available.findIndex(old => equal(withoutId(old), withoutId(item)));
    const id = index >= 0 ? available.splice(index, 1)[0].id : newId();
    return { ...structuredClone(item), id };
  });
}
function configuration(component: HarnessComponent): PartConfiguration {
  const keys = (Object.keys(PART_IDENTITY_FIELDS) as Array<keyof HarnessComponent>).filter(key => PART_IDENTITY_FIELDS[key] !== "instance");
  return structuredClone(Object.fromEntries(keys.filter(key => component[key] !== undefined).map(key => [key, component[key]]))) as unknown as PartConfiguration;
}
function fingerprint(project: HarnessProject) {
  // Ignore large attachments and transient viewer state; include geometry to prevent stale staged positions.
  return JSON.stringify([project.projectId, project.components, project.links, project.twistedPairs]);
}
function ownPorts(link: TopologyLink, id: string) { return [link.from, link.to].filter(port => port.nodeId === id); }
function terminationKey(component: HarnessComponent, port: TopologyLink["from"]) {
  return component.kind === "connector" ? port.portId : `${port.portId}/${port.side}`;
}

export function extractPartIdentity(project: HarnessProject, componentId: string): PartIdentitySnapshot {
  const component = project.components.find(node => node.id === componentId);
  if (!component || !supportsPartIdentity(component.kind)) throw new Error("Select a connector, standalone wire, cable, or bundle.");
  const issues: string[] = [], terminations: PartIdentitySnapshot["terminations"] = {};
  issues.push(...componentIssues(project, component).map(message => `${component.designator}: ${message}`));
  issues.push(...validateTerminationMetadata({ ...project, links: project.links.filter(link => ownPorts(link, component.id).length > 0) }));
  const seen = new Set<string>();
  for (const link of project.links) for (const port of ownPorts(link, componentId)) {
    const key = terminationKey(component, port);
    if (seen.has(key)) issues.push(`${component.designator}: ${key} has multiple connections; termination mapping is ambiguous.`);
    seen.add(key);
    if (link.termination && !isPhysicalTerminationLink(project, link)) issues.push(`${component.designator}: ${key} has termination metadata on an unsupported connection. Correct it before copying.`);
    terminations[key] = structuredClone(link.termination);
  }
  return {
    componentType: component.kind, sourceId: component.id, sourceDesignator: component.designator,
    projectId: project.projectId, identity: configuration(component), terminations,
    ...(component.purchasedAssembly ? { assemblyComments: component.purchasedAssembly.comments ?? "" } : {}),
    localPairs: structuredClone(project.twistedPairs.filter(pair => component.kind === "bundle" && pair.members.length === 2 &&
      pair.members.every(member => member.kind === "bundle-conductor" && member.bundleId === component.id))),
    issues,
  };
}

function validPort(component: HarnessComponent, portId: string) {
  if (CONNECTOR_KINDS.includes(component.kind)) {
    return resolveConnectorEndpoint(new Map([[component.id, component]]), { nodeId: component.id, portId, side: "left" }).status === "connected";
  }
  const match = /^wire:([1-9]\d*)$/.exec(portId);
  return match ? Number(match[1]) <= component.wireCount : portId === "shield" && component.shield;
}

function componentIssues(project: HarnessProject, component: HarnessComponent) {
  const errors: string[] = [];
  const connector = component.kind === "connector";
  const count = connector ? component.pinCount : component.wireCount;
  if (!Number.isInteger(count) || count < 1 || count > 64) errors.push("Pin/conductor count must be an integer from 1 to 64.");
  if (component.kind === "wire" && count !== 1) errors.push("Standalone wire identity requires exactly one conductor.");
  if (!connector) {
    if (component.conductorIds.length !== count || new Set(component.conductorIds).size !== count || component.conductorIds.some(id => !id)) errors.push("Conductor identities are missing or ambiguous.");
    if (Object.keys(component.conductorLengthOverrides ?? {}).some(id => !component.conductorIds.includes(id))) errors.push("A length override references a missing conductor.");
    if (!isOptionalNonNegativeNumber(component.insulationThicknessMm)) errors.push("Insulation Thickness must be finite, nonnegative, or unspecified.");
    const gaugeError = validateWireSize(component.gauge); if (gaugeError) errors.push(gaugeError);
    if (component.length.trim() && parseLengthMeters(component.length) === undefined) errors.push("Length must be positive with a supported unit.");
  }
  for (const list of [component.additionalComponents, component.approvedAlternatives, component.shieldTerminations]) {
    if (list && (list.some(item => !item.id) || new Set(list.map(item => item.id)).size !== list.length)) errors.push("Child IDs must be present and unique.");
  }
  const scope = { ...project, components: [component] };
  errors.push(...validateAdditionalComponents(scope).errors, ...validateConnectorShieldTerminations(scope), ...validateBundleConductorLengths(scope).errors);
  for (const link of project.links) for (const port of ownPorts(link, component.id)) {
    if (!validPort(component, port.portId)) errors.push(`${component.designator}:${port.portId} is connected and would be removed or is invalid.`);
    const other = link.from === port ? link.to : link.from;
    const otherNode = project.components.find(node => node.id === other.nodeId);
    if (!otherNode || !validPort(otherNode, other.portId)) errors.push(`Connection ${link.id} has a missing or invalid opposite endpoint.`);
  }
  return errors;
}

/** Stage nested replacements for one target; the project is never mutated. */
function proposeTarget(project: HarnessProject, source: PartIdentitySnapshot, target: HarnessComponent, errors: string[]) {
  const identity = source.identity;
  const next = { ...structuredClone(target), ...structuredClone(identity) };
  // Optional source omissions clear old data rather than merging it.
  for (const key of Object.keys(PART_IDENTITY_FIELDS) as Array<keyof HarnessComponent>) {
    if (PART_IDENTITY_FIELDS[key] !== "instance" && !(key in identity)) delete (next as Partial<HarnessComponent>)[key];
  }
  const sourceToTargetPort = new Map<string, string>();
  if (source.componentType === "connector") {
    const available = [...(target.shieldTerminations ?? [])];
    next.shieldTerminations = identity.shieldTerminations?.map(shield => {
      const sameLabel = available.filter(old => connectorShieldLabel(old) === connectorShieldLabel(shield));
      const uniqueSourceLabel = identity.shieldTerminations?.filter(item => connectorShieldLabel(item) === connectorShieldLabel(shield)).length === 1;
      const match = sameLabel.length === 1 && uniqueSourceLabel ? sameLabel[0]
        : available.length === 1 && identity.shieldTerminations?.length === 1 ? available[0] : undefined;
      if (match) available.splice(available.indexOf(match), 1);
      const id = match?.id ?? createConnectorShieldTerminationId();
      sourceToTargetPort.set(connectorShieldPortId(shield.id), connectorShieldPortId(id));
      return { ...structuredClone(shield), id };
    });
    // Ordinal physical pins are authoritative, regardless of display labels.
    for (let pin = 1; pin <= identity.pinCount; pin++) sourceToTargetPort.set(`pin:${pin}`, `pin:${pin}`);
    next.conductorIds = [...target.conductorIds];
    if (target.conductorUuids) next.conductorUuids = { ...target.conductorUuids };
  } else {
    if (new Set(target.conductorIds).size !== target.wireCount || target.conductorIds.length !== target.wireCount) errors.push(`${target.designator}: destination conductor identities are ambiguous.`);
    next.conductorIds = Array.from({ length: identity.wireCount }, (_, index) => target.conductorIds[index] ?? createConductorId());
    const newIds = next.conductorIds.filter(id => !target.conductorIds.includes(id));
    const usedUuids = new Set(project.components.flatMap(node => Object.values(node.conductorUuids ?? {})));
    const added = createConductorUuidMap(newIds, usedUuids);
    next.conductorUuids = Object.fromEntries(next.conductorIds.map(id => [id, target.conductorUuids?.[id] ?? added[id]]));
    next.conductorLengthOverrides = identity.conductorLengthOverrides ? Object.fromEntries(identity.conductorIds.flatMap((id, index) =>
      identity.conductorLengthOverrides?.[id] === undefined ? [] : [[next.conductorIds[index], identity.conductorLengthOverrides[id]]])) : undefined;
    for (let wire = 1; wire <= identity.wireCount; wire++) for (const side of ["left", "right"]) sourceToTargetPort.set(`wire:${wire}/${side}`, `wire:${wire}/${side}`);
    if (identity.shield) for (const side of ["left", "right"]) sourceToTargetPort.set(`shield/${side}`, `shield/${side}`);
  }
  next.additionalComponents = copyChildren(identity.additionalComponents, target.additionalComponents, createAdditionalComponentId);
  if (next.purchasedAssembly && source.assemblyComments !== undefined) {
    if (source.assemblyComments) next.purchasedAssembly.comments = source.assemblyComments;
    else delete next.purchasedAssembly.comments;
  }
  next.approvedAlternatives = copyChildren(identity.approvedAlternatives, target.approvedAlternatives, createApprovedPartAlternativeId);
  const reverse = new Map([...sourceToTargetPort].map(([a, b]) => [b, a]));
  const targetKeys = new Set<string>();
  const links = project.links.map(link => {
    const ports = ownPorts(link, target.id);
    if (!ports.length) return link;
    if (ports.length !== 1) { errors.push(`${target.designator}: a self-link makes termination mapping ambiguous.`); return link; }
    const key = terminationKey(target, ports[0]);
    if (targetKeys.has(key)) errors.push(`${target.designator}: ${key} has multiple connections; termination mapping is ambiguous.`);
    targetKeys.add(key);
    if (link.termination && !isPhysicalTerminationLink(project, link)) errors.push(`${target.designator}: unsupported termination ownership on connection ${link.id}.`);
    const sourceKey = reverse.get(key);
    const termination = sourceKey ? source.terminations[sourceKey] : undefined;
    if (termination && !isPhysicalTerminationLink(project, link)) errors.push(`${target.designator}: ${key} cannot safely store the copied termination. Connect it directly to a physical conductor/connector first.`);
    if (equal(link.termination, termination)) return link;
    const result = { ...link, ...(termination ? { termination: structuredClone(termination) } : {}) };
    if (!termination) delete result.termination;
    return result;
  });
  for (const [sourceKey, termination] of Object.entries(source.terminations)) {
    if (termination && Object.keys(termination).length && !targetKeys.has(sourceToTargetPort.get(sourceKey) ?? "")) errors.push(
      `${target.designator}: source ${sourceKey} has termination data but no corresponding destination endpoint exists. Connect that endpoint first; disconnected pin contacts cannot be stored in the current model.`);
  }
  return { next, links };
}

const FIELD_TITLES: Partial<Record<keyof HarnessComponent, string>> = {
  name: "Description", mpn: "MPN", pinCount: "Pin count", wireCount: "Conductor count", pinLabels: "Pin labels",
  wireLabels: "Conductor labels", additionalComponents: "Additional components / TPA", approvedAlternatives: "Approved alternatives",
  shieldTerminations: "Shield terminations", conductorLengthOverrides: "Conductor length overrides", insulationThicknessMm: "Insulation Thickness (mm)",
};
function semanticField(key: keyof HarnessComponent, component: HarnessComponent) {
  if (key === "additionalComponents" || key === "approvedAlternatives" || key === "shieldTerminations") return (component[key] ?? []).map(withoutId);
  if (key === "conductorLengthOverrides") return component.conductorIds.map(id => component.conductorLengthOverrides?.[id] ?? null);
  if (key === "conductorIds") return component.wireCount;
  return component[key];
}

export function previewPartIdentity(project: HarnessProject, source: PartIdentitySnapshot, targetIds: readonly string[]): PartIdentityPreview {
  // Stable processing order must not depend on table sorting, virtualization or selection order.
  const preview: PartIdentityPreview = { projectId: project.projectId, source: structuredClone(source), targetIds: [...new Set(targetIds)].sort(),
    fingerprint: fingerprint(project), changes: [], errors: [...source.issues], warnings: [], globalErrors: [], targets: [], components: [], links: [], addedPairs: [], updatedPairs: [] };
  const error = (message: string) => preview.errors.push(message);
  if (source.projectId !== project.projectId) error("The identity belongs to another project. Copy a part in this project first.");
  if (!supportsPartIdentity(source.componentType)) error("Unsupported identity type.");
  if (!preview.targetIds.length) error("Choose a destination component.");
  const sourceComponent = { ...source.identity, id: source.sourceId, designator: source.sourceDesignator, kind: source.componentType, x: 0, y: 0 } as HarnessComponent;
  const sourceProject = { ...project, components: [sourceComponent], links: [], twistedPairs: source.localPairs };
  preview.errors.push(...componentIssues(sourceProject, sourceComponent).map(message => `Source ${source.sourceDesignator}: ${message}`));
  preview.errors.push(...validateTwistedPairs(sourceProject).errors);
  preview.globalErrors = [...preview.errors];
  let staged = project;
  for (const targetId of preview.targetIds) {
    const target = staged.components.find(node => node.id === targetId);
    const result: IdentityTargetResult = { targetId, designator: target?.designator ?? targetId, changeCount: 0, errors: [], warnings: [] };
    preview.targets.push(result);
    const errorsBefore = preview.errors.length;
    // Keep diagnostics associated with their actual destination, including early failures.
    const targetError = (message: string) => { error(message); result.errors.push(message); };
    if (!target) { targetError(`Destination ${targetId} no longer exists.`); continue; }
    if (target.id === source.sourceId) { targetError("A part cannot apply its identity to itself."); continue; }
    if (target.kind !== source.componentType) { targetError(`${target.designator}: identity types must match exactly (${source.componentType} → ${target.kind}).`); continue; }
    const { next, links } = proposeTarget(staged, source, target, preview.errors);
    staged = { ...staged, components: staged.components.map(node => node.id === targetId ? next : node), links };
    preview.errors.push(...componentIssues(staged, next).map(message => `${target.designator}: ${message}`));
    if (target.kind === "bundle") for (const pair of source.localPairs) {
      const members = pair.members.map(member => {
        if (member.kind !== "bundle-conductor") return member;
        const ordinal = source.identity.conductorIds.indexOf(member.conductorId);
        return { kind: "bundle-conductor" as const, bundleId: targetId, conductorId: next.conductorIds[ordinal] };
      });
      const keys = members.map(twistedPairMemberKey).sort();
      const touches = staged.twistedPairs.filter(old => old.members.some(member => keys.includes(twistedPairMemberKey(member))));
      const identical = touches.length === 1 && equal(touches[0].members.map(twistedPairMemberKey).sort(), keys);
      if (touches.length && !identical) { error(`${target.designator}: copied twisted-pair members conflict with an existing destination pair. Existing pairs cannot be removed or reassigned.`); continue; }
      if (identical) {
        // Keep the destination pair's identity and membership, copy intrinsic pair configuration.
        const previous = touches[0];
        const updated = { ...structuredClone(pair), id: previous.id, designator: previous.designator, members: previous.members };
        if (!equal(previous, updated)) {
          staged = { ...staged, twistedPairs: staged.twistedPairs.map(old => old.id === updated.id ? updated : old) };
          preview.updatedPairs.push(updated);
          preview.changes.push({ targetId, designator: target.designator, property: `Twisted pair ${previous.designator}`, before: previous, after: updated });
        }
        continue;
      }
      const added: TwistedPair = { ...structuredClone(pair), id: createTwistedPairId(), designator: allocateTwistedPairDesignator(staged.twistedPairs), members };
      staged = { ...staged, twistedPairs: [...staged.twistedPairs, added] };
      preview.addedPairs.push(added);
      preview.changes.push({ targetId, designator: target.designator, property: "Twisted pairs", before: [], after: [added] });
    }
    for (const key of Object.keys(PART_IDENTITY_FIELDS) as Array<keyof HarnessComponent>) {
      if (PART_IDENTITY_FIELDS[key] === "instance" || key === "conductorIds") continue;
      const before = semanticField(key, target), after = semanticField(key, next);
      if (!equal(before, after)) preview.changes.push({ targetId, designator: target.designator,
        property: FIELD_TITLES[key] ?? key.replace(/([A-Z])/g, " $1").replace(/^./, s => s.toUpperCase()), before, after });
    }
    if (target.purchasedAssembly?.comments !== next.purchasedAssembly?.comments) {
      preview.changes.push({ targetId, designator: target.designator, property: "Assembly comments",
        before: target.purchasedAssembly?.comments, after: next.purchasedAssembly?.comments });
    }
    for (const link of links) {
      if (!ownPorts(link, targetId).length) continue;
      const previous = project.links.find(old => old.id === link.id)!;
      if (!equal(previous.termination, link.termination)) preview.changes.push({ targetId, designator: target.designator,
        property: `Termination ${ownPorts(link, targetId)[0]?.portId} (${ownPorts(link, targetId)[0]?.side})`, before: previous.termination, after: link.termination });
    }
    if (preview.changes.some(change => change.targetId === targetId)) preview.components.push(next);
    result.errors.push(...preview.errors.slice(errorsBefore));
  }
  const uuidIssues = validateProjectConductorUuids(staged);
  const assemblyErrors = resolvePurchasedAssemblies(staged).errors;
  preview.globalErrors.push(...assemblyErrors); preview.errors.push(...assemblyErrors);
  for (const result of preview.targets) {
    const component = staged.components.find(node => node.id === result.targetId);
    if (!component || component.kind !== source.componentType || component.id === source.sourceId) continue;
    const relatedPairs = staged.twistedPairs.filter(pair => pair.members.some(member => result.targetId === (member.kind === "wire" ? member.wireId : member.bundleId)));
    const subset = { ...staged, components: [component] };
    result.errors.push(...validateTwistedPairs({ ...staged, twistedPairs: relatedPairs }).errors,
      ...uuidIssues.filter(issue => issue.componentId === result.targetId).map(issue => `${result.designator}: ${issue.code}.`),
      ...validateTerminationMetadata({ ...staged, links: staged.links.filter(link => link.from.nodeId === result.targetId || link.to.nodeId === result.targetId) }));
    result.warnings.push(...validateAdditionalComponents(subset).warnings, ...validateApprovedAlternatives(subset).warnings, ...validateWireColors(subset));
    result.changeCount = preview.changes.filter(change => change.targetId === result.targetId).length;
    result.errors = [...new Set(result.errors)];
    result.warnings = [...new Set(result.warnings)];
    preview.errors.push(...result.errors); preview.warnings.push(...result.warnings);
  }
  const priorPairErrors = new Set(validateTwistedPairs(project).errors);
  const combinedErrors = validateTwistedPairs(staged).errors.filter(message => !priorPairErrors.has(message) && !preview.errors.includes(message));
  preview.globalErrors.push(...combinedErrors); preview.errors.push(...combinedErrors);
  preview.links = staged.links.filter(link => !equal(link, project.links.find(old => old.id === link.id)));
  preview.errors = [...new Set(preview.errors)]; preview.warnings = [...new Set(preview.warnings)];
  return preview;
}

export function partIdentityPreviewIsStale(project: HarnessProject, preview: PartIdentityPreview) {
  return project.projectId !== preview.projectId || fingerprint(project) !== preview.fingerprint;
}

export function summarizePartIdentityPreview(preview: PartIdentityPreview) {
  const incompatible = preview.targets.filter(target => preview.globalErrors.length || target.errors.length).length;
  const changed = preview.targets.filter(target => !preview.globalErrors.length && !target.errors.length && target.changeCount > 0).length;
  return { destinations: preview.targets.length, changed, matching: preview.targets.length - incompatible - changed, incompatible };
}

export function validatePartIdentityPreview(project: HarnessProject, preview: PartIdentityPreview) {
  if (partIdentityPreviewIsStale(project, preview)) return ["The project changed since preview. Refresh and review the changes before applying."];
  return previewPartIdentity(project, preview.source, preview.targetIds).errors;
}

/** Publishes only after all targets and link metadata pass validation. One caller history commit. */
export function applyPartIdentity(draft: HarnessProject, preview: PartIdentityPreview) {
  const errors = [...preview.errors, ...validatePartIdentityPreview(draft, preview)];
  if (errors.length) throw new Error(`${[...new Set(errors)].join("\n")}\nNo changes were made.`);
  if (!preview.changes.length) return 0;
  const components = new Map(preview.components.map(node => [node.id, structuredClone(node)]));
  const links = new Map(preview.links.map(link => [link.id, structuredClone(link)]));
  draft.components = draft.components.map(node => components.get(node.id) ?? node);
  draft.links = draft.links.map(link => links.get(link.id) ?? link);
  const pairs = new Map(preview.updatedPairs.map(pair => [pair.id, structuredClone(pair)]));
  draft.twistedPairs = [...draft.twistedPairs.map(pair => pairs.get(pair.id) ?? pair), ...structuredClone(preview.addedPairs)];
  return preview.changes.length;
}
