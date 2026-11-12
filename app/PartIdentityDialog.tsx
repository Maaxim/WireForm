import { useEffect, useMemo, useRef, useState } from "react";
import type { HarnessProject } from "./model";
import { partIdentityPreviewIsStale, previewPartIdentity, summarizePartIdentityPreview, type IdentityChange, type PartIdentityPreview, type PartIdentitySnapshot } from "./part-identity";
import type { PropertyIdentityScope } from "./property-identity";
import { naturalCompare } from "./bom";

function Value({ value }: { value: unknown }) {
  if (value === undefined || value === null || value === "") return <span className="identity-empty">Unspecified</span>;
  if (Array.isArray(value)) return value.length ? <ol>{value.map((entry, index) => <li key={index}><Value value={entry} /></li>)}</ol> : <span>None (0)</span>;
  if (typeof value === "object") return <dl>{Object.entries(value).filter(([key, entry]) => key !== "id" && key !== "dataUrl" && entry !== undefined)
    .map(([key, entry]) => <div key={key}><dt>{key.replace(/([A-Z])/g, " $1")}</dt><dd><Value value={entry} /></dd></div>)}</dl>;
  return <span>{String(value)}</span>;
}
function IdentityChanges({ changes }: { changes: readonly IdentityChange[] }) {
  return <>{changes.map((change, index) => <details className="identity-change" key={index}>
    <summary>{change.property}{Array.isArray(change.before) && Array.isArray(change.after) ? ` (${change.before.length} → ${change.after.length})` : ""}
      {Array.isArray(change.before) && change.before.length > 0 ? (!change.after || Array.isArray(change.after) && !change.after.length) ? " — existing entries removed" : " — existing entries replaced" : ""}</summary>
    <div className="identity-change-values"><div><strong>Current</strong><Value value={change.before} /></div><div><strong>Replacement</strong><Value value={change.after} /></div></div>
  </details>)}</>;
}
const PAGE_SIZE = 40;
export function PartIdentityDialog({ project, source, targetId, targetIds, scope, onClose, onApply }: {
  project: HarnessProject; source: PartIdentitySnapshot; targetId?: string; targetIds?: readonly string[];
  scope?: PropertyIdentityScope;
  onClose: () => void; onApply: (preview: PartIdentityPreview) => void;
}) {
  const [preview, setPreview] = useState(() => previewPartIdentity(project, source, targetIds ?? (targetId ? [targetId] : [])));
  const [error, setError] = useState("");
  const [applying, setApplying] = useState(false);
  const applyingRef = useRef(false);
  const dialog = useRef<HTMLElement>(null);
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const stale = useMemo(() => partIdentityPreviewIsStale(project, preview), [project, preview]);
  const errors = [...preview.errors, ...(stale ? ["The project changed since preview. Refresh and review the changes before applying."] : [])];
  const summary = summarizePartIdentityPreview(preview);
  const batch = targetIds !== undefined;
  const results = useMemo(() => [...preview.targets].sort((a, b) => naturalCompare(a.designator, b.designator) || a.targetId.localeCompare(b.targetId)), [preview]);
  const changesByTarget = useMemo(() => {
    const map = new Map<string, IdentityChange[]>();
    for (const change of preview.changes) { const entries = map.get(change.targetId) ?? []; entries.push(change); map.set(change.targetId, entries); }
    return map;
  }, [preview]);
  const target = project.components.find(node => node.id === targetId);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => previous?.focus();
  }, []);
  return <div className="property-bulk-backdrop" onMouseDown={event => event.stopPropagation()}>
    <section className={`property-bulk-modal part-identity-modal${batch ? " identity-batch-modal" : ""}`} role="dialog" aria-modal="true" aria-label="Apply Identity Preview"
      tabIndex={-1} ref={dialog} onKeyDown={event => {
        event.stopPropagation();
        if (event.key === "Escape") { event.preventDefault(); onClose(); }
        if (event.key === "Tab") {
          const controls = [...(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),summary') ?? [])].filter(control => control.getClientRects().length > 0);
          if (event.shiftKey && (document.activeElement === controls[0] || document.activeElement === dialog.current)) { event.preventDefault(); controls.at(-1)?.focus(); }
          else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0]?.focus(); }
        }
      }}>
      <header><h3>Apply Identity</h3><span>{source.componentType}</span></header>
      <div className="property-bulk-body">
        <p><strong>Source: {source.sourceDesignator}</strong> — {[source.identity.manufacturer, source.identity.mpn].filter(Boolean).join(" / ") || source.identity.name}</p>
        {batch ? <>
          <p data-testid="identity-scope"><strong>{scope?.selectedCount ?? preview.targetIds.length} selected</strong> · {scope?.visibleCount ?? preview.targetIds.length} visible · {scope?.hiddenCount ?? 0} hidden by current filter.
            {scope?.sourceExcluded && <> Source {source.sourceDesignator} excluded.</>} Applying to {preview.targetIds.length} selected destinations only.</p>
          <div className="property-preview-counts" data-testid="identity-counts"><strong>{summary.changed} require changes</strong><span>{summary.matching} already matching</span><span>{summary.incompatible} incompatible</span></div>
        </> : <p><strong>Destination: {target?.designator ?? targetId}</strong> — {[target?.manufacturer, target?.mpn].filter(Boolean).join(" / ") || target?.name}</p>}
        <p>Replace the destination’s part configuration. Its designator, internal identity, existing connections, conductor UUIDs, and position stay unchanged.</p>
        {error && <p role="alert" className="property-edit-error">{error}</p>}
        {errors.length > 0 ? <div className="property-edit-error" role="alert"><strong>Cannot apply identity. No changes were made.</strong>
          {batch && <p>Every destination must be compatible. Correct or deselect incompatible destinations and review again.</p>}
          <ul>{(batch ? [...preview.globalErrors, ...(stale ? [errors.at(-1)!] : [])] : errors).map(message => <li key={message}>{message}</li>)}</ul></div>
          : <p role="status">No topology conflicts.</p>}
        {!batch && preview.warnings.length > 0 && <details><summary>Metadata warnings ({preview.warnings.length})</summary><ul>{preview.warnings.map(message => <li key={message}>{message}</li>)}</ul></details>}
        <h4>{batch ? "Destination changes" : `Changes (${preview.changes.length})`}</h4>
        {!preview.changes.length && !errors.length && <p>{batch ? "All destinations already have this identity." : "The destination already has this identity."} No undo entry or autosave will be created.</p>}
        {batch ? <>
          <table className="property-preview-table identity-target-table"><thead><tr><th>Destination</th><th>Changes</th><th>Validation</th><th>Details</th></tr></thead>
            <tbody>{results.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(result => {
              const open = expanded.has(result.targetId), incompatible = result.errors.length > 0 || preview.globalErrors.length > 0;
              return <IdentityTarget key={result.targetId} targetId={result.targetId} designator={result.designator} changeCount={result.changeCount}
                status={incompatible ? "Incompatible" : result.changeCount ? "Compatible" : "Already matching"}
                errors={result.errors} warnings={result.warnings} changes={changesByTarget.get(result.targetId) ?? []} open={open}
                onToggle={() => setExpanded(previous => { const next = new Set(previous); if (next.has(result.targetId)) next.delete(result.targetId); else next.add(result.targetId); return next; })} />;
            })}</tbody></table>
          {results.length > PAGE_SIZE && <nav aria-label="Identity preview pages"><button disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
            <span>Page {page + 1} / {Math.ceil(results.length / PAGE_SIZE)}</span><button disabled={(page + 1) * PAGE_SIZE >= results.length} onClick={() => setPage(page + 1)}>Next</button></nav>}
        </> : <IdentityChanges changes={preview.changes} />}
      </div>
      <footer><button onClick={onClose} disabled={applying}>Cancel</button>
        <button onClick={() => { setPreview(previewPartIdentity(project, source, preview.targetIds)); setPage(0); setExpanded(new Set()); setError(""); }}>Refresh Preview</button>
        <button className="primary-button" disabled={applying || !!errors.length || !preview.changes.length} onClick={() => {
          if (applyingRef.current) return;
          applyingRef.current = true; setApplying(true);
          try { onApply(preview); } catch (problem) {
            setError(problem instanceof Error ? problem.message : "Unable to apply identity. No changes were made.");
            applyingRef.current = false; setApplying(false);
          }
        }}>{batch ? `Apply to ${summary.changed} ${source.componentType}${summary.changed === 1 ? "" : "s"}` : "Apply Identity"}</button></footer>
    </section>
  </div>;
}

function IdentityTarget({ targetId, designator, changeCount, status, errors, warnings, changes, open, onToggle }: {
  targetId: string; designator: string; changeCount: number; status: string; errors: string[]; warnings: string[];
  changes: IdentityChange[]; open: boolean; onToggle: () => void;
}) {
  return <><tr data-identity-target={targetId}><td>{designator}</td><td>{changeCount}</td><td>{status}
    {errors.length > 0 && <ul className="property-edit-error">{errors.map(message => <li key={message}>{message}</li>)}</ul>}</td>
    <td><button aria-expanded={open} aria-label={`Details for ${designator}`} onClick={onToggle}>{open ? "Hide" : "View"} details</button></td></tr>
    {open && <tr className="identity-target-details"><td colSpan={4}><strong>{designator} — Proposed changes</strong>
      <p>Preserved: Designator {designator}, internal component ID, existing connections, conductor UUIDs and position.</p>
      {warnings.length > 0 && <details><summary>Metadata warnings ({warnings.length})</summary><ul>{warnings.map(message => <li key={message}>{message}</li>)}</ul></details>}
      <IdentityChanges changes={changes} />
    </td></tr>}</>;
}
