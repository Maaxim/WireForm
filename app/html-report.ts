import {
  buildReportBom,
  formatBomQuantity,
  naturalCompare,
  sortBomRows,
  type BomApprovedAlternative,
  type BomRow,
} from "./bom.ts";
import { buildAssemblyOverview } from "./assembly-overview.ts";
import { buildAssemblyOverviewReport, type ReportAssemblyComponent, type ReportAssemblyLine } from "./assembly-overview-report.ts";
import {
  additionalComponentModeLabel,
  additionalComponentQuantity,
  formatAdditionalComponentPlacement,
} from "./additional-components.ts";
import {
  componentApprovedAlternatives,
  formatApprovedAlternatives,
} from "./approved-alternatives.ts";
import {
  CABLE_KINDS,
  CONNECTOR_KINDS,
  isHarnessImageDataUrl,
  type HarnessComponent,
  type HarnessImage,
  type HarnessProject,
  type TerminationPart,
  type TopologyLink,
} from "./model.ts";
import {
  connectorShieldLabel,
  findConnectorShieldTermination,
} from "./connector-shields.ts";
import {
  compactWireTermination,
  hasTerminationPartDetails,
  isPhysicalTerminationLink,
} from "./termination.ts";
import {
  getWireColorCssBackground,
  getWireColorDisplay,
} from "./wire-colors.ts";
import { addTwistedPairAnnotations } from "./diagram-annotations.ts";
import { formatTwistPitchMm } from "./twist-pitch.ts";
import {
  findTwistedPairForBundleConductor,
  findTwistedPairForWire,
  getTwistedPairMemberDisplay,
  resolveTwistedPairMember,
  sameTwistedPairMember,
} from "./twisted-pair.ts";
import {
  getConnectorPinLabel,
  getConductorSignal,
} from "./pin-labels.ts";
import {
  buildConnectionMappingRows,
  CONNECTION_MAPPING_TWISTED_PAIR_COLUMN,
  type ReportConnectionMappingRow,
} from "./connection-mapping.ts";
import {
  colorColumn,
  compactColumn,
  contentColumn,
  flexColumn,
  reportColumnClassNames,
  type ReportColumnLayout,
} from "./report-table-layout.ts";
import { getEffectiveBundleConductorLength } from "./bundle-conductors.ts";
import { buildHarnessSchematicScene, renderSchematicSvg, SCHEMATIC_LOCATION_NOTE, type HarnessSchematicScene } from "./schematic-scene.ts";
import type { PlacedSchematicAnnotation } from "./schematic-scene.ts";
import { buildHarnessAssemblyDrawing, type AssemblyDrawingSheet } from "./assembly-drawing.ts";
import { shouldIncludeAssemblyOverview, shouldIncludeHarnessAssemblyDrawing, shouldIncludeHarnessSchematic, shouldIncludeRevisionHistory, type ReportExportOptions } from "./report-export-options.ts";
import { buildReportRevisionHistory, REVISION_HISTORY_COLUMNS, type ReportRevisionHistoryEntry } from "./revision-history-report.ts";
import { requireValidPurchasedAssemblies, manufacturingProject, isFactoryConnectorLock } from "./purchased-assemblies.ts";
import { addPurchasedAssemblyCallouts, addPurchasedAssemblyDiagramSvg, buildPurchasedAssemblyReport, PURCHASED_ASSEMBLY_COLUMNS, type ReportPurchasedAssembly } from "./purchased-assembly-report.ts";
import {
  ADDITIONAL_COMPONENT_ENTRY_COLUMN,
  type ReportAdditionalComponentEntry,
} from "./report-additional-components.ts";

export interface ReportProjectMetadata {
  title: string;
  revision: string;
  company: string;
  notes: string;
}

export interface ReportPin {
  pin: string;
  label: string;
  signal: string;
  wireConductor: string;
  color: string;
}

export interface ReportConnector {
  designator: string;
  kind: string;
  name: string;
  manufacturer: string;
  mpn: string;
  supplier: string;
  supplierPn: string;
  pinCount: number;
  notes: string;
  compact: boolean;
  photo?: {
    dataUrl: string;
    alt: string;
    width: number;
    height: number;
  };
  pins: ReportPin[];
  shieldTerminations: ReportConnectorShieldTermination[];
  additionalComponents: ReportConnectorAdditionalComponent[];
  approvedAlternatives: BomApprovedAlternative[];
}

export interface ReportConnectorShieldTermination {
  label: string;
  connectedTo: string;
}

export interface ReportConnectorAdditionalComponent extends ReportAdditionalComponentEntry {
  manufacturer: string;
  mpn: string;
  description: string;
  baseQuantity: number;
  quantityMode: string;
  notes: string;
}

export interface ReportCable {
  designator: string;
  kind: string;
  manufacturer: string;
  mpn: string;
  description: string;
  length: string;
  conductorCount: number;
  gauge: string;
  color: string;
  notes: string;
  twistedPair: string;
  conductors: ReportConductor[];
  additionalComponents: ReportCableAdditionalComponent[];
  approvedAlternatives: BomApprovedAlternative[];
}

export interface ReportConductor {
  number: number;
  label: string;
  color: string;
  gauge: string;
  length: string;
  twistedPair: string;
}

export interface ReportTwistedPair {
  designator: string;
  wireA: string;
  wireAColor: string;
  wireB: string;
  wireBColor: string;
  pitch: string;
  direction: string;
  notes: string;
}

export interface ReportCableAdditionalComponent extends ReportAdditionalComponentEntry {
  manufacturer: string;
  mpn: string;
  description: string;
  baseQuantity: number;
  quantityMode: string;
  placement: string;
}

export interface ReportTermination {
  connector: string;
  pin: string;
  pinLabel: string;
  cable: string;
  conductor: string;
  signal: string;
  contactManufacturer: string;
  contactMpn: string;
  sealPn: string;
  stripLength: string;
  tooling: string;
  notes: string;
}

export interface ReportHarnessImage {
  id: string;
  dataUrl: string;
  mimeType: HarnessImage["mimeType"];
  originalFilename: string;
  title: string;
  caption: string;
  width: number;
  height: number;
}

export interface HarnessReportModel {
  purchasedAssemblies?: ReportPurchasedAssembly[];
  assemblyAccessories?: Pick<ReportCable, "designator" | "additionalComponents">[];
  project: ReportProjectMetadata;
  revisionHistory: ReportRevisionHistoryEntry[];
  diagramSvg: string;
  schematic: HarnessSchematicScene;
  connectionMapping: ReportConnectionMappingRow[];
  connectors: ReportConnector[];
  cables: ReportCable[];
  twistedPairs: ReportTwistedPair[];
  terminations: ReportTermination[];
  bomRows: BomRow[];
  assemblyOverview: ReportAssemblyComponent[];
  assemblyDrawing: AssemblyDrawingSheet[];
  harnessImages: ReportHarnessImage[];
}

interface PhysicalLinkContext {
  connector: HarnessComponent;
  connectorPortId: string;
  cable: HarnessComponent;
  cablePortId: string;
  link: TopologyLink;
}

const SAFE_IMAGE_DATA_URL =
  /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=\s]+$/;

function clean(value: string | undefined) {
  return value?.trim() ?? "";
}

function buildHarnessImages(project: HarnessProject): ReportHarnessImage[] {
  return (project.harnessImages ?? []).flatMap((image) => {
    if (!isHarnessImageDataUrl(image.dataUrl)) return [];
    return [
      {
        id: image.id,
        dataUrl: image.dataUrl,
        mimeType: image.mimeType,
        originalFilename: clean(image.originalFilename),
        title: clean(image.title),
        caption: clean(image.caption),
        width: image.width,
        height: image.height,
      },
    ];
  });
}

function portOrdinal(portId: string) {
  const match = /^(?:pin|wire):(\d+)$/.exec(portId);
  return match ? Number(match[1]) : undefined;
}

function partNumber(part: TerminationPart | undefined) {
  return clean(part?.mpn) || clean(part?.pn);
}

function physicalLinkContext(
  project: HarnessProject,
  link: TopologyLink,
): PhysicalLinkContext | undefined {
  if (!isPhysicalTerminationLink(project, link)) return undefined;
  const from = project.components.find((item) => item.id === link.from.nodeId);
  const to = project.components.find((item) => item.id === link.to.nodeId);
  if (!from || !to) return undefined;
  if (CONNECTOR_KINDS.includes(from.kind)) {
    return {
      connector: from,
      connectorPortId: link.from.portId,
      cable: to,
      cablePortId: link.to.portId,
      link,
    };
  }
  return {
    connector: to,
    connectorPortId: link.to.portId,
    cable: from,
    cablePortId: link.from.portId,
    link,
  };
}

function conductorLabel(cable: HarnessComponent, portId: string) {
  if (portId === "shield") return "Shield";
  const ordinal = portOrdinal(portId);
  if (!ordinal) return portId;
  const label = clean(cable.wireLabels[ordinal - 1]);
  return label ? `${ordinal} · ${label}` : String(ordinal);
}

function connectionLabel(
  component: HarnessComponent | undefined,
  portId: string,
) {
  if (!component) return "";
  if (portId === "shield") return `${component.designator}:shield`;
  const ordinal = portOrdinal(portId);
  return ordinal ? `${component.designator}:${ordinal}` : component.designator;
}

function uniqueNatural(values: string[]) {
  return [...new Set(values.filter(Boolean))].sort(naturalCompare);
}

function pinRows(
  project: HarnessProject,
  connector: HarnessComponent,
): ReportPin[] {
  return Array.from({ length: connector.pinCount }, (_, index) => index + 1)
    .flatMap((pin) => {
      const contexts = project.links
        .map((link) => physicalLinkContext(project, link))
        .filter(
          (context): context is PhysicalLinkContext =>
            Boolean(
              context &&
                context.connector.id === connector.id &&
                context.connectorPortId === `pin:${pin}`,
            ),
        )
        .sort((left, right) => {
          const cableOrder = naturalCompare(
            left.cable.designator,
            right.cable.designator,
          );
          return (
            cableOrder ||
            naturalCompare(left.cablePortId, right.cablePortId) ||
            naturalCompare(left.link.id, right.link.id)
          );
        });
      const label = getConnectorPinLabel(connector, pin);
      if (!contexts.length) {
        return [
          {
            pin: String(pin),
            label,
            signal: "",
            wireConductor: "",
            color: "",
          },
        ];
      }
      return contexts.map(({ cable, cablePortId }) => {
        const conductor = portOrdinal(cablePortId);
        return {
          pin: String(pin),
          label,
          signal: getConductorSignal(cable, cablePortId),
          wireConductor:
            cable.kind === "wire"
              ? cable.designator
              : cablePortId === "shield"
                ? `${cable.designator} / shield`
                : conductor
                  ? `${cable.designator} / cond. ${conductor}`
                  : cable.designator,
          color: conductor ? clean(cable.colors[conductor - 1]) : "",
        };
      });
    });
}

function safePhoto(component: HarnessComponent) {
  const photo = component.photo;
  if (!photo || !SAFE_IMAGE_DATA_URL.test(photo.dataUrl)) return undefined;
  return {
    dataUrl: photo.dataUrl,
    alt: clean(photo.alt),
    width: photo.width,
    height: photo.height,
  };
}

type ReportBom = ReturnType<typeof buildReportBom>;

function additionalComponentEntry(
  project: HarnessProject,
  owner: HarnessComponent,
  part: NonNullable<HarnessComponent["additionalComponents"]>[number],
  bom: ReportBom,
): ReportAdditionalComponentEntry {
  const quantity = additionalComponentQuantity(project, owner, part);
  const bomItemNumber = quantity !== undefined && quantity > 0
    ? bom.additionalComponentItemNumber(part)
    : undefined;
  return {
    type: part.type ?? "",
    calculatedQuantity: quantity ?? "Unavailable",
    unit: part.unit ?? "",
    ...(bomItemNumber === undefined ? {} : { bomItemNumber }),
  };
}

function buildConnectors(project: HarnessProject, bom: ReportBom, include: (component: HarnessComponent) => boolean): ReportConnector[] {
  return project.components
    .filter(include)
    .filter((component) => CONNECTOR_KINDS.includes(component.kind))
    .sort((left, right) => naturalCompare(left.designator, right.designator))
    .map((component) => {
      const photo = safePhoto(component);
      const additionalComponents = (component.additionalComponents ?? []).map(
        (additional) => ({
          ...additionalComponentEntry(project, component, additional, bom),
          manufacturer: additional.manufacturer ?? "",
          mpn: additional.mpn ?? additional.pn ?? "",
          description: additional.subtype ?? "",
          baseQuantity: additional.qty ?? 1,
          quantityMode: additionalComponentModeLabel(additional.qtyMultiplier),
          notes: additional.notes ?? "",
        }),
      );
      const approvedAlternatives = componentApprovedAlternatives(component).map(
        ({ manufacturer, mpn, note }) => ({ manufacturer, mpn, note }),
      );
      const shieldTerminations = (component.shieldTerminations ?? []).map(
        (termination) => {
          const portId = `connector-shield:${termination.id}`;
          const connectedTo = project.links
            .flatMap((link) => {
              const own = [link.from, link.to].find(
                (port) => port.nodeId === component.id && port.portId === portId,
              );
              if (!own) return [];
              const other = own === link.from ? link.to : link.from;
              return [connectionLabel(
                project.components.find((candidate) => candidate.id === other.nodeId),
                other.portId,
              )];
            })
            .sort(naturalCompare)
            .join(", ");
          return {
            label: connectorShieldLabel(termination),
            connectedTo,
          };
        },
      );
      return {
        designator: component.designator,
        kind: component.kind,
        name: component.name,
        manufacturer: component.manufacturer,
        mpn: component.mpn,
        supplier: component.supplier,
        supplierPn: component.spn,
        pinCount: component.pinCount,
        notes: component.notes,
        compact:
          component.pinCount === 1 &&
          !photo &&
          !clean(component.supplier) &&
          !clean(component.spn) &&
          !clean(component.notes) &&
          !additionalComponents.length &&
          !approvedAlternatives.length &&
          !shieldTerminations.length,
        ...(photo ? { photo } : {}),
        pins: pinRows(project, component),
        shieldTerminations,
        additionalComponents,
        approvedAlternatives,
      };
    });
}

function buildCables(project: HarnessProject, bom: ReportBom, include: (component: HarnessComponent) => boolean = () => true): ReportCable[] {
  return project.components
    .filter(include)
    .filter((component) => CABLE_KINDS.includes(component.kind))
    .sort((left, right) => naturalCompare(left.designator, right.designator))
    .map((component) => {
      const ends: Record<"left" | "right", string[]> = {
        left: [],
        right: [],
      };
      for (const link of project.links) {
        const own =
          link.from.nodeId === component.id
            ? link.from
            : link.to.nodeId === component.id
              ? link.to
              : undefined;
        if (!own) continue;
        const other = own === link.from ? link.to : link.from;
        const otherComponent = project.components.find(
          (candidate) => candidate.id === other.nodeId,
        );
        ends[own.side].push(connectionLabel(otherComponent, other.portId));
      }
      const fromEnd = uniqueNatural(
        ends.left.map((value) => value.split(":", 1)[0]),
      ).join(", ");
      const toEnd = uniqueNatural(
        ends.right.map((value) => value.split(":", 1)[0]),
      ).join(", ");
      const pair = findTwistedPairForWire(project, component.id);
      const ownMember = { kind: "wire" as const, wireId: component.id };
      const counterpart = pair?.members.find(
        (member) => !sameTwistedPairMember(member, ownMember),
      );
      return {
        designator: component.designator,
        kind: component.kind,
        manufacturer: component.manufacturer,
        mpn: component.mpn,
        description: component.name,
        length: component.kind === "bundle" ? "" : component.length,
        conductorCount: component.wireCount,
        gauge: component.gauge,
        color: component.kind === "wire" ? clean(component.colors[0]) : "",
        notes: component.notes,
        twistedPair: pair
          ? `${pair.designator || "Twisted pair"}${counterpart ? ` / ${getTwistedPairMemberDisplay(project, counterpart)}` : " / missing member"}`
          : "",
        conductors: Array.from(
          { length: component.wireCount },
          (_, conductorIndex) => {
            const conductorId = component.conductorIds?.[conductorIndex];
            const conductorPair =
              component.kind === "bundle" && conductorId
                ? findTwistedPairForBundleConductor(
                    project,
                    component.id,
                    conductorId,
                  )
                : undefined;
            const member = conductorId
              ? {
                  kind: "bundle-conductor" as const,
                  bundleId: component.id,
                  conductorId,
                }
              : undefined;
            const other = conductorPair && member
              ? conductorPair.members.find(
                  (candidate) => !sameTwistedPairMember(candidate, member),
                )
              : undefined;
            return {
              number: conductorIndex + 1,
              label: component.wireLabels[conductorIndex] ?? "",
              color: component.colors[conductorIndex] ?? "",
              gauge: component.gauge,
              length:
                component.kind === "bundle" && conductorId
                  ? getEffectiveBundleConductorLength(component, conductorId)
                  : component.length,
              twistedPair: conductorPair
                ? `${conductorPair.designator}${other ? ` / ${getTwistedPairMemberDisplay(project, other)}` : ""}`
                : "",
            };
          },
        ),
        additionalComponents: (component.additionalComponents ?? []).map(
          (additional) => ({
            ...additionalComponentEntry(project, component, additional, bom),
            manufacturer: additional.manufacturer ?? "",
            mpn: additional.mpn ?? additional.pn ?? "",
            description: additional.subtype ?? "",
            baseQuantity: additional.qty ?? 1,
            quantityMode: additionalComponentModeLabel(additional.qtyMultiplier),
            placement: formatAdditionalComponentPlacement(component, additional.placement, fromEnd, toEnd),
          }),
        ),
        approvedAlternatives: componentApprovedAlternatives(component).map(
          ({ manufacturer, mpn, note }) => ({ manufacturer, mpn, note }),
        ),
      };
    });
}

function buildTwistedPairs(project: HarnessProject): ReportTwistedPair[] {
  return [...project.twistedPairs]
    .sort((left, right) => naturalCompare(left.designator, right.designator))
    .map((pair) => {
      const member = (index: number) =>
        resolveTwistedPairMember(project, pair.members[index]);
      const wireA = member(0);
      const wireB = member(1);
      return {
        designator: pair.designator,
        wireA: wireA?.displayName ?? "Missing member",
        wireAColor: wireA?.colorCode ?? "",
        wireB: wireB?.displayName ?? "Missing member",
        wireBColor: wireB?.colorCode ?? "",
        pitch: formatTwistPitchMm(pair.twistPitch),
        direction:
          pair.twistDirection === "S" || pair.twistDirection === "Z"
            ? pair.twistDirection
            : "Unspecified",
        notes: pair.note ?? "",
      };
    });
}

function buildTerminations(project: HarnessProject): ReportTermination[] {
  return project.links
    .map((link) => physicalLinkContext(project, link))
    .filter((context): context is PhysicalLinkContext => Boolean(context))
    .flatMap((context) => {
      const linkTermination = compactWireTermination(context.link.termination);
      const pin = portOrdinal(context.connectorPortId);
      const shieldTermination = findConnectorShieldTermination(
        context.connector,
        context.connectorPortId,
      );
      if (!shieldTermination && !linkTermination?.stripLength && !linkTermination?.tooling && !linkTermination?.notes &&
        !hasTerminationPartDetails(linkTermination?.contact) && !hasTerminationPartDetails(linkTermination?.seal)) return [];
      return [
        {
          connector: context.connector.designator,
          pin: pin
            ? String(pin)
            : connectorShieldLabel(shieldTermination),
          pinLabel: pin
            ? getConnectorPinLabel(context.connector, pin)
            : "",
          cable: context.cable.designator,
          conductor: conductorLabel(context.cable, context.cablePortId),
          signal: getConductorSignal(context.cable, context.cablePortId),
          contactManufacturer:
            clean(shieldTermination?.manufacturer) ||
            clean(linkTermination?.contact?.manufacturer),
          contactMpn:
            clean(shieldTermination?.mpn) || partNumber(linkTermination?.contact),
          sealPn: partNumber(linkTermination?.seal),
          stripLength:
            clean(shieldTermination?.stripLength) ||
            clean(linkTermination?.stripLength),
          tooling: clean(linkTermination?.tooling),
          notes: clean(shieldTermination?.note) || clean(linkTermination?.notes),
        },
      ];
    })
    .sort((left, right) => {
      return (
        naturalCompare(left.connector, right.connector) ||
        naturalCompare(left.pin, right.pin) ||
        naturalCompare(left.cable, right.cable) ||
        naturalCompare(left.conductor, right.conductor)
      );
    });
}

function decodeXmlEntities(value: string) {
  const entity = /&(?:amp|lt|gt|quot|apos|#\d+|#x[\dA-Fa-f]+);/g;
  if (value.replace(entity, "").includes("&")) {
    throw new Error("The generated diagram contains an unsupported XML entity.");
  }
  return value.replace(entity, (match) => {
    if (match === "&amp;") return "&";
    if (match === "&lt;") return "<";
    if (match === "&gt;") return ">";
    if (match === "&quot;") return '"';
    if (match === "&apos;") return "'";
    const hexadecimal = match.startsWith("&#x");
    const number = Number.parseInt(
      match.slice(hexadecimal ? 3 : 2, -1),
      hexadecimal ? 16 : 10,
    );
    if (!Number.isInteger(number) || number <= 0 || number > 0x10ffff) {
      throw new Error("The generated diagram contains an invalid XML entity.");
    }
    return String.fromCodePoint(number);
  });
}

export function escapeHtml(value: string | number) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const SVG_ELEMENTS = new Map(
  [
    "svg",
    "g",
    "title",
    "desc",
    "polygon",
    "polyline",
    "path",
    "ellipse",
    "circle",
    "rect",
    "line",
    "text",
    "tspan",
    "image",
  ].map((name) => [name.toLowerCase(), name]),
);

const SVG_ATTRIBUTES = new Set([
  "xmlns",
  "xml:space",
  "width",
  "height",
  "viewbox",
  "preserveaspectratio",
  "id",
  "class",
  "transform",
  "fill",
  "stroke",
  "stroke-width",
  "stroke-linejoin",
  "stroke-linecap",
  "stroke-dasharray",
  "points",
  "d",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "text-anchor",
  "dominant-baseline",
  "opacity",
  "fill-opacity",
  "stroke-opacity",
  "href",
  "data-pair-id",
]);

function safeSvgHref(value: string) {
  return value.startsWith("#") || SAFE_IMAGE_DATA_URL.test(value);
}

/**
 * Rebuilds generated Graphviz SVG from a small allowlist. Scriptable elements,
 * event handlers, style attributes, foreignObject, and non-data URLs are
 * rejected rather than copied into the standalone report.
 */
export function sanitizeDiagramSvg(svg: string) {
  let source = svg
    .trim()
    .replace(/^\s*<\?xml[\s\S]*?\?>\s*/i, "")
    .replace(/^\s*<!DOCTYPE[\s\S]*?>\s*/i, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
  if (!source) throw new Error("The generated harness diagram is empty.");
  if (/<[!?]/.test(source)) {
    throw new Error("The generated diagram contains unsupported declarations.");
  }

  const output: string[] = [];
  const stack: string[] = [];
  const tagPattern = /<[^>]*>/g;
  let cursor = 0;
  let rootCount = 0;
  for (const match of source.matchAll(tagPattern)) {
    const index = match.index ?? 0;
    const text = source.slice(cursor, index);
    if (text) output.push(escapeHtml(decodeXmlEntities(text)));
    const token = match[0];
    const parsed = /^<\s*(\/?)\s*([A-Za-z][\w:-]*)([\s\S]*?)(\/?)\s*>$/.exec(
      token,
    );
    if (!parsed) throw new Error("The generated diagram contains invalid SVG.");
    const closing = Boolean(parsed[1]);
    const rawName = parsed[2].toLowerCase();
    const name = SVG_ELEMENTS.get(rawName);
    if (!name) {
      throw new Error(`The generated diagram contains unsafe <${parsed[2]}> content.`);
    }
    if (closing) {
      if (parsed[3].trim() || parsed[4] || stack.pop() !== rawName) {
        throw new Error("The generated diagram contains invalid SVG nesting.");
      }
      output.push(`</${name}>`);
      cursor = index + token.length;
      continue;
    }

    if (!stack.length) {
      rootCount += 1;
      if (rawName !== "svg" || rootCount !== 1) {
        throw new Error("The generated diagram must contain one SVG root.");
      }
    }
    const attributes: string[] = [];
    const attributeSource = parsed[3];
    const attributePattern = /\s*([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gy;
    let attributeCursor = 0;
    while (attributeCursor < attributeSource.length) {
      attributePattern.lastIndex = attributeCursor;
      const attribute = attributePattern.exec(attributeSource);
      if (!attribute) {
        if (!attributeSource.slice(attributeCursor).trim()) break;
        throw new Error("The generated diagram contains an invalid SVG attribute.");
      }
      attributeCursor = attributePattern.lastIndex;
      let attributeName = attribute[1].toLowerCase();
      if (attributeName === "xmlns:xlink") continue;
      if (attributeName === "xlink:href") attributeName = "href";
      if (
        attributeName.startsWith("on") ||
        attributeName === "style" ||
        !SVG_ATTRIBUTES.has(attributeName)
      ) {
        throw new Error(
          `The generated diagram contains an unsafe ${attribute[1]} attribute.`,
        );
      }
      const value = decodeXmlEntities(attribute[2] ?? attribute[3] ?? "");
      if (attributeName === "href" && !safeSvgHref(value)) {
        throw new Error("The generated diagram contains an external or unsafe URL.");
      }
      if (
        attributeName !== "href" &&
        /(?:url\s*\(|javascript:|data:text\/html)/i.test(value)
      ) {
        throw new Error("The generated diagram contains an unsafe attribute value.");
      }
      if (
        attributeName === "xmlns" &&
        value !== "http://www.w3.org/2000/svg"
      ) {
        throw new Error("The generated diagram has an unexpected SVG namespace.");
      }
      const renderedName =
        attributeName === "viewbox"
          ? "viewBox"
          : attributeName === "preserveaspectratio"
            ? "preserveAspectRatio"
            : attributeName;
      attributes.push(`${renderedName}="${escapeHtml(value)}"`);
    }
    const selfClosing = Boolean(parsed[4]);
    output.push(
      `<${name}${attributes.length ? ` ${attributes.join(" ")}` : ""}${
        selfClosing ? " />" : ">"
      }`,
    );
    if (!selfClosing) stack.push(rawName);
    cursor = index + token.length;
  }
  const trailing = source.slice(cursor);
  if (trailing) output.push(escapeHtml(decodeXmlEntities(trailing)));
  if (stack.length || rootCount !== 1 || !output.join("").startsWith("<svg")) {
    throw new Error("The generated diagram is not a complete SVG document.");
  }
  source = output.join("");
  return source;
}

export function buildHarnessReportModel(
  project: HarnessProject,
  diagramSvg: string,
  bom = buildReportBom(project),
): HarnessReportModel {
  const classification = requireValidPurchasedAssemblies(project);
  const manufacturing = manufacturingProject(project, classification);
  // Keep non-factory endpoints for pigtail assembly termination instructions.
  const instructions = { ...project, links: project.links.filter(link => !classification.factoryLinkIds.has(link.id)) };
  const owned = new Set([...classification.parentIds, ...classification.connectorIds]);
  const accessorySource = { ...project, components: project.components.map(node => ({ ...node,
    additionalComponents: node.additionalComponents?.filter(part => !classification.connectorIds.has(node.id) || !isFactoryConnectorLock(node, part.type)) })) };
  const accessoryGroups = [
    ...buildCables(accessorySource, bom, node => owned.has(node.id)).map(({ designator, additionalComponents }) => ({ designator, additionalComponents })),
    ...buildConnectors(accessorySource, bom, node => owned.has(node.id)).map(({ designator, additionalComponents }) => ({ designator,
      additionalComponents: additionalComponents.map(part => ({ ...part, placement: part.notes })) })),
  ].filter(group => group.additionalComponents.length);
  const purchasedAssemblies = buildPurchasedAssemblyReport(project, classification);
  const schematic = addPurchasedAssemblyCallouts(
    buildHarnessSchematicScene(manufacturing), purchasedAssemblies, accessoryGroups, bom.rows,
  );
  const manufacturingDiagram = prepareHarnessDiagramSvg(manufacturing, diagramSvg);
  const assembly = buildAssemblyOverview(project, { bom, classification }).root;
  return {
    ...(classification.assemblies.length ? { purchasedAssemblies, assemblyAccessories: accessoryGroups } : {}),
    project: {
      title: project.title,
      revision: project.revision,
      company: project.company,
      notes: project.notes ?? "",
    },
    revisionHistory: buildReportRevisionHistory(project),
    diagramSvg: addPurchasedAssemblyDiagramSvg(manufacturingDiagram, schematic),
    schematic,
    connectionMapping: buildConnectionMappingRows(manufacturing),
    connectors: buildConnectors(instructions, bom, node => !classification.connectorIds.has(node.id)),
    cables: buildCables(manufacturing, bom),
    twistedPairs: buildTwistedPairs(manufacturing),
    terminations: buildTerminations(instructions),
    bomRows: bom.rows,
    assemblyOverview: buildAssemblyOverviewReport(assembly),
    assemblyDrawing: buildHarnessAssemblyDrawing(project, assembly, bom),
    harnessImages: buildHarnessImages(project),
  };
}

export function prepareHarnessDiagramSvg(
  project: HarnessProject,
  diagramSvg: string,
) {
  const sanitized = sanitizeDiagramSvg(diagramSvg);
  return sanitizeDiagramSvg(addTwistedPairAnnotations(sanitized, project));
}

interface TableColumn<Row> {
  heading: string;
  value: (row: Row, index: number) => string | number;
  render?: (row: Row, index: number) => string;
  bold?: (row: Row, index: number) => boolean;
  optional?: boolean;
  numeric?: boolean;
  className?: string;
  layout: ReportColumnLayout;
}

export function renderWireColorHtml(code: string) {
  if (!code) return "";
  return `<span class="wire-color-value"><span class="wire-color-swatch" style="background:${escapeHtml(
    getWireColorCssBackground(code),
  )}" aria-hidden="true"></span><span>${escapeHtml(
    getWireColorDisplay(code),
  )}</span></span>`;
}

function renderAssemblyLine(line: ReportAssemblyLine, primary: boolean) {
  const label = escapeHtml(line.label);
  const title = primary ? `<strong>${label}</strong>` : label;
  const description = line.description ? ` — ${escapeHtml(line.description)}` : "";
  const color = line.color ? ` · ${renderWireColorHtml(line.color)}` : "";
  return `${title}${description}${color}${line.facts.map(value => ` · ${escapeHtml(value)}`).join("")}`;
}

function renderAssemblyOverview(components: readonly ReportAssemblyComponent[]) {
  const groups = components.map(component =>
    `<div class="report-assembly-group${component.children.length <= 6 ? " report-assembly-short" : ""}">
<h3 class="report-assembly-primary">${renderAssemblyLine(component.heading, true)}</h3>
${component.children.map(line =>
    `<div class="report-assembly-line" style="--assembly-depth:${line.depth}">${renderAssemblyLine(line, false)}</div>`).join("\n")}
</div>`);
  return `<section class="report-section" id="assembly-overview"><h2>Assembly Overview</h2>${groups.join("\n")}</section>`;
}

function renderTable<Row>(
  rows: readonly Row[],
  columns: ReadonlyArray<TableColumn<Row>>,
  emptyMessage: string,
  tableClassName = "",
) {
  const visible = columns.filter(
    (column) =>
      !column.optional || rows.some((row, index) => column.value(row, index) !== ""),
  );
  if (!rows.length) return `<p class="empty">${escapeHtml(emptyMessage)}</p>`;
  return `<div class="table-wrap"><table class="${escapeHtml(
    ["report-table", tableClassName].filter(Boolean).join(" "),
  )}"><thead><tr>${visible
    .map(
      (column) => {
        const className = [
          column.numeric ? "number" : "",
          ...reportColumnClassNames(column.layout),
          column.className,
        ]
          .filter(Boolean)
          .join(" ");
        return `<th${className ? ` class="${escapeHtml(className)}"` : ""}>${escapeHtml(column.heading)}</th>`;
      },
    )
    .join("")}</tr></thead><tbody>${rows
    .map(
      (row, index) =>
        `<tr>${visible
          .map((column) => {
            const value = column.value(row, index);
            const className = [
              column.numeric ? "number" : "",
              ...reportColumnClassNames(column.layout),
              column.className,
            ]
              .filter(Boolean)
              .join(" ");
            const cell = value === "" ? '<span class="muted">—</span>' : column.render?.(row, index) ?? escapeHtml(value);
            return `<td${className ? ` class="${escapeHtml(className)}"` : ""}>${
              column.bold?.(row, index) ? `<strong>${cell}</strong>` : cell
            }</td>`;
          })
          .join("")}</tr>`,
    )
    .join("")}</tbody></table></div>`;
}

function metadataItem(label: string, value: string | number) {
  if (value === "") return "";
  return `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`;
}

function approvedAlternativesTable(
  alternatives: readonly BomApprovedAlternative[],
) {
  if (!alternatives.length) return "";
  const columns: Array<TableColumn<BomApprovedAlternative>> = [
    {
      heading: "Manufacturer",
      value: (row) => row.manufacturer ?? "",
      optional: true,
      layout: contentColumn(),
    },
    {
      heading: "MPN",
      value: (row) => row.mpn ?? "",
      optional: true,
      layout: contentColumn(),
    },
    {
      heading: "Note",
      value: (row) => row.note ?? "",
      optional: true,
      layout: flexColumn(),
    },
  ];
  return `<h4>Approved Alternatives</h4>${renderTable(
    alternatives,
    columns,
    "",
  )}`;
}

function connectorSection(connector: ReportConnector, index: number) {
  const pinColumns: Array<TableColumn<ReportPin>> = [
    {
      heading: "Pin",
      value: (row) => row.pin,
      className: "pinout-pin",
      layout: compactColumn(),
    },
    {
      heading: "Label",
      value: (row) => row.label,
      optional: true,
      className: "pinout-label",
      layout: contentColumn(),
    },
    {
      heading: "Wire / Conductor",
      value: (row) => row.wireConductor,
      optional: true,
      className: "pinout-wire",
      layout: flexColumn(),
    },
    {
      heading: "Color",
      value: (row) => row.color,
      render: (row) => renderWireColorHtml(row.color),
      optional: true,
      className: "pinout-color",
      layout: colorColumn(),
    },
  ];
  const image = connector.photo
    ? `<figure><img src="${escapeHtml(connector.photo.dataUrl)}" alt="${escapeHtml(
        connector.photo.alt || `${connector.designator} connector image`,
      )}" width="${connector.photo.width}" height="${
        connector.photo.height
      }">${
        connector.photo.alt
          ? `<figcaption>${escapeHtml(connector.photo.alt)}</figcaption>`
          : ""
      }</figure>`
    : "";
  const additionalComponentColumns: Array<
    TableColumn<ReportConnectorAdditionalComponent>
  > = [
    ADDITIONAL_COMPONENT_ENTRY_COLUMN,
    {
      heading: "Manufacturer",
      value: (row) => row.manufacturer,
      optional: true,
      layout: contentColumn(),
    },
    {
      heading: "MPN",
      value: (row) => row.mpn,
      optional: true,
      layout: contentColumn(),
    },
    {
      heading: "Description",
      value: (row) => row.description,
      optional: true,
      layout: flexColumn({ flexWeight: 2 }),
    },
    {
      heading: "Base qty",
      value: (row) => row.baseQuantity,
      numeric: true,
      layout: compactColumn(),
    },
    {
      heading: "Rule",
      value: (row) => row.quantityMode,
      layout: contentColumn(),
    },
    {
      heading: "Notes",
      value: (row) => row.notes,
      optional: true,
      layout: flexColumn(),
    },
  ];
  const additionalComponents = connector.additionalComponents.length
    ? `<h4>Additional Components</h4>${renderTable(
        connector.additionalComponents,
        additionalComponentColumns,
        "No connector accessories are assigned.",
      )}`
    : "";
  const shieldTerminations = connector.shieldTerminations.length
    ? `<h4>Shield Terminations</h4>${renderTable(
        connector.shieldTerminations,
        [
          {
            heading: "Label",
            value: (row) => row.label,
            layout: contentColumn(),
          },
          {
            heading: "Connected to",
            value: (row) => row.connectedTo,
            optional: true,
            layout: flexColumn(),
          },
        ],
        "",
      )}`
    : "";
  return `<article class="connector-card" id="connector-${index + 1}">
<h3>${escapeHtml(connector.designator)} <span>${escapeHtml(connector.name || connector.kind)}</span></h3>
<div class="connector-overview"><dl class="metadata compact">
${metadataItem("Kind", connector.kind)}
${metadataItem("Manufacturer", connector.manufacturer)}
${metadataItem("MPN", connector.mpn)}
${metadataItem("Supplier", connector.supplier)}
${metadataItem("Supplier PN", connector.supplierPn)}
${metadataItem("Pin count", connector.pinCount)}
</dl>${image}</div>
${connector.notes ? `<p class="notes"><strong>Notes:</strong> ${escapeHtml(connector.notes)}</p>` : ""}
${approvedAlternativesTable(connector.approvedAlternatives)}
<h4>Pinout</h4>
${renderTable(connector.pins, pinColumns, "No pins are defined.", "pinout-table")}
 ${shieldTerminations}
${additionalComponents}
</article>`;
}

function compactConnectorsSection(connectors: readonly ReportConnector[]) {
  if (!connectors.length) return "";
  const columns: Array<TableColumn<ReportConnector>> = [
    {
      heading: "Designator",
      value: (row) => row.designator,
      layout: contentColumn(),
    },
    { heading: "Type", value: (row) => row.kind, layout: contentColumn() },
    {
      heading: "Manufacturer",
      value: (row) => row.manufacturer,
      optional: true,
      layout: contentColumn(),
    },
    {
      heading: "MPN",
      value: (row) => row.mpn,
      optional: true,
      layout: contentColumn(),
    },
    {
      heading: "Description",
      value: (row) => row.name,
      optional: true,
      layout: flexColumn(),
    },
    {
      heading: "Pin label",
      value: (row) => row.pins[0]?.label ?? "",
      optional: true,
      layout: contentColumn(),
    },
  ];
  return `<article class="connector-card compact-connectors"><h3>Simple One-Pin Connectors</h3>${renderTable(
    connectors,
    columns,
    "",
  )}</article>`;
}

export function formatReportDesignators(designators: readonly string[]) {
  interface ParsedDesignator {
    group: string;
    number: number;
    formatSingle: (number: number) => string;
    formatRange: (start: number, end: number) => string;
  }
  const parse = (value: string): ParsedDesignator | undefined => {
    const pin = value.match(/^(.+):(\d+)$/);
    if (pin && !/^0\d+/.test(pin[2])) {
      const prefix = pin[1];
      return {
        group: `pin\0${prefix}`,
        number: Number(pin[2]),
        formatSingle: (number) => `${prefix}:${number}`,
        formatRange: (start, end) => `${prefix}:${start}–${end}`,
      };
    }
    const component = value.match(/^([A-Za-z][A-Za-z0-9_-]*?)(\d+)$/);
    if (
      component &&
      !/^0\d+/.test(component[2]) &&
      !/^[JX]$/i.test(component[1])
    ) {
      const prefix = component[1];
      return {
        group: `component\0${prefix.toLowerCase()}`,
        number: Number(component[2]),
        formatSingle: (number) => `${prefix}${number}`,
        formatRange: (start, end) => `${prefix}${start}–${prefix}${end}`,
      };
    }
    return undefined;
  };

  const sorted = [...new Set(designators.filter(Boolean))].sort(naturalCompare);
  const groups = new Map<
    string,
    { parsed?: ParsedDesignator; values: string[]; numbers: number[] }
  >();
  for (const value of sorted) {
    const parsed = parse(value);
    const key = parsed?.group ?? `literal\0${value}`;
    const group = groups.get(key) ?? { parsed, values: [], numbers: [] };
    group.values.push(value);
    if (parsed) group.numbers.push(parsed.number);
    groups.set(key, group);
  }

  return [...groups.values()]
    .flatMap((group) => {
      if (!group.parsed) return group.values;
      const numbers = [...new Set(group.numbers)].sort((left, right) => left - right);
      const output: string[] = [];
      let start = numbers[0];
      let end = start;
      const flush = () => {
        output.push(
          start === end
            ? group.parsed!.formatSingle(start)
            : group.parsed!.formatRange(start, end),
        );
      };
      for (const number of numbers.slice(1)) {
        if (number === end + 1) {
          end = number;
        } else {
          flush();
          start = number;
          end = number;
        }
      }
      flush();
      return output;
    })
    .join(", ");
}

function cableAdditionalComponentsSection(
  cable: Pick<ReportCable, "designator" | "additionalComponents">,
) {
  if (!cable.additionalComponents.length) return "";
  const columns: Array<TableColumn<ReportCableAdditionalComponent>> = [
    ADDITIONAL_COMPONENT_ENTRY_COLUMN,
    {
      heading: "Manufacturer",
      value: (row) => row.manufacturer,
      optional: true,
      layout: contentColumn(),
    },
    {
      heading: "MPN",
      value: (row) => row.mpn,
      optional: true,
      layout: contentColumn(),
    },
    {
      heading: "Description",
      value: (row) => row.description,
      optional: true,
      layout: flexColumn({ flexWeight: 2 }),
    },
    {
      heading: "Placement",
      value: (row) => row.placement,
      optional: true,
      layout: flexColumn(),
    },
  ];
  return `<article class="cable-components cable-additional-components"><h3>${escapeHtml(
    cable.designator,
  )} <span>Additional Components</span></h3>${renderTable(
    cable.additionalComponents,
    columns,
    "No additional components are assigned.",
  )}</article>`;
}

function cableApprovedAlternativesSection(cable: ReportCable) {
  if (!cable.approvedAlternatives.length) return "";
  return `<article class="cable-components component-alternatives"><h3>${escapeHtml(
    cable.designator,
  )} <span>Approved Alternatives</span></h3>${renderTable(
    cable.approvedAlternatives,
    [
      {
        heading: "Manufacturer",
        value: (row) => row.manufacturer ?? "",
        optional: true,
        layout: contentColumn(),
      },
      {
        heading: "MPN",
        value: (row) => row.mpn ?? "",
        optional: true,
        layout: contentColumn(),
      },
      {
        heading: "Note",
        value: (row) => row.note ?? "",
        optional: true,
        layout: flexColumn(),
      },
    ],
    "",
  )}</article>`;
}

function cableConductorsSection(cable: ReportCable) {
  if (cable.kind !== "bundle" || !cable.conductors.length) return "";
  return `<article class="cable-components bundle-conductors"><h3>${escapeHtml(
    cable.designator,
  )} <span>Bundle Conductors</span></h3>${renderTable(
    cable.conductors,
    [
      {
        heading: "Conductor",
        value: (row) => row.number,
        numeric: true,
        className: "bundle-conductor-number",
        layout: compactColumn(),
      },
      {
        heading: "Label",
        value: (row) => row.label,
        optional: true,
        className: "bundle-conductor-label",
        layout: contentColumn(),
      },
      {
        heading: "Color",
        value: (row) => row.color,
        render: (row) => renderWireColorHtml(row.color),
        optional: true,
        className: "bundle-conductor-color",
        layout: colorColumn(),
      },
      {
        heading: "Wire size",
        value: (row) => row.gauge,
        optional: true,
        className: "bundle-conductor-size",
        layout: compactColumn(),
      },
      {
        heading: "Length",
        value: (row) => row.length,
        className: "bundle-conductor-length",
        layout: compactColumn(),
      },
      {
        heading: "Twisted pair",
        value: (row) => row.twistedPair,
        optional: true,
        className: "bundle-conductor-pair",
        layout: contentColumn(),
      },
    ],
    "",
    "bundle-conductor-table",
  )}</article>`;
}

const REPORT_CSS = `
.report-assembly-group{margin:0 0 7px;font-size:.86rem}
.report-assembly-group:last-child{margin-bottom:0}
.report-assembly-primary,.report-assembly-line{white-space:pre-wrap;overflow-wrap:break-word}
.report-assembly-primary{margin:0;padding:4px 7px;background:#eef3f4;font-size:inherit;font-weight:400;break-after:avoid}
.report-assembly-line{padding:1px 7px 1px calc(7px + var(--assembly-depth) * 1.05rem);break-inside:avoid}
.report-assembly-group .wire-color-value{vertical-align:middle;white-space:normal}
@media print{.report-assembly-short{break-inside:avoid}}
.assembly-drawing-sheet{margin:0 0 16px;max-width:100%;overflow:auto}
.assembly-drawing-sheet svg{display:block;width:100%;min-width:620px;height:auto}
@media print{.assembly-drawing-sheet{overflow:visible;break-inside:avoid}.assembly-drawing-sheet svg{min-width:0}}
.report-revision-identifier{display:inline-block;width:max-content;max-width:18ch;white-space:pre-wrap;overflow-wrap:anywhere}
.cable-additional-components h3 span{font-weight:bold}
:root{color-scheme:light;font-family:Inter,Segoe UI,Arial,sans-serif;color:#17212b;background:#fff;font-size:14px}
*{box-sizing:border-box}body{margin:0;background:#eef1f3}header,main{width:min(1500px,calc(100% - 32px));margin:0 auto}header{padding:32px 0 20px}main{padding-bottom:48px}h1{font-size:2rem;margin:0 0 8px;letter-spacing:-.02em}h2{font-size:1.45rem;margin:0 0 16px;border-bottom:2px solid #1f6f78;padding-bottom:8px}h3{font-size:1.15rem;margin:0 0 14px}h3 span{font-weight:400;color:#62717d;margin-left:8px}h4{margin:18px 0 8px}.subtitle{color:#52616d;margin:0}.report-section,.connector-card{background:#fff;border:1px solid #ccd4d9;border-radius:8px;padding:20px;margin:0 0 20px;box-shadow:0 1px 3px #14212b12}.toc{background:#f7f9fa;border:1px solid #d8dfe3;border-radius:6px;padding:12px 16px;margin-top:20px}.toc strong{margin-right:12px}.toc a{color:#125d67;margin-right:14px}.metadata{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:18px 0}.metadata.compact{margin:0;align-content:start}.metadata div{border-left:3px solid #86a8ad;padding-left:9px}.metadata dt{font-size:.72rem;text-transform:uppercase;letter-spacing:.06em;color:#667783}.metadata dd{margin:2px 0 0;font-weight:600}.diagram{overflow:auto;text-align:center;background:#fff}.diagram svg{display:block;max-width:100%;height:auto;margin:0 auto}.connector-overview{display:grid;grid-template-columns:minmax(260px,1fr) auto;gap:20px;align-items:start}figure{margin:0}figure img{display:block;max-width:260px;max-height:180px;width:auto;height:auto;border:1px solid #d6dde1;border-radius:5px}figcaption{font-size:.75rem;color:#6c7880;margin-top:4px;max-width:260px}.cable-components{margin-top:18px;padding-top:16px;border-top:1px solid #dce3e6}.cable-components h3{margin-bottom:8px}.table-wrap{overflow-x:auto;max-width:100%}table{width:100%;border-collapse:collapse;font-size:.86rem}.report-table{table-layout:auto}.report-col-compact{width:1%}.report-col-content{width:1%}.report-col-flex{width:auto}.report-nowrap{white-space:nowrap;overflow-wrap:normal}.report-prefer-nowrap{white-space:nowrap;overflow-wrap:normal}.report-col-flex{overflow-wrap:anywhere}th,td{border:1px solid #d5dce0;padding:7px 8px;text-align:left;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}th{background:#e9eff1;color:#253640;font-size:.76rem;text-transform:uppercase;letter-spacing:.035em}th.report-nowrap,td.report-nowrap,th.report-prefer-nowrap,td.report-prefer-nowrap{white-space:nowrap;overflow-wrap:normal}tbody tr:nth-child(even){background:#f8fafb}.number{text-align:right;font-variant-numeric:tabular-nums}.muted,.empty{color:#74818a}.notes,.harness-notes{white-space:pre-wrap;background:#f7f9fa;border-left:3px solid #89aeb3;padding:9px 11px}.harness-notes{margin:0;line-height:1.55}.wire-color-value{display:inline-flex;align-items:center;gap:6px;max-width:100%;white-space:nowrap}.wire-color-swatch{display:inline-block;flex:0 0 auto;width:38px;height:12px;border:1px solid #66777e;border-radius:3px;box-shadow:0 0 0 1px #ffffffbf inset}.report-footer{font-size:.78rem;color:#64737d;text-align:center;margin-top:28px}
.mapping-note{margin:-6px 0 12px;color:#64737d;font-size:.82rem}.connection-conductor{display:inline-flex;align-items:center;gap:6px}.connection-conductor .wire-color-swatch{width:28px}.harness-images{padding-bottom:8px}.harness-image{margin:0 0 28px;padding:0 0 24px;border-bottom:1px solid #dce3e6;text-align:center}.harness-image:last-child{border-bottom:0;margin-bottom:0}.harness-image h3{text-align:left}.harness-image img{display:block;width:auto;height:auto;max-width:100%;max-height:760px;object-fit:contain;margin:0 auto;border:1px solid #ccd4d9;border-radius:5px}.harness-image figcaption{max-width:none;margin:10px auto 0;text-align:left;white-space:pre-wrap;font-size:.9rem;color:#455661}
@page{size:auto;margin:12mm}
#schematic-full-size:checked ~ .schematic-report-diagram svg{max-width:none}.schematic-size-toggle{margin:0 6px 12px 0}.schematic-size-toggle+label{font-size:.8rem;color:#52616d}@media print{.schematic-size-toggle,.schematic-size-toggle+label{display:none}#schematic-full-size:checked ~ .schematic-report-diagram svg{max-width:100%}}
@media print{:root{font-size:10pt}body{background:#fff}header,main{width:100%}header{padding-top:0}.toc{display:none}.report-section,.connector-card{box-shadow:none;border-color:#aeb9bf;border-radius:0;padding:12px;margin-bottom:12px;break-inside:auto}h1,h2,h3,h4{break-after:avoid}.connector-overview,figure,.metadata,.notes{break-inside:avoid}thead{display:table-header-group}tr{break-inside:avoid}table{font-size:8pt}th,td{padding:4px 5px}.diagram{overflow:visible;break-inside:avoid}.diagram svg{max-width:100%;max-height:175mm}figure img{max-width:55mm;max-height:40mm}.connector-card{break-before:auto}.connector-card+ .connector-card{break-before:page}.report-footer{display:none}}
.report-table{width:100%;height:auto;table-layout:auto}.report-table th,.report-table td{height:auto;min-height:0}.wire-color-value>span:last-child{min-width:0;white-space:inherit;overflow-wrap:inherit}
@media print{.table-wrap{overflow:visible;max-width:100%}.report-table{width:100%;max-width:100%}.report-table .report-col-content{width:auto}.report-table .report-nowrap,.report-table .report-prefer-nowrap{white-space:pre-wrap;overflow-wrap:anywhere}.report-table .wire-color-value{white-space:normal;overflow-wrap:anywhere}.harness-images{break-before:page}.harness-image{break-inside:avoid}.harness-image img{max-width:100%;max-height:220mm}}
@media(max-width:700px){header,main{width:min(100% - 16px,1500px)}.connector-overview{grid-template-columns:1fr}figure img{max-width:100%}.report-prefer-nowrap,.report-prefer-nowrap .wire-color-value{white-space:normal;overflow-wrap:anywhere}}
`;

export function renderSchematicReportSection(scene: HarnessSchematicScene) {
  const columns: Array<TableColumn<PlacedSchematicAnnotation>> = [
    { heading: "Reference / name", value: row => row.label, layout: contentColumn() },
    { heading: "Type", value: row => row.type, layout: contentColumn() },
    { heading: "Part number", value: row => row.partNumber, layout: contentColumn(), optional: true },
    { heading: "Qty", value: row => row.quantityDisplay, layout: compactColumn() },
    { heading: "Attached to / scope", value: row => row.target, layout: flexColumn() },
    { heading: "Location status", value: row => row.anchorPoint ? row.status : `Unplaced: ${row.status}`, layout: flexColumn() },
  ];
  return `<section class="report-section" id="harness-schematic"><h2>Harness Schematic</h2>
<p>${escapeHtml(SCHEMATIC_LOCATION_NOTE)}</p>
${scene.entities.length ? `<input type="checkbox" id="schematic-full-size" class="schematic-size-toggle"><label for="schematic-full-size">Full-size drawing (scroll to inspect)</label><div class="diagram schematic-report-diagram">${renderSchematicSvg(scene)}</div>` : '<p class="empty">No harness components are defined.</p>'}
${scene.annotations.length ? `<h3>Assembly Components</h3>${renderTable(scene.annotations, columns, "")}` : ""}
${scene.annotations.some(row => !row.anchorPoint) ? `<h3>Unplaced Components</h3><ul>${scene.annotations.filter(row => !row.anchorPoint).map(row => `<li>${escapeHtml(`${row.label} · ${row.target} · ${row.status}`)}</li>`).join("")}</ul>` : ""}
${scene.diagnostics.length ? `<h3>Schematic Diagnostics</h3><ul>${scene.diagnostics.map(message => `<li>${escapeHtml(message)}</li>`).join("")}</ul>` : ""}
</section>`;
}

export const REPORT_BOM_COLUMNS: Array<TableColumn<BomRow>> = [
  {
    heading: "Item",
    value: (_row, index) => index + 1,
    numeric: true,
    layout: compactColumn(),
  },
  { heading: "Category", value: (row) => row.category, layout: contentColumn() },
  {
    heading: "Manufacturer",
    value: (row) => row.manufacturer,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "MPN",
    value: (row) => row.mpn,
    optional: true,
    layout: contentColumn(),
  },
  {
    heading: "Description",
    value: (row) => row.description,
    optional: true,
    layout: flexColumn({ flexWeight: 2 }),
  },
  {
    heading: "Qty",
    value: (row) => formatBomQuantity(row.quantity),
    numeric: true,
    layout: compactColumn(),
  },
  { heading: "Unit", value: (row) => row.unit, layout: compactColumn() },
  {
    heading: "Designators",
    value: (row) => formatReportDesignators(row.designators),
    optional: true,
    layout: flexColumn(),
  },
  {
    heading: "Approved alternatives",
    value: (row) => formatApprovedAlternatives(row.approvedAlternatives),
    optional: true,
    layout: flexColumn(),
  },
  {
    heading: "Notes",
    value: (row) => row.notes,
    optional: true,
    layout: flexColumn(),
  },
  { heading: "Comments", value: (row) => row.comments ?? "", optional: true, layout: flexColumn({ flexWeight: 2 }) },
];

export function renderHarnessReportHtml(model: HarnessReportModel, options: ReportExportOptions = {}) {
  const includeHarnessSchematic = shouldIncludeHarnessSchematic(options);
  const connectionMappingColumns: Array<
    TableColumn<ReportConnectionMappingRow>
  > = [
    {
      heading: "From Connector",
      value: (row) => row.from.connectorDesignator,
      layout: contentColumn(),
    },
    {
      heading: "From Pin",
      value: (row) => row.from.pinDisplay,
      layout: contentColumn(),
    },
    {
      heading: "Wire / Conductor",
      value: (row) => row.conductor.display,
      render: (row) =>
        `<span class="connection-conductor"><span>${escapeHtml(
          row.conductor.display,
        )}</span>${
          row.conductor.colorCode
            ? `<span class="wire-color-swatch" style="background:${escapeHtml(
                getWireColorCssBackground(row.conductor.colorCode),
              )}" title="${escapeHtml(
                getWireColorDisplay(row.conductor.colorCode),
              )}" aria-hidden="true"></span>`
            : ""
        }</span>`,
      layout: flexColumn({ flexWeight: 2 }),
    },
    CONNECTION_MAPPING_TWISTED_PAIR_COLUMN,
    {
      heading: "To Connector",
      value: (row) => row.to.connectorDesignator,
      layout: contentColumn(),
    },
    {
      heading: "To Pin",
      value: (row) => row.to.pinDisplay,
      layout: contentColumn(),
    },
  ];
  const cableColumns: Array<TableColumn<ReportCable>> = [
    {
      heading: "Designator",
      value: (row) => row.designator,
      layout: contentColumn(),
    },
    { heading: "Type", value: (row) => row.kind, layout: contentColumn() },
    {
      heading: "Manufacturer",
      value: (row) => row.manufacturer,
      optional: true,
      layout: contentColumn(),
    },
    {
      heading: "MPN",
      value: (row) => row.mpn,
      optional: true,
      layout: contentColumn(),
    },
    {
      heading: "Description",
      value: (row) => row.description,
      optional: true,
      layout: flexColumn({ flexWeight: 2 }),
    },
    {
      heading: "Length",
      value: (row) => row.length,
      optional: true,
      layout: compactColumn(),
    },
    {
      heading: "Conductors",
      value: (row) => row.conductorCount,
      numeric: true,
      layout: compactColumn(),
    },
    {
      heading: "Wire size",
      value: (row) => row.gauge,
      optional: true,
      layout: compactColumn(),
    },
    {
      heading: "Color",
      value: (row) => row.color,
      render: (row) => renderWireColorHtml(row.color),
      optional: true,
      layout: colorColumn(),
    },
    {
      heading: "Twisted pair",
      value: (row) => row.twistedPair,
      optional: true,
      layout: contentColumn(),
    },
    {
      heading: "Notes",
      value: (row) => row.notes,
      optional: true,
      layout: flexColumn(),
    },
    {
      heading: "Approved alternatives",
      value: (row) => formatApprovedAlternatives(row.approvedAlternatives),
      optional: true,
      layout: flexColumn(),
    },
  ];
  const terminationColumns: Array<TableColumn<ReportTermination>> = [
    { heading: "Connector", value: (row) => row.connector, layout: contentColumn() },
    { heading: "Pin / cavity", value: (row) => row.pin, layout: contentColumn() },
    {
      heading: "Pin label",
      value: (row) => row.pinLabel,
      optional: true,
      layout: contentColumn(),
    },
    { heading: "Wire / cable", value: (row) => row.cable, layout: flexColumn() },
    { heading: "Conductor", value: (row) => row.conductor, layout: compactColumn() },
    {
      heading: "Signal",
      value: (row) => row.signal,
      optional: true,
      layout: contentColumn(),
    },
    {
      heading: "Contact manufacturer",
      value: (row) => row.contactManufacturer,
      optional: true,
      layout: contentColumn(),
    },
    {
      heading: "Contact MPN",
      value: (row) => row.contactMpn,
      optional: true,
      layout: contentColumn(),
    },
    {
      heading: "Seal PN",
      value: (row) => row.sealPn,
      optional: true,
      layout: contentColumn(),
    },
    {
      heading: "Strip length",
      value: (row) => row.stripLength,
      optional: true,
      layout: compactColumn(),
    },
    {
      heading: "Tooling",
      value: (row) => row.tooling,
      optional: true,
      layout: flexColumn(),
    },
    {
      heading: "Notes",
      value: (row) => row.notes,
      optional: true,
      layout: flexColumn(),
    },
  ];
  const twistedPairColumns: Array<TableColumn<ReportTwistedPair>> = [
    { heading: "Pair", value: (row) => row.designator, layout: compactColumn() },
    { heading: "Member A", value: (row) => row.wireA, layout: contentColumn() },
    {
      heading: "Member A color",
      value: (row) => row.wireAColor,
      render: (row) => renderWireColorHtml(row.wireAColor),
      optional: true,
      layout: colorColumn(),
    },
    { heading: "Member B", value: (row) => row.wireB, layout: contentColumn() },
    {
      heading: "Member B color",
      value: (row) => row.wireBColor,
      render: (row) => renderWireColorHtml(row.wireBColor),
      optional: true,
      layout: colorColumn(),
    },
    {
      heading: "Pitch",
      value: (row) => row.pitch,
      optional: true,
      layout: compactColumn(),
    },
    {
      heading: "Direction",
      value: (row) => row.direction,
      layout: contentColumn(),
    },
    {
      heading: "Notes",
      value: (row) => row.notes,
      optional: true,
      layout: flexColumn(),
    },
  ];
  const harnessNotes = model.project.notes ?? "";
  const hasHarnessNotes = harnessNotes.trim().length > 0;
  const notesSection = hasHarnessNotes
    ? `<section class="report-section" id="notes"><h2>Notes</h2><p class="harness-notes">${escapeHtml(harnessNotes)}</p></section>`
    : "";
  const notesLink = hasHarnessNotes ? '<a href="#notes">Notes</a>' : "";
  const imagesSection = model.harnessImages.length
    ? `<section class="report-section harness-images" id="additional-images"><h2>Additional Images</h2>${model.harnessImages
        .map((image, index) => {
          const alt =
            image.title ||
            image.caption ||
            image.originalFilename ||
            `Harness image ${index + 1}`;
          return `<figure class="harness-image" data-image-id="${escapeHtml(
            image.id,
          )}">${image.title ? `<h3>${escapeHtml(image.title)}</h3>` : ""}<img src="${escapeHtml(
            image.dataUrl,
          )}" alt="${escapeHtml(alt)}" width="${image.width}" height="${
            image.height
          }">${
            image.caption
              ? `<figcaption>${escapeHtml(image.caption)}</figcaption>`
              : ""
          }</figure>`;
        })
        .join("\n")}</section>`
    : "";
  const imagesLink = model.harnessImages.length
    ? '<a href="#additional-images">Additional images</a>'
    : "";
  const connectionMappingSection = `<section class="report-section" id="connection-mapping"><h2>Connection Mapping</h2><p class="mapping-note">From/To indicates deterministic report ordering and does not imply electrical signal direction.</p>${renderTable(
    model.connectionMapping,
    connectionMappingColumns,
    "No physical conductors are defined.",
  )}</section>`;
  const title = clean(model.project.title) || "Untitled Harness";
  const projectMetadata =
    metadataItem("Revision", model.project.revision) +
    metadataItem("Company", model.project.company);
  const includeRevisionHistory = shouldIncludeRevisionHistory(options) && model.revisionHistory.length > 0;
  const includeAssemblyOverview = shouldIncludeAssemblyOverview(options) && model.assemblyOverview.length > 0;
  const includeAssemblyDrawing = shouldIncludeHarnessAssemblyDrawing(options) && model.assemblyDrawing.length > 0;
  const revisionHistorySection = includeRevisionHistory
    ? `<section class="report-section" id="revision-history"><h2>Revision History</h2>${renderTable(model.revisionHistory, [
        { ...REVISION_HISTORY_COLUMNS[0], render: row => `<span class="report-revision-identifier">${escapeHtml(row.revision)}</span>` },
        ...REVISION_HISTORY_COLUMNS.slice(1),
      ], "", "revision-history-table")}</section>`
    : "";
  const detailedConnectors = model.connectors.filter(
    (connector) => !connector.compact,
  );
  const compactConnectors = model.connectors.filter(
    (connector) => connector.compact,
  );
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
<title>${escapeHtml(title)} — Harness Report</title>
<style>${REPORT_CSS}</style>
</head>
<body>
<header>
<h1>${escapeHtml(title)}</h1>
<p class="subtitle">WireForm harness engineering report</p>
${projectMetadata ? `<dl class="metadata">${projectMetadata}</dl>` : ""}
<nav class="toc" aria-label="Report contents"><strong>Contents</strong>${includeRevisionHistory ? '<a href="#revision-history">Revision history</a>' : ""}<a href="#diagram">Diagram</a>${includeAssemblyDrawing ? '<a href="#harness-assembly-drawing">Harness Assembly Drawing</a>' : ""}${includeHarnessSchematic ? '<a href="#harness-schematic">Harness schematic</a>' : ""}<a href="#connection-mapping">Connection mapping</a><a href="#connectors">Connectors</a><a href="#cables">Cables / wires</a><a href="#twisted-pairs">Twisted pairs</a><a href="#terminations">Terminations</a><a href="#bom">BOM</a>${includeAssemblyOverview ? '<a href="#assembly-overview">Assembly Overview</a>' : ""}${notesLink}${imagesLink}</nav>
</header>
<main>
${revisionHistorySection}
<section class="report-section" id="diagram"><h2>Harness Diagram</h2><div class="diagram">${model.diagramSvg}</div></section>
${includeAssemblyDrawing ? `<section class="report-section" id="harness-assembly-drawing">
<h2>Harness Assembly Drawing</h2>
${model.assemblyDrawing.map(sheet => `<figure class="assembly-drawing-sheet">${sanitizeDiagramSvg(sheet.svg)}</figure>`).join("\n")}
</section>` : ""}
${includeHarnessSchematic ? renderSchematicReportSection(model.schematic) : ""}
${connectionMappingSection}
<section id="connectors"><h2>Connectors</h2>${
    model.connectors.length
      ? `${detailedConnectors.map(connectorSection).join("\n")}${compactConnectorsSection(compactConnectors)}`
      : '<div class="report-section"><p class="empty">No connectors are defined.</p></div>'
  }</section>
<section class="report-section" id="cables"><h2>Cables / Wires</h2>${renderTable(model.cables, cableColumns, "No cables or wires are defined.")}${model.cables
    .map(
      (cable) =>
        `${cableConductorsSection(cable)}${cableApprovedAlternativesSection(cable)}${cableAdditionalComponentsSection(cable)}`,
    )
    .join("")}</section>
${model.purchasedAssemblies?.length ? `<section class="report-section" id="purchased-assemblies"><h2>Purchased Cable Assemblies</h2>${renderTable(model.purchasedAssemblies, PURCHASED_ASSEMBLY_COLUMNS, "")}${(model.assemblyAccessories ?? []).map(cableAdditionalComponentsSection).join("")}</section>` : ""}
<section class="report-section" id="twisted-pairs"><h2>Twisted Pairs</h2>${renderTable(model.twistedPairs, twistedPairColumns, "No twisted-pair relationships are defined.")}</section>
<section class="report-section" id="terminations"><h2>Terminations</h2>${renderTable(model.terminations, terminationColumns, "No explicit termination metadata is assigned.")}</section>
<section class="report-section" id="bom"><h2>Bill of Materials</h2>${renderTable(sortBomRows(model.bomRows), REPORT_BOM_COLUMNS, "No BOM items are defined.")}</section>
${includeAssemblyOverview ? renderAssemblyOverview(model.assemblyOverview) : ""}
${notesSection}
${imagesSection}
<p class="report-footer">Generated by WireForm · self-contained offline report</p>
</main>
</body>
</html>
`;
}

export function htmlReportFilenameForTitle(title: string) {
  const cleanTitle = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${cleanTitle || "wireform-harness"}.html`;
}
