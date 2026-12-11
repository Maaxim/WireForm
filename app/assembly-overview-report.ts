import { groupAssemblyReportAccessories, indexAssemblyRows, type AssemblyRow } from "./assembly-overview.ts";

export interface ReportAssemblyLine {
  label: string;
  description?: string;
  color?: string;
  facts: string[];
  depth: number;
}

export interface ReportAssemblyComponent {
  heading: ReportAssemblyLine;
  children: ReportAssemblyLine[];
}

/** Project the shared tree into the ordered, printable subset used by both reports. */
export function buildAssemblyOverviewReport(root: AssemblyRow): ReportAssemblyComponent[] {
  const { rows } = indexAssemblyRows(root);
  const line = (row: AssemblyRow, depth: number, label = row.label): ReportAssemblyLine => {
    const facts = row.included ? ["Factory included"] : row.bomItem ? [`Item #${row.bomItem}`] : [];
    if (row.componentId && row.category !== "connectors") {
      if (row.children?.some(child => child.kind === "shield")) facts.push("Shielded");
      const connectors = new Set((row.related ?? []).flatMap(ref => {
        const target = rows.get(ref.id);
        return target?.componentId && target.category === "connectors" ? [target.label] : [];
      }));
      if (connectors.size) facts.push([...connectors].join(", "));
    }
    if (row.kind === "accessory") {
      if (!row.included && row.part?.quantity !== undefined && row.quantity) facts.push(row.quantity);
      facts.push(...(row.placements ?? []));
    }
    if (row.kind === "conductor") {
      const sharedParts = new Set((row.related ?? []).flatMap(ref =>
        rows.get(ref.id)?.kind === "accessory" ? [ref.label] : []));
      facts.push(...sharedParts);
    }
    if (!row.componentId && row.pair?.pitch) facts.push(`Pitch ${row.pair.pitch}`);
    const description = row.componentId ? row.description?.trim() : undefined;
    return { label: label.trim() || description || "Component", depth, facts,
      description: description && description !== label ? description : undefined, color: row.color || undefined };
  };
  const childrenOf = (row: AssemblyRow, depth: number): ReportAssemblyLine[] => {
    const children = row.children ?? [];
    const visit = (child: AssemblyRow) => childrenOf(child, depth + 1);
    if (row.kind === "pin" || row.kind === "shield") return [];
    if (row.groupType === "individual-conductors") {
      const dedicated = children.filter(child => child.children?.length || child.related?.some(ref => rows.get(ref.id)?.kind === "accessory"));
      const count = children.length - dedicated.length;
      return [...(count ? [line(row, depth, `Individual conductors (${count})`)] : []),
        ...dedicated.flatMap(child => childrenOf(child, depth))];
    }
    if (row.groupType === "accessories") return groupAssemblyReportAccessories(row.id, children).flatMap(child => childrenOf(child, depth));
    const label = row.kind === "pair" && row.pair?.name ? `Twisted Pair ${row.pair.name}` : row.label;
    // The pair is shown once beneath each affected standalone wire, without nesting its mate.
    const pair = row.componentId && row.pair ? [{
      label: row.pair.name ? `Twisted Pair ${row.pair.name}` : "Twisted pair",
      facts: [row.pair.mate ? `With ${row.pair.mate}` : "", row.pair.pitch ? `Pitch ${row.pair.pitch}` : ""].filter(Boolean),
      depth: depth + 1,
    }] : [];
    const nested = row.kind === "conductor" ? groupAssemblyReportAccessories(row.id, children) : children;
    return [line(row, depth, label), ...pair, ...nested.flatMap(visit)];
  };
  return (root.children ?? []).flatMap(category => (category.children ?? []).map(component => {
    const [heading, ...children] = childrenOf(component, 0);
    return { heading, children };
  }));
}
