import type { HarnessComponent, HarnessProject } from "./model.ts";
import { supportsPartIdentity, type IdentityComponentType, type PartIdentitySnapshot } from "./part-identity.ts";
import { propertyRowKey, resolvePropertyRow, type PropertyCategory, type PropertyRow, type PropertyRowRef } from "./property-editor.ts";

/** Conductors represent whole parts only for a single-conductor standalone wire. */
export function propertyIdentityComponent(row: PropertyRow): HarnessComponent | undefined {
  const component = row.component;
  if (row.ref.category === "bom-parts") return undefined;
  if (!supportsPartIdentity(component.kind)) return undefined;
  if (row.ref.category === "conductors") return component.kind === "wire" && component.wireCount === 1 && row.conductorIndex === 0 ? component : undefined;
  return component;
}
export interface PropertyIdentityScope {
  category: PropertyCategory;
  selected: PropertyRowRef[];
  selectedCount: number; visibleCount: number; hiddenCount: number;
  targetIds: string[]; sourceExcluded: boolean;
  canApply: boolean; reason: string;
}
export const identityTypeForCategory = (category: PropertyCategory): IdentityComponentType =>
  category === "connectors" ? "connector" : category === "cables" ? "cable" : category === "bundles" ? "bundle" : "wire";

/** Freezes explicitly selected stable references; never widens the scope to filtered matches. */
export function propertyIdentityScope(project: HarnessProject, category: PropertyCategory, selected: readonly PropertyRowRef[],
  visible: readonly PropertyRowRef[], source: PartIdentitySnapshot | null): PropertyIdentityScope {
  const refs = [...new Map(selected.map(ref => [propertyRowKey(ref), { ...ref }])).values()];
  const visibleKeys = new Set(visible.map(propertyRowKey));
  const visibleCount = refs.filter(ref => visibleKeys.has(propertyRowKey(ref))).length;
  const result: PropertyIdentityScope = { category, selected: refs, selectedCount: refs.length, visibleCount,
    hiddenCount: refs.length - visibleCount, sourceExcluded: false, targetIds: [], canApply: false, reason: "" };
  if (category === "bom-parts") { result.reason = "Select whole components to apply their part identities."; return result; }
  const type = identityTypeForCategory(category);
  if (!source) { result.reason = `Copy a ${type === "wire" ? "standalone wire" : type} identity first.`; return result; }
  if (source.projectId !== project.projectId) { result.reason = "Copy an identity in the current project first."; return result; }
  if (source.componentType !== type) { result.reason = `This table requires a ${type === "wire" ? "standalone wire" : type} identity; copied ${source.componentType} identity is retained.`; return result; }
  for (const ref of refs) {
    const row = resolvePropertyRow(project, ref);
    const component = row && propertyIdentityComponent(row);
    if (ref.category !== category || !component || component.kind !== type) {
      result.reason = "Select only whole components of the copied type. Cable/bundle conductor rows and splices/junctions cannot receive part identities.";
      return result;
    }
    if (component.id === source.sourceId) result.sourceExcluded = true;
    else result.targetIds.push(component.id);
  }
  result.targetIds = [...new Set(result.targetIds)].sort();
  if (!result.targetIds.length) { result.reason = result.sourceExcluded ? "The source is excluded. Select at least one other destination." : "Select at least one destination."; return result; }
  result.canApply = true;
  result.reason = `Apply ${source.sourceDesignator} identity to ${result.targetIds.length} selected ${type}${result.targetIds.length === 1 ? "" : "s"}.`;
  return result;
}
