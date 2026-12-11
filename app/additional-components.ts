import {
  CABLE_KINDS,
  CONNECTOR_KINDS,
  createAdditionalComponentId,
  type AdditionalComponent,
  type AdditionalComponentPlacement,
  type HarnessComponent,
  type HarnessProject,
  type TerminationPart,
} from "./model.ts";
import { getEffectiveBundleConductorLength } from "./bundle-conductors.ts";
import { parseLengthMeters } from "./length.ts";
import { centerPlacementText, resolveCenterPlacement } from "./additional-component-placement.ts";

export { parseLengthMeters } from "./length.ts";

export type AdditionalComponentPreset =
  | "heat-shrink"
  | "wire-label"
  | "ferrite"
  | "secondary-lock-tpa"
  | "connector-generic"
  | "generic";

export const CABLE_QUANTITY_MODES = [
  { value: "", label: "Fixed quantity" },
  { value: "wirecount", label: "Per conductor" },
  { value: "terminations", label: "Per termination" },
  { value: "connectors", label: "Per connector" },
  { value: "length", label: "Per cable length" },
  { value: "total_length", label: "Per total conductor length" },
] as const;

export const CABLE_QTY_MULTIPLIERS = new Set(
  // WireViz 0.4.1 receives the resolved quantity for WireForm-only modes.
  CABLE_QUANTITY_MODES.map((mode) => mode.value).filter(value => value && value !== "connectors"),
);
export const CONNECTOR_QTY_MULTIPLIERS = new Set([
  "pincount",
  "populated",
  "unpopulated",
]);

export const CONNECTOR_QUANTITY_MODES = [
  { value: "", label: "Fixed quantity" },
  { value: "populated", label: "Per populated position" },
  { value: "pincount", label: "Per connector position" },
  { value: "unpopulated", label: "Per unpopulated position" },
] as const;

const STANDARD_PART_FIELDS = [
  "type",
  "subtype",
  "pn",
  "manufacturer",
  "mpn",
  "supplier",
  "spn",
] as const satisfies ReadonlyArray<keyof TerminationPart>;
const QUANTITY_PRECISION = 9;

function clean(value: string | undefined) {
  return value?.trim() ?? "";
}

export function roundedAdditionalQuantity(value: number) {
  return Number(value.toFixed(QUANTITY_PRECISION));
}

export function createAdditionalComponentPreset(
  preset: AdditionalComponentPreset,
): AdditionalComponent {
  const base: AdditionalComponent = {
    id: createAdditionalComponentId(),
    qty: 1,
  };
  if (preset === "heat-shrink") {
    return { ...base, type: "Heat shrink", unit: "pcs" };
  }
  if (preset === "wire-label") {
    return {
      ...base,
      type: "Wire label",
      unit: "pcs",
      qtyMultiplier: "terminations",
      placement: { scope: "termination" },
    };
  }
  if (preset === "ferrite") {
    return {
      ...base,
      type: "Ferrite",
      unit: "pcs",
      placement: { scope: "cable" },
    };
  }
  if (preset === "secondary-lock-tpa") {
    return {
      ...base,
      type: "Secondary Lock / TPA",
      unit: "pcs",
    };
  }
  if (preset === "connector-generic") {
    return { ...base, unit: "pcs" };
  }
  return base;
}

export function cloneAdditionalComponentsWithNewIds(
  components: readonly AdditionalComponent[] | undefined,
) {
  return components?.map((component) => ({
    ...structuredClone(component),
    id: createAdditionalComponentId(),
  }));
}

function populatedPinCount(project: HarnessProject, componentId: string) {
  return new Set(
    project.links.flatMap((link) =>
      [link.from, link.to].flatMap((port) =>
        port.nodeId === componentId && port.portId.startsWith("pin:")
          ? [port.portId]
          : [],
      ),
    ),
  ).size;
}

// WireViz 0.4.1 multiplies `terminations` by Cable.connections. WireForm emits
// one such connection per conductor that has at least one modeled end, plus
// one for every modeled shield connection.
export function wireVizCableConnectionCount(
  project: HarnessProject,
  component: HarnessComponent,
) {
  const conductors = new Set<string>();
  let shieldConnections = 0;
  for (const link of project.links) {
    for (const port of [link.from, link.to]) {
      if (port.nodeId !== component.id) continue;
      if (port.portId.startsWith("wire:")) conductors.add(port.portId);
      else if (port.portId === "shield") shieldConnections += 1;
    }
  }
  return conductors.size + shieldConnections;
}

function directlyConnectedConnectorCount(project: HarnessProject, componentId: string) {
  const connectors = new Set(project.components.filter(node => node.kind === "connector").map(node => node.id));
  const connected = new Set<string>();
  for (const { from, to } of project.links) {
    const other = from.nodeId === componentId ? to : to.nodeId === componentId ? from : undefined;
    if (other && connectors.has(other.nodeId)) connected.add(other.nodeId);
  }
  return connected.size;
}

export function additionalComponentQuantity(
  project: HarnessProject,
  owner: HarnessComponent,
  component: AdditionalComponent,
) {
  const baseQuantity = component.qty ?? 1;
  if (!Number.isFinite(baseQuantity)) return undefined;
  const multiplier = component.qtyMultiplier;
  if (!multiplier) return roundedAdditionalQuantity(baseQuantity);

  let factor: number | undefined;
  if (CONNECTOR_KINDS.includes(owner.kind)) {
    const populated = populatedPinCount(project, owner.id);
    if (multiplier === "pincount") factor = owner.pinCount;
    else if (multiplier === "populated") factor = populated;
    else if (multiplier === "unpopulated") {
      factor = Math.max(owner.pinCount - populated, 0);
    }
  } else if (CABLE_KINDS.includes(owner.kind)) {
    if (multiplier === "wirecount") factor = owner.wireCount;
    else if (multiplier === "terminations") {
      factor = wireVizCableConnectionCount(project, owner);
    } else if (multiplier === "connectors") {
      factor = directlyConnectedConnectorCount(project, owner.id);
    } else if (multiplier === "length") {
      factor = parseLengthMeters(owner.length);
    } else if (multiplier === "total_length") {
      if (owner.kind === "bundle") {
        const lengths = owner.conductorIds
          .slice(0, owner.wireCount)
          .map((conductorId) =>
            parseLengthMeters(
              getEffectiveBundleConductorLength(owner, conductorId),
            ),
          );
        if (lengths.every((length) => length !== undefined)) {
          factor = lengths.reduce((sum, length) => sum + (length ?? 0), 0);
        }
      } else {
        const length = parseLengthMeters(owner.length);
        if (length !== undefined) factor = length * owner.wireCount;
      }
    }
  }
  return factor === undefined
    ? undefined
    : roundedAdditionalQuantity(baseQuantity * factor);
}

export function additionalComponentModeLabel(multiplier: string | undefined) {
  return (
    [...CABLE_QUANTITY_MODES, ...CONNECTOR_QUANTITY_MODES].find(
      (mode) => mode.value === (multiplier ?? ""),
    )?.label ?? `Unknown (${multiplier})`
  );
}

export function additionalComponentToWireViz(
  project: HarnessProject,
  owner: HarnessComponent,
  component: AdditionalComponent,
): Record<string, string | number> | undefined {
  const type = clean(component.type);
  if (!type) return undefined;
  const output: Record<string, string | number> = { type };
  for (const field of STANDARD_PART_FIELDS) {
    if (field === "type") continue;
    const value = clean(component[field]);
    if (value) output[field] = value;
  }
  const quantity = CABLE_KINDS.includes(owner.kind) && component.qtyMultiplier === "connectors"
    ? additionalComponentQuantity(project, owner, component)
    : component.qty;
  if (quantity !== undefined && Number.isFinite(quantity)) {
    output.qty = quantity;
  }
  if (clean(component.unit)) output.unit = clean(component.unit);
  if (clean(component.bgcolor)) output.bgcolor = clean(component.bgcolor);
  const validMultipliers = CABLE_KINDS.includes(owner.kind)
    ? CABLE_QTY_MULTIPLIERS
    : CONNECTOR_QTY_MULTIPLIERS;
  if (
    component.qtyMultiplier &&
    validMultipliers.has(component.qtyMultiplier as never)
  ) {
    output.qty_multiplier = component.qtyMultiplier;
  }
  return output;
}

export function placementConductorText(
  placement: AdditionalComponentPlacement | undefined,
) {
  return placement?.wireIds?.length
    ? `Conductors ${placement.wireIds.join(", ")}`
    : "";
}

export function formatAdditionalComponentPlacement(
  owner: HarnessComponent,
  placement: AdditionalComponentPlacement | undefined,
  fromEnd = "",
  toEnd = "",
) {
  if (!placement) return "";
  const parts: string[] = [];
  if (placement.end === "center") parts.push(centerPlacementText(owner, placement));
  else if (placement.end === "both") parts.push("Both ends");
  else if (placement.end === "from" || placement.end === "to") {
    const end = placement.end === "from" ? fromEnd || "from" : toEnd || "to";
    parts.push(placement.offsetMm !== undefined ? `${placement.offsetMm} mm from ${end} end` : `At ${end} end`);
  } else if (placement.scope) {
    parts.push({ termination: "At terminations", wire: "On conductors", cable: "On cable" }[placement.scope]);
  }
  if (placement.offsetMm !== undefined && placement.end !== "from" && placement.end !== "to" && placement.end !== "center") {
    parts.push(`${placement.offsetMm} mm offset`);
  }
  if (placement.pieceLengthMm !== undefined) parts.push(`${placement.pieceLengthMm} mm piece(s)`);
  return [...parts, placementConductorText(placement), placement.note].filter(Boolean).join("; ");
}

export function validateAdditionalComponents(project: HarnessProject) {
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const owner of project.components) {
    for (const [index, component] of (
      owner.additionalComponents ?? []
    ).entries()) {
      const type = clean(component.type);
      const label = `${owner.designator || owner.kind} additional component ${
        index + 1
      }${type ? ` (${type})` : ""}`;
      if (!clean(component.type)) warnings.push(`${label} is missing its type.`);
      if (
        component.qty !== undefined &&
        (!Number.isFinite(component.qty) || component.qty < 0)
      ) {
        errors.push(`${label} has an invalid quantity; use zero or a positive number.`);
      }
      const quantityModes = CABLE_KINDS.includes(owner.kind)
        ? CABLE_QUANTITY_MODES
        : CONNECTOR_QUANTITY_MODES;
      if (
        component.qtyMultiplier &&
        !quantityModes.some(mode => mode.value === component.qtyMultiplier)
      ) {
        warnings.push(
          `${label} has unknown quantity multiplier "${component.qtyMultiplier}" and will be exported without it.`,
        );
      }
      const placement = component.placement;
      if (!placement) continue;
      if (placement.end === "center") {
        warnings.push(...resolveCenterPlacement(owner, placement).warnings.map(message => `${label}: ${message}`));
      }
      if (
        placement.offsetMm !== undefined &&
        (!Number.isFinite(placement.offsetMm) || placement.offsetMm < 0)
      ) {
        errors.push(`${label} has an invalid offset from end.`);
      }
      if (
        placement.pieceLengthMm !== undefined &&
        (!Number.isFinite(placement.pieceLengthMm) ||
          placement.pieceLengthMm < 0)
      ) {
        errors.push(`${label} has an invalid piece length.`);
      }
      for (const wireId of placement.wireIds ?? []) {
        const numeric = Number(wireId);
        const matchesOrdinal =
          Number.isInteger(numeric) && numeric >= 1 && numeric <= owner.wireCount;
        const matchesLabel = owner.wireLabels.includes(String(wireId));
        if (!matchesOrdinal && !matchesLabel) {
          errors.push(`${label} selects missing conductor "${wireId}".`);
        }
      }
      if (
        CABLE_KINDS.includes(owner.kind) &&
        (placement.end === "from" || placement.end === "to")
      ) {
        const side = placement.end === "from" ? "left" : "right";
        const resolvable = project.links.some((link) =>
          [link.from, link.to].some(
            (port) => port.nodeId === owner.id && port.side === side,
          ),
        );
        if (!resolvable) {
          warnings.push(
            `${label} is placed at the ${placement.end} end, but that cable endpoint is not connected.`,
          );
        }
      }
    }
  }
  return { errors, warnings };
}
