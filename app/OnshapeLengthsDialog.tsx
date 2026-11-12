import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { HarnessProject } from "./model";
import { WireColorSwatch } from "./WireColorEditor";
import { getWireColorDisplay } from "./wire-colors";
import { LENGTH_ALLOWANCE_PERCENTAGES, onshapeColorCode, type LengthAllowancePercent, type OnshapeLengthFile } from "./onshape-length-file";
import { createLengthImportSession, lengthImportFingerprint, previewOnshapeLengths, withGlobalLengthAllowance, withRowLengthAllowance, type LengthImportRow, type LengthImportPreview } from "./onshape-length-import";

const allowanceLabel = (percent: number) => percent ? `+${percent}%` : "0%";

function Color({ value }: { value: string }) {
  const code = onshapeColorCode(value);
  return value ? <span className="onshape-length-color">{code && <WireColorSwatch code={code} />}<span>{code ? getWireColorDisplay(code) : value}</span></span> : <span className="muted">Unavailable</span>;
}
export function OnshapeLengthsDialog({ project, file, filename, onClose, onApply }: {
  project: HarnessProject; file: OnshapeLengthFile; filename: string; onClose: () => void; onApply: (preview: LengthImportPreview) => void;
}) {
  const [session, setSession] = useState(() => createLengthImportSession(project, file));
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState("");
  const root = useRef<HTMLElement>(null), applying = useRef(false);
  const preview = useMemo(() => previewOnshapeLengths(project, session), [project, session]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null, overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden"; root.current?.focus();
    return () => { document.body.style.overflow = overflow; previous?.focus(); };
  }, []);
  const select = (predicate: (row: LengthImportRow) => boolean) => setSession(current => ({ ...current,
    selected: Object.fromEntries(preview.rows.map(row => [row.key, Boolean(row.target && row.proposedMm && predicate(row))])) }));
  const visible = (row: LengthImportRow) => (filter === "all" || filter === "mismatches" && row.status !== "Matched" || filter === "unmatched" && !row.target)
    && `${row.record?.identifier ?? ""} ${row.target?.label ?? ""} ${row.record?.from ?? ""} ${row.record?.to ?? ""}`.toLowerCase().includes(search.toLowerCase());
  const apply = () => {
    if (applying.current || preview.errors.length || !preview.changes.length) return;
    applying.current = true;
    try { onApply(preview); } catch (failure) { setError(failure instanceof Error ? failure.message : "Unable to apply lengths. No changes were made."); applying.current = false; }
  };
  const rowView = (row: LengthImportRow) => <tr key={row.key} data-length-row={row.key} data-status={row.status}>
    <td><input type="checkbox" aria-label={`Select ${row.target?.label ?? row.record?.identifier ?? row.key}`} checked={row.selected} disabled={!row.target}
      onChange={event => setSession(current => ({ ...current, selected: { ...current.selected, [row.key]: event.target.checked } }))} /></td>
    <td><strong>{row.kind === "parent" ? "Cable / bundle" : row.target?.connection ? `Conductor ${row.target.connection.conductor.conductorNumber}` : "Conductor"}</strong>
      <div className="onshape-length-source-id">{row.record?.identifier ?? row.target?.connection?.conductor.uuid ?? "Not in file"}</div>
      <small>{row.record ? `Source row ${row.record.rowNumber} · ${row.method}` : row.method}</small>
      <select aria-label={`Match ${row.key}`} value={row.target?.key ?? ""} onChange={event => setSession(current => ({ ...current, assignments: { ...current.assignments, [row.key]: event.target.value } }))}
        disabled={!row.record}>
        <option value="">Choose target…</option>
        {preview.targets.filter(target => Boolean(target.connection) === (row.kind === "conductor")).map(target => <option key={target.key} value={target.key}>{target.label}</option>)}
      </select>
      {row.target?.connection && <div>{row.target.label.split(" · ").at(-1)}</div>}
    </td>
    <td><small>WireForm{row.kind === "parent" ? " jacket" : ""}</small><Color value={row.color} />
      <small>Onshape</small><Color value={row.sourceColor} /></td>
    <td>{row.currentLength || "Unspecified"}</td><td>{row.record?.length || "—"}</td>
    <td><div className="onshape-length-proposed-controls"><input type="text" inputMode="decimal" aria-label={`Proposed mm ${row.key}`} value={row.manual ? session.manualMm[row.key] : row.proposedMm ?? ""}
      onChange={event => setSession(current => ({ ...current, manualMm: { ...current.manualMm, [row.key]: event.target.value } }))} />
      <select aria-label={`Length allowance ${row.key}`} value={row.allowancePercent ?? 0} disabled={!row.allowanceApplicable}
        title="Changing this row's allowance returns its proposed length to automatic calculation."
        onChange={event => setSession(current => withRowLengthAllowance(current, row.key, Number(event.target.value) as LengthAllowancePercent))}>
        {LENGTH_ALLOWANCE_PERCENTAGES.map(percent => <option key={percent} value={percent}>{allowanceLabel(percent)}</option>)}
      </select></div>
      <small>mm{row.manual ? " · Manual" : " · Calculated"}</small>
      {row.calculatedMm && <small>Base {row.calculatedMm} mm{row.adjustedMm && row.allowancePercent ? ` · Adjusted ${row.adjustedMm} mm` : ""}
        {row.inheritedManual ? " · Parent manual value" : row.allowanceInherited ? " · Parent allowance" : session.allowances[row.key] !== undefined ? " · Individual allowance" : ""}</small>}
      {row.manual && <button type="button" onClick={() => setSession(current => { const manualMm = { ...current.manualMm }; delete manualMm[row.key]; return { ...current, manualMm }; })}>Reset</button>}</td>
    <td>{row.deltaMm !== undefined ? <>{Number(row.deltaMm.toFixed(6))} mm<br />{row.deltaPercent?.toFixed(1)}%</> : "—"}</td>
    <td><strong>{row.status}</strong>{row.issues.length > 0 && <details><summary>Details ({row.issues.length})</summary>
      {row.issues.map((issue, index) => <div className={`onshape-length-issue ${issue.severity}`} key={index}>
        <strong>{issue.property}</strong><div>Onshape: {issue.onshape || "Unavailable"}</div><div>WireForm: {issue.wireform || "Unavailable"}</div><p>{issue.explanation}</p>
      </div>)}
      {row.record && <details><summary>Original fields · row {row.record.rowNumber}</summary><dl>{Object.entries(row.record.original).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl></details>}
    </details>}</td>
  </tr>;
  return createPortal(<div className="onshape-length-backdrop" onMouseDown={event => event.stopPropagation()}>
    <section className="onshape-length-modal" role="dialog" aria-modal="true" aria-label="Import Onshape Lengths" ref={root} tabIndex={-1}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === "Escape") { event.preventDefault(); onClose(); }
        if (event.key === "Tab") {
          const controls = [...(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),summary') ?? [])].filter(control => control.getClientRects().length);
          if (event.shiftKey && (document.activeElement === controls[0] || document.activeElement === root.current)) { event.preventDefault(); controls.at(-1)?.focus(); }
          else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0]?.focus(); }
        }
      }}>
      <header><div><h2>Import Onshape Lengths</h2><span>{filename} · {file.records.length} source records</span></div><button aria-label="Close Onshape length import" onClick={onClose}><X size={18} /></button></header>
      <div className="onshape-length-options">
        <label>Round upward (mm)<input aria-label="Rounding increment mm" list="onshape-length-steps" inputMode="decimal" value={session.options.incrementMm}
          onChange={event => setSession(current => ({ ...current, options: { ...current.options, incrementMm: event.target.value } }))} /><datalist id="onshape-length-steps">{[1, 5, 10, 25].map(step => <option key={step} value={step} />)}</datalist></label>
        <label>Length allowance<select aria-label="Global length allowance" value={session.options.allowancePercent}
          title="Sets all row allowances. Manual final values stay fixed; change a row allowance to recalculate that row."
          onChange={event => setSession(current => withGlobalLengthAllowance(current, Number(event.target.value) as LengthAllowancePercent))}>
          {LENGTH_ALLOWANCE_PERCENTAGES.map(percent => <option key={percent} value={percent}>{allowanceLabel(percent)}</option>)}
        </select></label>
        <label><input type="checkbox" checked={session.options.roundStandalone} onChange={event => setSession(current => ({ ...current, options: { ...current.options, roundStandalone: event.target.checked } }))} />Round standalone wires</label>
        <label>Warn above (mm)<input aria-label="Absolute length warning mm" inputMode="decimal" value={session.options.absoluteWarningMm} onChange={event => setSession(current => ({ ...current, options: { ...current.options, absoluteWarningMm: event.target.value } }))} /></label>
        <label>Warn above (%)<input aria-label="Percentage length warning" inputMode="decimal" value={session.options.percentageWarning} onChange={event => setSession(current => ({ ...current, options: { ...current.options, percentageWarning: event.target.value } }))} /></label>
      </div>
      <div className="onshape-length-tools">
        <button onClick={() => select(() => true)}>Select all</button><button onClick={() => select(() => false)}>Select none</button>
        <button onClick={() => select(row => row.status !== "Error" && row.currentMm !== row.proposedMm)}>Select changed</button>
        <button onClick={() => select(row => row.status !== "Error" && Boolean(row.record))}>Select matched</button>
        <button onClick={() => setCollapsed(new Set())}>Expand all</button><button onClick={() => setCollapsed(new Set(preview.groups.map(group => group.key)))}>Collapse all</button>
        <button onClick={() => setSession(current => ({ ...current, manualMm: {} }))}>Reset manual edits</button>
        <label>Filter<select aria-label="Length import filter" value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All rows</option><option value="mismatches">Mismatches</option><option value="unmatched">Unmatched</option></select></label>
        <input aria-label="Search cable or conductor ID" placeholder="Search cable / conductor ID" value={search} onChange={event => setSearch(event.target.value)} />
      </div>
      <div className="onshape-length-body">
        <p>Preview only. Nothing changes until you apply. Unselected bundle members keep their effective lengths through overrides. Multicore cables have one shared length.</p>
        {error && <p role="alert">{error}</p>}
        {preview.errors.length > 0 && <div role="alert" className="onshape-length-errors"><strong>Resolve selected update conflicts</strong><ul>{preview.errors.map(message => <li key={message}>{message}</li>)}</ul>
          {session.baseline !== lengthImportFingerprint(project) && <button onClick={() => { setSession(current => ({ ...current, baseline: lengthImportFingerprint(project) })); setError(""); }}>Refresh preview</button>}</div>}
        {preview.warnings.length > 0 && <details className="onshape-length-warnings"><summary>Review warnings ({preview.warnings.length})</summary><ul>{preview.warnings.map(message => <li key={message}>{message}</li>)}</ul></details>}
        {preview.groups.filter(group => group.rows.some(visible)).map(group => <section className="onshape-length-group" data-length-group={group.key} key={group.key}>
          <div className="onshape-length-group-heading"><button aria-expanded={!collapsed.has(group.key)} onClick={() => setCollapsed(current => { const next = new Set(current); if (next.has(group.key)) next.delete(group.key); else next.add(group.key); return next; })}>{collapsed.has(group.key) ? "▸" : "▾"} {group.label}</button>
            {group.componentId && project.components.find(component => component.id === group.componentId)?.kind === "bundle" && <label><input type="checkbox" checked={group.aligned}
              onChange={event => setSession(current => ({ ...current, alignment: { ...current.alignment, [group.componentId!]: event.target.checked } }))} />Align conductors to longest rounded bundle length{!group.compatibleRoutes && " (review branched routes)"}</label>}</div>
          {!collapsed.has(group.key) && <div className="onshape-length-table-wrap"><table><thead><tr><th>Select</th><th>Identity / connection</th><th>Color</th><th>Current</th><th>Onshape</th><th>Proposed (mm)</th><th>Difference</th><th>Status</th></tr></thead><tbody>{[...group.rows].sort((a, b) => Number(a.kind !== "parent") - Number(b.kind !== "parent")).filter(visible).map(rowView)}</tbody></table></div>}
        </section>)}
      </div>
      <footer><span role="status">{preview.changes.length} component{preview.changes.length === 1 ? "" : "s"} modified · {preview.physicalChanges} conductor length{preview.physicalChanges === 1 ? "" : "s"} changed</span>
        <button onClick={onClose}>Cancel</button><button className="primary-button" disabled={preview.errors.length > 0 || !preview.changes.length} onClick={apply}>Apply selected updates</button></footer>
    </section>
  </div>, document.body);
}
