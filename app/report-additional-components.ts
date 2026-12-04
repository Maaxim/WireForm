import { flexColumn } from "./report-table-layout.ts";
import { normalizeTerminationPart } from "./model.ts";
import type { buildReportBom } from "./bom.ts";

export function formatAdditionalComponentEntry(
  type: string,
  quantity: number | string,
  unit?: string,
  itemNumber?: number,
) {
  const amount = [String(quantity).trim(), unit?.trim()].filter(Boolean).join(" ");
  const item = itemNumber !== undefined && Number.isSafeInteger(itemNumber) && itemNumber > 0
    ? `Item #${itemNumber}`
    : "";
  return [type.trim(), item, amount].filter(Boolean).join(", ");
}

export function formatDiagramAdditionalComponentEntry(
  type: string,
  quantity: number | string,
  unit?: string,
  itemNumber?: number,
  bomUnit?: string,
) {
  const resolvedUnit = bomUnit?.trim() || unit?.trim() || (Number.isFinite(Number(quantity)) ? "pcs" : "");
  return formatAdditionalComponentEntry(type, quantity, resolvedUnit, itemNumber);
}

export interface ReportDiagramAccessoryItem {
  itemNumber: number;
  unit: string;
}

export interface ReportAdditionalComponentEntry {
  type: string;
  calculatedQuantity: number | string;
  unit: string;
  bomItemNumber?: number;
}

export const ADDITIONAL_COMPONENT_ENTRY_COLUMN = {
  heading: "Component",
  value: (row: ReportAdditionalComponentEntry) =>
    formatAdditionalComponentEntry(row.type, row.calculatedQuantity, row.unit, row.bomItemNumber),
  layout: flexColumn({ flexWeight: 2 }),
};

/** Match serialized diagram accessories, including pin contacts, to the report's BOM. */
export function reportDiagramAccessoryItems(
  components: Record<string, Record<string, unknown>>,
  bom: ReturnType<typeof buildReportBom>,
) {
  const items = new Map<string, (ReportDiagramAccessoryItem | null)[]>();
  for (const [designator, component] of Object.entries(components)) {
    if (!Array.isArray(component.additional_components)) continue;
    items.set(designator, component.additional_components.map((value: unknown) => {
      const part = normalizeTerminationPart(value);
      if (!part || !value || typeof value !== "object") return null;
      const unit = "unit" in value && typeof value.unit === "string" ? value.unit : undefined;
      if ("qty" in value && typeof value.qty === "number" && value.qty <= 0) return null;
      const itemNumber = bom.additionalComponentItemNumber({ ...part, unit });
      return itemNumber === undefined
        ? null
        : { itemNumber, unit: bom.rows[itemNumber - 1].unit };
    }));
  }
  return Object.fromEntries(items);
}
