import { CABLE_KINDS, type HarnessProject, type HarnessComponent } from "./model.ts";
import { resolvePhysicalConnections, type ResolvedPhysicalConnection } from "./connection-topology.ts";
import { getEffectiveBundleConductorLength } from "./bundle-conductors.ts";
import { parseLengthMillimeters } from "./length.ts";
import { resolveCenterPlacement, selectedPlacementConductors } from "./additional-component-placement.ts";
import { applyLengthAllowanceMm, isLengthAllowancePercent, compareLengthDecimals, onshapeColorCode, positiveDecimal, roundLengthUpMm, type LengthAllowancePercent, type OnshapeLengthFile, type OnshapeLengthRecord } from "./onshape-length-file.ts";

export interface LengthImportTarget { key: string; componentId: string; conductorId?: string; label: string; connection?: ResolvedPhysicalConnection }
export interface LengthMismatch { property: string; onshape: string; wireform: string; explanation: string; severity: "error" | "warning" | "info" }
export interface LengthImportOptions { incrementMm: string; roundStandalone: boolean; absoluteWarningMm: string; percentageWarning: string; allowancePercent: LengthAllowancePercent }
export const DEFAULT_LENGTH_IMPORT_OPTIONS: LengthImportOptions = { incrementMm: "10", roundStandalone: true, absoluteWarningMm: "100", percentageWarning: "25", allowancePercent: 0 };
export interface LengthImportSession {
  file: OnshapeLengthFile; baseline: string; options: LengthImportOptions;
  assignments: Record<string, string>; selected: Record<string, boolean>; manualMm: Record<string, string>; alignment: Record<string, boolean>;
  allowances: Record<string, LengthAllowancePercent>;
}
export interface LengthImportRow {
  key: string; record?: OnshapeLengthRecord; target?: LengthImportTarget; candidates: LengthImportTarget[]; componentId?: string;
  kind: "parent" | "conductor"; method: string; currentLength: string; currentMm?: string; sourceMm?: string;
  calculatedMm?: string; proposedMm?: string; manual: boolean; selected: boolean; issues: LengthMismatch[];
  allowancePercent?: LengthAllowancePercent; allowanceApplicable?: boolean; allowanceInherited?: boolean; inheritedManual?: boolean;
  adjustedMm?: string; automaticMm?: string;
  status: "Matched" | "Warning" | "Error"; color: string; sourceColor: string; deltaMm?: number; deltaPercent?: number;
}
export interface LengthImportGroup { key: string; label: string; componentId?: string; rows: LengthImportRow[]; compatibleRoutes: boolean; aligned: boolean }
export interface LengthImportChange { componentId: string; length: string; overrides?: Record<string, string> }
export interface LengthImportPreview {
  session: LengthImportSession; rows: LengthImportRow[]; groups: LengthImportGroup[]; targets: LengthImportTarget[];
  changes: LengthImportChange[]; errors: string[]; warnings: string[]; physicalChanges: number; signature: string;
}
const parentKey = (id: string) => JSON.stringify([id]);
const memberKey = (id: string, member: string) => JSON.stringify([id, member]);
const mm = (value: string) => { const parsed = parseLengthMillimeters(value); return parsed && positiveDecimal(parsed); };
const sameLength = (left: string, right: string) => left === right || Boolean(mm(left) && mm(left) === mm(right));
const mismatch = (property: string, onshape: string, wireform: string, explanation: string, severity: LengthMismatch["severity"] = "warning"): LengthMismatch => ({ property, onshape, wireform, explanation, severity });
const displayEnd = (end: ResolvedPhysicalConnection["from"]) => end.status === "connected" ? `${end.connectorDesignator}/${end.physicalPin ?? end.pinDisplay}` : end.status;
const importedEnd = (value: string) => {
  const match = /^(.*)[/:]([^/:]+)$/.exec(value.trim());
  return match ? `${match[1].trim()}/${/^\d+$/.test(match[2]) ? Number(match[2]) : match[2].trim()}` : value.trim();
};
const sourceRoute = (record: OnshapeLengthRecord) => JSON.stringify([importedEnd(record.from), importedEnd(record.to)].sort());
const targetRoute = (connection: ResolvedPhysicalConnection) => JSON.stringify([displayEnd(connection.from), displayEnd(connection.to)].sort());

export function lengthImportFingerprint(project: HarnessProject) {
  return JSON.stringify([project.projectId, project.components.map(component => {
    // Exclude binary photos/attachments and presentation geometry from repeated preview work.
    const { photo: _photo, x: _x, y: _y, ...physical } = component; return physical;
  }), project.links]);
}
export function lengthImportTargets(project: HarnessProject): LengthImportTarget[] {
  return [
    ...project.components.filter(component => CABLE_KINDS.includes(component.kind)).map(component => ({ key: parentKey(component.id), componentId: component.id, label: `${component.designator} (${component.kind})` })),
    ...resolvePhysicalConnections(project).map(connection => ({ key: memberKey(connection.conductor.componentId, connection.conductor.conductorId ?? `missing:${connection.conductor.conductorNumber}`),
      componentId: connection.conductor.componentId, conductorId: connection.conductor.conductorId, connection,
      label: `${connection.conductor.designator} / conductor ${connection.conductor.conductorNumber} · ${displayEnd(connection.from)} – ${displayEnd(connection.to)}` })),
  ];
}
function compatibleRoutes(targets: LengthImportTarget[], componentId: string, rows: LengthImportRow[]) {
  const members = targets.filter(target => target.componentId === componentId && target.connection);
  const source = rows.filter(row => row.componentId === componentId && row.kind === "conductor" && row.record);
  const sourcePairs = source.map(row => [row.record!.from, row.record!.to].map(endpoint => {
    const normalized = importedEnd(endpoint), separator = normalized.lastIndexOf("/");
    return separator > 0 ? normalized.slice(0, separator) : undefined;
  }));
  return members.length > 0 && members.every(target => target.connection!.from.status === "connected" && target.connection!.to.status === "connected")
    && new Set(members.map(target => JSON.stringify([target.connection!.from.connectorId, target.connection!.to.connectorId].sort()))).size === 1
    && sourcePairs.length > 0 && sourcePairs.every(pair => pair.every(Boolean))
    && new Set(sourcePairs.map(pair => JSON.stringify([...pair].sort()))).size === 1;
}

function matchRecords(project: HarnessProject, session: LengthImportSession, targets: LengthImportTarget[]): LengthImportRow[] {
  const components = new Map(project.components.map(component => [component.id, component]));
  const parents = targets.filter(target => !target.connection), members = targets.filter(target => target.connection);
  const bySource = new Map<string, LengthImportRow>();
  const duplicates = new Map<string, number>();
  for (const record of session.file.records) {
    const key = `${record.kind}:${record.identifier.toLowerCase()}`;
    if (record.identifier) duplicates.set(key, (duplicates.get(key) ?? 0) + 1);
  }
  // Resolve cable identities before members, independently of their position in the source array.
  const ordered = [...session.file.records].sort((a, b) => Number(a.kind !== "parent") - Number(b.kind !== "parent"));
  for (const record of ordered) {
    let candidates: LengthImportTarget[], method: string;
    const parent = record.parentKey ? bySource.get(record.parentKey) : undefined;
    if (record.kind === "parent") {
      candidates = parents.filter(target => target.componentId === record.identifier); method = "Internal component ID";
      if (!candidates.length) { candidates = parents.filter(target => {
        const designator = components.get(target.componentId)!.designator;
        return record.identifier === designator || record.identifier.endsWith(` ${designator}`);
      }); method = "Designator"; }
    } else {
      candidates = members.filter(target => target.connection!.conductor.uuid?.toLowerCase() === record.identifier.toLowerCase() && Boolean(record.identifier)); method = "Persistent conductor UUID";
      if (!candidates.length) { candidates = members.filter(target => target.conductorId === record.identifier && Boolean(record.identifier)); method = "Internal conductor ID"; }
      if (!candidates.length && record.from && record.to) {
        candidates = members.filter(target => target.connection!.from.status === "connected" && target.connection!.to.status === "connected" && targetRoute(target.connection!) === sourceRoute(record));
        if (parent?.target) candidates = candidates.filter(target => target.componentId === parent.target!.componentId);
        method = "Physical endpoints";
      }
    }
    const manual = session.assignments[record.key];
    const allowed = record.kind === "parent" ? parents : members;
    const target = manual !== undefined ? allowed.find(target => target.key === manual) : candidates.length === 1 ? candidates[0] : undefined;
    if (manual !== undefined) method = "Manual match";
    const owner = target ? components.get(target.componentId) : undefined;
    const currentLength = owner ? target?.conductorId && owner.kind === "bundle" ? getEffectiveBundleConductorLength(owner, target.conductorId) : owner.length : "";
    const issues: LengthMismatch[] = record.errors.map(error => mismatch("File format", String(record.rowNumber), "", error, "error"));
    if (!target) issues.push(mismatch("Identity", record.identifier, "", candidates.length > 1 ? "Ambiguous match. Choose one physical target." : "No unique match. Choose a target or leave this row unselected.", "error"));
    if (target && (allowed.filter(candidate => candidate.key === target.key).length !== 1 || record.kind === "conductor" && !target.conductorId)) issues.push(mismatch("Target identity", record.identifier, target.label,
      "The WireForm target has a missing or duplicate stable identity. Repair the project identity before importing its length.", "error"));
    if (duplicates.get(`${record.kind}:${record.identifier.toLowerCase()}`)! > 1) issues.push(mismatch("Identity", record.identifier, target?.label ?? "", "Duplicate source identifier. Deselect duplicate rows or correct the source file.", "error"));
    if (!record.identifier) issues.push(mismatch("Identity", "Missing", target?.label ?? "", "Source ID is blank; verify the endpoint or manual match."));
    if (record.kind === "conductor" && target && owner) {
      if (record.parentKey && (!parent?.target || parent.target.componentId !== target.componentId)) issues.push(mismatch("Membership", parent?.record?.identifier ?? "Unmatched cable", owner.designator, "Resolve the cable match and conductor membership before applying this row.", "error"));
      if (!record.parentKey && owner.kind !== "wire") issues.push(mismatch("Hierarchy", "No cable row", owner.designator, "Orphan conductor matched independently; verify its parent."));
      const existingEnds = [displayEnd(target.connection!.from), displayEnd(target.connection!.to)];
      if ([record.from, record.to].filter(Boolean).some(endpoint => !existingEnds.includes(importedEnd(endpoint))) || record.from && record.to && sourceRoute(record) !== targetRoute(target.connection!)) issues.push(mismatch("From / To", `${record.from} – ${record.to}`, existingEnds.join(" – "), "Connections differ. Only length will be imported; topology will remain unchanged."));
      if (record.color && target.connection!.conductor.colorCode) {
        const source = onshapeColorCode(record.color), existing = onshapeColorCode(target.connection!.conductor.colorCode);
        if (!source || !existing || source !== existing) issues.push(mismatch("Conductor color", record.color, target.connection!.conductor.colorCode, !source ? "Unrecognized Onshape color; compare the original text. Colors will not be changed." : "Colors differ; only length will be changed."));
      }
    }
    if (record.color && record.kind === "parent") issues.push(mismatch("Jacket color", record.color, "Unavailable", "WireForm does not store a cable jacket color. Conductor and shield colors are different properties.", "info"));
    if (record.diameter) issues.push(mismatch("Diameter", record.diameter, "Unavailable", "No equivalent overall/insulated diameter is stored; gauge and radial insulation are not treated as the same property.", "info"));
    if (record.bendRadius) issues.push(mismatch("Bend radius", record.bendRadius, "Unavailable", "WireForm has no equivalent minimum routing bend-radius property.", "info"));
    bySource.set(record.key, { key: record.key, record, target, candidates, componentId: target?.componentId, kind: record.kind, method, currentLength,
      currentMm: mm(currentLength), sourceMm: record.lengthMm, manual: false, selected: false, issues, status: "Matched",
      color: target?.connection?.conductor.colorCode ?? "", sourceColor: record.color });
  }
  return session.file.records.map(record => bySource.get(record.key)!);
}

export function createLengthImportSession(project: HarnessProject, file: OnshapeLengthFile): LengthImportSession {
  const session: LengthImportSession = { file, baseline: lengthImportFingerprint(project), options: { ...DEFAULT_LENGTH_IMPORT_OPTIONS }, assignments: {}, selected: {}, manualMm: {}, alignment: {}, allowances: {} };
  // Seed once: edits/validation must never silently deselect a previously selected row.
  session.selected = Object.fromEntries(previewOnshapeLengths(project, session).rows.map(row => [row.key, row.selected]));
  return session;
}

/** A global choice replaces row percentage exceptions, while explicit manual final values stay fixed. */
export function withGlobalLengthAllowance(session: LengthImportSession, percent: LengthAllowancePercent): LengthImportSession {
  if (!isLengthAllowancePercent(percent)) throw new Error("Unsupported length allowance.");
  return { ...session, options: { ...session.options, allowancePercent: percent }, allowances: {} };
}
/** Choosing a row percentage explicitly returns that row to automatic calculation. */
export function withRowLengthAllowance(session: LengthImportSession, key: string, percent: LengthAllowancePercent): LengthImportSession {
  if (!isLengthAllowancePercent(percent)) throw new Error("Unsupported length allowance.");
  const manualMm = { ...session.manualMm }; delete manualMm[key];
  return { ...session, allowances: { ...session.allowances, [key]: percent }, manualMm };
}
function greatest(values: Array<string | undefined>) { return values.filter((value): value is string => Boolean(value && positiveDecimal(value))).reduce<string | undefined>((max, value) => max === undefined || compareLengthDecimals(value, max) > 0 ? value : max, undefined); }

/** Rebuilds all derived proposals from immutable source lengths; manual edits live separately. */
export function previewOnshapeLengths(project: HarnessProject, session: LengthImportSession): LengthImportPreview {
  const targets = lengthImportTargets(project), components = new Map(project.components.map(component => [component.id, component]));
  const rows = matchRecords(project, session, targets), errors: string[] = [], warnings: string[] = [];
  const routeCompatibility = new Map(project.components.filter(component => CABLE_KINDS.includes(component.kind)).map(component => [component.id, compatibleRoutes(targets, component.id, rows)]));
  if (session.baseline !== lengthImportFingerprint(project)) errors.push("The project changed since this preview. Refresh and review before applying.");
  const step = positiveDecimal(session.options.incrementMm);
  if (!step) errors.push("Rounding increment must be a positive finite decimal in mm.");
  const globalAllowance = session.options.allowancePercent ?? 0;
  if (!isLengthAllowancePercent(globalAllowance)) errors.push("Length allowance must be 0, 5, 10, 15 or 20 percent.");
  for (const [label, value] of [["Absolute warning threshold", session.options.absoluteWarningMm], ["Percentage warning threshold", session.options.percentageWarning]]) {
    if (!/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value))) errors.push(`${label} must be a finite non-negative number.`);
  }
  const round = (value: string | undefined, owner: HarnessComponent) => value && positiveDecimal(value) && step
    ? owner.kind === "wire" && !session.options.roundStandalone ? positiveDecimal(value) : roundLengthUpMm(value, step) : undefined;
  const allowance = (row: LengthImportRow | undefined, fallback: LengthAllowancePercent): LengthAllowancePercent => {
    const percent = row ? session.allowances?.[row.key] ?? fallback : fallback;
    if (isLengthAllowancePercent(percent)) return percent;
    row?.issues.push(mismatch("Length allowance", String(percent), "", "Use an allowance of 0, 5, 10, 15 or 20 percent.", "error"));
    return 0;
  };
  const calculateAllowance = (row: LengthImportRow, percent: LengthAllowancePercent) => {
    row.allowanceApplicable = Boolean(row.target && row.sourceMm && positiveDecimal(row.sourceMm) && row.calculatedMm && !row.issues.some(issue => issue.severity === "error"));
    row.allowancePercent = row.allowanceApplicable ? percent : 0;
    row.adjustedMm = row.calculatedMm; row.automaticMm = row.calculatedMm;
    // Zero preserves the existing standalone-wire "do not round" preference.
    if (row.allowanceApplicable && percent && step && row.calculatedMm) {
      try { const result = applyLengthAllowanceMm(row.calculatedMm, percent, step); row.adjustedMm = result.adjustedMm; row.automaticMm = result.finalMm; }
      catch (error) { row.automaticMm = undefined; row.issues.push(mismatch("Length allowance", String(percent), row.calculatedMm, error instanceof Error ? error.message : "Invalid adjusted length.", "error")); }
    }
  };
  const parentValues = new Map<string, string | undefined>();
  const parentBases = new Map<string, string | undefined>();
  const parentPlans = new Map<string, LengthImportRow>();
  const parentManuals = new Set<string>();
  for (const owner of project.components.filter(component => CABLE_KINDS.includes(component.kind))) {
    const parentRows = rows.filter(row => row.kind === "parent" && row.componentId === owner.id);
    const children = rows.filter(row => row.kind === "conductor" && row.componentId === owner.id && !row.issues.some(issue => issue.severity === "error"));
    const maximum = greatest(children.map(row => row.sourceMm));
    const source = owner.kind === "bundle" ? maximum ?? parentRows[0]?.sourceMm : greatest([parentRows[0]?.sourceMm, maximum]);
    const base = round(source, owner);
    parentBases.set(owner.id, base);
    for (const parent of parentRows) {
      parent.calculatedMm = base;
      calculateAllowance(parent, allowance(parent, isLengthAllowancePercent(globalAllowance) ? globalAllowance : 0));
      if (children.length !== owner.wireCount) parent.issues.push(mismatch("Conductor count", String(children.length), String(owner.wireCount), "Missing/extra or unresolved imported conductors. Review members before applying."));
    }
    const primary = parentRows[0];
    const manualParent = parentRows.find(row => session.manualMm[row.key] !== undefined);
    if (primary) parentPlans.set(owner.id, primary);
    // Orphan conductor groups still have an unadjusted shared baseline, as before.
    const orphanPlan = !primary && children[0] ? { ...children[0], calculatedMm: base, issues: [...children[0].issues] } : undefined;
    if (orphanPlan) { calculateAllowance(orphanPlan, isLengthAllowancePercent(globalAllowance) ? globalAllowance : 0); parentPlans.set(owner.id, orphanPlan); }
    if (manualParent) parentManuals.add(owner.id);
    parentValues.set(owner.id, manualParent ? positiveDecimal(session.manualMm[manualParent.key]) : primary?.automaticMm ?? orphanPlan?.automaticMm ?? base);
  }
  // Include non-imported project members so shared parent changes can never affect hidden, deselected conductors.
  for (const componentId of new Set(rows.flatMap(row => row.componentId ? [row.componentId] : []))) {
    for (const target of targets.filter(target => target.componentId === componentId && target.connection)) {
      if (rows.some(row => row.target?.key === target.key)) continue;
      const owner = components.get(componentId)!;
      const currentLength = owner.kind === "bundle" && target.conductorId ? getEffectiveBundleConductorLength(owner, target.conductorId) : owner.length;
      rows.push({ key: `missing:${target.key}`, target, componentId, candidates: [], kind: "conductor", method: "Not in file", currentLength,
        currentMm: mm(currentLength), manual: false, selected: false, status: "Warning", color: target.connection!.conductor.colorCode, sourceColor: "",
        issues: [mismatch("Conductor count", "Missing from file", target.label, "Not imported. Its effective length is preserved unless you explicitly select an available proposal or enter a manual length.")] });
    }
  }
  for (const row of rows) {
    row.allowanceApplicable ??= false;
    row.allowancePercent ??= 0;
    const owner = row.componentId ? components.get(row.componentId) : undefined;
    if (owner && row.kind === "conductor") {
      const align = owner.kind === "bundle" && (session.alignment[owner.id] ?? routeCompatibility.get(owner.id));
      const shared = owner.kind === "cable" || align;
      const explicit = session.allowances?.[row.key] !== undefined;
      const inheritParent = Boolean(shared && !explicit);
      row.calculatedMm = shared ? parentBases.get(owner.id) : round(row.sourceMm, owner);
      const parentPlan = parentPlans.get(owner.id);
      calculateAllowance(row, allowance(row, inheritParent ? parentPlan?.allowancePercent ?? 0 : isLengthAllowancePercent(globalAllowance) ? globalAllowance : 0));
      row.allowanceInherited = inheritParent;
      if (inheritParent && (row.allowanceApplicable || !row.record)) {
        row.automaticMm = parentValues.get(owner.id);
        row.adjustedMm = parentManuals.has(owner.id) ? row.automaticMm : parentPlan?.adjustedMm;
        row.inheritedManual = parentManuals.has(owner.id);
        if (!row.record) row.allowancePercent = parentPlan?.allowancePercent ?? 0;
      }
    }
    row.manual = session.manualMm[row.key] !== undefined;
    row.proposedMm = row.manual ? positiveDecimal(session.manualMm[row.key]) : row.automaticMm;
    if (row.sourceMm && row.proposedMm && compareLengthDecimals(row.proposedMm, row.sourceMm) < 0) row.issues.push(mismatch("Length", `${row.sourceMm} mm`, `${row.proposedMm} mm`, "The proposed length is shorter than the Onshape measurement. Review the manual or shared parent proposal."));
    if (row.record && !row.sourceMm) row.issues.push(mismatch("Length", row.record.length, row.currentLength,
      row.manual && row.proposedMm ? "Invalid source length; the manually entered millimeter value will be used." : "Invalid/missing source length. Enter a valid positive millimeter value or deselect this row.", row.manual && row.proposedMm ? "warning" : "error"));
    if (row.manual && !row.proposedMm) row.issues.push(mismatch("Proposed length", session.manualMm[row.key], "", "Enter a positive finite decimal in mm.", "error"));
    if (owner?.kind === "bundle" && !routeCompatibility.get(owner.id)) row.issues.push(mismatch("Routes", "Multiple destinations or unresolved ends", owner.designator,
      "Automatic alignment is off. Only enable alignment after explicitly reviewing the different routes."));
    if (row.currentMm && row.proposedMm) {
      row.deltaMm = Number(row.proposedMm) - Number(row.currentMm); row.deltaPercent = row.deltaMm / Number(row.currentMm) * 100;
      if (Math.abs(row.deltaMm) > Number(session.options.absoluteWarningMm) || Math.abs(row.deltaPercent) > Number(session.options.percentageWarning)) row.issues.push(mismatch("Length change", `${row.proposedMm} mm`, `${row.currentMm} mm`, "Change exceeds a configured absolute or percentage threshold."));
    }
    row.status = row.issues.some(issue => issue.severity === "error") ? "Error" : row.issues.some(issue => issue.severity === "warning") ? "Warning" : "Matched";
    row.selected = session.selected[row.key] ?? Boolean(row.record && row.target && row.proposedMm && row.status !== "Error");
    if (row.selected) {
      if (!row.target || !row.proposedMm) errors.push(`Row ${row.record?.rowNumber ?? row.key}: select a valid target and positive length.`);
      errors.push(...row.issues.filter(issue => issue.severity === "error").map(issue => `Row ${row.record?.rowNumber ?? row.key}: ${issue.explanation}`));
      warnings.push(...row.issues.filter(issue => issue.severity === "warning").map(issue => `${row.target?.label ?? row.key}: ${issue.explanation}`));
    }
  }
  const changes: LengthImportChange[] = [];
  let physicalChanges = 0;
  for (const owner of project.components.filter(component => CABLE_KINDS.includes(component.kind))) {
    const approved = rows.filter(row => row.selected && row.target?.componentId === owner.id && row.proposedMm);
    if (!approved.length) continue;
    const memberIds = owner.conductorIds.slice(0, owner.wireCount);
    if (memberIds.length !== owner.wireCount || memberIds.some(id => !id) || new Set(memberIds).size !== owner.wireCount) {
      errors.push(`${owner.designator}: missing or duplicate physical conductor identities must be repaired before changing its lengths.`);
      continue;
    }
    const byTarget = new Map<string, LengthImportRow[]>();
    for (const row of approved) { const group = byTarget.get(row.target!.key) ?? []; group.push(row); byTarget.set(row.target!.key, group); }
    for (const group of byTarget.values()) if (group.length > 1) errors.push(`${owner.designator}: multiple selected rows update the same physical target. Deselect duplicates.`);
    let length = owner.length, overrides = owner.conductorLengthOverrides ? { ...owner.conductorLengthOverrides } : undefined;
    if (owner.kind !== "bundle") {
      const desired = new Set(approved.map(row => row.proposedMm!));
      if (desired.size > 1) { errors.push(`${owner.designator}: a ${owner.kind} has one shared length; selected parent/member proposals must agree.`); continue; }
      const proposed = `${approved[0].proposedMm} mm`;
      if (!sameLength(length, proposed)) {
        const members = targets.filter(target => target.componentId === owner.id && target.connection);
        if (owner.kind === "cable" || owner.wireCount > 1) {
          for (const member of members) if (!approved.some(row => row.target!.key === member.key)) errors.push(`${owner.designator}: shared length would change unselected ${member.label}. Select that member or deselect the shared update.`);
        }
        length = proposed; physicalChanges += owner.wireCount;
      }
    } else {
      const parent = approved.find(row => row.kind === "parent");
      if (parent && !sameLength(length, `${parent.proposedMm} mm`)) length = `${parent.proposedMm} mm`;
      for (const conductorId of owner.conductorIds.slice(0, owner.wireCount)) {
        const member = approved.find(row => row.target!.conductorId === conductorId);
        const before = getEffectiveBundleConductorLength(owner, conductorId);
        if (member) {
          const desired = `${member.proposedMm} mm`;
          if (!sameLength(before, desired)) physicalChanges++;
          if (sameLength(length, desired)) { if (overrides) delete overrides[conductorId]; }
          else if (!sameLength(before, desired) || overrides?.[conductorId] === undefined) overrides = { ...overrides, [conductorId]: desired };
        } else if (overrides?.[conductorId] === undefined && !sameLength(before, length)) {
          if (!mm(before)) errors.push(`${owner.designator}: cannot preserve the unspecified length of an unselected conductor. Select and specify its length before changing the bundle default.`);
          else overrides = { ...overrides, [conductorId]: before };
        }
      }
      if (overrides && !Object.keys(overrides).length) overrides = undefined;
    }
    if (length !== owner.length || JSON.stringify(overrides) !== JSON.stringify(owner.conductorLengthOverrides)) {
      const staged = { ...owner, length, conductorLengthOverrides: overrides };
      warnings.push(...accessoryLengthWarnings(staged));
      changes.push({ componentId: owner.id, length, ...(overrides ? { overrides } : {}) });
    }
  }
  const groups: LengthImportGroup[] = [];
  for (const row of rows) {
    const key = row.componentId ?? row.record?.parentKey ?? "unmatched";
    let group = groups.find(group => group.key === key);
    if (!group) { const owner = row.componentId ? components.get(row.componentId) : undefined;
      group = { key, label: owner ? `${owner.designator} · ${owner.kind}` : "Unmatched records", componentId: owner?.id, rows: [],
        compatibleRoutes: owner ? routeCompatibility.get(owner.id) ?? false : false,
        aligned: owner?.kind === "bundle" && (session.alignment[owner.id] ?? routeCompatibility.get(owner.id) ?? false) };
      groups.push(group);
    }
    group.rows.push(row);
  }
  const signature = JSON.stringify(rows.map(row => [row.key, row.target?.key, row.selected, row.calculatedMm, row.allowancePercent, row.adjustedMm, row.proposedMm, row.status]));
  return { session: structuredClone(session), rows, groups, targets, changes, errors: [...new Set(errors)], warnings: [...new Set(warnings)], physicalChanges, signature };
}

function accessoryLengthWarnings(owner: HarnessComponent) {
  const warnings: string[] = [];
  for (const part of owner.additionalComponents ?? []) {
    const placement = part.placement; if (!placement) continue;
    const label = `${owner.designator} / ${part.type || "Additional component"}`;
    if (placement.end === "center") { warnings.push(...resolveCenterPlacement(owner, placement).warnings.map(message => `${label}: ${message}`)); continue; }
    if (placement.offsetMm === undefined && placement.pieceLengthMm === undefined) continue;
    const indexes = placement.wireIds?.length || placement.scope === "wire" ? selectedPlacementConductors(owner, placement.wireIds ?? []).indexes : [undefined];
    for (const index of indexes) {
      const length = owner.kind === "bundle" && index !== undefined ? getEffectiveBundleConductorLength(owner, owner.conductorIds[index]) : owner.length;
      const lengthMm = mm(length), extent = (placement.offsetMm ?? 0) + (placement.pieceLengthMm ?? 0);
      if (lengthMm && extent > Number(lengthMm)) warnings.push(`${label}${index === undefined ? "" : ` / conductor ${index + 1}`}: absolute placement/piece extent ${extent} mm exceeds proposed length ${lengthMm} mm. Placement will not be relocated.`);
    }
  }
  return warnings;
}

/** Re-resolves IDs, topology, lengths, selections and conflicts; publishes only after every check succeeds. */
export function applyOnshapeLengths(project: HarnessProject, reviewed: LengthImportPreview) {
  const latest = previewOnshapeLengths(project, reviewed.session);
  if (latest.errors.length || latest.signature !== reviewed.signature) throw new Error(`${latest.errors.join("\n") || "The reviewed proposals changed. Refresh the preview."}\nNo changes were made.`);
  if (!latest.changes.length) return 0;
  const staged = new Map(latest.changes.map(change => {
    const original = project.components.find(component => component.id === change.componentId)!;
    const component = { ...original, length: change.length };
    if (change.overrides) component.conductorLengthOverrides = { ...change.overrides };
    else delete component.conductorLengthOverrides;
    return [component.id, component] as const;
  }));
  project.components = project.components.map(component => staged.get(component.id) ?? component);
  return latest.changes.length;
}
