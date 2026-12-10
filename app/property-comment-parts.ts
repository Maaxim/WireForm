import { connectorShieldLabel, findConnectorShieldTermination } from "./connector-shields.ts";
import { CONNECTOR_KINDS, type HarnessComponent, type HarnessProject, type TopologyLink } from "./model.ts";
import { isPhysicalTerminationLink } from "./termination.ts";

export interface CommentPartRef {
  kind: "assembly" | "accessory" | "shield" | "termination" | "contact" | "seal";
  id: string;
}

export interface CommentPart {
  ref: CommentPartRef;
  component: HarnessComponent;
  reference: string;
  label: string;
  mpn: string;
  record: { comments?: string };
  link?: TopologyLink;
}

function componentCommentParts(component: HarnessComponent): CommentPart[] {
  const parts: CommentPart[] = [];
  if (component.procurementType === "purchasedAssembly" && component.purchasedAssembly) {
    parts.push({ ref: { kind: "assembly", id: component.id }, component, reference: component.designator,
      label: "Purchased Cable Assembly", mpn: component.purchasedAssembly.mpn, record: component.purchasedAssembly });
  }
  for (const [index, accessory] of (component.additionalComponents ?? []).entries()) {
    parts.push({ ref: { kind: "accessory", id: accessory.id }, component, reference: component.designator,
      label: `${accessory.type || "Additional component"} (${index + 1})`, mpn: accessory.mpn || accessory.pn || "", record: accessory });
  }
  for (const shield of component.shieldTerminations ?? []) {
    parts.push({ ref: { kind: "shield", id: shield.id }, component, reference: component.designator,
      label: `Shield termination · ${connectorShieldLabel(shield)}`, mpn: shield.mpn ?? "", record: shield });
  }
  return parts;
}

function linkCommentParts(component: HarnessComponent, link: TopologyLink): CommentPart[] {
  const port = [link.from, link.to].find(port => port.nodeId === component.id);
  if (!port) return [];
  const shield = findConnectorShieldTermination(component, port.portId);
  const reference = `${component.designator}:${shield ? connectorShieldLabel(shield) : port.portId.slice("pin:".length)}`;
  const base = { component, reference, link };
  const parts: CommentPart[] = [{ ...base, ref: { kind: "termination", id: link.id },
    label: "Termination", mpn: "", record: link.termination ?? {} }];
  for (const [kind, label] of [["contact", "Crimp contact"], ["seal", "Wire seal"]] as const) {
    const part = link.termination?.[kind];
    if (part) parts.push({ ...base, ref: { kind, id: link.id }, label: part.type || label,
      mpn: part.mpn || part.pn || "", record: part });
  }
  return parts;
}

export function buildCommentParts(project: HarnessProject): CommentPart[] {
  const components = new Map(project.components.filter(node => CONNECTOR_KINDS.includes(node.kind)).map(node => [node.id, node]));
  return [...project.components.flatMap(componentCommentParts), ...project.links.flatMap(link => {
    if (!isPhysicalTerminationLink(project, link)) return [];
    const connector = components.get(link.from.nodeId) ?? components.get(link.to.nodeId);
    return connector ? linkCommentParts(connector, link) : [];
  })];
}

export function commentPartFor(component: HarnessComponent, ref: CommentPartRef, link?: TopologyLink) {
  return (link ? linkCommentParts(component, link) : componentCommentParts(component))
    .find(part => part.ref.kind === ref.kind && part.ref.id === ref.id);
}

export function resolveCommentPart(project: HarnessProject, component: HarnessComponent, ref: CommentPartRef) {
  if (ref.kind === "contact" || ref.kind === "seal" || ref.kind === "termination") {
    if (!CONNECTOR_KINDS.includes(component.kind)) return undefined;
    const link = project.links.find(candidate => candidate.id === ref.id);
    return link && isPhysicalTerminationLink(project, link) ? commentPartFor(component, ref, link) : undefined;
  }
  return commentPartFor(component, ref);
}

export function setPartComments(part: CommentPart, value: string) {
  if (value) {
    part.record.comments = value;
    if (part.link && part.ref.kind === "termination" && !part.link.termination) part.link.termination = part.record;
  } else {
    delete part.record.comments;
    const termination = part.link?.termination;
    if (termination && (part.ref.kind === "contact" || part.ref.kind === "seal") &&
      !Object.keys(part.record).length) delete termination[part.ref.kind];
    if (part.link && termination && !Object.keys(termination).length) delete part.link.termination;
  }
}
