import { normalizeProjectAttachments } from "./project-files.ts";
import { readOptionalNonNegativeNumber } from "./numeric-property.ts";
import { normalizeSchematicLayout, type HarnessSchematicLayout } from "./schematic-layout.ts";
import { normalizeTopologyNotes, validateTopologyNotes, type TopologyStickyNote } from "./topology-notes.ts";
import { normalizeRevisionHistory, REVISION_LENGTH, type RevisionHistoryState } from "./revision-history.ts";
import { isUuidV4 } from "./uuid.ts";
import { normalizeTwistPitch, type TwistPitchSpecification } from "./twist-pitch.ts";
export type { TopologyStickyNote } from "./topology-notes.ts";
export { isUuidV4, UUID_V4_PATTERN } from "./uuid.ts";

export const PROJECT_SCHEMA_VERSION = 5 as const;
export const PROJECT_FILE_FORMAT = "wireform-project";

export type ComponentKind =
  | "connector"
  | "cable"
  | "wire"
  | "bundle"
  | "splice"
  | "junction";

export type PortSide = "left" | "right";

export interface ConnectorPhoto {
  dataUrl: string;
  fileName: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  width: number;
  height: number;
  alt: string;
}

export type HarnessImageMimeType = "image/jpeg" | "image/png";

export interface HarnessImage {
  id: string;
  dataUrl: string;
  mimeType: HarnessImageMimeType;
  originalFilename?: string;
  title?: string;
  caption?: string;
  width: number;
  height: number;
}

/** Original engineering reference files; native projects only, never reports. */
export interface ProjectAttachment {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  data: string;
  description?: string;
  addedAt?: string;
  sha256?: string;
}

export interface TerminationPart {
  type?: string;
  subtype?: string;
  pn?: string;
  manufacturer?: string;
  mpn?: string;
  supplier?: string;
  spn?: string;
  comments?: string;
}

export interface WireTermination {
  contact?: TerminationPart;
  seal?: TerminationPart;
  stripLength?: string;
  tooling?: string;
  notes?: string;
  comments?: string;
}

export interface ConnectorShieldTermination {
  id: string;
  label?: string;
  manufacturer?: string;
  mpn?: string;
  stripLength?: string;
  note?: string;
  comments?: string;
}

export type AdditionalComponentScope = "cable" | "wire" | "termination";
// Center is relative to the current parent length, never a stored offset.
export type AdditionalComponentEnd = "from" | "to" | "both" | "center";

export interface AdditionalComponentPlacement {
  scope?: AdditionalComponentScope;
  end?: AdditionalComponentEnd;
  wireIds?: Array<string | number>;
  offsetMm?: number;
  pieceLengthMm?: number;
  note?: string;
}

export interface AdditionalComponent extends TerminationPart {
  id: string;
  qty?: number;
  unit?: string;
  qtyMultiplier?: string;
  bgcolor?: string;
  notes?: string;
  placement?: AdditionalComponentPlacement;
}

export interface ApprovedPartAlternative {
  id: string;
  manufacturer?: string;
  mpn?: string;
  note?: string;
}

// Kept as an alias for callers that describe connector-specific WireViz data.
export type ConnectorAdditionalComponent = AdditionalComponent;

export interface PurchasedCableAssembly {
  manufacturer: string;
  mpn: string;
  description?: string;
  comments?: string;
  includedConnectorIds: string[];
  approvedAlternatives?: ApprovedPartAlternative[];
}

export interface HarnessComponent {
  id: string;
  kind: ComponentKind;
  designator: string;
  name: string;
  x: number;
  y: number;
  pinCount: number;
  wireCount: number;
  pinLabels: string[];
  wireLabels: string[];
  conductorIds: string[];
  /** Persistent UUID v4 identities keyed by the internal conductor ID. */
  conductorUuids?: Record<string, string>;
  conductorLengthOverrides?: Record<string, string>;
  colors: string[];
  gauge: string;
  /** Radial conductor insulation in mm, never the outer jacket/covering. */
  insulationThicknessMm?: number;
  procurementType?: "components" | "purchasedAssembly";
  purchasedAssembly?: PurchasedCableAssembly;
  length: string;
  shield: boolean;
  shieldColor?: string;
  loops: string;
  manufacturer: string;
  mpn: string;
  supplier: string;
  spn: string;
  notes: string;
  comments?: string;
  photo?: ConnectorPhoto;
  additionalComponents?: ConnectorAdditionalComponent[];
  approvedAlternatives?: ApprovedPartAlternative[];
  shieldTerminations?: ConnectorShieldTermination[];
}

export interface PortRef {
  nodeId: string;
  portId: string;
  side: PortSide;
}

export interface TopologyLink {
  id: string;
  from: PortRef;
  to: PortRef;
  termination?: WireTermination;
}

export type TwistDirection = "S" | "Z" | "unspecified";

export type TwistedPairMember =
  | { kind: "wire"; wireId: string }
  | { kind: "bundle-conductor"; bundleId: string; conductorId: string };

export interface TwistedPair {
  id: string;
  designator: string;
  members: TwistedPairMember[];
  twistPitch?: TwistPitchSpecification;
  twistDirection: TwistDirection;
  note?: string;
}

export interface HarnessProject extends RevisionHistoryState {
  schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  projectId: string;
  title: string;
  company: string;
  notes: string;
  harnessImages: HarnessImage[];
  attachments?: ProjectAttachment[];
  /** Editor-only visual annotations, excluded from manufacturing/report models. */
  topologyNotes?: TopologyStickyNote[];
  /** Presentation geometry only; electrical connectivity stays in components/links. */
  schematicLayout?: HarnessSchematicLayout;
  components: HarnessComponent[];
  links: TopologyLink[];
  twistedPairs: TwistedPair[];
}

export interface ProjectFile {
  format: typeof PROJECT_FILE_FORMAT;
  schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  savedAt: string;
  project: HarnessProject;
}

export interface ParsedProjectFile {
  project: HarnessProject;
  migratedFrom?: number;
  repairedConductorUuids?: number;
}

export const CONNECTOR_KINDS: ComponentKind[] = [
  "connector",
  "splice",
  "junction",
];
export const CABLE_KINDS: ComponentKind[] = ["cable", "wire", "bundle"];

const COMPONENT_KINDS = new Set<ComponentKind>([
  ...CONNECTOR_KINDS,
  ...CABLE_KINDS,
]);
const MAX_COMPONENTS = 500;
const MAX_LINKS = 4_000;
const MAX_ROWS = 64;
const MAX_TEXT = 4_000;
export const MAX_PART_COMMENTS_LENGTH = 4_000;
const MAX_PHOTO_DATA_LENGTH = 4_000_000;
const MAX_HARNESS_IMAGES = 40;
const MAX_HARNESS_IMAGE_DATA_LENGTH = 16_000_000;
const MAX_HARNESS_IMAGE_TOTAL_DATA_LENGTH = 60_000_000;
const MAX_LAYOUT_COORDINATE = 1_000_000;

function recordValue(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function textValue(value: unknown, fallback = "", max = MAX_TEXT) {
  return typeof value === "string" ? value.slice(0, max) : fallback;
}

function numberValue(
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number,
) {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(maximum, Math.max(minimum, number));
}

function stringList(value: unknown, maximum = MAX_ROWS) {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, maximum)
    .map((entry) =>
      typeof entry === "string" || typeof entry === "number"
        ? String(entry).slice(0, 300)
        : "",
    );
}

function createId(prefix: string) {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

/** Creates an unprefixed, cryptographically secure UUID for a physical conductor. */
export function createConductorUuid() {
  const uuid = globalThis.crypto?.randomUUID?.().toLowerCase();
  if (!uuid || !isUuidV4(uuid)) {
    throw new Error("This environment cannot generate secure conductor UUIDs.");
  }
  return uuid;
}

function freshConductorUuid(used: ReadonlySet<string>) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const uuid = createConductorUuid();
    if (!used.has(uuid)) return uuid;
  }
  throw new Error("Unable to generate a unique conductor UUID.");
}

export function createConductorUuidMap(
  conductorIds: readonly string[],
  used: ReadonlySet<string> = new Set(),
) {
  const assigned = new Set(used);
  return Object.fromEntries(
    conductorIds.map((conductorId) => {
      const uuid = freshConductorUuid(assigned);
      assigned.add(uuid);
      return [conductorId, uuid];
    }),
  );
}

export function getConductorUuid(
  component: HarnessComponent,
  conductorId: string,
) {
  return component.conductorUuids?.[conductorId];
}

export interface ConductorUuidIssue {
  code: "MISSING_CONDUCTOR_UUID" | "INVALID_CONDUCTOR_UUID" | "DUPLICATE_CONDUCTOR_UUID";
  componentId: string;
  conductorId: string;
  uuid?: string;
}

/** Project-level identity validation; it never changes project state. */
export function validateProjectConductorUuids(
  project: HarnessProject,
): ConductorUuidIssue[] {
  const issues: ConductorUuidIssue[] = [];
  const owners = new Map<string, string>();
  for (const component of project.components) {
    if (!CABLE_KINDS.includes(component.kind)) continue;
    for (const conductorId of component.conductorIds.slice(0, component.wireCount)) {
      const uuid = getConductorUuid(component, conductorId);
      if (!uuid) {
        issues.push({ code: "MISSING_CONDUCTOR_UUID", componentId: component.id, conductorId });
        continue;
      }
      if (!isUuidV4(uuid)) {
        issues.push({ code: "INVALID_CONDUCTOR_UUID", componentId: component.id, conductorId, uuid });
        continue;
      }
      const owner = owners.get(uuid);
      if (owner) {
        issues.push({ code: "DUPLICATE_CONDUCTOR_UUID", componentId: component.id, conductorId, uuid });
      } else {
        owners.set(uuid, `${component.id}/${conductorId}`);
      }
    }
  }
  return issues;
}

/** Repairs legacy/malformed identity data in stable component/conductor order. */
export function repairProjectConductorUuids(project: HarnessProject) {
  const used = new Set<string>();
  let repaired = 0;
  for (const component of project.components) {
    if (!CABLE_KINDS.includes(component.kind)) {
      if (component.conductorUuids) {
        delete component.conductorUuids;
        repaired += 1;
      }
      continue;
    }
    const next: Record<string, string> = {};
    for (const conductorId of component.conductorIds.slice(0, component.wireCount)) {
      const candidate = component.conductorUuids?.[conductorId];
      const uuid = isUuidV4(candidate) && !used.has(candidate)
        ? candidate
        : freshConductorUuid(used);
      if (uuid !== candidate) repaired += 1;
      next[conductorId] = uuid;
      used.add(uuid);
    }
    if (
      Object.keys(component.conductorUuids ?? {}).length !== Object.keys(next).length ||
      Object.entries(next).some(([id, uuid]) => component.conductorUuids?.[id] !== uuid)
    ) {
      component.conductorUuids = next;
    }
  }
  return repaired;
}

export function createAdditionalComponentId() {
  return createId("additional");
}

export function createTopologyNoteId() {
  return createId("topology-note");
}

export function createApprovedPartAlternativeId() {
  return createId("alternative");
}

export function createTwistedPairId() {
  return createId("twisted-pair");
}

export function createConductorId() {
  return createId("conductor");
}

export function createHarnessImageId() {
  return createId("harness-image");
}

export function createConnectorShieldTerminationId() {
  return createId("connector-shield");
}

export const CONNECTOR_SHIELD_PORT_PREFIX = "connector-shield:";

export function connectorShieldPortId(shieldTerminationId: string) {
  return `${CONNECTOR_SHIELD_PORT_PREFIX}${shieldTerminationId}`;
}

export function connectorShieldTerminationIdFromPort(portId: string) {
  return portId.startsWith(CONNECTOR_SHIELD_PORT_PREFIX)
    ? portId.slice(CONNECTOR_SHIELD_PORT_PREFIX.length)
    : undefined;
}

export function harnessImageMimeTypeFromDataUrl(
  value: string,
): HarnessImageMimeType | undefined {
  const match = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=\s]+)$/.exec(
    value,
  );
  if (!match) return undefined;
  const payload = match[2].replace(/\s/g, "");
  if (match[1] === "image/png" && !payload.startsWith("iVBORw0KGgo")) {
    return undefined;
  }
  if (match[1] === "image/jpeg" && !payload.startsWith("/9j/")) {
    return undefined;
  }
  return match[1] as HarnessImageMimeType;
}

export function isHarnessImageDataUrl(value: string) {
  return Boolean(harnessImageMimeTypeFromDataUrl(value));
}

function normalizedPhoto(value: unknown): ConnectorPhoto | undefined {
  const photo = recordValue(value);
  if (!photo) return undefined;
  if (
    typeof photo.dataUrl !== "string" ||
    photo.dataUrl.length > MAX_PHOTO_DATA_LENGTH
  ) {
    return undefined;
  }
  const dataUrl = photo.dataUrl;
  const match = /^data:(image\/(?:jpeg|png|webp));base64,[A-Za-z0-9+/=\s]+$/.exec(
    dataUrl,
  );
  if (!match) return undefined;
  return {
    dataUrl,
    fileName: textValue(photo.fileName, "connector-photo", 240),
    mimeType: match[1] as ConnectorPhoto["mimeType"],
    width: Math.round(numberValue(photo.width, 320, 1, 4_096)),
    height: Math.round(numberValue(photo.height, 240, 1, 4_096)),
    alt: textValue(photo.alt, "Connector photo", 500),
  };
}

function normalizeHarnessImages(value: unknown): HarnessImage[] {
  if (!Array.isArray(value)) return [];
  const usedIds = new Set<string>();
  let totalDataLength = 0;
  return value.slice(0, MAX_HARNESS_IMAGES).flatMap((entry) => {
    const source = recordValue(entry);
    if (!source || typeof source.dataUrl !== "string") return [];
    const dataUrl = source.dataUrl;
    const mimeType = harnessImageMimeTypeFromDataUrl(dataUrl);
    if (
      !mimeType ||
      dataUrl.length > MAX_HARNESS_IMAGE_DATA_LENGTH ||
      totalDataLength + dataUrl.length > MAX_HARNESS_IMAGE_TOTAL_DATA_LENGTH
    ) {
      return [];
    }
    totalDataLength += dataUrl.length;
    let id = textValue(source.id, "", 240);
    if (!id || usedIds.has(id)) id = createHarnessImageId();
    usedIds.add(id);
    const originalFilename = nonEmptyText(source.originalFilename, 240);
    const title = nonEmptyText(source.title, 500);
    const caption = nonEmptyText(source.caption, MAX_TEXT);
    return [
      {
        id,
        dataUrl,
        mimeType,
        ...(originalFilename ? { originalFilename } : {}),
        ...(title ? { title } : {}),
        ...(caption ? { caption } : {}),
        width: Math.round(numberValue(source.width, 1, 1, 8_192)),
        height: Math.round(numberValue(source.height, 1, 1, 8_192)),
      },
    ];
  });
}

function nonEmptyText(value: unknown, max = MAX_TEXT) {
  const text = textValue(value, "", max);
  return text.trim() ? text : undefined;
}

export function normalizePartComments(value: unknown): { comments?: string } {
  const comments = nonEmptyText(value, MAX_PART_COMMENTS_LENGTH);
  return comments ? { comments } : {};
}

export function normalizeTerminationPart(
  value: unknown,
): TerminationPart | undefined {
  const source = recordValue(value);
  if (!source) return undefined;
  const values: Array<[keyof TerminationPart, string | undefined]> = [
    ["type", nonEmptyText(source.type, 500)],
    ["subtype", nonEmptyText(source.subtype, 1_000)],
    ["pn", nonEmptyText(source.pn, 500)],
    ["manufacturer", nonEmptyText(source.manufacturer, 500)],
    ["mpn", nonEmptyText(source.mpn, 500)],
    ["supplier", nonEmptyText(source.supplier, 500)],
    ["spn", nonEmptyText(source.spn, 500)],
    ["comments", nonEmptyText(source.comments, MAX_PART_COMMENTS_LENGTH)],
  ];
  const part = Object.fromEntries(
    values.filter((entry): entry is [keyof TerminationPart, string] =>
      Boolean(entry[1]),
    ),
  ) as TerminationPart;
  return Object.values(part).some(Boolean) ? part : undefined;
}

export function normalizeWireTermination(
  value: unknown,
): WireTermination | undefined {
  const source = recordValue(value);
  if (!source) return undefined;
  const contact = normalizeTerminationPart(source.contact);
  const seal = normalizeTerminationPart(source.seal);
  const stripLength = nonEmptyText(source.stripLength, 160);
  const tooling = nonEmptyText(source.tooling, 1_000);
  const notes = nonEmptyText(source.notes, MAX_TEXT);
  const comments = nonEmptyText(source.comments, MAX_PART_COMMENTS_LENGTH);
  const termination: WireTermination = {
    ...(contact ? { contact } : {}),
    ...(seal ? { seal } : {}),
    ...(stripLength ? { stripLength } : {}),
    ...(tooling ? { tooling } : {}),
    ...(notes ? { notes } : {}),
    ...(comments ? { comments } : {}),
  };
  return Object.values(termination).some(Boolean) ? termination : undefined;
}

function finiteOptionalNumber(value: unknown) {
  if (value === "" || value === null || value === undefined) return undefined;
  const number = Number(value);
  if (!Number.isFinite(number)) return undefined;
  return Math.min(1_000_000, Math.max(-1_000_000, number));
}

function normalizeAdditionalComponentPlacement(
  value: unknown,
): AdditionalComponentPlacement | undefined {
  const source = recordValue(value);
  if (!source) return undefined;
  const scope = ["cable", "wire", "termination"].includes(String(source.scope))
    ? (String(source.scope) as AdditionalComponentScope)
    : undefined;
  const end = ["from", "to", "both", "center"].includes(String(source.end))
    ? (String(source.end) as AdditionalComponentEnd)
    : undefined;
  const wireIds = Array.isArray(source.wireIds)
    ? source.wireIds.slice(0, MAX_ROWS).flatMap((wireId) =>
        typeof wireId === "string" || typeof wireId === "number"
          ? [wireId]
          : [],
      )
    : undefined;
  const offsetMm = finiteOptionalNumber(source.offsetMm);
  const pieceLengthMm = finiteOptionalNumber(source.pieceLengthMm);
  const note = nonEmptyText(source.note, MAX_TEXT);
  const placement: AdditionalComponentPlacement = {
    ...(scope ? { scope } : {}),
    ...(end ? { end } : {}),
    ...(wireIds?.length ? { wireIds } : {}),
    ...(offsetMm !== undefined ? { offsetMm } : {}),
    ...(pieceLengthMm !== undefined ? { pieceLengthMm } : {}),
    ...(note ? { note } : {}),
  };
  return Object.keys(placement).length ? placement : undefined;
}

export function normalizeAdditionalComponents(
  value: unknown,
): AdditionalComponent[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const usedIds = new Set<string>();
  const components = value.slice(0, 256).flatMap((entry) => {
    const source = recordValue(entry);
    const part = normalizeTerminationPart(entry);
    if (!source) return [];
    let id = textValue(source.id, "", 240);
    if (!id || usedIds.has(id)) id = createAdditionalComponentId();
    usedIds.add(id);
    const quantity = finiteOptionalNumber(source.qty);
    const multiplier = source.qtyMultiplier ?? source.qty_multiplier;
    const qtyMultiplier = nonEmptyText(multiplier, 80);
    const placement = normalizeAdditionalComponentPlacement(source.placement);
    const unit = nonEmptyText(source.unit, 80);
    const bgcolor = nonEmptyText(source.bgcolor, 80);
    const notes = nonEmptyText(source.notes, MAX_TEXT);
    if (
      !part &&
      quantity === undefined &&
      !qtyMultiplier &&
      !unit &&
      !bgcolor &&
      !notes &&
      !placement
    ) {
      return [];
    }
    return [
      {
        id,
        ...(part ?? {}),
        ...(quantity !== undefined ? { qty: quantity } : {}),
        ...(unit ? { unit } : {}),
        ...(qtyMultiplier ? { qtyMultiplier } : {}),
        ...(bgcolor ? { bgcolor } : {}),
        ...(notes ? { notes } : {}),
        ...(placement ? { placement } : {}),
      },
    ];
  });
  return components.length ? components : undefined;
}

export const normalizeConnectorAdditionalComponents =
  normalizeAdditionalComponents;

export function normalizeApprovedPartAlternatives(
  value: unknown,
): ApprovedPartAlternative[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const usedIds = new Set<string>();
  const alternatives = value.slice(0, MAX_ROWS).flatMap((entry) => {
    const source = recordValue(entry);
    if (!source) return [];
    let id = textValue(source.id, "", 240);
    if (!id || usedIds.has(id)) id = createApprovedPartAlternativeId();
    usedIds.add(id);
    const manufacturer = nonEmptyText(source.manufacturer, 500);
    const mpn = nonEmptyText(source.mpn, 500);
    const note = nonEmptyText(source.note, MAX_TEXT);
    return [
      {
        id,
        ...(manufacturer ? { manufacturer } : {}),
        ...(mpn ? { mpn } : {}),
        ...(note ? { note } : {}),
      },
    ];
  });
  return alternatives.length ? alternatives : undefined;
}

export function normalizeConnectorShieldTerminations(
  value: unknown,
): ConnectorShieldTermination[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const usedIds = new Set<string>();
  const terminations = value.slice(0, 64).flatMap((entry) => {
    const source = recordValue(entry);
    if (!source) return [];
    let id = textValue(source.id, "", 240);
    if (!id || usedIds.has(id)) id = createConnectorShieldTerminationId();
    usedIds.add(id);
    const label = nonEmptyText(source.label, 300);
    const manufacturer = nonEmptyText(source.manufacturer, 500);
    const mpn = nonEmptyText(source.mpn, 500);
    const stripLength = nonEmptyText(source.stripLength, 160);
    const note = nonEmptyText(source.note, MAX_TEXT);
    const comments = nonEmptyText(source.comments, MAX_PART_COMMENTS_LENGTH);
    return [{
      id,
      ...(label ? { label } : {}),
      ...(manufacturer ? { manufacturer } : {}),
      ...(mpn ? { mpn } : {}),
      ...(stripLength ? { stripLength } : {}),
      ...(note ? { note } : {}),
      ...(comments ? { comments } : {}),
    }];
  });
  return terminations.length ? terminations : undefined;
}

export function componentGroup(kind: ComponentKind): "connector" | "cable" {
  return CONNECTOR_KINDS.includes(kind) ? "connector" : "cable";
}

export function makeComponent(
  kind: ComponentKind,
  index: number,
  id = createId("component"),
): HarnessComponent {
  const counts: Record<ComponentKind, number> = {
    connector: 4,
    cable: 4,
    wire: 1,
    bundle: 4,
    splice: 3,
    junction: 4,
  };
  const prefixes: Record<ComponentKind, string> = {
    connector: "J",
    cable: "W",
    wire: "W",
    bundle: "W",
    splice: "S",
    junction: "N",
  };
  const count = counts[kind];
  const conductorIds = CABLE_KINDS.includes(kind)
    ? Array.from({ length: count }, () => createConductorId())
    : [];
  return {
    id,
    kind,
    designator: `${prefixes[kind]}${index}`,
    name: kind.charAt(0).toUpperCase() + kind.slice(1),
    x: 260 + ((index * 53) % 540),
    y: 110 + ((index * 47) % 390),
    pinCount: CONNECTOR_KINDS.includes(kind) ? count : 0,
    wireCount: CABLE_KINDS.includes(kind) ? count : 0,
    pinLabels: CONNECTOR_KINDS.includes(kind)
      ? Array.from({ length: count }, () => "")
      : [],
    wireLabels: CABLE_KINDS.includes(kind)
      ? Array.from({ length: count }, () => "")
      : [],
    conductorIds,
    ...(conductorIds.length
      ? { conductorUuids: createConductorUuidMap(conductorIds) }
      : {}),
    colors: CABLE_KINDS.includes(kind)
      ? Array.from(
          { length: count },
          (_, colorIndex) => ["RD", "BK", "WH", "GN"][colorIndex % 4],
        )
      : [],
    gauge: CABLE_KINDS.includes(kind) ? "22 AWG" : "",
    length: CABLE_KINDS.includes(kind) ? "1 m" : "",
    shield: false,
    loops: "",
    manufacturer: "",
    mpn: "",
    supplier: "",
    spn: "",
    notes: "",
  };
}

export function createEmptyProject(title = "Untitled Harness"): HarnessProject {
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    projectId: createId("project"),
    title,
    revision: "A",
    revisionHistory: [],
    company: "",
    notes: "",
    harnessImages: [],
    components: [],
    links: [],
    twistedPairs: [],
  };
}

function normalizeComponent(
  value: unknown,
  index: number,
  usedIds: Set<string>,
): HarnessComponent | undefined {
  const source = recordValue(value);
  if (!source || !COMPONENT_KINDS.has(source.kind as ComponentKind)) {
    return undefined;
  }
  const kind = source.kind as ComponentKind;
  const base = makeComponent(kind, index + 1);
  let id = textValue(source.id, base.id, 240);
  if (!id || usedIds.has(id)) id = createId("component");
  usedIds.add(id);
  const pinCount = CONNECTOR_KINDS.includes(kind)
    ? Math.round(numberValue(source.pinCount, base.pinCount, 1, MAX_ROWS))
    : 0;
  const wireCount = CABLE_KINDS.includes(kind)
    ? Math.round(numberValue(source.wireCount, base.wireCount, 1, MAX_ROWS))
    : 0;
  const photo = kind === "connector" ? normalizedPhoto(source.photo) : undefined;
  const additionalComponents = normalizeAdditionalComponents(
    source.additionalComponents,
  );
  const approvedAlternatives = normalizeApprovedPartAlternatives(
    source.approvedAlternatives,
  );
  const shieldTerminations = CONNECTOR_KINDS.includes(kind)
    ? normalizeConnectorShieldTerminations(source.shieldTerminations)
    : undefined;
  const shieldColor = CABLE_KINDS.includes(kind)
    ? nonEmptyText(source.shieldColor, 40)?.toUpperCase()
    : undefined;
  const insulationThicknessMm = CABLE_KINDS.includes(kind)
    ? readOptionalNonNegativeNumber(source.insulationThicknessMm, `${source.designator ?? id} Insulation Thickness`)
    : undefined;
  const assembly = recordValue(source.purchasedAssembly);
  if (source.purchasedAssembly !== undefined && (!assembly || !Array.isArray(assembly.includedConnectorIds) || assembly.includedConnectorIds.some(value => typeof value !== "string"))) {
    throw new Error(`${id}: Purchased Cable Assembly metadata must contain a list of connector IDs.`);
  }
  if (source.procurementType !== undefined && source.procurementType !== "components" && source.procurementType !== "purchasedAssembly") {
    throw new Error(`${id}: Invalid procurement type.`);
  }
  const purchasedAssembly = assembly ? {
    manufacturer: textValue(assembly.manufacturer, "", 500),
    mpn: textValue(assembly.mpn, "", 500),
    description: textValue(assembly.description, "", 4_000),
    ...normalizePartComments(assembly.comments),
    includedConnectorIds: stringList(assembly.includedConnectorIds),
    approvedAlternatives: normalizeApprovedPartAlternatives(assembly.approvedAlternatives),
  } : undefined;
  const rawConductorIds = stringList(source.conductorIds).slice(0, wireCount);
  const rawConductorUuids = recordValue(source.conductorUuids);
  const conductorIds: string[] = [];
  const conductorUuids: Record<string, string> = {};
  const usedConductorIds = new Set<string>();
  for (let conductorIndex = 0; conductorIndex < wireCount; conductorIndex += 1) {
    const candidate = rawConductorIds[conductorIndex]?.trim();
    const fallbackBase = `${id}-conductor-${conductorIndex + 1}`;
    let fallback = fallbackBase;
    let fallbackSuffix = 2;
    while (usedConductorIds.has(fallback)) {
      fallback = `${fallbackBase}-${fallbackSuffix}`;
      fallbackSuffix += 1;
    }
    const conductorId =
      candidate && !usedConductorIds.has(candidate) ? candidate : fallback;
    conductorIds.push(conductorId);
    usedConductorIds.add(conductorId);
    const rawUuid = rawConductorUuids?.[candidate ?? conductorId];
    if (typeof rawUuid === "string") conductorUuids[conductorId] = rawUuid;
  }
  const rawLengthOverrides =
    kind === "bundle" ? recordValue(source.conductorLengthOverrides) : undefined;
  const conductorLengthOverrides: Record<string, string> = {};
  if (rawLengthOverrides) {
    for (let conductorIndex = 0; conductorIndex < wireCount; conductorIndex += 1) {
      const rawId = rawConductorIds[conductorIndex]?.trim();
      const conductorId = conductorIds[conductorIndex];
      const rawValue =
        rawLengthOverrides[rawId === conductorId ? rawId : conductorId];
      const length = nonEmptyText(rawValue, 160);
      if (length) conductorLengthOverrides[conductorId] = length;
    }
  }
  return {
    ...base,
    id,
    designator: textValue(source.designator, base.designator, 160),
    name: textValue(source.name, base.name, 500),
    x: numberValue(
      source.x,
      base.x,
      -MAX_LAYOUT_COORDINATE,
      MAX_LAYOUT_COORDINATE,
    ),
    y: numberValue(
      source.y,
      base.y,
      -MAX_LAYOUT_COORDINATE,
      MAX_LAYOUT_COORDINATE,
    ),
    pinCount,
    wireCount,
    pinLabels: stringList(source.pinLabels).slice(0, pinCount),
    wireLabels: stringList(source.wireLabels).slice(0, wireCount),
    conductorIds,
    ...(wireCount ? { conductorUuids } : { conductorUuids: undefined }),
    ...(Object.keys(conductorLengthOverrides).length
      ? { conductorLengthOverrides }
      : {}),
    colors: stringList(source.colors)
      .slice(0, wireCount)
      .map((color) => color.toUpperCase()),
    gauge: textValue(source.gauge, base.gauge, 160),
    ...(insulationThicknessMm !== undefined ? { insulationThicknessMm } : {}),
    ...(source.procurementType ? { procurementType: source.procurementType as HarnessComponent["procurementType"] } : {}),
    ...(purchasedAssembly ? { purchasedAssembly } : {}),
    length: textValue(source.length, base.length, 160),
    shield: Boolean(source.shield),
    ...(shieldColor ? { shieldColor } : {}),
    loops: textValue(source.loops, "", 1_000),
    manufacturer: textValue(source.manufacturer, "", 500),
    mpn: textValue(source.mpn, "", 500),
    supplier: textValue(source.supplier, "", 500),
    spn: textValue(source.spn, "", 500),
    notes: textValue(source.notes, "", MAX_TEXT),
    ...normalizePartComments(source.comments),
    ...(photo ? { photo } : {}),
    ...(additionalComponents ? { additionalComponents } : {}),
    ...(approvedAlternatives ? { approvedAlternatives } : {}),
    ...(shieldTerminations ? { shieldTerminations } : {}),
  };
}

function normalizePort(
  value: unknown,
  nodes: Map<string, HarnessComponent>,
): PortRef | undefined {
  const source = recordValue(value);
  const nodeId = textValue(source?.nodeId, "", 240);
  const portId = textValue(source?.portId, "", 120);
  const side = source?.side;
  if (
    !nodes.has(nodeId) ||
    !/^(?:pin|wire):[1-9][0-9]*$|^shield$|^connector-shield:.+$/.test(portId) ||
    (side !== "left" && side !== "right")
  ) {
    return undefined;
  }
  const node = nodes.get(nodeId)!;
  if (portId.startsWith("pin:")) {
    if (!CONNECTOR_KINDS.includes(node.kind)) return undefined;
    const ordinal = Number(portId.slice("pin:".length));
    if (ordinal > node.pinCount) return undefined;
  } else if (portId.startsWith("wire:")) {
    if (!CABLE_KINDS.includes(node.kind)) return undefined;
    const ordinal = Number(portId.slice("wire:".length));
    if (ordinal > node.wireCount) return undefined;
  } else if (portId === "shield") {
    if (!CABLE_KINDS.includes(node.kind) || !node.shield) return undefined;
  } else {
    const shieldTerminationId = connectorShieldTerminationIdFromPort(portId);
    if (
      !CONNECTOR_KINDS.includes(node.kind) ||
      !shieldTerminationId ||
      !(node.shieldTerminations ?? []).some(
        (termination) => termination.id === shieldTerminationId,
      )
    ) return undefined;
  }
  return { nodeId, portId, side };
}

export function normalizeProject(value: unknown): ParsedProjectFile {
  const outer = recordValue(value);
  if (!outer) throw new Error("The project file must contain a JSON object.");

  const wrapped = outer.format === PROJECT_FILE_FORMAT;
  const rawProject = wrapped ? recordValue(outer.project) : outer;
  if (!rawProject) throw new Error("The project file does not contain a project.");

  const originalVersion = numberValue(rawProject.schemaVersion, 1, 1, 10_000);
  if (originalVersion > PROJECT_SCHEMA_VERSION) {
    throw new Error(
      `This project uses schema ${originalVersion}, but this WireForm release supports schema ${PROJECT_SCHEMA_VERSION}.`,
    );
  }
  if (!Array.isArray(rawProject.components) || !Array.isArray(rawProject.links)) {
    throw new Error("The project is missing its components or links.");
  }
  if (rawProject.components.length > MAX_COMPONENTS) {
    throw new Error(`Projects may contain at most ${MAX_COMPONENTS} components.`);
  }
  if (rawProject.links.length > MAX_LINKS) {
    throw new Error(`Projects may contain at most ${MAX_LINKS} links.`);
  }

  const usedIds = new Set<string>();
  const components = rawProject.components
    .map((component, index) => normalizeComponent(component, index, usedIds))
    .filter((component): component is HarnessComponent => Boolean(component));
  if (components.length !== rawProject.components.length) {
    throw new Error("The project contains an unsupported component type.");
  }
  const nodes = new Map(
    components.map((component) => [component.id, component]),
  );
  const usedLinkIds = new Set<string>();
  // Preserve invalid assembly-related references for explicit validation/repair.
  // Silently dropping them could make an incomplete purchased assembly look valid.
  const assemblyNodeIds = new Set(components.filter(node => node.procurementType === "purchasedAssembly")
    .flatMap(node => [node.id, ...(node.purchasedAssembly?.includedConnectorIds ?? [])]));
  const assemblyPort = (value: unknown): PortRef | undefined => {
    const port = recordValue(value);
    if (typeof port?.nodeId !== "string" || typeof port.portId !== "string" || (port.side !== "left" && port.side !== "right")) return undefined;
    return { nodeId: port.nodeId.slice(0, 240), portId: port.portId.slice(0, 120), side: port.side };
  };
  const links = rawProject.links.flatMap((value, index) => {
    const source = recordValue(value);
    const assemblyRelated = [source?.from, source?.to].some(value => assemblyNodeIds.has(String(recordValue(value)?.nodeId ?? "")));
    const from = normalizePort(source?.from, nodes) ?? (assemblyRelated ? assemblyPort(source?.from) : undefined);
    const to = normalizePort(source?.to, nodes) ?? (assemblyRelated ? assemblyPort(source?.to) : undefined);
    if (assemblyRelated && (!from || !to)) throw new Error(`Purchased Cable Assembly connection ${source?.id ?? index + 1} contains malformed endpoints.`);
    if (!from || !to) return [];
    let id = textValue(source?.id, `link-${index + 1}`, 240);
    if (!id || usedLinkIds.has(id)) id = createId("link");
    usedLinkIds.add(id);
    const termination = normalizeWireTermination(source?.termination);
    return [{ id, from, to, ...(termination ? { termination } : {}) }];
  });

  const usedPairIds = new Set<string>();
  const twistedPairs = (Array.isArray(rawProject.twistedPairs)
    ? rawProject.twistedPairs
    : []
  ).slice(0, MAX_COMPONENTS).flatMap((value, index) => {
    const source = recordValue(value);
    if (!source) return [];
    let id = textValue(source.id, `twisted-pair-${index + 1}`, 240);
    if (!id || usedPairIds.has(id)) id = createId("twisted-pair");
    usedPairIds.add(id);
    const members = (Array.isArray(source.members) ? source.members : [])
      .slice(0, 16)
      .flatMap((member): TwistedPairMember[] => {
        if (typeof member === "string") {
          return [{ kind: "wire", wireId: member.slice(0, 240) }];
        }
        const memberSource = recordValue(member);
        if (memberSource?.kind === "wire") {
          return [{
            kind: "wire",
            wireId: textValue(memberSource.wireId, "", 240),
          }];
        }
        if (memberSource?.kind === "bundle-conductor") {
          return [{
            kind: "bundle-conductor",
            bundleId: textValue(memberSource.bundleId, "", 240),
            conductorId: textValue(memberSource.conductorId, "", 240),
          }];
        }
        return [];
      });
    const twistPitch = normalizeTwistPitch(source.twistPitch, source.twistPitchMm);
    const direction: TwistDirection =
      source.twistDirection === "S" || source.twistDirection === "Z"
        ? source.twistDirection
        : "unspecified";
    return [{
      id,
      designator: textValue(source.designator, `TP${index + 1}`, 160),
      members,
      ...(twistPitch ? { twistPitch } : {}),
      twistDirection: direction,
      ...(textValue(source.note) ? { note: textValue(source.note) } : {}),
    }];
  });

  const schematicLayout = normalizeSchematicLayout(rawProject.schematicLayout);
  const topologyNotes = normalizeTopologyNotes(rawProject.topologyNotes, () => createId("topology-note"));
  const project: HarnessProject = {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    projectId: textValue(rawProject.projectId, createId("project"), 240),
    title: textValue(rawProject.title, "Untitled Harness", 500),
    revision: textValue(rawProject.revision, "", REVISION_LENGTH),
    revisionHistory: normalizeRevisionHistory(rawProject.revisionHistory),
    company: textValue(rawProject.company, "", 500),
    notes: textValue(rawProject.notes, "", MAX_TEXT),
    harnessImages: normalizeHarnessImages(rawProject.harnessImages),
    ...(schematicLayout ? { schematicLayout } : {}),
    ...(topologyNotes !== undefined ? { topologyNotes } : {}),
    ...(rawProject.attachments !== undefined
      ? { attachments: normalizeProjectAttachments(rawProject.attachments) }
      : {}),
    components,
    links,
    twistedPairs,
  };
  const repairedConductorUuids = repairProjectConductorUuids(project);
  return {
    project,
    ...(originalVersion < PROJECT_SCHEMA_VERSION
      ? { migratedFrom: originalVersion }
      : {}),
    ...(repairedConductorUuids ? { repairedConductorUuids } : {}),
  };
}

export function parseProjectFile(text: string): ParsedProjectFile {
  if (text.length > 180_000_000) {
    throw new Error("Native project files must be smaller than 180 MB.");
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("The selected project file is not valid JSON.");
  }
  return normalizeProject(value);
}

export function serializeProjectFile(project: HarnessProject) {
  validateTopologyNotes(project.topologyNotes);
  normalizeRevisionHistory(project.revisionHistory);
  for (const component of project.components) {
    if (CABLE_KINDS.includes(component.kind)) readOptionalNonNegativeNumber(component.insulationThicknessMm, `${component.designator} Insulation Thickness`);
  }
  const file: ProjectFile = {
    format: PROJECT_FILE_FORMAT,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    project,
  };
  return JSON.stringify(file, null, 2);
}

export function cloneProject(project: HarnessProject): HarnessProject {
  // File data is immutable Base64 text. Share those strings across history
  // snapshots instead of structured-cloning megabytes on every component drag.
  const { attachments, ...rest } = project;
  return {
    ...structuredClone(rest),
    ...(attachments ? { attachments: attachments.map((file) => ({ ...file })) } : {}),
  };
}

export function remapTopologyLink(
  link: TopologyLink,
  id: string,
  nodeIds: ReadonlyMap<string, string>,
  portIds: ReadonlyMap<string, string> = new Map(),
): TopologyLink {
  return {
    id,
    from: {
      ...link.from,
      nodeId: nodeIds.get(link.from.nodeId) ?? link.from.nodeId,
      portId: portIds.get(`${link.from.nodeId}/${link.from.portId}`) ?? link.from.portId,
    },
    to: {
      ...link.to,
      nodeId: nodeIds.get(link.to.nodeId) ?? link.to.nodeId,
      portId: portIds.get(`${link.to.nodeId}/${link.to.portId}`) ?? link.to.portId,
    },
    ...(link.termination
      ? { termination: structuredClone(link.termination) }
      : {}),
  };
}
