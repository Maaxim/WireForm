import { memo, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Cable, ChevronDown, ChevronRight, Combine, FolderOpen, FolderTree, Layers, Package, PackageCheck, Plug, Radio, Wrench } from "lucide-react";
import type { BomRow } from "./bom";
import { ASSEMBLY_CATEGORIES, buildAssemblyOverview, filterAssemblyRows, indexAssemblyRows, visibleAssemblyRows,
  type AssemblyCategory } from "./assembly-overview";
import { HarnessViewTabs } from "./HarnessSchematic";
import type { HarnessProject } from "./model";
import { WireColorSwatch } from "./WireColorEditor";
import { getWireColorDisplay } from "./wire-colors";

const PAGE_SIZE = 150;
const ICONS = {
  harness: FolderTree, group: FolderOpen, connector: Plug, splice: Plug, junction: Plug,
  wire: Radio, conductor: Radio, bundle: Layers, pair: Combine, cable: Cable, accessory: Package, pin: Wrench, shield: Package,
};
interface Props {
  project: HarnessProject;
  visible: boolean;
  onTopology: (componentId?: string, edit?: boolean) => void;
  onSchematic: () => void;
  onPropertyEditor: (componentId: string) => void;
  onBom: (item: number, rows: BomRow[]) => void;
}

export const AssemblyOverview = memo(function AssemblyOverview({ project, visible, onTopology, onSchematic, onPropertyEditor, onBom }: Props) {
  const { root, bomRows, bomErrors } = useMemo(() => buildAssemblyOverview(project), [project]);
  const index = useMemo(() => indexAssemblyRows(root), [root]);
  const [expansion, setExpansion] = useState<Set<string> | null>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<AssemblyCategory | "">("");
  const [selection, setSelection] = useState<string>();
  const [page, setPage] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string>(undefined);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const expanded = useMemo(() => expansion ?? new Set([root.id, ...root.children?.map(child => child.id) ?? []]), [expansion, root]);
  const searching = Boolean(search.trim());
  const filtered = useMemo(() => filterAssemblyRows(root, search, category), [root, search, category]);
  const filteredIndex = useMemo(() => indexAssemblyRows(filtered), [filtered]);
  const shown = useMemo(() => visibleAssemblyRows(filtered, searching ? new Set(filteredIndex.rows.keys()) : expanded),
    [filtered, filteredIndex, searching, expanded]);
  const selected = selection && filteredIndex.rows.has(selection) ? index.rows.get(selection) : undefined;
  let selectedOwner = selected?.componentId;
  if (selected && ["accessory", "pin", "conductor", "pair", "shield"].includes(selected.kind)) {
    for (let parent = index.parents.get(selected.id); parent && !selectedOwner; parent = index.parents.get(parent)) {
      selectedOwner = index.rows.get(parent)?.componentId;
    }
  }
  const selectedBomItem = selected?.bomItem ?? (selected?.kind === "pin"
    ? index.rows.get(index.parents.get(selected.id) ?? "")?.bomItem : undefined);
  const pageCount = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const first = currentPage * PAGE_SIZE;

  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    const button = buttons.current.get(pendingFocus.current);
    if (button && visible) {
      button.scrollIntoView({ block: "nearest", inline: "nearest" });
      button.focus({ preventScroll: true });
      pendingFocus.current = undefined;
    }
  });

  const resetPage = () => {
    setPage(0);
    if (scroller.current) scroller.current.scrollTop = 0;
  };
  const locate = (id: string) => {
    if (!index.rows.has(id)) return;
    const next = new Set(expanded);
    for (let parent = index.parents.get(id); parent; parent = index.parents.get(parent)) next.add(parent);
    setExpansion(next);
    const inFilter = filteredIndex.rows.has(id);
    if (!inFilter) { setCategory(""); setSearch(""); }
    const rows = inFilter && searching ? shown : visibleAssemblyRows(inFilter ? filtered : root, next);
    const rowIndex = rows.findIndex(({ row }) => row.id === id);
    setPage(Math.max(0, Math.floor(rowIndex / PAGE_SIZE)));
    setSelection(id);
    pendingFocus.current = id;
  };
  const toggle = (id: string) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpansion(next);
  };
  const showBom = (item: number) => onBom(item, bomRows);

  return <section className="assembly-overview" hidden={!visible} aria-label="Assembly Overview">
    <header className="assembly-toolbar">
      <HarnessViewTabs schematic={false} assembly onChange={schematic => schematic ? onSchematic() : onTopology()} onAssembly={() => undefined} />
      <div className="assembly-tools">
        <input type="search" aria-label="Search assembly" placeholder="Search assembly" value={search}
          onChange={event => { setSearch(event.target.value); resetPage(); }} />
        <select aria-label="Assembly component type" value={category}
          onChange={event => { setCategory(event.target.value as AssemblyCategory | ""); resetPage(); }}>
          <option value="">All component types</option>
          {Object.entries(ASSEMBLY_CATEGORIES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <button type="button" className="secondary-button" disabled={searching} onClick={() => {
          setExpansion(new Set([...index.rows.values()].filter(row => row.children?.length).map(row => row.id))); resetPage();
        }}>Expand all</button>
        <button type="button" className="secondary-button" disabled={searching} onClick={() => {
          setExpansion(new Set([root.id])); resetPage();
        }}>Collapse all</button>
      </div>
      {selected && (selectedOwner || selectedBomItem) && <div className="assembly-tools assembly-selection" aria-label="Selected component actions">
        <strong>{selected.label}</strong>
        {selectedOwner && <>
          <button type="button" className="secondary-button" onClick={() => onTopology(selectedOwner)}>Show in Harness Topology</button>
          <button type="button" className="secondary-button" onClick={() => onTopology(selectedOwner, true)}>Edit properties</button>
        </>}
        {selected.componentId && <button type="button" className="secondary-button" onClick={() => onPropertyEditor(selected.componentId!)}>Show in Property Editor</button>}
        {selectedBomItem && <button type="button" className="secondary-button" onClick={() => showBom(selectedBomItem)}>Locate BOM item #{selectedBomItem}</button>}
      </div>}
      {bomErrors.length > 0 && <details className="assembly-bom-status">
        <summary>BOM references are unavailable while assembly procurement has errors.</summary>
        <ul>{bomErrors.map(error => <li key={error}>{error}</li>)}</ul>
      </details>}
    </header>
    <div ref={scroller} className="assembly-scroll" tabIndex={0} aria-label="Assembly component list">
      <table className="assembly-table" aria-label="Assembly hierarchy">
        <thead><tr>{["Component / Designator", "Description", "Manufacturer", "Manufacturer P/N", "Quantity", "BOM Item", "Details", "Comments"]
          .map(heading => <th scope="col" key={heading}>{heading}</th>)}</tr></thead>
        <tbody>
          {shown.slice(first, first + PAGE_SIZE).map(({ row, depth }) => {
            const Icon = row.componentId && row.category === "purchased" ? PackageCheck : ICONS[row.kind];
            const expandable = Boolean(row.children?.length);
            const open = searching || expanded.has(row.id);
            return <tr key={row.id} data-assembly-kind={row.kind} data-component-id={row.componentId}
              data-selected={selection === row.id ? "true" : undefined} onClick={() => setSelection(row.id)}>
              <th scope="row">
                <div className="assembly-tree-label" style={{ "--assembly-depth": depth } as CSSProperties}>
                  {expandable ? <button type="button" className="assembly-chevron"
                    aria-label={`${open ? "Collapse" : "Expand"} ${row.label}`} aria-expanded={open} disabled={searching}
                    onClick={() => toggle(row.id)}>{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button>
                    : <span className="assembly-chevron" />}
                  <Icon size={15} aria-hidden="true" />
                  <button type="button" className="assembly-name" aria-current={selection === row.id || undefined}
                    ref={element => { if (element) buttons.current.set(row.id, element); else buttons.current.delete(row.id); }}
                    onClick={() => setSelection(row.id)}>{row.label}</button>
                  {row.count ? <span className="assembly-count">{row.count}</span> : null}
                </div>
              </th>
              <td>{row.description}</td><td>{row.manufacturer}</td><td>{row.mpn}</td><td>{row.quantity}</td>
              <td>{row.included ? <span className="assembly-included">Factory included</span> : row.bomItem ?
                <button type="button" className="assembly-link" title={`Locate BOM item ${row.bomItem}`} onClick={() => showBom(row.bomItem!)}>#{row.bomItem}</button> : null}</td>
              <td>
                {row.color && <span className="assembly-color"><WireColorSwatch code={row.color} />{getWireColorDisplay(row.color)}</span>}
                {row.details?.length ? <span className="assembly-detail">{row.details.join(" · ")}</span> : null}
                {(searching || selection === row.id) && row.extended?.length ? <span className="assembly-detail">{row.extended.join("\n")}</span> : null}
                {row.related?.length ? <span className="assembly-references">{row.related.map(({ id, label }) =>
                  <button type="button" key={JSON.stringify([id, label])} className="assembly-link" onClick={event => { event.stopPropagation(); locate(id); }}>{label}</button>)}</span> : null}
              </td>
              <td className="assembly-comment">{row.comments}</td>
            </tr>;
          })}
          {!filtered.children?.length && <tr><td colSpan={8}>{root.children?.length ? "No components match." : "This harness has no components."}</td></tr>}
        </tbody>
      </table>
    </div>
    {pageCount > 1 && <footer className="assembly-pagination" aria-label="Assembly pages">
      <button type="button" className="secondary-button" disabled={currentPage === 0} onClick={() => {
        setPage(currentPage - 1); if (scroller.current) scroller.current.scrollTop = 0;
      }}>Previous</button>
      <span>{first + 1}–{Math.min(first + PAGE_SIZE, shown.length)} of {shown.length}</span>
      <button type="button" className="secondary-button" disabled={currentPage + 1 >= pageCount} onClick={() => {
        setPage(currentPage + 1); if (scroller.current) scroller.current.scrollTop = 0;
      }}>Next</button>
    </footer>}
  </section>;
}, (previous, next) => !previous.visible && !next.visible);
