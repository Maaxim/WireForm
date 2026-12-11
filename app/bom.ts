import {
  CABLE_KINDS,
  CONNECTOR_KINDS,
  type AdditionalComponent,
  type ApprovedPartAlternative,
  type HarnessComponent,
  type HarnessProject,
  type TerminationPart,
} from "./model.ts";
import {
  additionalComponentQuantity,
  parseLengthMeters,
  roundedAdditionalQuantity,
} from "./additional-components.ts";
import {
  canonicalApprovedAlternativeSet,
  componentApprovedAlternatives,
  formatApprovedAlternatives,
} from "./approved-alternatives.ts";
import { hasTerminationPartDetails, isPhysicalTerminationLink } from "./termination.ts";
import { getWireColorDisplay } from "./wire-colors.ts";
import {
  connectorShieldLabel,
  findConnectorShieldTermination,
} from "./connector-shields.ts";
import { getEffectiveBundleConductorLength } from "./bundle-conductors.ts";
import { requireValidPurchasedAssemblies, isFactoryConnectorLock } from "./purchased-assemblies.ts";

export interface BomRow {
  category: string;
  manufacturer: string;
  mpn: string;
  description: string;
  quantity: number;
  unit: string;
  designators: string[];
  notes: string;
  comments?: string;
  approvedAlternatives?: BomApprovedAlternative[];
}

export type BomApprovedAlternative = Pick<
  ApprovedPartAlternative,
  "manufacturer" | "mpn" | "note"
>;

interface BomContribution extends Omit<BomRow, "comments"> {
  identityDescription: string;
  variantKey?: string;
  comments?: Array<string | undefined>;
}

interface AggregatedContribution {
  category: string;
  manufacturer: string;
  mpn: string;
  unit: string;
  quantity: number;
  descriptions: Set<string>;
  designators: Set<string>;
  notes: Set<string>;
  comments: Map<string, Set<string>>;
  approvedAlternatives?: BomApprovedAlternative[];
}

const CSV_COLUMNS = [
  "Item",
  "Category",
  "Manufacturer",
  "MPN",
  "Description",
  "Qty",
  "Unit",
  "Designators",
  "Approved Alternatives",
  "Notes",
  "Comments",
] as const;
function clean(value: string | undefined) {
  return value?.trim() ?? "";
}

function compareText(left: string, right: string) {
  const leftFolded = left.toLowerCase();
  const rightFolded = right.toLowerCase();
  if (leftFolded < rightFolded) return -1;
  if (leftFolded > rightFolded) return 1;
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareNumericTokens(left: string, right: string) {
  const normalizedLeft = left.replace(/^0+(?=\d)/, "");
  const normalizedRight = right.replace(/^0+(?=\d)/, "");
  if (normalizedLeft.length !== normalizedRight.length) {
    return normalizedLeft.length - normalizedRight.length;
  }
  const comparison = compareText(normalizedLeft, normalizedRight);
  return comparison || left.length - right.length;
}

export function naturalCompare(left: string, right: string) {
  const leftTokens = left.match(/\d+|\D+/g) ?? [left];
  const rightTokens = right.match(/\d+|\D+/g) ?? [right];
  const length = Math.max(leftTokens.length, rightTokens.length);
  for (let index = 0; index < length; index += 1) {
    const leftToken = leftTokens[index];
    const rightToken = rightTokens[index];
    if (leftToken === undefined) return -1;
    if (rightToken === undefined) return 1;
    const bothNumeric = /^\d+$/.test(leftToken) && /^\d+$/.test(rightToken);
    const comparison = bothNumeric
      ? compareNumericTokens(leftToken, rightToken)
      : compareText(leftToken, rightToken);
    if (comparison) return comparison;
  }
  return 0;
}

function roundedQuantity(value: number) {
  return roundedAdditionalQuantity(value);
}

function componentCategory(component: HarnessComponent) {
  const categories: Record<HarnessComponent["kind"], string> = {
    connector: "Connector",
    splice: "Splice",
    junction: "Junction",
    cable: "Cable",
    wire: "Wire",
    bundle: "Bundle wire",
  };
  return categories[component.kind];
}

function componentDescription(component: HarnessComponent, colorCode?: string) {
  const name = clean(component.name) || componentCategory(component);
  const gauge = CABLE_KINDS.includes(component.kind)
    ? clean(component.gauge)
    : "";
  const colorCodeValue =
    colorCode ?? (component.kind === "wire" ? component.colors[0] : "");
  const color = clean(colorCodeValue)
    ? getWireColorDisplay(colorCodeValue)
    : "";
  const details = [gauge, color].filter(Boolean);
  return details.length ? `${name} (${details.join(", ")})` : name;
}

export { parseLengthMeters } from "./additional-components.ts";

function baseComponentContribution(
  component: HarnessComponent,
): BomContribution {
  const description = componentDescription(component);
  const approvedAlternatives = componentApprovedAlternatives(component).map(
    ({ manufacturer, mpn, note }) => ({ manufacturer, mpn, note }),
  );
  return {
    category: componentCategory(component),
    manufacturer: clean(component.manufacturer),
    mpn: clean(component.mpn),
    description,
    identityDescription: description,
    quantity: 1,
    unit: "pcs",
    designators: clean(component.designator) ? [clean(component.designator)] : [],
    notes: clean(component.notes),
    comments: [component.comments],
    ...(approvedAlternatives?.length ? { approvedAlternatives } : {}),
  };
}

function cableContribution(
  component: HarnessComponent,
  modeledLength = component.length,
  colorCode?: string,
): BomContribution {
  const base = baseComponentContribution(component);
  const description = componentDescription(component, colorCode);
  const meters = parseLengthMeters(modeledLength);
  const variantKey =
    component.kind === "bundle"
      ? JSON.stringify([clean(component.gauge), clean(colorCode).toUpperCase()])
      : undefined;
  if (meters === undefined) {
    const rawLength = clean(modeledLength);
    return {
      ...base,
      description,
      identityDescription: description,
      ...(variantKey ? { variantKey } : {}),
      notes: [
        base.notes,
        rawLength
          ? `Unrecognized modeled length: ${rawLength}`
          : "Modeled length is missing",
      ]
        .filter(Boolean)
        .join("; "),
    };
  }
  return {
    ...base,
    description,
    identityDescription: description,
    ...(variantKey ? { variantKey } : {}),
    quantity: roundedQuantity(meters),
    unit: "m",
  };
}

function cableContributions(component: HarnessComponent): BomContribution[] {
  if (component.kind !== "bundle") return [cableContribution(component)];
  return Array.from({ length: component.wireCount }, (_, index) => bundleConductorContribution(component, index));
}

function bundleConductorContribution(component: HarnessComponent, index: number) {
  const conductorId = component.conductorIds[index];
  return cableContribution(component,
    conductorId ? getEffectiveBundleConductorLength(component, conductorId) : component.length,
    component.colors[index] ?? "");
}

function partContribution(
  part: TerminationPart,
  defaultCategory: string,
  quantity: number,
  designators: string[],
  terminationComments?: string,
): BomContribution {
  const category = clean(part.type) || defaultCategory;
  const description = clean(part.subtype) || category;
  return {
    category,
    manufacturer: clean(part.manufacturer),
    mpn: clean(part.mpn) || clean(part.pn),
    description,
    identityDescription: description,
    quantity,
    unit: "pcs",
    designators,
    notes: "",
    comments: [part.comments, terminationComments],
  };
}

function additionalContribution(
  project: HarnessProject,
  component: HarnessComponent,
  additional: AdditionalComponent,
): BomContribution | undefined {
  const quantity = additionalComponentQuantity(project, component, additional);
  if (quantity === undefined) return undefined;
  const contribution = partContribution(
    additional,
    "Additional component",
    quantity,
    clean(component.designator) ? [clean(component.designator)] : [],
  );
  return {
    ...contribution,
    unit: clean(additional.unit) || "pcs",
    notes: clean(additional.notes),
  };
}

function assemblyContribution(component: HarnessComponent): BomContribution {
  const data = component.purchasedAssembly!;
  return { category: "Purchased Cable Assembly", manufacturer: clean(data.manufacturer), mpn: clean(data.mpn),
    description: clean(data.description), identityDescription: clean(data.description), quantity: 1, unit: "pcs",
    designators: [component.designator], notes: "", comments: [component.comments, data.comments],
    approvedAlternatives: data.approvedAlternatives?.map(({ manufacturer, mpn, note }) => ({ manufacturer, mpn, note })) };
}

function terminationReference(
  project: HarnessProject,
  link: HarnessProject["links"][number],
) {
  const port = [link.from, link.to].find((endpoint) => {
    const component = project.components.find(
      (candidate) => candidate.id === endpoint.nodeId,
    );
    return Boolean(
      component &&
        CONNECTOR_KINDS.includes(component.kind) &&
        (endpoint.portId.startsWith("pin:") ||
          endpoint.portId.startsWith("connector-shield:")),
    );
  });
  if (!port) return "";
  const connector = project.components.find(
    (component) => component.id === port.nodeId,
  );
  if (!connector) return "";
  const shield = findConnectorShieldTermination(connector, port.portId);
  return `${clean(connector.designator)}:${
    shield ? connectorShieldLabel(shield) : port.portId.slice("pin:".length)
  }`;
}

function groupingKey(contribution: BomContribution) {
  const identity = contribution.mpn
    ? ["part", contribution.manufacturer, contribution.mpn]
    : [
        "description",
        contribution.manufacturer,
        contribution.identityDescription,
      ];
  return JSON.stringify([
    contribution.category,
    ...identity,
    contribution.variantKey ?? "",
    contribution.unit,
    canonicalApprovedAlternativeSet(contribution.approvedAlternatives),
  ]);
}

export function bomPartIdentity(part: TerminationPart & { unit?: string }, category: string) {
  const contribution = partContribution(part, category, 1, []);
  contribution.unit = clean(part.unit) || "pcs";
  return groupingKey(contribution);
}

function addComments(group: AggregatedContribution, contribution: BomContribution) {
  for (const raw of contribution.comments ?? []) {
    const comment = clean(raw).replace(/\r\n?/g, "\n");
    if (!comment) continue;
    const designators = group.comments.get(comment) ?? new Set<string>();
    for (const designator of contribution.designators) if (designator) designators.add(designator);
    group.comments.set(comment, designators);
  }
}

function formatComments(group: AggregatedContribution) {
  return [...group.comments].map(([comment, sources]) => ({
    comment, sources: [...sources].sort(naturalCompare).join(", "),
    showSources: sources.size > 0 && (group.comments.size > 1 || sources.size !== group.designators.size),
  })).sort((left, right) => naturalCompare(left.sources, right.sources) || naturalCompare(left.comment, right.comment))
    .map(({ comment, sources, showSources }) => showSources ? `${sources}: ${comment}` : comment).join("\n\n");
}

function aggregateContributions(
  contributions: BomContribution[],
  rowsByKey?: Map<string, BomRow>,
) {
  const grouped = new Map<string, AggregatedContribution>();
  for (const contribution of contributions) {
    if (!Number.isFinite(contribution.quantity) || contribution.quantity <= 0) {
      continue;
    }
    const key = groupingKey(contribution);
    const existing = grouped.get(key);
    if (existing) {
      existing.quantity = roundedQuantity(
        existing.quantity + contribution.quantity,
      );
      if (contribution.description) {
        existing.descriptions.add(contribution.description);
      }
      contribution.designators.forEach((value) =>
        existing.designators.add(value),
      );
      if (contribution.notes) existing.notes.add(contribution.notes);
      addComments(existing, contribution);
      continue;
    }
    const group: AggregatedContribution = {
      category: contribution.category,
      manufacturer: contribution.manufacturer,
      mpn: contribution.mpn,
      unit: contribution.unit,
      quantity: roundedQuantity(contribution.quantity),
      descriptions: new Set(
        contribution.description ? [contribution.description] : [],
      ),
      designators: new Set(contribution.designators.filter(Boolean)),
      notes: new Set(contribution.notes ? [contribution.notes] : []),
      comments: new Map(),
      ...(contribution.approvedAlternatives?.length
        ? {
            approvedAlternatives: structuredClone(
              contribution.approvedAlternatives,
            ),
          }
        : {}),
    };
    addComments(group, contribution);
    grouped.set(key, group);
  }
  return [...grouped].map(([key, group]) => {
    const comments = formatComments(group);
    const row: BomRow = {
      category: group.category,
      manufacturer: group.manufacturer,
      mpn: group.mpn,
      description: [...group.descriptions].sort(naturalCompare).join(" / "),
      quantity: group.quantity,
      unit: group.unit,
      designators: [...group.designators].sort(naturalCompare),
      notes: [...group.notes].sort(naturalCompare).join("; "),
      ...(comments ? { comments } : {}),
      ...(group.approvedAlternatives?.length
        ? { approvedAlternatives: group.approvedAlternatives }
        : {}),
    };
    rowsByKey?.set(key, row);
    return row;
  });
}

export function sortBomRows(rows: BomRow[]) {
  return [...rows].sort((left, right) => {
    for (const [leftValue, rightValue] of [
      [left.category, right.category],
      [left.manufacturer, right.manufacturer],
      [left.mpn, right.mpn],
      [left.description, right.description],
      [
        formatApprovedAlternatives(left.approvedAlternatives),
        formatApprovedAlternatives(right.approvedAlternatives),
      ],
      [left.unit, right.unit],
      [left.designators.join("\0"), right.designators.join("\0")],
    ]) {
      const comparison = naturalCompare(leftValue, rightValue);
      if (comparison) return comparison;
    }
    return 0;
  });
}

function buildProcurementRows(
  project: HarnessProject,
  omittedSubgraphOnly = false,
  rowsByKey?: Map<string, BomRow>,
) {
  const assembly = requireValidPurchasedAssemblies(project);
  const contributions: BomContribution[] = [];
  for (const component of project.components) {
    if (omittedSubgraphOnly && !assembly.parentIds.has(component.id) && !assembly.connectorIds.has(component.id)) continue;
    if (assembly.parentIds.has(component.id)) {
      contributions.push(assemblyContribution(component));
    } else if (!assembly.connectorIds.has(component.id)) contributions.push(
      ...(CABLE_KINDS.includes(component.kind)
        ? cableContributions(component)
        : [baseComponentContribution(component)]),
    );
    for (const additional of component.additionalComponents ?? []) {
      if (assembly.connectorIds.has(component.id) && isFactoryConnectorLock(component, additional.type)) continue;
      const contribution = additionalContribution(
        project,
        component,
        additional,
      );
      if (contribution) contributions.push(contribution);
    }
  }

  for (const link of project.links) {
    if (assembly.factoryLinkIds.has(link.id)) continue;
    if (omittedSubgraphOnly && ![link.from, link.to].some(port => assembly.parentIds.has(port.nodeId))) continue;
    if (!isPhysicalTerminationLink(project, link)) continue;
    const reference = terminationReference(project, link);
    const designators = reference ? [reference] : [];
    if (hasTerminationPartDetails(link.termination?.contact)) {
      contributions.push(
        partContribution(
          link.termination.contact,
          "Crimp contact",
          1,
          designators,
          link.termination.comments,
        ),
      );
    }
    if (hasTerminationPartDetails(link.termination?.seal)) {
      contributions.push(
        partContribution(
          link.termination.seal,
          "Wire seal",
          1,
          designators,
          link.termination.comments,
        ),
      );
    }
    const connectorEndpoint = [link.from, link.to].find((endpoint) =>
      endpoint.portId.startsWith("connector-shield:"),
    );
    const connector = connectorEndpoint
      ? project.components.find((component) => component.id === connectorEndpoint.nodeId)
      : undefined;
    const shieldTermination = connectorEndpoint
      ? findConnectorShieldTermination(connector, connectorEndpoint.portId)
      : undefined;
    if (
      shieldTermination &&
      (clean(shieldTermination.manufacturer) || clean(shieldTermination.mpn))
    ) {
      contributions.push(
        partContribution(
          {
            type: "Connector shield termination",
            manufacturer: shieldTermination.manufacturer,
            mpn: shieldTermination.mpn,
            comments: shieldTermination.comments,
          },
          "Connector shield termination",
          1,
          designators,
          link.termination?.comments,
        ),
      );
    }
  }

  return sortBomRows(aggregateContributions(contributions, rowsByKey));
}

export function buildBomRows(project: HarnessProject) {
  return buildProcurementRows(project);
}

/** Reuse the native BOM's actual grouping keys and final row order for report citations. */
export function buildReportBom(project: HarnessProject) {
  const rowsByKey = new Map<string, BomRow>();
  const rows = buildProcurementRows(project, false, rowsByKey);
  const itemNumbers = new Map(rows.map((row, index) => [row, index + 1]));
  const itemNumber = (key: string) => {
    const row = rowsByKey.get(key);
    return row && itemNumbers.get(row);
  };
  return {
    rows,
    additionalComponentItemNumber(part: TerminationPart & { unit?: string }) {
      return itemNumber(bomPartIdentity(part, "Additional component"));
    },
    partItemNumber(part: TerminationPart, defaultCategory: string) {
      return itemNumber(bomPartIdentity(part, defaultCategory));
    },
    componentItemNumber(component: HarnessComponent, conductorIndex?: number) {
      if (component.kind === "bundle" && component.procurementType !== "purchasedAssembly" && conductorIndex === undefined) return undefined;
      const contribution = component.procurementType === "purchasedAssembly" ? assemblyContribution(component)
        : component.kind === "bundle" ? bundleConductorContribution(component, conductorIndex!)
        : CABLE_KINDS.includes(component.kind) ? cableContribution(component) : baseComponentContribution(component);
      return itemNumber(groupingKey(contribution));
    },
  };
}

/** Standard WireViz additional_bom_items for the removed manufacturing subgraph.
 * Uses the same contributions/quantities as the native BOM, not a second policy. */
export function buildPurchasedAssemblyBomItems(project: HarnessProject) {
  if (!project.components.some(component => component.procurementType === "purchasedAssembly")) return [];
  return buildProcurementRows(project, true).map(row => ({
    description: row.description || row.category, qty: row.quantity, unit: row.unit,
    manufacturer: row.manufacturer, mpn: row.mpn, designators: row.designators,
  }));
}

export function formatBomQuantity(quantity: number) {
  return roundedQuantity(quantity).toString();
}

function escapeCsvField(value: string | number) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function serializeBomCsv(rows: BomRow[]) {
  const lines = [CSV_COLUMNS.join(",")];
  sortBomRows(rows).forEach((row, index) => {
    lines.push(
      [
        index + 1,
        row.category,
        row.manufacturer,
        row.mpn,
        row.description,
        formatBomQuantity(row.quantity),
        row.unit,
        [...row.designators].sort(naturalCompare).join(", "),
        formatApprovedAlternatives(row.approvedAlternatives),
        row.notes,
        row.comments ?? "",
      ]
        .map(escapeCsvField)
        .join(","),
    );
  });
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function bomFilenameForTitle(title: string) {
  const cleanTitle = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${cleanTitle || "wireform-harness"}.bom.csv`;
}
