import { CABLE_KINDS, type AdditionalComponentPlacement, type HarnessComponent } from "./model.ts";
import { getEffectiveBundleConductorLength } from "./bundle-conductors.ts";
import { parseLengthMillimeters } from "./length.ts";

export const CENTER_PLACEMENT_LABEL = "Centred";

/** Placement selections use physical ordinals or exact display labels, as before. */
export function selectedPlacementConductors(owner: HarnessComponent, selections: Array<string | number>) {
  const indexes = new Set<number>(), warnings: string[] = [];
  for (const selection of selections) {
    const number = Number(selection);
    const matches = Number.isInteger(number) && number >= 1 && number <= owner.wireCount ? [number - 1]
      : owner.wireLabels.flatMap((label, index) => label === String(selection) && index < owner.wireCount ? [index] : []);
    if (matches.length !== 1) warnings.push(`${owner.designator}: conductor "${selection}" is ${matches.length ? "ambiguous" : "missing"}.`);
    else indexes.add(matches[0]);
  }
  return { indexes: [...indexes].sort((a, b) => a - b), warnings };
}

export interface CenterPlacementTarget {
  conductorIndex?: number;
  conductorId?: string;
  parentLengthMm?: number;
  centerMm?: number;
  startMm?: number;
  endMm?: number;
}

/** Derived manufacturing distances only. Nothing here writes to project/layout state. */
export function resolveCenterPlacement(owner: HarnessComponent, placement: AdditionalComponentPlacement) {
  const targets: CenterPlacementTarget[] = [], warnings: string[] = [];
  if (placement.end !== "center") return { targets, warnings, resolved: false };
  if (!CABLE_KINDS.includes(owner.kind) || placement.scope === "termination") {
    warnings.push("Centred placement requires a wire, cable or bundle, outside termination scope.");
    return { targets, warnings, resolved: false };
  }
  const selected = selectedPlacementConductors(owner, placement.wireIds ?? []);
  warnings.push(...selected.warnings);
  const subset = Boolean(placement.wireIds?.length || placement.scope === "wire");
  if (selected.warnings.length || (subset && !selected.indexes.length && owner.wireCount !== 1)) {
    if (!selected.warnings.length) warnings.push("Centred placement requires a conductor selection.");
    return { targets, warnings, resolved: false };
  }
  const pieceLength = placement.pieceLengthMm ?? 0;
  if (!Number.isFinite(pieceLength) || pieceLength < 0) {
    warnings.push("Centred placement has an invalid piece length.");
    return { targets, warnings, resolved: false };
  }
  const indexes: Array<number | undefined> = subset ? selected.indexes.length ? selected.indexes : [0] : [undefined];
  for (const index of indexes) {
    const conductorId = index === undefined ? undefined : owner.conductorIds[index];
    const length = owner.kind === "bundle" && index !== undefined
      ? conductorId ? getEffectiveBundleConductorLength(owner, conductorId) : "" : owner.length;
    const parsed = parseLengthMillimeters(length);
    const parentLengthMm = parsed === undefined ? undefined : Number(parsed);
    const target: CenterPlacementTarget = { ...(index === undefined ? {} : { conductorIndex: index, conductorId }) };
    const label = index === undefined ? owner.designator : `${owner.designator} conductor ${index + 1}`;
    if (parentLengthMm === undefined || !Number.isFinite(parentLengthMm) || parentLengthMm <= 0) {
      warnings.push(`${label}: Centred placement is unresolved. Specify a valid parent length.`);
    } else {
      const centerMm = parentLengthMm / 2;
      Object.assign(target, { parentLengthMm, centerMm, startMm: centerMm - pieceLength / 2, endMm: centerMm + pieceLength / 2 });
      if (pieceLength > parentLengthMm) warnings.push(`${label}: centred piece length exceeds the parent length.`);
    }
    targets.push(target);
  }
  return { targets, warnings, resolved: targets.length > 0 && targets.every(target => target.centerMm !== undefined) };
}

/** One description shared by the inspector, reports and schematic legend. */
export function centerPlacementText(owner: HarnessComponent, placement: AdditionalComponentPlacement) {
  const result = resolveCenterPlacement(owner, placement);
  if (!result.resolved) return `${CENTER_PLACEMENT_LABEL} (unresolved: specify a valid parent length and conductor selection)`;
  const centers = [...new Set(result.targets.map(target => target.centerMm!))];
  return centers.length === 1 ? `${CENTER_PLACEMENT_LABEL} (${centers[0]} mm)`
    : `${CENTER_PLACEMENT_LABEL} (${result.targets.map(target => `conductor ${target.conductorIndex! + 1}: ${target.centerMm} mm`).join("; ")})`;
}
