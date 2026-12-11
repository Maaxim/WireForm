import { useEffect, useRef } from "react";
import type { BomRow } from "./bom";
import { REPORT_BOM_COLUMNS } from "./html-report";

export function BomPreview({ rows, item, onClose, onDownload }: {
  rows: BomRow[]; item?: number; onClose: () => void; onDownload: () => void;
}) {
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    dialog.current?.querySelector('[data-located-item="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    return () => previous?.focus();
  }, []);
  const columns = REPORT_BOM_COLUMNS.filter(column =>
    column.heading === "Comments" || !column.optional || rows.some((row, index) => column.value(row, index) !== ""));
  return <div className="property-bulk-backdrop bom-preview-backdrop" onMouseDown={event => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section ref={dialog} className="property-bulk-modal bom-preview-modal" aria-label="Bill of Materials preview"
      role="dialog" aria-modal="true" tabIndex={-1} onKeyDown={event => {
        event.stopPropagation();
        if (event.key === "Escape") { event.preventDefault(); onClose(); }
        if (event.key === "Tab") {
          const buttons = dialog.current?.querySelectorAll<HTMLButtonElement>("footer button");
          const first = buttons?.[0], last = buttons?.[1];
          if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) {
            event.preventDefault(); last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }}>
      <header><h3>Bill of Materials</h3></header>
      <div className="property-bulk-body bom-preview-scroll">
        <table className="bom-preview-table"><thead><tr>
          {columns.map(column => <th key={column.heading} scope="col" data-sizing={column.layout.sizing}
            data-flex-weight={column.layout.flexWeight}>{column.heading}</th>)}
        </tr></thead><tbody>
          {rows.map((row, index) => <tr key={index} data-located-item={item === index + 1 ? "true" : undefined}>{columns.map(column =>
            <td key={column.heading} data-sizing={column.layout.sizing}>{column.value(row, index)}</td>)}</tr>)}
          {!rows.length && <tr><td colSpan={columns.length}>No BOM items are defined.</td></tr>}
        </tbody></table>
      </div>
      <footer>
        <button type="button" className="secondary-button" onClick={onClose}>Close</button>
        <button type="button" className="primary-button" onClick={onDownload}>Download BOM CSV</button>
      </footer>
    </section>
  </div>;
}
