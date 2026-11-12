import { additionalComponentQuantity } from "./additional-components.ts";
import { centerPlacementText, resolveCenterPlacement, selectedPlacementConductors } from "./additional-component-placement.ts";
import { resolveConnectorEndpoint } from "./connection-topology.ts";
import { CONNECTOR_KINDS, type HarnessProject, type AdditionalComponent } from "./model.ts";
import type { HarnessSchematicGraph } from "./harness-schematic.ts";

export type SchematicSymbol = "ferrite" | "label" | "heat-shrink" | "sleeve" | "band" | "generic";
export interface SchematicPathRef { id: string; groupId: string; connectorIds: string[] }
export interface SchematicAnnotation {
  id: string;
  sourceComponentId: string;
  ownerId: string;
  type: string;
  label: string;
  partNumber: string;
  notes: string;
  quantity: number | string;
  quantityDisplay: string;
  symbol: SchematicSymbol;
  scope: "whole-group" | "subset" | "wire" | "connector" | "unplaced";
  target: string;
  memberIds: string[];
  groupId?: string;
  pathId?: string;
  connectorId?: string;
  connectorIds?: string[];
  nearConnectorId?: string;
  centered?: boolean;
  anchorId: string;
  placementConfidence: "explicit" | "schematic-default" | "unresolved";
  status: string;
  warnings: string[];
  order: number;
  presentationStable: boolean;
}

export function schematicSymbol(type: string): SchematicSymbol {
  const value = type.toLowerCase();
  if (/ferrite|clamp/.test(value)) return "ferrite";
  if (/label|tag/.test(value)) return "label";
  if (/heat[ -]?shrink/.test(value)) return "heat-shrink";
  if (/sleev|braid|tube|tubing/.test(value)) return "sleeve";
  if (/tie|clip|tape|band/.test(value)) return "band";
  return "generic";
}

/** Resolve canonical ownership/placement once, never by looking at SVG proximity. */
export function resolveSchematicComponents(project: Pick<HarnessProject, "components" | "links">, graph: HarnessSchematicGraph, paths: SchematicPathRef[]): SchematicAnnotation[] {
  const components = new Map(project.components.map(component => [component.id, component]));
  return [...project.components].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).flatMap(owner => {
    const counts = new Map<string, number>();
    for (const component of owner.additionalComponents ?? []) counts.set(component.id, (counts.get(component.id) ?? 0) + 1);
    return (owner.additionalComponents ?? []).map((source: AdditionalComponent, sourceIndex) => {
      const isDuplicate = (counts.get(source.id) ?? 0) > 1;
      const id = JSON.stringify([owner.id, source.id || "missing-id", ...(isDuplicate || !source.id ? [sourceIndex] : [])]);
      const placement = source.placement;
      const warnings: string[] = [];
      if (isDuplicate || !source.id) warnings.push(`${owner.designator}: additional component has a ${isDuplicate ? "duplicate" : "missing"} ID; drawing identity is disambiguated and saved positions are not reused.`);
      const quantity = additionalComponentQuantity(project as HarnessProject, owner, source) ?? "Unresolved";
      const annotation: SchematicAnnotation = {
        id, sourceComponentId: source.id, ownerId: owner.id, type: source.type?.trim() || "Additional component",
        label: source.pn?.trim() || source.subtype?.trim() || source.type?.trim() || source.mpn?.trim() || "Additional component",
        partNumber: source.mpn?.trim() || source.pn?.trim() || "", notes: [source.notes, placement?.note].filter(Boolean).join("\n"),
        quantity, quantityDisplay: `${quantity}${source.unit?.trim() ? ` ${source.unit.trim()}` : ""}`, symbol: schematicSymbol(source.type ?? ""),
        scope: "unplaced", target: owner.designator, memberIds: [], anchorId: "", placementConfidence: "unresolved", status: "", warnings,
        // Physical offsets establish ordering only; they never turn into pixels.
        order: placement?.end !== "center" && Number.isFinite(placement?.offsetMm) ? placement!.offsetMm! : sourceIndex,
        presentationStable: Boolean(source.id) && !isDuplicate,
      };
      const fail = (message: string) => { warnings.push(`${owner.designator} / ${annotation.label}: ${message}`); annotation.status = message; };
      if (placement?.scope && !["cable", "wire", "termination"].includes(placement.scope)) fail("Unsupported attachment scope.");
      else if (placement?.end && !["from", "to", "both", "center"].includes(placement.end)) fail("Unsupported attachment end.");
      else if (placement?.end === "center" && CONNECTOR_KINDS.includes(owner.kind)) fail("Center placement requires a wire, cable or bundle.");
      else if (CONNECTOR_KINDS.includes(owner.kind)) {
        if (placement?.wireIds?.length) fail("Conductor selection cannot be resolved on a connector-owned component.");
        else { annotation.scope = "connector"; annotation.connectorId = owner.id; annotation.target = `Connector ${owner.designator}`; annotation.placementConfidence = "explicit"; }
      } else {
        const group = graph.groups.find(group => group.sourceElementIds.includes(owner.id));
        if (!group) fail("No schematic group exists for this owner.");
        else {
          annotation.groupId = group.id;
          const selected = selectedPlacementConductors(owner, placement?.wireIds ?? []);
          warnings.push(...selected.warnings);
          const subset = Boolean(placement?.wireIds?.length || placement?.scope === "wire");
          const standalone = owner.kind === "wire" && owner.wireCount === 1;
          if (selected.warnings.length || (subset && !selected.indexes.length && !standalone)) fail("Selected conductors could not be resolved uniquely.");
          else {
            const indexes = subset && selected.indexes.length ? selected.indexes : Array.from({ length: owner.wireCount }, (_, index) => index);
            annotation.memberIds = subset ? indexes.map(index => owner.conductorIds[index]).filter(Boolean) : [];
            annotation.scope = standalone ? "wire" : subset ? "subset" : "whole-group";
            annotation.target = standalone ? `Wire ${owner.designator}` : subset
              ? `${owner.kind} ${owner.designator} / ${indexes.map(index => `cond. ${index + 1}${owner.wireLabels[index] ? ` (${owner.wireLabels[index]})` : ""}`).join(", ")}`
              : `Whole ${owner.kind} ${owner.designator}`;
            const end = placement?.end;
            if (end) annotation.target += ` / ${end === "center" ? centerPlacementText(owner, placement!) : end === "both" ? "both ends" : `${end} end`}`;
            const side = end === "from" ? "left" : end === "to" ? "right" : undefined;
            const endpoints = project.links.flatMap(link => {
              const own = [link.from, link.to].find(port => port.nodeId === owner.id && /^wire:\d+$/.test(port.portId)
                && indexes.includes(Number(port.portId.slice(5)) - 1) && (!side || port.side === side));
              if (!own) return [];
              const resolved = resolveConnectorEndpoint(components, own === link.from ? link.to : link.from);
              return resolved.connectorId ? [resolved.connectorId] : [];
            });
            const connectorIds = [...new Set(endpoints)];
            const groupPaths = paths.filter(path => path.groupId === group.id);
            if (end === "center") {
              const center = resolveCenterPlacement(owner, placement!);
              warnings.push(...center.warnings);
              annotation.centered = true;
              if (!center.resolved) fail("Center placement is unresolved; specify a valid parent length and conductor selection.");
              else if (groupPaths.length === 1) {
                annotation.pathId = groupPaths[0].id;
                annotation.placementConfidence = "explicit";
                annotation.status = "Centered on the parent; schematic symbol size is not a manufacturing dimension.";
              } else if (!groupPaths.length) fail("The owning group has no connected schematic path.");
              else {
                annotation.placementConfidence = "explicit";
                annotation.status = "Center distance resolved; group callout retained because a branched schematic has no unique physical center path.";
              }
            }
            else if (side && connectorIds.length !== 1) fail(`The ${end} end is ${connectorIds.length ? "ambiguous across connectors" : "unconnected"}; no branch was guessed.`);
            else if (placement?.scope === "termination") {
              if (!connectorIds.length) fail("No connected termination was resolved.");
              else {
                annotation.scope = "connector";
                if (connectorIds.length === 1) annotation.connectorId = connectorIds[0];
                else annotation.connectorIds = [...connectorIds].sort();
                annotation.target += ` / Terminations: ${connectorIds.map(id => components.get(id)!.designator).sort().join(", ")}`;
                annotation.placementConfidence = end ? "explicit" : "schematic-default";
                if (connectorIds.length > 1) annotation.status = end === "both" ? "Both-end termination callout; source quantity retained."
                  : "Termination-scope callout; end unspecified. Leaders identify all resolved terminations, not a chosen branch.";
              }
            } else if (!groupPaths.length) fail("The owning group has no connected schematic path.");
            else if (group.kind === "logical" && side) {
              annotation.connectorId = connectorIds[0]; annotation.placementConfidence = "explicit";
              annotation.target += ` / ${components.get(connectorIds[0])!.designator}`;
              annotation.status = "Known connector end; physical group containment remains unspecified.";
            }
            else if (group.kind !== "logical" && end !== "both" && (side || groupPaths.length === 1)) {
              const candidates = side ? groupPaths.filter(path => path.connectorIds.includes(connectorIds[0])) : groupPaths;
              const path = candidates.length === 1 ? candidates[0] : undefined;
              if (!path) fail("The specified branch is unavailable.");
              else { annotation.pathId = path.id; annotation.nearConnectorId = side ? connectorIds[0] : undefined; annotation.placementConfidence = side ? "explicit" : "schematic-default"; }
            } else {
              annotation.placementConfidence = "schematic-default";
              annotation.status = end === "both" ? "Both-end instance; one schematic callout represents the source quantity."
                : "Group callout; branch/physical containment unspecified.";
            }
            if (warnings.length && annotation.placementConfidence === "unresolved") annotation.scope = "unplaced";
          }
        }
      }
      annotation.anchorId = JSON.stringify(["component-anchor", owner.id, annotation.scope, annotation.memberIds,
        annotation.connectorIds ?? annotation.connectorId ?? annotation.pathId ?? annotation.groupId ?? "unplaced", placement?.end ?? "", annotation.nearConnectorId ?? "", isDuplicate || !source.id ? "unstable-id" : ""]);
      if (!annotation.status) annotation.status = annotation.placementConfidence === "unresolved" ? "Unplaced" : "Schematic position; not a manufacturing dimension.";
      return annotation;
    });
  });
}
