import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Box,
  Cable,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleDot,
  ClipboardPaste,
  Combine,
  Copy,
  Database,
  Download,
  Eye,
  FileCode2,
  FileDown,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FileUp,
  FolderOpen,
  GitBranch,
  History,
  ImagePlus,
  Images,
  Library,
  Link2,
  LoaderCircle,
  Maximize2,
  Minus,
  Network,
  Paperclip,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Settings2,
  Shield,
  Square,
  SquareCheck,
  StickyNote,
  Trash2,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import YAML from "yaml";
import { ProjectFilesDialog } from "./ProjectFilesDialog";
import { BomPreview } from "./BomPreview";
import { AssemblyOverview } from "./AssemblyOverview";
import { RevisionHistoryView } from "./RevisionHistoryView";
import { applyRevisionHistoryChange, REVISION_LENGTH, type RevisionHistoryChange } from "./revision-history";
import { DocumentViewer, PdfDocumentContent } from "./ProjectFileViewer";
import type { GeneratedPdfReport } from "./pdf-report";
import { TopologyNotesLayer, type TopologyNotesHandle } from "./TopologyNotesLayer";
import { TOPOLOGY_NOTE_LIMIT, validateTopologyNotes, type TopologyStickyNote } from "./topology-notes";
import { OnshapeLengthsDialog } from "./OnshapeLengthsDialog";
import { MAX_ONSHAPE_LENGTH_FILE_BYTES, parseOnshapeLengthFile, type OnshapeLengthFile } from "./onshape-length-file";
import { applyOnshapeLengths } from "./onshape-length-import";
import { Field } from "./EditorField";
import { WireColorEditor, WireColorSwatch } from "./WireColorEditor";
import { OptionalNumberPropertyEditor, WireGaugeEditor } from "./PropertyValueEditors";
import { TwistPitchEditor } from "./TwistPitchEditor";
import { formatTwistPitchMm } from "./twist-pitch";
import { INSULATION_THICKNESS_HELP } from "./insulation-thickness";
import { isOptionalNonNegativeNumber } from "./numeric-property";
import { PropertyEditorDialog } from "./PropertyEditorDialog";
import { PartIdentityDialog } from "./PartIdentityDialog";
import { applyPartIdentity, extractPartIdentity, supportsPartIdentity, type PartIdentitySnapshot } from "./part-identity";
import { projectAttachmentLimitWarnings } from "./project-files";
import {
  bomFilenameForTitle,
  buildBomRows,
  buildReportBom,
  buildPurchasedAssemblyBomItems,
  serializeBomCsv,
  type BomRow,
} from "./bom";
import { reportDiagramAccessoryItems } from "./report-additional-components";
import {
  ONSHAPE_CSV_COLUMNS,
  buildOnshapeCableWireExport,
  onshapeCsvFilenameForTitle,
  onshapeExportHasErrors,
  onshapeExportHasWarnings,
  serializeOnshapeCableWireCsv,
} from "./onshape-export";
import { buildConnectionHoverInfoIndex } from "./connection-hover";
import { isPurchasedAssembly, manufacturingProject, purchasedAssemblyCandidates, purchasedAssemblyConnectorIssue, remapPurchasedAssembly, resolvePurchasedAssemblies } from "./purchased-assemblies";
import {
  getBundleConductorLengthOverride,
  getEffectiveBundleConductorLength,
  remapBundleConductorLengthOverrides,
  validateBundleConductorLengths,
  withBundleConductorLengthOverride,
} from "./bundle-conductors";
import {
  buildPhysicalConnectionMemberLinkIndex,
  physicalConnectionMemberKey,
} from "./connection-topology";
import {
  CABLE_QUANTITY_MODES,
  CONNECTOR_QUANTITY_MODES,
  additionalComponentModeLabel,
  additionalComponentQuantity,
  additionalComponentToWireViz,
  cloneAdditionalComponentsWithNewIds,
  createAdditionalComponentPreset,
  validateAdditionalComponents,
  type AdditionalComponentPreset,
} from "./additional-components";
import { CENTER_PLACEMENT_LABEL, centerPlacementText, resolveCenterPlacement } from "./additional-component-placement";
import {
  cloneApprovedAlternativesWithNewIds,
  createApprovedPartAlternative,
  supportsApprovedAlternatives,
  validateApprovedAlternatives,
} from "./approved-alternatives";
import {
  buildHarnessReportModel,
  htmlReportFilenameForTitle,
  prepareHarnessDiagramSvg,
  renderHarnessReportHtml,
} from "./html-report";
import {
  approximateDataUrlBytes,
  prepareConnectorPhoto,
  prepareHarnessImage,
  validateHarnessImages,
} from "./images";
import {
  componentToTemplate,
  createLibrary,
  createLibraryCollection,
  instantiateTemplateWithRelationships,
  mergeTemplates,
  normalizeLibraryCollection,
  parseLibraryFile,
  serializeLibrary,
  serializeLibraryBackup,
  serializeTemplateSelection,
  type ComponentTemplate,
  type DuplicateMode,
  type LibraryCollection,
} from "./library";
import {
  CABLE_KINDS,
  CONNECTOR_KINDS,
  MAX_PART_COMMENTS_LENGTH,
  PROJECT_SCHEMA_VERSION,
  cloneProject,
  componentGroup,
  connectorShieldPortId,
  connectorShieldTerminationIdFromPort,
  createConductorId,
  createConductorUuidMap,
  createConnectorShieldTerminationId,
  createEmptyProject,
  makeComponent,
  normalizeProject,
  parseProjectFile,
  repairProjectConductorUuids,
  remapTopologyLink,
  serializeProjectFile,
  validateProjectConductorUuids,
  type AdditionalComponent,
  type AdditionalComponentPlacement,
  type ApprovedPartAlternative,
  type ComponentKind,
  type ConnectorShieldTermination,
  type HarnessComponent,
  type HarnessImage,
  type HarnessProject,
  type PortRef,
  type TerminationPart,
  type TopologyLink,
  type TwistedPair,
} from "./model";
import {
  cloneConnectorShieldTerminationsWithNewIds,
  connectorShieldLabel,
  findConnectorShieldTermination,
  validateConnectorShieldTerminations,
} from "./connector-shields";
import {
  getConnectedPinSignal,
  getConnectorPinLabel,
  getPinDisplayName,
  getPinTraceLabel,
  pinLabelsForCount,
  setConnectorPinLabel,
  validateConnectorPinLabels,
} from "./pin-labels";
import {
  AUTOSAVE_KEY,
  LIBRARIES_KEY,
  WIREVIZ_OUTPUT_VISIBILITY_KEY,
  readLocalDocument,
  writeLocalDocument,
} from "./storage";
import {
  buildConnectorShieldDiagramRoutes,
  buildShieldDiagramStyles,
  buildWireVizShieldConnections,
} from "./shield-routing";
import { WIREVIZ_VERSION } from "./vendor";
import {
  applyContactToConnectedPins,
  collectConnectorAdditionalComponents,
  compactWireTermination,
  findConnectorPinLink,
  getTerminationPartLabel,
  hasWireTerminationData,
  validateTerminationMetadata,
  type TerminationField,
  type TerminationPartField,
} from "./termination";
import {
  importWireVizYaml,
  type WireVizImportCandidate,
} from "./wireviz-import";
import {
  cloneTwistedPairsForPaste,
  allocateTwistedPairDesignator,
  bundleConductorMember,
  createTwistedPair,
  findTwistedPairForBundleConductor,
  findTwistedPairForWire,
  getTwistedPairMemberDisplay,
  resolveTwistedPairMember,
  sameTwistedPairMember,
  twistedPairMemberComponentId,
  twistedPairMemberKey,
  twistedPairCreationIssue,
  validateTwistedPairs,
  withoutTwistedPairsForConductorIds,
  withoutTwistedPairsForMembers,
} from "./twisted-pair";
import {
  getWireColorCssBackground,
  getWireColorDisplay,
  getWireColorHex,
  getWireColorStripeHex,
  validateWireColors,
} from "./wire-colors";
import {
  GRID_MAJOR_DIVISIONS,
  MAX_ZOOM,
  MIN_ZOOM,
  boundsHeight,
  boundsWidth,
  fitBoundsToViewport,
  getAdaptiveGridStep,
  getContentBounds,
  getDragWorldDelta,
  getWorkspaceBounds,
  gridLineOffset,
  screenToWorld,
  unionBounds,
  worldToWorkspace,
  type Bounds,
  type LayoutRect,
} from "./workspace-bounds";
import { bindTopologyWheelZoom, scrollForZoomAnchor, topologyWheelZoom, viewportZoomAnchor, type ViewportZoomAnchor } from "./topology-zoom";
import { HarnessSchematic, HarnessViewTabs } from "./HarnessSchematic";
import {
  DEFAULT_REPORT_EXPORT_OPTIONS, shouldIncludeAssemblyOverview, shouldIncludeHarnessAssemblyDrawing, shouldIncludeHarnessSchematic, shouldIncludeRevisionHistory, type ReportExportOptions,
} from "./report-export-options";

interface ValidationResult {
  errors: string[];
  warnings: string[];
}

interface DragState {
  ids: string[];
  anchorId: string;
  startX: number;
  startY: number;
  origins: Record<string, { x: number; y: number }>;
  before: HarnessProject;
}

interface MarqueeState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  initialIds: string[];
}

interface ComponentClipboard {
  components: HarnessComponent[];
  links: TopologyLink[];
  twistedPairs: TwistedPair[];
}

interface PreviewMessage {
  type: "ready" | "result" | "failure";
  requestId?: string;
  svg?: string;
  dot?: string;
  versions?: {
    wireviz: string;
    pyodide: string;
    graphviz: string;
  };
  message?: string;
}

interface PendingReportRender {
  resolve: (svg: string) => void;
  reject: (error: Error) => void;
}

const NODE_WIDTH = 224;
const NODE_HEADER = 62;
const ROW_HEIGHT = 32;
const NODE_PHOTO_HEIGHT = 118;

const KIND_META: Record<
  ComponentKind,
  {
    label: string;
    singular: string;
    icon: typeof Box;
    description: string;
  }
> = {
  connector: {
    label: "Connector",
    singular: "Connector",
    icon: Box,
    description: "Housing with numbered pins",
  },
  cable: {
    label: "Cable",
    singular: "Cable",
    icon: Cable,
    description: "Multi-conductor jacketed cable",
  },
  wire: {
    label: "Wire",
    singular: "Wire",
    icon: CircleDot,
    description: "Single conductor",
  },
  bundle: {
    label: "Bundle",
    singular: "Bundle",
    icon: Combine,
    description: "Grouped loose conductors",
  },
  splice: {
    label: "Splice",
    singular: "Splice",
    icon: GitBranch,
    description: "Inline electrical join",
  },
  junction: {
    label: "Junction",
    singular: "Junction",
    icon: Network,
    description: "Multi-way branch point",
  },
};

function createStarterProject(): HarnessProject {
  const components: HarnessComponent[] = [
    {
      id: "connector-controller",
      kind: "connector",
      designator: "J1",
      name: "Controller",
      x: 90,
      y: 145,
      pinCount: 3,
      wireCount: 0,
      pinLabels: ["V+", "CAN_H", "CAN_L"],
      wireLabels: [],
      conductorIds: [],
      colors: [],
      gauge: "",
      length: "",
      shield: false,
      loops: "",
      manufacturer: "",
      mpn: "",
      supplier: "",
      spn: "",
      notes: "Main controller interface",
    },
    {
      id: "cable-main",
      kind: "cable",
      designator: "W1",
      name: "Main trunk",
      x: 470,
      y: 145,
      pinCount: 0,
      wireCount: 3,
      pinLabels: [],
      wireLabels: ["POWER", "CAN_H", "CAN_L"],
      conductorIds: [
        "cable-main-conductor-1",
        "cable-main-conductor-2",
        "cable-main-conductor-3",
      ],
      colors: ["RD", "WHGN", "WHBU"],
      gauge: "22 AWG",
      length: "0.8 m",
      shield: true,
      loops: "",
      manufacturer: "",
      mpn: "",
      supplier: "",
      spn: "",
      notes: "Shielded CAN and power cable",
    },
    {
      id: "connector-sensor",
      kind: "connector",
      designator: "J2",
      name: "Sensor",
      x: 850,
      y: 145,
      pinCount: 3,
      wireCount: 0,
      pinLabels: ["V+", "CAN_H", "CAN_L"],
      wireLabels: [],
      conductorIds: [],
      colors: [],
      gauge: "",
      length: "",
      shield: false,
      loops: "",
      manufacturer: "",
      mpn: "",
      supplier: "",
      spn: "",
      notes: "Remote sensor connector",
    },
  ];

  const links: TopologyLink[] = [];
  for (let index = 1; index <= 3; index += 1) {
    links.push(
      {
        id: `link-j1-w1-${index}`,
        from: {
          nodeId: "connector-controller",
          portId: `pin:${index}`,
          side: "right",
        },
        to: {
          nodeId: "cable-main",
          portId: `wire:${index}`,
          side: "left",
        },
      },
      {
        id: `link-w1-j2-${index}`,
        from: {
          nodeId: "cable-main",
          portId: `wire:${index}`,
          side: "right",
        },
        to: {
          nodeId: "connector-sensor",
          portId: `pin:${index}`,
          side: "left",
        },
      },
    );
  }

  const project: HarnessProject = {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    projectId: "project-starter",
    title: "CAN Sensor Harness",
    revision: "A",
    revisionHistory: [],
    company: "",
    notes: "",
    harnessImages: [],
    components,
    links,
    twistedPairs: [],
  };
  repairProjectConductorUuids(project);
  return project;
}

function listForCount(values: string[], count: number, fallback: string) {
  return Array.from({ length: count }, (_, index) => values[index] ?? fallback);
}


function naturalSort(a: string, b: string) {
  return a.localeCompare(b, undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

function storageSizeLabel(bytes: number) {
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1_000).toFixed(1)} kB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function getNodeRows(node: HarnessComponent) {
  if (CONNECTOR_KINDS.includes(node.kind)) {
    return node.pinCount + (node.shieldTerminations?.length ?? 0);
  }
  return node.wireCount + (node.shield ? 1 : 0);
}

function getNodeHeight(node: HarnessComponent) {
  return (
    NODE_HEADER +
    (node.photo ? NODE_PHOTO_HEIGHT : 0) +
    Math.max(getNodeRows(node), 1) * ROW_HEIGHT +
    12
  );
}

function componentLayoutRect(node: HarnessComponent): LayoutRect {
  return {
    x: node.x,
    y: node.y,
    width: NODE_WIDTH,
    height: getNodeHeight(node),
  };
}

function parsePortNumber(portId: string) {
  const [, value] = portId.split(":");
  return Number(value);
}

function canonicalEndpoint(port: PortRef) {
  const nodePort =
    port.portId.startsWith("pin:") ||
    connectorShieldTerminationIdFromPort(port.portId)
    ? port.portId
    : `${port.portId}:${port.side}`;
  return `${port.nodeId}/${nodePort}`;
}

function nodePoint(node: HarnessComponent, port: PortRef) {
  const connectorShieldId = connectorShieldTerminationIdFromPort(port.portId);
  const connectorShieldIndex = connectorShieldId
    ? (node.shieldTerminations ?? []).findIndex(
        (termination) => termination.id === connectorShieldId,
      )
    : -1;
  const index = port.portId === "shield"
    ? node.wireCount
    : connectorShieldIndex >= 0
      ? node.pinCount + connectorShieldIndex
      : parsePortNumber(port.portId) - 1;
  return {
    x: node.x + (port.side === "right" ? NODE_WIDTH : 0),
    y:
      node.y +
      NODE_HEADER +
      (node.photo ? NODE_PHOTO_HEIGHT : 0) +
      index * ROW_HEIGHT +
      ROW_HEIGHT / 2,
  };
}

function oppositePort(link: TopologyLink, nodeId: string) {
  return link.from.nodeId === nodeId ? link.to : link.from;
}

function isPortUsed(project: HarnessProject, port: PortRef) {
  const canonical = canonicalEndpoint(port);
  return project.links.some(
    (link) =>
      canonicalEndpoint(link.from) === canonical ||
      canonicalEndpoint(link.to) === canonical,
  );
}

function parseLoops(value: string, pinCount: number) {
  return value
    .split(",")
    .map((pair) =>
      pair
        .trim()
        .split("-")
        .map((pin) => Number(pin.trim())),
    )
    .filter(
      (pair) =>
        pair.length === 2 &&
        pair.every((pin) => Number.isInteger(pin) && pin > 0 && pin <= pinCount),
    );
}

export function buildWireVizDocument(project: HarnessProject) {
  const connectorNodes = project.components
    .filter((node) => CONNECTOR_KINDS.includes(node.kind))
    .sort((a, b) => naturalSort(a.designator, b.designator));
  const cableNodes = project.components
    .filter((node) => CABLE_KINDS.includes(node.kind))
    .sort((a, b) => naturalSort(a.designator, b.designator));

  const connectors: Record<string, Record<string, unknown>> = {};
  for (const node of connectorNodes) {
    const connector: Record<string, unknown> = {
      type:
        node.kind === "splice"
          ? node.name || "Splice"
          : node.kind === "junction"
            ? node.name || "Junction"
            : node.name || "Connector",
      pincount: node.pinCount,
    };
    const labels = pinLabelsForCount(node.pinLabels, node.pinCount);
    if (labels.some(Boolean)) connector.pinlabels = labels;

    const explicitLoops = parseLoops(node.loops, node.pinCount);
    const commonLoops =
      node.kind === "splice" || node.kind === "junction"
        ? Array.from({ length: Math.max(node.pinCount - 1, 0) }, (_, index) => [
            index + 1,
            index + 2,
          ])
        : [];
    const loops = explicitLoops.length ? explicitLoops : commonLoops;
    if (loops.length) connector.loops = loops;
    if (node.kind !== "connector") {
      connector.style = "simple";
      connector.show_name = true;
      connector.show_pincount = false;
    }
    if (node.manufacturer) connector.manufacturer = node.manufacturer;
    if (node.mpn) connector.mpn = node.mpn;
    if (node.supplier) connector.supplier = node.supplier;
    if (node.spn) connector.spn = node.spn;
    if (node.notes) connector.notes = node.notes;
    const additionalComponents = collectConnectorAdditionalComponents(
      project,
      node.id,
    );
    if (additionalComponents.length) {
      connector.additional_components = additionalComponents;
    }
    connectors[node.designator] = connector;
  }

  const cables: Record<string, Record<string, unknown>> = {};
  for (const node of cableNodes) {
    const cable: Record<string, unknown> = {
      wirecount: node.wireCount,
    };
    if (node.kind === "bundle") cable.category = "bundle";
    if (node.name) cable.type = node.name;
    if (node.gauge) cable.gauge = node.gauge;
    if (node.length) cable.length = node.length;
    const colors = listForCount(node.colors, node.wireCount, "BK");
    if (colors.length) cable.colors = colors;
    const labels = listForCount(node.wireLabels, node.wireCount, "");
    if (labels.some(Boolean)) cable.wirelabels = labels;
    if (node.shield) cable.shield = true;
    if (node.manufacturer) cable.manufacturer = node.manufacturer;
    if (node.mpn) cable.mpn = node.mpn;
    if (node.supplier) cable.supplier = node.supplier;
    if (node.spn) cable.spn = node.spn;
    if (node.notes) cable.notes = node.notes;
    const additionalComponents = (node.additionalComponents ?? []).flatMap(
      (component) => {
        const serialized = additionalComponentToWireViz(project, node, component);
        return serialized ? [serialized] : [];
      },
    );
    if (additionalComponents.length) {
      cable.additional_components = additionalComponents;
    }
    cables[node.designator] = cable;
  }

  const connections: Array<Array<Record<string, string | number>>> = [];
  for (const cable of cableNodes) {
    for (let conductor = 1; conductor <= cable.wireCount; conductor += 1) {
      const path: Array<Record<string, string | number>> = [];
      const left = project.links.find(
        (link) =>
          [link.from, link.to].some(
            (port) =>
              port.nodeId === cable.id &&
              port.portId === `wire:${conductor}` &&
              port.side === "left",
          ),
      );
      const right = project.links.find(
        (link) =>
          [link.from, link.to].some(
            (port) =>
              port.nodeId === cable.id &&
              port.portId === `wire:${conductor}` &&
              port.side === "right",
          ),
      );

      if (left) {
        const other = oppositePort(left, cable.id);
        const node = project.components.find(
          (component) => component.id === other.nodeId,
        );
        if (node) path.push({ [node.designator]: parsePortNumber(other.portId) });
      }
      if (left || right) path.push({ [cable.designator]: conductor });
      if (right) {
        const other = oppositePort(right, cable.id);
        const node = project.components.find(
          (component) => component.id === other.nodeId,
        );
        if (node) path.push({ [node.designator]: parsePortNumber(other.portId) });
      }
      if (path.length >= 2) connections.push(path);
    }

    if (cable.shield) {
      connections.push(...buildWireVizShieldConnections(project, cable));
    }
  }

  return {
    metadata: {
      title: project.title,
      ...(project.company ? { company: project.company } : {}),
      ...(project.revision ? { revision: project.revision } : {}),
    },
    options: {
      mini_bom_mode: true,
    },
    connectors,
    cables,
    connections,
  };
}

export function buildManufacturingWireVizDocument(project: HarnessProject) {
  const document = buildWireVizDocument(manufacturingProject(project));
  const items = buildPurchasedAssemblyBomItems(project);
  return { ...document, ...(items.length ? { additional_bom_items: items } : {}) };
}

function validateProject(project: HarnessProject): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  errors.push(...resolvePurchasedAssemblies(project).errors);
  const designators = new Map<string, number>();

  for (const node of project.components) {
    const designator = node.designator.trim();
    designators.set(designator, (designators.get(designator) ?? 0) + 1);
    if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(designator)) {
      errors.push(`${node.name || node.kind} has an invalid designator.`);
    }
    if (CONNECTOR_KINDS.includes(node.kind) && node.pinCount < 1) {
      errors.push(`${node.designator} needs at least one pin.`);
    }
    if (CABLE_KINDS.includes(node.kind) && node.wireCount < 1) {
      errors.push(`${node.designator} needs at least one conductor.`);
    }
    if (CABLE_KINDS.includes(node.kind) && !isOptionalNonNegativeNumber(node.insulationThicknessMm)) {
      errors.push(`${node.designator}: Insulation Thickness must be a finite number greater than or equal to zero, or unspecified.`);
    }
  }

  for (const [designator, count] of designators) {
    if (count > 1) errors.push(`Designator ${designator} is used more than once.`);
  }

  if (!project.title.trim()) errors.push("Harness title is required.");
  if (project.components.length === 0) warnings.push("The canvas is empty.");
  if (project.links.length === 0) warnings.push("The harness has no connections.");

  warnings.push(...validateTerminationMetadata(project));
  const additionalComponentIssues = validateAdditionalComponents(project);
  errors.push(...additionalComponentIssues.errors);
  warnings.push(...additionalComponentIssues.warnings);
  const approvedAlternativeIssues = validateApprovedAlternatives(project);
  errors.push(...approvedAlternativeIssues.errors);
  warnings.push(...approvedAlternativeIssues.warnings);
  const twistedPairIssues = validateTwistedPairs(project);
  errors.push(...twistedPairIssues.errors);
  warnings.push(...twistedPairIssues.warnings);
  const bundleLengthIssues = validateBundleConductorLengths(project);
  errors.push(...bundleLengthIssues.errors);
  warnings.push(...bundleLengthIssues.warnings);
  const harnessImageIssues = validateHarnessImages(project);
  errors.push(...harnessImageIssues.errors);
  warnings.push(...harnessImageIssues.warnings);
  warnings.push(...validateConnectorPinLabels(project));
  errors.push(...validateConnectorShieldTerminations(project));
  warnings.push(...validateWireColors(project));
  for (const identityIssue of validateProjectConductorUuids(project)) {
    const component = project.components.find(
      (candidate) => candidate.id === identityIssue.componentId,
    );
    const conductorNumber = component
      ? component.conductorIds.indexOf(identityIssue.conductorId) + 1
      : 0;
    const label = component
      ? `${component.designator} conductor ${Math.max(1, conductorNumber)}`
      : identityIssue.componentId;
    errors.push(
      identityIssue.code === "MISSING_CONDUCTOR_UUID"
        ? `${label} has no persistent UUID.`
        : identityIssue.code === "INVALID_CONDUCTOR_UUID"
          ? `${label} has an invalid persistent UUID.`
          : `${label} duplicates another physical conductor UUID.`,
    );
  }

  for (const link of project.links) {
    let linkEndpointsValid = true;
    for (const endpoint of [link.from, link.to]) {
      const node = project.components.find(
        (component) => component.id === endpoint.nodeId,
      );
      const ordinal = parsePortNumber(endpoint.portId);
      const valid =
        node &&
        ((endpoint.portId.startsWith("pin:") &&
          CONNECTOR_KINDS.includes(node.kind) &&
          ordinal >= 1 &&
          ordinal <= node.pinCount) ||
          (endpoint.portId.startsWith("wire:") &&
            CABLE_KINDS.includes(node.kind) &&
            ordinal >= 1 &&
            ordinal <= node.wireCount) ||
          (endpoint.portId === "shield" &&
            CABLE_KINDS.includes(node.kind) &&
            node.shield) ||
          (connectorShieldTerminationIdFromPort(endpoint.portId) !== undefined &&
            CONNECTOR_KINDS.includes(node.kind) &&
            Boolean(findConnectorShieldTermination(node, endpoint.portId))));
      if (!valid) {
        errors.push(`Connection ${link.id} has a dangling or invalid endpoint.`);
        linkEndpointsValid = false;
        break;
      }
    }
    if (linkEndpointsValid) {
      const connectorEndpoint = [link.from, link.to].find((endpoint) => {
        const node = project.components.find((component) => component.id === endpoint.nodeId);
        return Boolean(node && CONNECTOR_KINDS.includes(node.kind));
      });
      const cableEndpoint = [link.from, link.to].find((endpoint) => {
        const node = project.components.find((component) => component.id === endpoint.nodeId);
        return Boolean(node && CABLE_KINDS.includes(node.kind));
      });
      if (
        connectorEndpoint &&
        cableEndpoint &&
        connectorShieldTerminationIdFromPort(connectorEndpoint.portId) &&
        cableEndpoint.portId !== "shield"
      ) {
        errors.push(
          `Connection ${link.id} connects a connector shield termination to a numbered conductor.`,
        );
      }
    }
  }

  for (const node of project.components.filter((component) =>
    CABLE_KINDS.includes(component.kind),
  )) {
    for (let conductor = 1; conductor <= node.wireCount; conductor += 1) {
      const connectedSides = ["left", "right"].filter((side) =>
        project.links.some((link) =>
          [link.from, link.to].some(
            (port) =>
              port.nodeId === node.id &&
              port.portId === `wire:${conductor}` &&
              port.side === side,
          ),
        ),
      );
      if (connectedSides.length === 1) {
        warnings.push(`${node.designator} conductor ${conductor} has an open end.`);
      }
    }
  }

  return { errors, warnings };
}

function makeNode(kind: ComponentKind, index: number): HarnessComponent {
  const node = makeComponent(kind, index);
  return { ...node, name: KIND_META[kind].singular };
}

function csvValues(value: string) {
  return value.split(",").map((part) => part.trim());
}

function filenameFor(title: string) {
  const clean = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return clean || "wireviz-harness";
}

function copiedDesignator(designator: string, used: Set<string>) {
  const base = `${designator || "COMP"}_COPY`;
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${base}${suffix}`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
}

export function HarnessStudio() {
  const [project, setProject] = useState<HarnessProject>(() =>
    createStarterProject(),
  );
  const [selectedId, setSelectedId] = useState<string | null>(
    "connector-controller",
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([
    "connector-controller",
  ]);
  const [selectedBundleConductorIds, setSelectedBundleConductorIds] = useState<
    string[]
  >([]);
  const [pendingPort, setPendingPort] = useState<PortRef | null>(null);
  const [zoom, setZoom] = useState(0.9);
  const [schematicView, setSchematicView] = useState(false);
  const [revisionHistoryOpen, setRevisionHistoryOpen] = useState(false);
  const [assemblyOverview, setAssemblyOverview] = useState<"closed" | "open" | "hidden">("closed");
  const assemblyOverviewOpen = assemblyOverview === "open";
  const topologyHidden = schematicView || revisionHistoryOpen || assemblyOverviewOpen;
  const [showGrid, setShowGrid] = useState(true);
  const [snapToGridEnabled, setSnapToGridEnabled] = useState(true);
  const [topologyNoteRects, setTopologyNoteRects] = useState<LayoutRect[]>([]);
  const [showWireVizOutput, setShowWireVizOutput] = useState<boolean | null>(null);
  // The drawer can be used alongside either workspace view. Keep track of
  // which region was active before focus moves to the Tools menu.
  const outputActiveRef = useRef(false);
  const [activeOutput, setActiveOutput] = useState<"preview" | "yaml">(
    "preview",
  );
  const [previewSvg, setPreviewSvg] = useState("");
  const [previewStatus, setPreviewStatus] = useState<
    "loading" | "rendering" | "ready" | "error"
  >("loading");
  const [previewMessage, setPreviewMessage] = useState(
    "Starting the local WireViz runtime…",
  );
  const [runtimeVersions, setRuntimeVersions] = useState<
    PreviewMessage["versions"]
  >();
  const [notice, setNotice] = useState(
    "Select any component to edit its properties.",
  );
  const [historyState, setHistoryState] = useState({
    canUndo: false,
    canRedo: false,
  });
  const [drag, setDrag] = useState<DragState | null>(null);
  const [hoveredConnectionMember, setHoveredConnectionMember] = useState<
    string | null
  >(null);
  const [dragWorkspaceBounds, setDragWorkspaceBounds] =
    useState<Bounds | null>(null);
  const [marquee, setMarquee] = useState<MarqueeState | null>(null);
  const [hasClipboard, setHasClipboard] = useState(false);
  const [storageReady, setStorageReady] = useState(false);
  const [autosaveBlocked, setAutosaveBlocked] = useState(false);
  const [autosaveStatus, setAutosaveStatus] = useState<
    "loading" | "saving" | "saved" | "error"
  >("loading");
  const [dirty, setDirty] = useState(false);
  const [reportExporting, setReportExporting] = useState(false);
  const [pdfExporting, setPdfExporting] = useState(false);
  const [pdfError, setPdfError] = useState("");
  const [pdfPreview, setPdfPreview] = useState<{
    generated: GeneratedPdfReport;
    project: HarnessProject;
    options: ReportExportOptions;
  } | null>(null);
  const pdfRequestRef = useRef<{ controller: AbortController; preview: boolean } | null>(null);
  const reportSettingsRef = useRef<HTMLDetailsElement>(null);
  // There is no saved report-preferences store; keep both exports synchronized
  // across menu openings and project changes without touching project autosave.
  const [reportExportOptions, setReportExportOptions] = useState<ReportExportOptions>({ ...DEFAULT_REPORT_EXPORT_OPTIONS });
  const previewStale = pdfPreview !== null && (pdfPreview.project !== project ||
    shouldIncludeHarnessSchematic(pdfPreview.options) !== shouldIncludeHarnessSchematic(reportExportOptions) ||
    shouldIncludeRevisionHistory(pdfPreview.options) !== shouldIncludeRevisionHistory(reportExportOptions) ||
    shouldIncludeAssemblyOverview(pdfPreview.options) !== shouldIncludeAssemblyOverview(reportExportOptions) ||
    shouldIncludeHarnessAssemblyDrawing(pdfPreview.options) !== shouldIncludeHarnessAssemblyDrawing(reportExportOptions));
  const [onshapeExportOpen, setOnshapeExportOpen] = useState(false);
  const [bomPreviewRows, setBomPreviewRows] = useState<BomRow[] | null>(null);
  const [bomPreviewItem, setBomPreviewItem] = useState<number>();
  const [onshapeLengthImport, setOnshapeLengthImport] = useState<{ file: OnshapeLengthFile; filename: string } | null>(null);
  const [onshapeWarningsAcknowledged, setOnshapeWarningsAcknowledged] =
    useState(false);
  const [libraries, setLibraries] = useState<LibraryCollection>(() =>
    createLibraryCollection(),
  );
  const [librariesReady, setLibrariesReady] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [projectFilesOpen, setProjectFilesOpen] = useState(false);
  const [propertyEditorOpen, setPropertyEditorOpen] = useState(false);
  const [propertyEditorComponentId, setPropertyEditorComponentId] = useState<string>();
  const [identityClipboard, setIdentityClipboard] = useState<PartIdentitySnapshot | null>(null);
  const [identityTargetId, setIdentityTargetId] = useState<string | null>(null);
  const [harnessView, setHarnessView] = useState<"notes" | "images">("notes");
  const [newLibraryName, setNewLibraryName] = useState("");
  const [duplicateMode, setDuplicateMode] =
    useState<DuplicateMode>("keep");
  const [importCandidate, setImportCandidate] =
    useState<WireVizImportCandidate | null>(null);
  const pastRef = useRef<HarnessProject[]>([]);
  const futureRef = useRef<HarnessProject[]>([]);
  const workerRef = useRef<Worker | null>(null);
  const previewRequestRef = useRef(0);
  const reportRequestRef = useRef(0);
  const pendingReportRendersRef = useRef(
    new Map<string, PendingReportRender>(),
  );
  const libraryInputRef = useRef<HTMLInputElement | null>(null);
  const projectInputRef = useRef<HTMLInputElement | null>(null);
  const yamlInputRef = useRef<HTMLInputElement | null>(null);
  const onshapeLengthsInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const harnessImagesInputRef = useRef<HTMLInputElement | null>(null);
  const harnessImageReplaceInputRef = useRef<HTMLInputElement | null>(null);
  const harnessImageReplaceIdRef = useRef<string | null>(null);
  const clipboardRef = useRef<ComponentClipboard | null>(null);
  const pasteSequenceRef = useRef(0);
  const dragDidMoveRef = useRef(false);
  const canvasScrollRef = useRef<HTMLDivElement | null>(null);
  const topologyNotesRef = useRef<TopologyNotesHandle>(null);
  const canvasZoomAnchorRef = useRef<ViewportZoomAnchor | null>(null);
  const connectionTooltipRef = useRef<HTMLDivElement | null>(null);
  const connectionTooltipPositionRef = useRef({ x: 0, y: 0 });
  const previousCanvasViewRef = useRef<{
    bounds: Bounds;
    zoom: number;
  } | null>(null);

  const selected = project.components.find(
    (component) => component.id === selectedId,
  );
  const activeLibrary =
    libraries.libraries.find(
      (library) => library.id === libraries.activeLibraryId,
    ) ?? libraries.libraries[0];
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedTwistedPair = selected
    ? findTwistedPairForWire(project, selected.id)
    : undefined;
  const pairCreationIssue = twistedPairCreationIssue(project, selectedIds);
  const validation = useMemo(() => validateProject(project), [project]);
  const onshapeExport = useMemo(
    () => buildOnshapeCableWireExport(project),
    [project],
  );
  const onshapeIssueCounts = useMemo(
    () => ({
      errors: onshapeExport.issues.filter((issue) => issue.severity === "error")
        .length,
      warnings: onshapeExport.issues.filter(
        (issue) => issue.severity === "warning",
      ).length,
    }),
    [onshapeExport],
  );
  const connectionHoverInfoByMember = useMemo(
    () => buildConnectionHoverInfoIndex(project),
    [project],
  );
  const connectionMemberByLink = useMemo(
    () => buildPhysicalConnectionMemberLinkIndex(project),
    [project],
  );
  const connectionHoverInfo = hoveredConnectionMember
    ? connectionHoverInfoByMember.get(hoveredConnectionMember)
    : undefined;
  const wirevizDocument = useMemo(() => buildWireVizDocument(project), [project]);
  const connectorShieldRoutes = useMemo(
    () => buildConnectorShieldDiagramRoutes(project),
    [project],
  );
  const shieldStyles = useMemo(
    () => buildShieldDiagramStyles(project),
    [project],
  );
  const yaml = useMemo(
    () => {
      const issues = resolvePurchasedAssemblies(project).errors;
      if (issues.length) return `# Resolve Purchased Cable Assembly errors before manufacturing export.\n${issues.map(issue => `# ${issue}`).join("\n")}`;
      return `# Generated by WireForm for WireViz ${WIREVIZ_VERSION}\n${YAML.stringify(buildManufacturingWireVizDocument(project), { lineWidth: 0, indent: 2 })}`;
    },
    [project],
  );
  const previewImages = useMemo(
    () =>
      project.components.flatMap((component) =>
        component.kind === "connector" && component.photo
          ? [
              {
                designator: component.designator,
                dataUrl: component.photo.dataUrl,
                mimeType: component.photo.mimeType,
                width: component.photo.width,
                height: component.photo.height,
                caption: component.photo.alt,
              },
            ]
          : [],
      ),
    [project.components],
  );
  // Annotation-only edits/undo leave the rendering payload identical. Do not re-run Graphviz.
  const previewRenderInput = useMemo(() => JSON.stringify({ document: wirevizDocument, images: previewImages, connectorShieldRoutes, shieldStyles }),
    [wirevizDocument, previewImages, connectorShieldRoutes, shieldStyles]);
  const harnessImageStorageBytes = useMemo(
    () =>
      project.harnessImages.reduce(
        (total, image) => total + approximateDataUrlBytes(image.dataUrl),
        0,
      ),
    [project.harnessImages],
  );
  const layoutRects = useMemo(
    () => [...project.components.map(componentLayoutRect), ...topologyNoteRects],
    [project.components, topologyNoteRects],
  );
  const contentBounds = useMemo(() => getContentBounds(layoutRects), [layoutRects]);
  const calculatedWorkspaceBounds = useMemo(
    () => getWorkspaceBounds(layoutRects),
    [layoutRects],
  );
  const workspaceBounds = useMemo(
    () =>
      dragWorkspaceBounds
        ? unionBounds(dragWorkspaceBounds, calculatedWorkspaceBounds)
        : calculatedWorkspaceBounds,
    [calculatedWorkspaceBounds, dragWorkspaceBounds],
  );
  const workspaceWidth = boundsWidth(workspaceBounds);
  const workspaceHeight = boundsHeight(workspaceBounds);
  const activeGridStep = getAdaptiveGridStep(zoom);
  const majorGridStep = activeGridStep * GRID_MAJOR_DIVISIONS;
  const canvasGridStyle = useMemo(
    () =>
      ({
        "--grid-minor-size": `${activeGridStep}px`,
        "--grid-major-size": `${majorGridStep}px`,
        "--grid-minor-position-x": `${gridLineOffset(
          workspaceBounds.minX,
          activeGridStep,
        )}px`,
        "--grid-minor-position-y": `${gridLineOffset(
          workspaceBounds.minY,
          activeGridStep,
        )}px`,
        "--grid-major-position-x": `${gridLineOffset(
          workspaceBounds.minX,
          majorGridStep,
        )}px`,
        "--grid-major-position-y": `${gridLineOffset(
          workspaceBounds.minY,
          majorGridStep,
        )}px`,
      }) as CSSProperties,
    [activeGridStep, majorGridStep, workspaceBounds.minX, workspaceBounds.minY],
  );

  const positionConnectionTooltip = useCallback((clientX: number, clientY: number) => {
    connectionTooltipPositionRef.current = { x: clientX, y: clientY };
    const tooltip = connectionTooltipRef.current;
    if (!tooltip) return;
    const offset = 14;
    const left = Math.max(
      8,
      Math.min(clientX + offset, window.innerWidth - tooltip.offsetWidth - 8),
    );
    const top = Math.max(
      8,
      Math.min(clientY + offset, window.innerHeight - tooltip.offsetHeight - 8),
    );
    tooltip.style.transform = `translate3d(${left}px, ${top}px, 0)`;
  }, []);

  useLayoutEffect(() => {
    if (!connectionHoverInfo) return;
    const position = connectionTooltipPositionRef.current;
    positionConnectionTooltip(position.x, position.y);
  }, [connectionHoverInfo, positionConnectionTooltip]);

  const showConnectionTooltip = (
    memberKey: string,
    event: React.PointerEvent<SVGGElement>,
  ) => {
    connectionTooltipPositionRef.current = {
      x: event.clientX,
      y: event.clientY,
    };
    setHoveredConnectionMember(memberKey);
  };

  const moveConnectionTooltip = (event: React.PointerEvent<SVGGElement>) => {
    positionConnectionTooltip(event.clientX, event.clientY);
  };

  useLayoutEffect(() => {
    const viewport = canvasScrollRef.current;
    if (!viewport) return;
    const previous = previousCanvasViewRef.current;
    const anchor = canvasZoomAnchorRef.current;
    canvasZoomAnchorRef.current = null;
    if (anchor) {
      const scroll = scrollForZoomAnchor(anchor, zoom, { x: workspaceBounds.minX, y: workspaceBounds.minY });
      viewport.scrollLeft = scroll.x;
      viewport.scrollTop = scroll.y;
    } else if (!previous) {
      viewport.scrollLeft = Math.max(0, -workspaceBounds.minX * zoom);
      viewport.scrollTop = Math.max(0, -workspaceBounds.minY * zoom);
    } else {
      const worldCenterX =
        previous.bounds.minX +
        (viewport.scrollLeft + viewport.clientWidth / 2) / previous.zoom;
      const worldCenterY =
        previous.bounds.minY +
        (viewport.scrollTop + viewport.clientHeight / 2) / previous.zoom;
      viewport.scrollLeft =
        (worldCenterX - workspaceBounds.minX) * zoom - viewport.clientWidth / 2;
      viewport.scrollTop =
        (worldCenterY - workspaceBounds.minY) * zoom - viewport.clientHeight / 2;
    }
    previousCanvasViewRef.current = { bounds: workspaceBounds, zoom };
  }, [workspaceBounds, zoom]);

  useEffect(() => {
    const viewport = canvasScrollRef.current;
    if (!viewport) return;
    return bindTopologyWheelZoom(viewport, (delta, pointer) => {
      const view = previousCanvasViewRef.current;
      if (!view) return;
      const nextZoom = topologyWheelZoom(view.zoom, delta);
      if (nextZoom === view.zoom) return;
      const rect = viewport.getBoundingClientRect();
      canvasZoomAnchorRef.current = viewportZoomAnchor(
        { x: pointer.x - rect.left - viewport.clientLeft, y: pointer.y - rect.top - viewport.clientTop },
        { x: viewport.scrollLeft, y: viewport.scrollTop }, view.zoom,
        { x: view.bounds.minX, y: view.bounds.minY },
      );
      setZoom(nextZoom);
    });
  }, []);

  const commitProject = useCallback(
    (next: HarnessProject, message?: string) => {
      pastRef.current.push(cloneProject(project));
      if (pastRef.current.length > 80) pastRef.current.shift();
      futureRef.current = [];
      setHistoryState({ canUndo: true, canRedo: false });
      setProject(next);
      setDirty(true);
      if (message) setNotice(message);
    },
    [project],
  );

  const updateProject = useCallback(
    (mutate: (draft: HarnessProject) => void, message?: string) => {
      const next = cloneProject(project);
      mutate(next);
      commitProject(next, message);
    },
    [commitProject, project],
  );
  const updateTopologyNotes = (notes: TopologyStickyNote[], message: string) => {
    validateTopologyNotes(notes);
    if (JSON.stringify(notes) === JSON.stringify(project.topologyNotes ?? [])) return;
    const next = { ...project };
    if (notes.length) next.topologyNotes = notes; else delete next.topologyNotes;
    commitProject(next, message);
  };

  const updateRevisionHistory = (change: RevisionHistoryChange) => {
    const updated = applyRevisionHistoryChange(project, change);
    if (updated !== project) commitProject({ ...project, ...updated }, "Revision history updated.");
  };

  const copyPartIdentity = useCallback((componentId: string) => {
    const snapshot = extractPartIdentity(project, componentId);
    setIdentityClipboard(snapshot);
    setNotice(`Part identity copied from ${snapshot.sourceDesignator}.`);
  }, [project]);

  const undo = useCallback(() => {
    const previous = pastRef.current.pop();
    if (!previous) return;
    futureRef.current.push(cloneProject(project));
    setProject(previous);
    setDirty(true);
    setHistoryState({
      canUndo: pastRef.current.length > 0,
      canRedo: true,
    });
    setPendingPort(null);
    setNotice("Undid the last change.");
  }, [project]);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push(cloneProject(project));
    setProject(next);
    setDirty(true);
    setHistoryState({
      canUndo: true,
      canRedo: futureRef.current.length > 0,
    });
    setPendingPort(null);
    setNotice("Restored the change.");
  }, [project]);

  const selectOnly = useCallback((id: string | null) => {
    setSelectedId(id);
    setSelectedIds(id ? [id] : []);
    setSelectedBundleConductorIds([]);
  }, []);

  const copySelection = useCallback(() => {
    if (selectedIds.length === 0) return;
    const ids = new Set(selectedIds);
    const snapshot = cloneProject(project);
    clipboardRef.current = {
      components: snapshot.components.filter((component) => ids.has(component.id)),
      links: snapshot.links.filter(
        (link) => ids.has(link.from.nodeId) && ids.has(link.to.nodeId),
      ),
      twistedPairs: snapshot.twistedPairs.filter((pair) =>
        pair.members.every((member) =>
          ids.has(twistedPairMemberComponentId(member)),
        ),
      ),
    };
    pasteSequenceRef.current = 0;
    setHasClipboard(true);
    setNotice(
      `Copied ${selectedIds.length} component${
        selectedIds.length === 1 ? "" : "s"
      } and their internal connections.`,
    );
  }, [project, selectedIds]);

  const pasteSelection = useCallback(() => {
    const clipboard = clipboardRef.current;
    if (!clipboard || clipboard.components.length === 0) return;

    pasteSequenceRef.current += 1;
    const offset = 30 + ((pasteSequenceRef.current - 1) % 5) * 14;
    const idPrefix = `copy-${Date.now().toString(36)}-${pasteSequenceRef.current}`;
    const idMap = new Map<string, string>();
    const conductorIdMap = new Map<string, string>();
    const shieldPortIdMap = new Map<string, string>();
    clipboard.components.forEach((component, index) => {
      idMap.set(component.id, `${idPrefix}-${index}`);
      component.conductorIds.forEach((conductorId) => {
        conductorIdMap.set(
          twistedPairMemberKey(
            bundleConductorMember(component.id, conductorId),
          ),
          createConductorId(),
        );
      });
      const clonedShields = cloneConnectorShieldTerminationsWithNewIds(
        component.shieldTerminations,
      );
      for (const [oldPortId, newPortId] of clonedShields.portIds) {
        shieldPortIdMap.set(`${component.id}/${oldPortId}`, newPortId);
      }
    });

    const usedDesignators = new Set(
      project.components.map((component) => component.designator),
    );
    const pastedComponents = clipboard.components.map((component) => {
      const conductorIds = component.conductorIds.map((conductorId) =>
        conductorIdMap.get(
          twistedPairMemberKey(bundleConductorMember(component.id, conductorId)),
        ) ?? createConductorId(),
      );
      const simpleConductorIdMap = new Map(
        component.conductorIds.map((conductorId, index) => [
          conductorId,
          conductorIds[index],
        ]),
      );
      return {
        ...component,
        purchasedAssembly: remapPurchasedAssembly(component, idMap),
        id: idMap.get(component.id) as string,
        designator: copiedDesignator(component.designator, usedDesignators),
        x: component.x + offset,
        y: component.y + offset,
        pinLabels: [...component.pinLabels],
        wireLabels: [...component.wireLabels],
        conductorIds,
        conductorUuids: createConductorUuidMap(conductorIds),
        conductorLengthOverrides: remapBundleConductorLengthOverrides(
          component.conductorLengthOverrides,
          simpleConductorIdMap,
        ),
        colors: [...component.colors],
        additionalComponents: cloneAdditionalComponentsWithNewIds(
          component.additionalComponents,
        ),
        approvedAlternatives: cloneApprovedAlternativesWithNewIds(
          component.approvedAlternatives,
        ),
        shieldTerminations: cloneConnectorShieldTerminationsWithNewIds(
          component.shieldTerminations,
        ).terminations.map((termination, index) => {
          const old = component.shieldTerminations?.[index];
          const mappedPort = old
            ? shieldPortIdMap.get(
                `${component.id}/${connectorShieldPortId(old.id)}`,
              )
            : undefined;
          return mappedPort
            ? {
                ...termination,
                id: connectorShieldTerminationIdFromPort(mappedPort)!,
              }
            : termination;
        }),
      };
    });
    const pastedLinks = clipboard.links.map((link, index) =>
      remapTopologyLink(link, `${idPrefix}-link-${index}`, idMap, shieldPortIdMap),
    );
    const pastedPairs = cloneTwistedPairsForPaste(
      clipboard.twistedPairs,
      idMap,
      project.twistedPairs,
      conductorIdMap,
    );
    const next = cloneProject(project);
    next.components.push(...pastedComponents);
    next.links.push(...pastedLinks);
    next.twistedPairs.push(...pastedPairs);
    repairProjectConductorUuids(next);
    commitProject(
      next,
      `Pasted ${pastedComponents.length} component${
        pastedComponents.length === 1 ? "" : "s"
      }.`,
    );
    const pastedIds = pastedComponents.map((component) => component.id);
    setSelectedIds(pastedIds);
    setSelectedId(pastedIds[0] ?? null);
    setPendingPort(null);
  }, [commitProject, project]);

  const replaceProject = useCallback(
    (next: HarnessProject, message: string, markDirty = false) => {
      pastRef.current = [];
      futureRef.current = [];
      setHistoryState({ canUndo: false, canRedo: false });
      setProject(next);
      const firstId = next.components[0]?.id ?? null;
      setSelectedId(firstId);
      setSelectedIds(firstId ? [firstId] : []);
      setHarnessView("notes");
      setProjectFilesOpen(false);
      setTopologyNoteRects([]);
      setOnshapeLengthImport(null);
      setPropertyEditorOpen(false);
      setPropertyEditorComponentId(undefined);
      setBomPreviewRows(null);
      setBomPreviewItem(undefined);
      setIdentityClipboard(null);
      setIdentityTargetId(null);
      setSchematicView(false);
      setRevisionHistoryOpen(false);
      setAssemblyOverview("closed");
      setAutosaveBlocked(false);
      setPendingPort(null);
      setDirty(markDirty);
      setNotice(message);
    },
    [],
  );

  useEffect(() => {
    let mounted = true;
    void Promise.all([
      readLocalDocument<string | HarnessProject>(AUTOSAVE_KEY),
      readLocalDocument<unknown>(LIBRARIES_KEY),
    ]).then(([autosave, storedLibraries]) => {
      if (!mounted) return;
      let restoreFailed = false;
      if (autosave) {
        try {
          const restored = typeof autosave === "string"
            ? parseProjectFile(autosave)
            : normalizeProject(autosave);
          replaceProject(
            restored.project,
            restored.migratedFrom
              ? `Recovered the local autosave and migrated it from schema ${restored.migratedFrom}.`
              : restored.repairedConductorUuids
                ? `Recovered the local autosave and repaired ${restored.repairedConductorUuids} conductor UUID ${restored.repairedConductorUuids === 1 ? "identity" : "identities"}.`
              : "Recovered the most recent local autosave.",
            Boolean(restored.migratedFrom || restored.repairedConductorUuids),
          );
        } catch (error) {
          restoreFailed = true;
          setAutosaveBlocked(true);
          setNotice(
            `The local autosave could not be restored and has been left untouched. ${error instanceof Error ? error.message : "Open your saved project to recover it."}`,
          );
        }
      }
      setLibraries(normalizeLibraryCollection(storedLibraries));
      setStorageReady(true);
      setLibrariesReady(true);
      setAutosaveStatus(restoreFailed ? "error" : "saved");
    }).catch(() => {
      if (!mounted) return;
      setStorageReady(true);
      setAutosaveBlocked(true);
      setAutosaveStatus("error");
      setNotice("Local storage could not be read and has been left untouched. Open your saved WireForm project to continue; download a native project to preserve new changes.");
    });
    return () => {
      mounted = false;
    };
  }, [replaceProject]);

  useEffect(() => {
    let mounted = true;
    void readLocalDocument<unknown>(WIREVIZ_OUTPUT_VISIBILITY_KEY).then((stored) => {
      if (mounted) setShowWireVizOutput(current => current ?? (stored === true));
    }).catch(() => {
      // The drawer remains hidden when its preference is unavailable.
    });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!storageReady || autosaveBlocked) return;
    setAutosaveStatus("saving");
    let cancelled = false;
    const timer = window.setTimeout(() => {
      // IndexedDB stores the model directly: unchanged Base64 is never re-encoded
      // or expanded into a second JSON string on every small layout change.
      void writeLocalDocument(AUTOSAVE_KEY, project, {
        indexedDbOnly: Boolean(project.attachments?.length),
      })
        .then(() => { if (!cancelled) setAutosaveStatus("saved"); })
        .catch(() => {
          if (cancelled) return;
          setAutosaveStatus("error");
          setNotice("Latest changes have not been saved locally. Download the WireForm project to keep your changes and Project Files.");
        });
    }, 700);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [project, storageReady, autosaveBlocked]);

  useEffect(() => {
    if (!librariesReady) return;
    const timer = window.setTimeout(() => {
      void writeLocalDocument(LIBRARIES_KEY, libraries).catch(() => {
        setNotice("The user libraries could not be saved locally.");
      });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [libraries, librariesReady]);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (projectFilesOpen || propertyEditorOpen || identityTargetId || onshapeLengthImport || pdfPreview || bomPreviewRows) return;
      const target = event.target as HTMLElement | null;
      const isEditing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT";
      if ((revisionHistoryOpen || assemblyOverviewOpen) && isEditing) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      }
      if (topologyHidden) return;
      if (
        !isEditing &&
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "c"
      ) {
        event.preventDefault();
        copySelection();
      }
      if (
        !isEditing &&
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "v"
      ) {
        event.preventDefault();
        pasteSelection();
      }
      if (
        !isEditing &&
        (event.key === "Delete" || event.key === "Backspace") &&
        selectedIds.length > 0
      ) {
        event.preventDefault();
        const ids = new Set(selectedIds);
        updateProject(
          (draft) => {
            draft.components = draft.components.filter(
              (component) => !ids.has(component.id),
            );
            draft.links = draft.links.filter(
              (link) =>
                !ids.has(link.from.nodeId) && !ids.has(link.to.nodeId),
            );
            draft.twistedPairs = withoutTwistedPairsForMembers(
              draft.twistedPairs,
              ids,
            );
          },
          `Removed ${selectedIds.length} selected component${
            selectedIds.length === 1 ? "" : "s"
          } and their connections.`,
        );
        selectOnly(null);
      }
      if (event.key === "Escape") {
        setPendingPort(null);
        setMarquee(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    topologyHidden,
    revisionHistoryOpen,
    assemblyOverviewOpen,
    projectFilesOpen,
    pdfPreview,
    bomPreviewRows,
    propertyEditorOpen,
    onshapeLengthImport,
    identityTargetId,
    copySelection,
    pasteSelection,
    redo,
    selectOnly,
    selectedIds,
    undo,
    updateProject,
  ]);

  useEffect(() => {
    const worker = new Worker(new URL("./preview.worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<PreviewMessage>) => {
      const message = event.data;
      if (message.type === "ready") {
        setRuntimeVersions(message.versions);
        return;
      }
      const pendingReport = message.requestId
        ? pendingReportRendersRef.current.get(message.requestId)
        : undefined;
      if (pendingReport) {
        if (message.type === "result" && message.svg) {
          pendingReport.resolve(message.svg);
        } else {
          pendingReport.reject(
            new Error(message.message || "WireViz could not render this harness."),
          );
        }
        return;
      }
      if (
        message.requestId !==
        `preview-${previewRequestRef.current.toString()}`
      ) {
        return;
      }
      if (message.type === "result" && message.svg) {
        setPreviewSvg(message.svg);
        setPreviewStatus("ready");
        setPreviewMessage("Preview rendered locally from WireViz DOT.");
      } else if (message.type === "failure") {
        setPreviewStatus("error");
        setPreviewMessage(message.message || "WireViz could not render this harness.");
      }
    };
    worker.onerror = () => {
      setPreviewStatus("error");
      setPreviewMessage("The local rendering worker stopped unexpectedly.");
      for (const pending of pendingReportRendersRef.current.values()) {
        pending.reject(new Error("The local rendering worker stopped unexpectedly."));
      }
    };
    return () => {
      pdfRequestRef.current?.controller.abort();
      for (const pending of pendingReportRendersRef.current.values()) {
        pending.reject(new Error("The local rendering worker was stopped."));
      }
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const worker = workerRef.current;
      if (!worker) return;
      previewRequestRef.current += 1;
      const requestId = `preview-${previewRequestRef.current.toString()}`;
      setPreviewStatus((status) => {
        setPreviewMessage(
          status === "loading"
            ? "Starting the local WireViz runtime…"
            : "Refreshing the WireViz preview…",
        );
        return status === "loading" ? "loading" : "rendering";
      });
      worker.postMessage({
        type: "render",
        requestId,
        assetBase: new URL(".", document.baseURI).href,
        ...JSON.parse(previewRenderInput),
      });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [previewRenderInput]);

  const updateSelected = (
    patch: Partial<HarnessComponent>,
    message?: string,
  ) => {
    if (!selectedId) return;
    updateProject(
      (draft) => {
        const node = draft.components.find(
          (component) => component.id === selectedId,
        );
        if (!node) return;
        Object.assign(node, patch);
      },
      message,
    );
  };

  const createPairFromSelection = () => {
    const issue = twistedPairCreationIssue(project, selectedIds);
    if (issue) {
      setNotice(issue);
      return;
    }
    const pair = createTwistedPair(project, selectedIds);
    updateProject(
      (draft) => {
        draft.twistedPairs.push(pair);
      },
      `${pair.designator} created from the two selected wires.`,
    );
  };

  const createPairFromBundleSelection = () => {
    if (!selected || selected.kind !== "bundle") return;
    const members = selectedBundleConductorIds.map((conductorId) =>
      bundleConductorMember(selected.id, conductorId),
    );
    const issue = twistedPairCreationIssue(project, members);
    if (issue) {
      setNotice(issue);
      return;
    }
    const pair = createTwistedPair(project, members);
    updateProject(
      (draft) => {
        draft.twistedPairs.push(pair);
      },
      `${pair.designator} created from two conductors in ${selected.designator}.`,
    );
    setSelectedBundleConductorIds([]);
  };

  const updateTwistedPair = (pairId: string, patch: Partial<TwistedPair>) => {
    updateProject((draft) => {
      const pair = draft.twistedPairs.find((candidate) => candidate.id === pairId);
      if (pair) Object.assign(pair, patch);
    });
  };

  const removeTwistedPair = (pairId: string) => {
    updateProject(
      (draft) => {
        draft.twistedPairs = draft.twistedPairs.filter(
          (pair) => pair.id !== pairId,
        );
      },
      "Twisted-pair relationship removed. Member wires were kept.",
    );
  };

  const addAdditionalComponent = (preset: AdditionalComponentPreset) => {
    if (!selectedId) return;
    const component = createAdditionalComponentPreset(preset);
    updateProject(
      (draft) => {
        const node = draft.components.find((item) => item.id === selectedId);
        if (!node) return;
        node.additionalComponents = [
          ...(node.additionalComponents ?? []),
          component,
        ];
      },
      `${component.type || "Additional component"} added.`,
    );
  };

  const updateAdditionalComponent = (
    componentId: string,
    patch: Partial<AdditionalComponent>,
  ) => {
    if (!selectedId) return;
    updateProject((draft) => {
      const node = draft.components.find((item) => item.id === selectedId);
      const component = node?.additionalComponents?.find(
        (item) => item.id === componentId,
      );
      if (component) Object.assign(component, patch);
    });
  };

  const updateCableAdditionalPlacement = (
    componentId: string,
    patch: Partial<AdditionalComponentPlacement>,
  ) => {
    if (!selectedId) return;
    updateProject((draft) => {
      const node = draft.components.find((item) => item.id === selectedId);
      const component = node?.additionalComponents?.find(
        (item) => item.id === componentId,
      );
      if (!component) return;
      const placement = { ...(component.placement ?? {}), ...patch };
      component.placement = Object.values(placement).some(
        (value) => value !== undefined && value !== "",
      )
        ? placement
        : undefined;
    });
  };

  const duplicateAdditionalComponent = (componentId: string) => {
    if (!selectedId) return;
    updateProject(
      (draft) => {
        const node = draft.components.find((item) => item.id === selectedId);
        const source = node?.additionalComponents?.find(
          (item) => item.id === componentId,
        );
        if (!node || !source) return;
        const [copy] = cloneAdditionalComponentsWithNewIds([source]) ?? [];
        if (copy) node.additionalComponents = [...(node.additionalComponents ?? []), copy];
      },
      "Additional component duplicated.",
    );
  };

  const deleteAdditionalComponent = (componentId: string) => {
    if (!selectedId) return;
    updateProject(
      (draft) => {
        const node = draft.components.find((item) => item.id === selectedId);
        if (!node) return;
        const remaining = (node.additionalComponents ?? []).filter(
          (item) => item.id !== componentId,
        );
        node.additionalComponents = remaining.length ? remaining : undefined;
      },
      "Additional component removed.",
    );
  };

  const addApprovedAlternative = () => {
    if (!selectedId) return;
    const alternative = createApprovedPartAlternative();
    updateProject(
      (draft) => {
        const node = draft.components.find((item) => item.id === selectedId);
        if (!node || !supportsApprovedAlternatives(node.kind)) return;
        node.approvedAlternatives = [
          ...(node.approvedAlternatives ?? []),
          alternative,
        ];
      },
      "Approved alternative added.",
    );
  };

  const updateApprovedAlternative = (
    alternativeId: string,
    patch: Partial<ApprovedPartAlternative>,
  ) => {
    if (!selectedId) return;
    updateProject((draft) => {
      const node = draft.components.find((item) => item.id === selectedId);
      const alternative = node?.approvedAlternatives?.find(
        (item) => item.id === alternativeId,
      );
      if (alternative) Object.assign(alternative, patch);
    });
  };

  const duplicateApprovedAlternative = (alternativeId: string) => {
    if (!selectedId) return;
    updateProject(
      (draft) => {
        const node = draft.components.find((item) => item.id === selectedId);
        const source = node?.approvedAlternatives?.find(
          (item) => item.id === alternativeId,
        );
        if (!node || !source) return;
        const [copy] = cloneApprovedAlternativesWithNewIds([source]) ?? [];
        if (copy) {
          node.approvedAlternatives = [
            ...(node.approvedAlternatives ?? []),
            copy,
          ];
        }
      },
      "Approved alternative duplicated.",
    );
  };

  const deleteApprovedAlternative = (alternativeId: string) => {
    if (!selectedId) return;
    updateProject(
      (draft) => {
        const node = draft.components.find((item) => item.id === selectedId);
        if (!node) return;
        const remaining = (node.approvedAlternatives ?? []).filter(
          (item) => item.id !== alternativeId,
        );
        node.approvedAlternatives = remaining.length ? remaining : undefined;
      },
      "Approved alternative removed.",
    );
  };

  const updateTerminationPart = (
    linkId: string,
    partName: "contact" | "seal",
    field: TerminationPartField,
    value: string,
  ) => {
    updateProject((draft) => {
      const link = draft.links.find((candidate) => candidate.id === linkId);
      if (!link) return;
      const termination = structuredClone(link.termination ?? {});
      termination[partName] = {
        ...(termination[partName] ?? {}),
        [field]: value,
      };
      link.termination = compactWireTermination(termination);
    });
  };

  const updateTerminationField = (
    linkId: string,
    field: TerminationField,
    value: string,
  ) => {
    updateProject((draft) => {
      const link = draft.links.find((candidate) => candidate.id === linkId);
      if (!link) return;
      link.termination = compactWireTermination({
        ...(link.termination ?? {}),
        [field]: value,
      });
    });
  };

  const clearTermination = (linkId: string) => {
    updateProject(
      (draft) => {
        const link = draft.links.find((candidate) => candidate.id === linkId);
        if (link) delete link.termination;
      },
      "Termination data removed from the connection.",
    );
  };

  const applyContactToConnector = (connectorId: string, sourceLinkId: string) => {
    const sourceContact = project.links.find(
      (link) => link.id === sourceLinkId,
    )?.termination?.contact;
    if (!sourceContact) {
      setNotice("Enter contact information before applying it to other pins.");
      return;
    }
    let applied = 0;
    updateProject(
      (draft) => {
        applied = applyContactToConnectedPins(draft, connectorId, sourceLinkId);
      },
      "Contact and strip length copied to all connected pins.",
    );
    if (applied === 0) {
      setNotice("This connector has no connected pins.");
    }
  };

  const updateCount = (count: number) => {
    if (!selected) return;
    const nextCount = Math.max(1, Math.min(64, Number.isFinite(count) ? count : 1));
    updateProject((draft) => {
      const node = draft.components.find(
        (component) => component.id === selected.id,
      );
      if (!node) return;
      const isConnector = CONNECTOR_KINDS.includes(node.kind);
      if (isConnector) {
        node.pinCount = nextCount;
        node.pinLabels = listForCount(node.pinLabels, nextCount, "");
      } else {
        const removedConductorIds = new Set(node.conductorIds.slice(nextCount));
        node.wireCount = nextCount;
        node.wireLabels = listForCount(node.wireLabels, nextCount, "");
        node.colors = listForCount(node.colors, nextCount, "BK");
        node.conductorIds = Array.from(
          { length: nextCount },
          (_, index) => node.conductorIds[index] ?? createConductorId(),
        );
        const retainedUuids = Object.fromEntries(
          node.conductorIds.flatMap((conductorId) => {
            const uuid = node.conductorUuids?.[conductorId];
            return uuid ? [[conductorId, uuid]] : [];
          }),
        );
        const missingIds = node.conductorIds.filter(
          (conductorId) => !retainedUuids[conductorId],
        );
        node.conductorUuids = {
          ...retainedUuids,
          ...createConductorUuidMap(missingIds, new Set(Object.values(retainedUuids))),
        };
        if (node.kind === "bundle" && node.conductorLengthOverrides) {
          node.conductorLengthOverrides = Object.fromEntries(
            Object.entries(node.conductorLengthOverrides).filter(([conductorId]) =>
              node.conductorIds.includes(conductorId),
            ),
          );
          if (!Object.keys(node.conductorLengthOverrides).length) {
            delete node.conductorLengthOverrides;
          }
        }
        if (removedConductorIds.size) {
          draft.twistedPairs = withoutTwistedPairsForConductorIds(
            draft.twistedPairs,
            removedConductorIds,
            node.id,
          );
        }
        if (node.kind === "wire" && nextCount !== 1) {
          draft.twistedPairs = withoutTwistedPairsForMembers(
            draft.twistedPairs,
            new Set([node.id]),
          );
        }
        repairProjectConductorUuids(draft);
      }
      draft.links = draft.links.filter((link) =>
        [link.from, link.to].every((port) => {
          if (port.nodeId !== node.id) return true;
          const expectedPrefix = isConnector ? "pin:" : "wire:";
          return (
            !port.portId.startsWith(expectedPrefix) ||
            parsePortNumber(port.portId) <= nextCount
          );
        }),
      );
    });
    if (!CONNECTOR_KINDS.includes(selected.kind)) {
      const retained = new Set(selected.conductorIds.slice(0, nextCount));
      setSelectedBundleConductorIds((current) =>
        current.filter((conductorId) => retained.has(conductorId)),
      );
    }
  };

  const addComponent = (kind: ComponentKind) => {
    const index = project.components.length + 1;
    let node = makeNode(kind, index);
    const used = new Set(project.components.map((component) => component.designator));
    let suffix = 1;
    const prefix = node.designator.replace(/\d+$/, "");
    while (used.has(node.designator)) {
      suffix += 1;
      node = { ...node, designator: `${prefix}${suffix}` };
    }
    updateProject(
      (draft) => {
        draft.components.push(node);
        repairProjectConductorUuids(draft);
      },
      `${KIND_META[kind].singular} added. Connect its ports to continue.`,
    );
    selectOnly(node.id);
    setPendingPort(null);
  };

  const removeSelected = () => {
    if (selectedIds.length === 0) return;
    const ids = new Set(selectedIds);
    updateProject(
      (draft) => {
        draft.components = draft.components.filter(
          (component) => !ids.has(component.id),
        );
        draft.links = draft.links.filter(
          (link) => !ids.has(link.from.nodeId) && !ids.has(link.to.nodeId),
        );
        draft.twistedPairs = withoutTwistedPairsForMembers(
          draft.twistedPairs,
          ids,
        );
      },
      `Removed ${selectedIds.length} selected component${
        selectedIds.length === 1 ? "" : "s"
      } and their connections.`,
    );
    selectOnly(null);
    setPendingPort(null);
  };

  const connectPort = (port: PortRef) => {
    if (isPortUsed(project, port)) {
      setNotice("That port is already connected. Remove its link before reconnecting.");
      return;
    }
    if (!pendingPort) {
      setPendingPort(port);
      setNotice("Choose a compatible port to complete the connection.");
      return;
    }
    if (canonicalEndpoint(pendingPort) === canonicalEndpoint(port)) {
      setPendingPort(null);
      setNotice("Connection cancelled.");
      return;
    }
    const firstNode = project.components.find(
      (node) => node.id === pendingPort.nodeId,
    );
    const secondNode = project.components.find((node) => node.id === port.nodeId);
    if (!firstNode || !secondNode) return;
    if (componentGroup(firstNode.kind) === componentGroup(secondNode.kind)) {
      setNotice("Connect a connector, splice, or junction to a cable conductor.");
      return;
    }
    const connectorPort = CONNECTOR_KINDS.includes(firstNode.kind)
      ? pendingPort
      : port;
    const cablePort = CABLE_KINDS.includes(firstNode.kind) ? pendingPort : port;
    const connectorIsShield = Boolean(
      connectorShieldTerminationIdFromPort(connectorPort.portId),
    );
    const cableIsShield = cablePort.portId === "shield";
    if (connectorIsShield && !cableIsShield) {
      setNotice(
        "Connector shield terminations connect only to a cable shield; numbered pins connect to conductors or shields.",
      );
      return;
    }

    updateProject(
      (draft) => {
        draft.links.push({
          id: `link-${Date.now().toString(36)}`,
          from: pendingPort,
          to: port,
        });
      },
      "Connection added.",
    );
    setPendingPort(null);
  };

  const removeLink = (linkId: string) => {
    updateProject(
      (draft) => {
        draft.links = draft.links.filter((link) => link.id !== linkId);
      },
      "Connection removed.",
    );
    setPendingPort(null);
  };

  const zoomToFit = () => {
    const viewport = canvasScrollRef.current;
    if (!viewport) return;
    canvasZoomAnchorRef.current = null;
    const targetBounds = contentBounds ?? workspaceBounds;
    const fit = fitBoundsToViewport(
      targetBounds,
      viewport.clientWidth,
      viewport.clientHeight,
    );
    setZoom(fit.zoom);
    window.requestAnimationFrame(() => {
      viewport.scrollLeft =
        (fit.centerX - workspaceBounds.minX) * fit.zoom - viewport.clientWidth / 2;
      viewport.scrollTop =
        (fit.centerY - workspaceBounds.minY) * fit.zoom - viewport.clientHeight / 2;
      previousCanvasViewRef.current = { bounds: workspaceBounds, zoom: fit.zoom };
    });
  };

  const onDragStart = (
    event: React.PointerEvent<HTMLDivElement>,
    node: HarnessComponent,
  ) => {
    if (event.button !== 0 || event.shiftKey) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const ids = selectedIdSet.has(node.id) ? selectedIds : [node.id];
    if (!selectedIdSet.has(node.id)) selectOnly(node.id);
    const origins = Object.fromEntries(
      project.components
        .filter((component) => ids.includes(component.id))
        .map((component) => [
          component.id,
          { x: component.x, y: component.y },
        ]),
    );
    dragDidMoveRef.current = false;
    setDragWorkspaceBounds(calculatedWorkspaceBounds);
    setDrag({
      ids,
      anchorId: node.id,
      startX: event.clientX,
      startY: event.clientY,
      origins,
      before: cloneProject(project),
    });
  };

  const onDragMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const screenDelta = {
      x: event.clientX - drag.startX,
      y: event.clientY - drag.startY,
    };
    if (Math.hypot(screenDelta.x, screenDelta.y) <= 2 && !dragDidMoveRef.current) {
      return;
    }
    const anchor = drag.origins[drag.anchorId];
    if (!anchor) return;
    dragDidMoveRef.current = true;
    const delta = getDragWorldDelta(
      anchor,
      screenDelta,
      zoom,
      activeGridStep,
      snapToGridEnabled && !event.altKey,
    );
    const positionChanged = drag.ids.some((id) => {
      const component = project.components.find((candidate) => candidate.id === id);
      const origin = drag.origins[id];
      return Boolean(
        component &&
          origin &&
          (component.x !== origin.x + delta.x ||
            component.y !== origin.y + delta.y),
      );
    });
    if (!positionChanged) return;
    const movedComponents = project.components.map((component) =>
      drag.origins[component.id]
        ? {
            ...component,
            x: drag.origins[component.id].x + delta.x,
            y: drag.origins[component.id].y + delta.y,
          }
        : component,
    );
    const movedWorkspaceBounds = getWorkspaceBounds(
      movedComponents.map(componentLayoutRect),
    );
    setDragWorkspaceBounds((current) =>
      unionBounds(current ?? calculatedWorkspaceBounds, movedWorkspaceBounds),
    );
    setProject((current) => ({
      ...current,
      components: current.components.map((component) =>
        drag.origins[component.id]
          ? {
              ...component,
              x: drag.origins[component.id].x + delta.x,
              y: drag.origins[component.id].y + delta.y,
            }
          : component,
      ),
    }));
  };

  const onDragEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const finalPositionChanged = drag.ids.some((id) => {
      const before = drag.before.components.find((component) => component.id === id);
      const current = project.components.find((component) => component.id === id);
      return Boolean(
        before && current && (before.x !== current.x || before.y !== current.y),
      );
    });
    if (finalPositionChanged) {
      pastRef.current.push(drag.before);
      futureRef.current = [];
      setHistoryState({ canUndo: true, canRedo: false });
      setDirty(true);
      setNotice(
        `Moved ${drag.ids.length} component${drag.ids.length === 1 ? "" : "s"}.`,
      );
    }
    if (dragDidMoveRef.current) {
      window.setTimeout(() => {
        dragDidMoveRef.current = false;
      }, 0);
    }
    setDrag(null);
    setDragWorkspaceBounds(null);
  };

  const canvasPoint = (
    event: React.PointerEvent<HTMLDivElement>,
  ): { x: number; y: number } => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return screenToWorld(
      { x: event.clientX, y: event.clientY },
      {
        zoom,
        worldOrigin: { x: workspaceBounds.minX, y: workspaceBounds.minY },
        screenOrigin: { x: bounds.left, y: bounds.top },
      },
    );
  };

  const onCanvasPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as Element;
    if (
      target.closest(".harness-node") ||
      target.closest(".topology-sticky-note") ||
      target.closest(".connection-line")
    ) {
      return;
    }
    const point = canvasPoint(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    setMarquee({
      startX: point.x,
      startY: point.y,
      currentX: point.x,
      currentY: point.y,
      initialIds: event.shiftKey ? selectedIds : [],
    });
    if (!event.shiftKey) selectOnly(null);
    setPendingPort(null);
  };

  const onCanvasPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!marquee) return;
    const point = canvasPoint(event);
    const left = Math.min(marquee.startX, point.x);
    const right = Math.max(marquee.startX, point.x);
    const top = Math.min(marquee.startY, point.y);
    const bottom = Math.max(marquee.startY, point.y);
    const hitIds = project.components
      .filter((component) => {
        const componentRight = component.x + NODE_WIDTH;
        const componentBottom = component.y + getNodeHeight(component);
        return (
          component.x < right &&
          componentRight > left &&
          component.y < bottom &&
          componentBottom > top
        );
      })
      .map((component) => component.id);
    const nextIds = Array.from(new Set([...marquee.initialIds, ...hitIds]));
    setSelectedIds(nextIds);
    setSelectedId((current) =>
      current && nextIds.includes(current) ? current : (nextIds[0] ?? null),
    );
    setMarquee({ ...marquee, currentX: point.x, currentY: point.y });
  };

  const onCanvasPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!marquee) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const distance = Math.hypot(
      marquee.currentX - marquee.startX,
      marquee.currentY - marquee.startY,
    );
    if (distance >= 3) {
      setNotice(
        `${selectedIds.length} component${
          selectedIds.length === 1 ? "" : "s"
        } selected. Drag any selected header to move the group.`,
      );
    } else if (marquee.initialIds.length === 0) {
      setNotice("Selection cleared.");
    }
    setMarquee(null);
  };

  const downloadText = (content: string, name: string, type: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const downloadProject = () => {
    downloadText(
      serializeProjectFile(project),
      `${filenameFor(project.title)}.wireform.json`,
      "application/json;charset=utf-8",
    );
    setDirty(false);
    setNotice("Editable WireForm project downloaded.");
  };

  const downloadBom = () => {
    const issues = resolvePurchasedAssemblies(project).errors;
    if (issues.length) { setNotice(issues.join(" ")); return; }
    const rows = buildBomRows(project);
    downloadText(
      serializeBomCsv(rows),
      bomFilenameForTitle(project.title),
      "text/csv;charset=utf-8",
    );
    setNotice(
      rows.length
        ? `BOM CSV downloaded with ${rows.length} line item${rows.length === 1 ? "" : "s"}.`
        : "Header-only BOM CSV downloaded; this harness has no BOM items.",
    );
  };

  const openOnshapeExport = () => {
    setOnshapeWarningsAcknowledged(false);
    setOnshapeExportOpen(true);
  };

  const downloadOnshapeCsv = () => {
    if (onshapeExportHasErrors(onshapeExport)) {
      setNotice("Resolve the Onshape export errors before downloading CSV.");
      return;
    }
    if (
      onshapeExportHasWarnings(onshapeExport) &&
      !onshapeWarningsAcknowledged
    ) {
      setNotice("Acknowledge the Onshape export warnings before downloading CSV.");
      return;
    }
    downloadText(
      serializeOnshapeCableWireCsv(onshapeExport.rows),
      onshapeCsvFilenameForTitle(project.title),
      "text/csv;charset=utf-8",
    );
    setOnshapeExportOpen(false);
    setNotice(
      `Onshape CSV downloaded with ${onshapeExport.rows.length} physical conductor row${
        onshapeExport.rows.length === 1 ? "" : "s"
      }.`,
    );
  };

  const requestReportDiagram = (bom: ReturnType<typeof buildReportBom>, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    const manufacturing = manufacturingProject(project);
    const worker = workerRef.current;
    if (!worker) {
      return Promise.reject(
        new Error("The local WireViz renderer is not available yet."),
      );
    }
    const manufacturingDocument = buildManufacturingWireVizDocument(project);
    const additionalComponentItems = reportDiagramAccessoryItems(
      { ...manufacturingDocument.connectors, ...manufacturingDocument.cables },
      bom,
    );
    reportRequestRef.current += 1;
    const requestId = `report-${reportRequestRef.current.toString()}`;
    return new Promise<string>((resolve, reject) => {
      const finish = () => {
        window.clearTimeout(timeout);
        pendingReportRendersRef.current.delete(requestId);
        signal?.removeEventListener("abort", cancel);
      };
      const cancel = () => { finish(); reject(signal?.reason); };
      const timeout = window.setTimeout(() => {
        finish();
        reject(new Error("The harness diagram did not finish rendering."));
      }, 180_000);
      pendingReportRendersRef.current.set(requestId, {
        resolve: svg => { finish(); resolve(svg); },
        reject: error => { finish(); reject(error); },
      });
      signal?.addEventListener("abort", cancel, { once: true });
      try {
        worker.postMessage({
          type: "render",
          requestId,
          assetBase: new URL(".", document.baseURI).href,
          document: manufacturingDocument,
          additionalComponentItems,
          images: previewImages.filter(image => manufacturing.components.some(node => node.designator === image.designator)),
          connectorShieldRoutes: buildConnectorShieldDiagramRoutes(manufacturing),
          shieldStyles: buildShieldDiagramStyles(manufacturing),
        });
      } catch (error) {
        finish();
        reject(error);
      }
    });
  };

  const downloadHtmlReport = async () => {
    if (validation.errors.length) {
      setNotice("Resolve validation errors before exporting an HTML report.");
      return;
    }
    setReportExporting(true);
    setNotice("Rendering the self-contained HTML harness report…");
    try {
      const bom = buildReportBom(project);
      const diagramSvg = await requestReportDiagram(bom);
      const report = buildHarnessReportModel(project, diagramSvg, bom);
      downloadText(
        renderHarnessReportHtml(report, reportExportOptions),
        htmlReportFilenameForTitle(project.title),
        "text/html;charset=utf-8",
      );
      setNotice("Self-contained HTML harness report downloaded.");
    } catch (error) {
      setNotice(
        error instanceof Error
          ? `HTML report export failed: ${error.message}`
          : "The HTML report could not be generated.",
      );
    } finally {
      setReportExporting(false);
    }
  };

  const cancelPdfPreviewGeneration = () => {
    const request = pdfRequestRef.current;
    if (!request?.preview) return;
    pdfRequestRef.current = null;
    request.controller.abort();
    setPdfExporting(false);
    setNotice("PDF preview generation cancelled.");
  };

  const generatePdfReport = async (preview = false) => {
    if (pdfRequestRef.current || reportExporting) return;
    if (validation.errors.length) {
      const message = "Resolve validation errors before generating a PDF report.";
      setPdfError(message);
      setNotice(message);
      return;
    }
    const controller = new AbortController();
    pdfRequestRef.current = { controller, preview };
    const { signal } = controller;
    const options = { ...reportExportOptions };
    setPdfError("");
    setPdfExporting(true);
    setNotice("Generating PDF report…");
    try {
      const bom = buildReportBom(project);
      const diagramSvg = await requestReportDiagram(bom, signal);
      const report = buildHarnessReportModel(project, diagramSvg, bom);
      const { generateHarnessPdf, downloadGeneratedPdf } = await import("./pdf-report");
      signal.throwIfAborted();
      const generated = await generateHarnessPdf(report, undefined, options);
      if (signal.aborted) return;
      if (preview) {
        setPdfPreview({ generated, project, options });
        if (reportSettingsRef.current) reportSettingsRef.current.open = false;
        setNotice("PDF report preview ready.");
      } else {
        downloadGeneratedPdf(generated);
        setNotice(`Native PDF harness report downloaded. ${generated.warnings.join(" ")}`.trim());
      }
    } catch (error) {
      if (signal.aborted) return;
      const message = error instanceof Error ? `Unable to generate the PDF report. ${error.message}` : "The PDF report could not be generated.";
      setPdfError(message);
      setNotice(message);
    } finally {
      if (pdfRequestRef.current?.controller === controller) {
        pdfRequestRef.current = null;
        setPdfExporting(false);
      }
    }
  };

  const returnToReportSettings = () => {
    setPdfPreview(null);
    const settings = reportSettingsRef.current;
    if (settings) { settings.open = true; settings.querySelector("summary")?.focus(); }
  };

  const openProjectFile = async (file: File) => {
    try {
      const parsed = parseProjectFile(await file.text());
      if (
        dirty &&
        !window.confirm(
          "Open this project and replace the current canvas? The current state remains in local autosave until the new project is applied.",
        )
      ) {
        return;
      }
      const attachmentWarnings = projectAttachmentLimitWarnings(parsed.project.attachments ?? []);
      replaceProject(
        parsed.project,
        attachmentWarnings.length
          ? "Project opened. Existing Project Files exceed upload limits and were preserved; review them in Project Files."
          : parsed.migratedFrom
          ? `Project opened and migrated from schema ${parsed.migratedFrom}.`
          : parsed.repairedConductorUuids
          ? `Project opened and repaired ${parsed.repairedConductorUuids} conductor UUID ${parsed.repairedConductorUuids === 1 ? "identity" : "identities"}. Save the project to persist the repair.`
          : "Editable WireForm project opened.",
        Boolean(parsed.migratedFrom || parsed.repairedConductorUuids),
      );
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "The project could not be opened.",
      );
    } finally {
      if (projectInputRef.current) projectInputRef.current.value = "";
    }
  };

  const openWireVizYaml = async (file: File) => {
    try {
      const candidate = importWireVizYaml(await file.text(), file.name);
      setImportCandidate(candidate);
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "The YAML import failed.",
      );
    } finally {
      if (yamlInputRef.current) yamlInputRef.current.value = "";
    }
  };

  const applyWireVizImport = () => {
    if (!importCandidate) return;
    if (
      dirty &&
      !window.confirm(
        "Import this YAML and replace the current canvas? Download the current WireForm project first if you need a portable backup.",
      )
    ) {
      return;
    }
    replaceProject(
      importCandidate.project,
      `Imported ${importCandidate.report.components} components and ${importCandidate.report.links} connections from WireViz YAML.`,
      true,
    );
    setImportCandidate(null);
  };

  const downloadYaml = () => {
    if (validation.errors.length) {
      setNotice("Resolve validation errors before downloading YAML.");
      return;
    }
    downloadText(
      yaml,
      `${filenameFor(project.title)}.yml`,
      "application/yaml;charset=utf-8",
    );
    setNotice(project.components.some(isPurchasedAssembly) ? "WireViz YAML downloaded. Purchased assemblies and their external accessories are included as standard additional BOM items; factory wiring is omitted." : "WireViz YAML downloaded.");
  };

  const addSelectionToLibrary = () => {
    if (!activeLibrary || selectedIds.length === 0) return;
    const selectedSet = new Set(selectedIds);
    const templates = project.components
      .filter((component) => selectedSet.has(component.id))
      .map((component) =>
        componentToTemplate(component, undefined, project.twistedPairs),
      );
    const next = structuredClone(libraries);
    const library = next.libraries.find(
      (candidate) => candidate.id === next.activeLibraryId,
    );
    const result = library
      ? mergeTemplates(library, templates, duplicateMode)
      : { added: 0, replaced: 0, skipped: templates.length };
    setLibraries(next);
    setNotice(
      `Library updated: ${result.added} added, ${result.replaced} replaced, ${result.skipped} skipped.`,
    );
  };

  const downloadSelectedTemplates = () => {
    if (selectedIds.length === 0) return;
    const selectedSet = new Set(selectedIds);
    const components = project.components.filter((component) =>
      selectedSet.has(component.id),
    );
    downloadText(
      serializeTemplateSelection(
        `${project.title} selection`,
        components,
        project.twistedPairs,
      ),
      `${filenameFor(project.title)}-selection.wireviz-library.json`,
      "application/json;charset=utf-8",
    );
    setNotice("Selected component templates downloaded.");
  };

  const exportActiveLibrary = () => {
    if (!activeLibrary) return;
    downloadText(
      serializeLibrary(activeLibrary),
      `${filenameFor(activeLibrary.name)}.wireviz-library.json`,
      "application/json;charset=utf-8",
    );
    setNotice(`Library "${activeLibrary.name}" downloaded.`);
  };

  const backupLibraries = () => {
    downloadText(
      serializeLibraryBackup(libraries),
      "wireform-library-backup.json",
      "application/json;charset=utf-8",
    );
    setNotice("All user libraries downloaded as a backup.");
  };

  const importLibraryFile = async (file: File) => {
    try {
      const parsed = parseLibraryFile(await file.text());
      if (parsed.kind === "backup") {
        if (
          !window.confirm(
            "Restore this backup and replace all user libraries currently stored in this browser?",
          )
        ) {
          return;
        }
        setLibraries(parsed.collection);
        setNotice(
          `Restored ${parsed.collection.libraries.length} user libraries from backup.`,
        );
        return;
      }
      const next = structuredClone(libraries);
      let library = next.libraries.find(
        (candidate) => candidate.id === next.activeLibraryId,
      );
      if (!library) {
        library = createLibrary(parsed.library.name);
        next.libraries.push(library);
        next.activeLibraryId = library.id;
      }
      const result = mergeTemplates(
        library,
        parsed.library.templates,
        duplicateMode,
      );
      setLibraries(next);
      setNotice(
        `Library import complete: ${result.added} added, ${result.replaced} replaced, ${result.skipped} skipped.`,
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Library import failed.");
    } finally {
      if (libraryInputRef.current) libraryInputRef.current.value = "";
    }
  };

  const createNamedLibrary = () => {
    const name = newLibraryName.trim();
    if (!name) {
      setNotice("Enter a name for the new user library.");
      return;
    }
    if (libraries.libraries.length >= 50) {
      setNotice("A browser profile may contain at most 50 user libraries.");
      return;
    }
    const library = createLibrary(name);
    setLibraries((current) => ({
      ...current,
      activeLibraryId: library.id,
      libraries: [...current.libraries, library],
    }));
    setNewLibraryName("");
    setNotice(`Created user library "${library.name}".`);
  };

  const renameActiveLibrary = (name: string) => {
    setLibraries((current) => {
      const next = structuredClone(current);
      const library = next.libraries.find(
        (candidate) => candidate.id === next.activeLibraryId,
      );
      if (library) {
        library.name = name.slice(0, 240);
        library.updatedAt = new Date().toISOString();
      }
      return next;
    });
  };

  const deleteActiveLibrary = () => {
    if (!activeLibrary) return;
    if (
      !window.confirm(
        `Delete "${activeLibrary.name}" and its ${activeLibrary.templates.length} templates from this browser?`,
      )
    ) {
      return;
    }
    setLibraries((current) => {
      const remaining = current.libraries.filter(
        (library) => library.id !== current.activeLibraryId,
      );
      if (remaining.length === 0) remaining.push(createLibrary());
      return {
        ...current,
        activeLibraryId: remaining[0].id,
        libraries: remaining,
      };
    });
    setNotice("User library deleted.");
  };

  const updateTemplateName = (templateId: string, name: string) => {
    setLibraries((current) => {
      const next = structuredClone(current);
      const library = next.libraries.find(
        (candidate) => candidate.id === next.activeLibraryId,
      );
      const template = library?.templates.find(
        (candidate) => candidate.id === templateId,
      );
      if (template) {
        template.name = name.slice(0, 240);
        template.updatedAt = new Date().toISOString();
      }
      return next;
    });
  };

  const removeTemplate = (templateId: string) => {
    setLibraries((current) => {
      const next = structuredClone(current);
      const library = next.libraries.find(
        (candidate) => candidate.id === next.activeLibraryId,
      );
      if (library) {
        library.templates = library.templates.filter(
          (template) => template.id !== templateId,
        );
        library.updatedAt = new Date().toISOString();
      }
      return next;
    });
    setNotice("Template removed from the user library.");
  };

  const addTemplateToCanvas = (template: ComponentTemplate) => {
    const { component: node, twistedPairs } =
      instantiateTemplateWithRelationships(
        template,
        project.components.length + 1,
      );
    const used = new Set(
      project.components.map((component) => component.designator),
    );
    const base = node.designator || KIND_META[node.kind].label.charAt(0);
    let designator = base;
    let suffix = 2;
    while (used.has(designator)) {
      designator = `${base}_${suffix}`;
      suffix += 1;
    }
    node.designator = designator;
    updateProject(
      (draft) => {
        draft.components.push(node);
        repairProjectConductorUuids(draft);
        for (const pair of twistedPairs) {
          pair.designator = allocateTwistedPairDesignator(draft.twistedPairs);
          draft.twistedPairs.push(pair);
        }
      },
      `Added "${template.name}" from ${activeLibrary?.name ?? "the user library"}.`,
    );
    selectOnly(node.id);
    setLibraryOpen(false);
  };

  const uploadConnectorPhoto = async (file: File) => {
    if (!selected || selected.kind !== "connector") return;
    try {
      const photo = await prepareConnectorPhoto(
        file,
        `${selected.designator} ${selected.name}`.trim(),
      );
      updateSelected({ photo }, "Connector photo added to the canvas and preview.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "The photo could not be added.",
      );
    } finally {
      if (photoInputRef.current) photoInputRef.current.value = "";
    }
  };

  const uploadHarnessImages = async (files: FileList | File[]) => {
    const successful: HarnessImage[] = [];
    const failures: string[] = [];
    for (const file of Array.from(files)) {
      try {
        successful.push(await prepareHarnessImage(file));
      } catch (error) {
        failures.push(
          `${file.name}: ${
            error instanceof Error ? error.message : "The image could not be added."
          }`,
        );
      }
    }
    if (successful.length) {
      updateProject(
        (draft) => {
          draft.harnessImages.push(...successful);
        },
        `${successful.length} harness image${successful.length === 1 ? "" : "s"} added.${
          failures.length ? ` ${failures.join(" ")}` : ""
        }`,
      );
    } else if (failures.length) {
      setNotice(failures.join(" "));
    }
    if (harnessImagesInputRef.current) harnessImagesInputRef.current.value = "";
  };

  const replaceHarnessImage = async (imageId: string, file: File) => {
    try {
      const replacement = await prepareHarnessImage(file);
      updateProject(
        (draft) => {
          const index = draft.harnessImages.findIndex((image) => image.id === imageId);
          if (index < 0) return;
          const current = draft.harnessImages[index];
          draft.harnessImages[index] = {
            ...current,
            dataUrl: replacement.dataUrl,
            mimeType: replacement.mimeType,
            originalFilename: replacement.originalFilename,
            width: replacement.width,
            height: replacement.height,
          };
        },
        "Harness image replaced.",
      );
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "The image could not be replaced.",
      );
    } finally {
      harnessImageReplaceIdRef.current = null;
      if (harnessImageReplaceInputRef.current) {
        harnessImageReplaceInputRef.current.value = "";
      }
    }
  };

  const updateHarnessImage = (
    imageId: string,
    values: Partial<Pick<HarnessImage, "title" | "caption">>,
  ) => {
    updateProject((draft) => {
      const image = draft.harnessImages.find((candidate) => candidate.id === imageId);
      if (image) Object.assign(image, values);
    });
  };

  const removeHarnessImage = (imageId: string) => {
    updateProject(
      (draft) => {
        draft.harnessImages = draft.harnessImages.filter(
          (image) => image.id !== imageId,
        );
      },
      "Harness image removed. Undo is available.",
    );
  };

  const moveHarnessImage = (imageId: string, direction: -1 | 1) => {
    updateProject(
      (draft) => {
        const index = draft.harnessImages.findIndex((image) => image.id === imageId);
        const nextIndex = index + direction;
        if (index < 0 || nextIndex < 0 || nextIndex >= draft.harnessImages.length) {
          return;
        }
        const [image] = draft.harnessImages.splice(index, 1);
        draft.harnessImages.splice(nextIndex, 0, image);
      },
      "Harness image order updated.",
    );
  };

  const newProject = () => {
    if (
      dirty &&
      !window.confirm(
        "Start a new harness? The current project remains in local autosave, but unsaved file changes will not be downloaded.",
      )
    ) {
      return;
    }
    replaceProject(createEmptyProject(), "New empty harness created.", true);
  };

  const resetProject = () => {
    if (
      dirty &&
      !window.confirm(
        "Restore the example harness and replace the current canvas?",
      )
    ) {
      return;
    }
    const next = createStarterProject();
    replaceProject(next, "Example harness restored.", true);
  };

  const displayPreviewSvg = useMemo(
    () => (previewSvg ? prepareHarnessDiagramSvg(project, previewSvg) : ""),
    [previewSvg, project],
  );
  const previewDataUri = displayPreviewSvg
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(displayPreviewSvg)}`
    : "";

  const changeWireVizOutputVisibility = (visible: boolean) => {
    if (!visible && outputActiveRef.current) {
      setSchematicView(false);
      setRevisionHistoryOpen(false);
      setAssemblyOverview(current => current === "open" ? "hidden" : current);
    }
    outputActiveRef.current = false;
    setShowWireVizOutput(visible);
    void writeLocalDocument(WIREVIZ_OUTPUT_VISIBILITY_KEY, visible).catch(() => {
      setNotice("The WireViz Output preference could not be saved.");
    });
  };

  const openAssemblyOverview = () => {
    setSchematicView(false);
    setRevisionHistoryOpen(false);
    setAssemblyOverview("open");
  };
  const showAssemblyComponent = (componentId?: string, edit = false) => {
    setAssemblyOverview("hidden");
    setSchematicView(false);
    if (!componentId) return;
    selectOnly(componentId);
    setPendingPort(null);
    window.requestAnimationFrame(() => {
      canvasScrollRef.current?.querySelector(`[data-topology-component="${CSS.escape(componentId)}"]`)
        ?.scrollIntoView({ block: "center", inline: "center" });
      if (edit) document.querySelector<HTMLElement>(".inspector-heading h2")?.focus({ preventScroll: true });
    });
  };

  return (
    <main className={showWireVizOutput ? "studio wireviz-output-visible" : "studio"}>
      <header className="topbar">
        <div className="brand" aria-label="WireForm home">
          <span className="brand-mark" aria-hidden="true">
            <Link2 size={19} strokeWidth={2.4} />
          </span>
          <div>
            <strong>WireForm</strong>
            <span>for WireViz</span>
          </div>
        </div>

        <div className="project-heading">
          <label>
            <span className="sr-only">Harness title</span>
            <input
              value={project.title}
              onChange={(event) =>
                updateProject((draft) => {
                  draft.title = event.target.value;
                })
              }
              className="title-input"
            />
          </label>
          <span className="revision-chip">REV {project.revision || "—"}</span>
          <span
            className={`autosave-chip autosave-${autosaveStatus}`}
            title={autosaveStatus === "error"
              ? "Latest changes have not been saved locally. Download the WireForm project to keep your changes."
              : "Projects are autosaved in this browser"}
          >
            <Database size={11} />
            {autosaveStatus === "loading"
              ? "Loading"
              : autosaveStatus === "saving"
                ? "Saving"
                : autosaveStatus === "error"
                  ? "Not saved locally"
                  : "Saved locally"}
          </span>
        </div>

        <div className="top-actions">
          <details className="tools-menu" onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              event.currentTarget.open = false;
              event.currentTarget.querySelector("summary")?.focus();
            }
          }}>
            <summary className="icon-button">Tools <ChevronDown size={13} /></summary>
            <div role="menu" aria-label="Tools">
              <button role="menuitem" onClick={(event) => {
                const details = event.currentTarget.closest("details");
                if (details) details.open = false;
                setPropertyEditorComponentId(undefined);
                setPropertyEditorOpen(true);
              }}><FileSpreadsheet size={15} /> Property Editor</button>
              <button type="button" role="menuitemcheckbox" aria-checked={showWireVizOutput === true}
                aria-controls={showWireVizOutput ? "wireviz-output" : undefined}
                onClick={() => changeWireVizOutputVisibility(!showWireVizOutput)}>
                {showWireVizOutput ? <SquareCheck size={15} /> : <Square size={15} />}
                Show WireViz Output
              </button>
            </div>
          </details>
          <button
            className="icon-button"
            onClick={newProject}
            aria-label="New empty project"
            title="New empty project"
          >
            <FilePlus2 size={16} />
          </button>
          <button
            className="icon-button"
            onClick={() => projectInputRef.current?.click()}
            aria-label="Open WireForm project"
            title="Open editable WireForm project"
          >
            <FolderOpen size={16} />
          </button>
          <button
            className="icon-button"
            onClick={downloadProject}
            aria-label="Save WireForm project"
            title="Download editable WireForm project"
          >
            <Save size={16} />
          </button>
          <button
            className="icon-button"
            onClick={downloadBom}
            aria-label="Export BOM CSV"
            title="Export native BOM CSV"
          >
            <FileSpreadsheet size={16} />
          </button>
          <button
            className="icon-button"
            onClick={openOnshapeExport}
            aria-label="Export Onshape CSV"
            title="Export Onshape CSV"
          >
            <Cable size={16} />
          </button>
          <button
            className="icon-button"
            onClick={() => void downloadHtmlReport()}
            disabled={reportExporting || pdfExporting}
            aria-label={reportExporting ? "Generating HTML report" : "Export HTML report"}
            title="Export self-contained HTML harness report"
          >
            {reportExporting ? (
              <LoaderCircle size={16} className="spin" />
            ) : (
              <FileText size={16} />
            )}
          </button>
          <button
            className="icon-button"
            onClick={() => void generatePdfReport()}
            disabled={pdfExporting || reportExporting}
            aria-label={pdfExporting ? "Generating PDF report" : "Export PDF report"}
            title="Export native PDF harness report"
          >
            {pdfExporting ? (
              <LoaderCircle size={16} className="spin" />
            ) : (
              <FileDown size={16} />
            )}
          </button>
          <details ref={reportSettingsRef} className="tools-menu report-export-settings"
            onToggle={event => { if (!event.currentTarget.open) cancelPdfPreviewGeneration(); }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                event.currentTarget.open = false;
                event.currentTarget.querySelector("summary")?.focus();
              }
            }}>
            <summary className="icon-button" aria-label="Report export options" title="Options for HTML and PDF reports"><Settings2 size={16} /></summary>
            <div role="group" aria-label="Report export settings">
              <label><input type="checkbox" checked={shouldIncludeHarnessSchematic(reportExportOptions)}
                disabled={reportExporting || pdfExporting}
                onChange={(event) => { const includeHarnessSchematic = event.target.checked; setReportExportOptions(previous => ({ ...previous, includeHarnessSchematic })); }} />Include Harness Schematic</label>
              <label><input type="checkbox" checked={shouldIncludeRevisionHistory(reportExportOptions)}
                disabled={reportExporting || pdfExporting}
                onChange={(event) => { const includeRevisionHistory = event.target.checked; setReportExportOptions(previous => ({ ...previous, includeRevisionHistory })); }} />Include Revision History</label>
              <label><input type="checkbox" checked={shouldIncludeAssemblyOverview(reportExportOptions)}
                disabled={reportExporting || pdfExporting}
                onChange={(event) => { const includeAssemblyOverview = event.target.checked; setReportExportOptions(previous => ({ ...previous, includeAssemblyOverview })); }} />Include Assembly Overview</label>
              <label><input type="checkbox" checked={shouldIncludeHarnessAssemblyDrawing(reportExportOptions)}
                disabled={reportExporting || pdfExporting}
                onChange={(event) => { const includeHarnessAssemblyDrawing = event.target.checked; setReportExportOptions(previous => ({ ...previous, includeHarnessAssemblyDrawing })); }} />Include Harness Assembly Drawing</label>
              {pdfExporting && <p role="status">Generating PDF report…</p>}
              {pdfError && <p role="alert">{pdfError}</p>}
              <div className="report-export-actions">
                {pdfExporting && pdfRequestRef.current?.preview && <button type="button" onClick={cancelPdfPreviewGeneration}>Cancel</button>}
                <button type="button" disabled={reportExporting || pdfExporting} onClick={() => void generatePdfReport(true)}><Eye size={14} /> Preview PDF</button>
                <button type="button" disabled={reportExporting || pdfExporting} onClick={() => void generatePdfReport()}><FileDown size={14} /> Export PDF</button>
              </div>
              <button type="button" onClick={(event) => {
                const issues = resolvePurchasedAssemblies(project).errors;
                if (issues.length) { setNotice(issues.join(" ")); return; }
                event.currentTarget.closest("details")!.open = false;
                setBomPreviewItem(undefined);
                setBomPreviewRows(buildBomRows(project));
              }}><FileSpreadsheet size={14} /> Preview BOM</button>
            </div>
          </details>
          <details className="tools-menu import-menu" onKeyDown={event => {
            if (event.key === "Escape") { event.stopPropagation(); event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); }
          }}>
            <summary className="icon-button" aria-label="Import" title="Import"><FileUp size={16} /><ChevronDown size={12} /></summary>
            <div role="menu" aria-label="Import options">
              <button role="menuitem" aria-label="Import WireViz YAML" onClick={event => { event.currentTarget.closest("details")!.open = false; yamlInputRef.current?.click(); }}>WireViz YAML</button>
              <button role="menuitem" aria-label="Import Onshape Lengths" onClick={event => { event.currentTarget.closest("details")!.open = false; onshapeLengthsInputRef.current?.click(); }}>Onshape Lengths</button>
            </div>
          </details>
          <button
            className="icon-button"
            onClick={undo}
            disabled={!historyState.canUndo}
            aria-label="Undo"
            title="Undo"
          >
            <Undo2 size={17} />
          </button>
          <button
            className="icon-button"
            onClick={redo}
            disabled={!historyState.canRedo}
            aria-label="Redo"
            title="Redo"
          >
            <Redo2 size={17} />
          </button>
          <button
            className="icon-button"
            onClick={copySelection}
            disabled={topologyHidden || selectedIds.length === 0}
            aria-label="Copy selected components"
            title="Copy selected components (⌘/Ctrl+C)"
          >
            <Copy size={16} />
          </button>
          <button
            className="icon-button"
            onClick={pasteSelection}
            disabled={topologyHidden || !hasClipboard}
            aria-label="Paste copied components"
            title="Paste copied components (⌘/Ctrl+V)"
          >
            <ClipboardPaste size={16} />
          </button>
          <span className="toolbar-divider" />
          <div
            className={`validation-pill ${
              validation.errors.length ? "has-errors" : ""
            }`}
          >
            {validation.errors.length ? (
              <AlertTriangle size={15} />
            ) : (
              <CheckCircle2 size={15} />
            )}
            <span>
              {validation.errors.length
                ? `${validation.errors.length} issue${
                    validation.errors.length === 1 ? "" : "s"
                  }`
                : "Harness valid"}
            </span>
          </div>
          <button
            className="primary-button"
            onClick={downloadYaml}
            disabled={validation.errors.length > 0}
          >
            <Download size={16} />
            Download YAML
          </button>
          <input
            ref={projectInputRef}
            data-testid="native-project-input"
            type="file"
            accept=".json,.wireform.json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void openProjectFile(file);
            }}
          />
          <input ref={onshapeLengthsInputRef} data-testid="onshape-length-input" type="file" accept=".tsv,.csv,text/tab-separated-values,text/csv" hidden
            onChange={async event => {
              const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
              try {
                if (file.size > MAX_ONSHAPE_LENGTH_FILE_BYTES) throw new Error("Onshape length files must be 5 MB or smaller.");
                setOnshapeLengthImport({ file: parseOnshapeLengthFile(await file.text()), filename: file.name });
              } catch (failure) { setNotice(failure instanceof Error ? failure.message : "Unable to read Onshape lengths."); }
            }} />
          <input
            ref={yamlInputRef}
            type="file"
            accept=".yaml,.yml,application/yaml,text/yaml"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void openWireVizYaml(file);
            }}
          />
        </div>
      </header>

      <div className="workspace"
        onClickCapture={() => { outputActiveRef.current = false; }}
        onFocusCapture={() => { outputActiveRef.current = false; }}>
        <aside className="palette-panel" hidden={topologyHidden}>
          <div className="panel-heading">
            <div>
              <span className="eyebrow">Build</span>
              <h2>Components</h2>
            </div>
            <Plus size={17} />
          </div>
          <p className="panel-intro">
            Add an object, then click two compatible ports to connect them.
          </p>

          <button
            className={`harness-notes-button ${
              !selected && harnessView === "notes" ? "active" : ""
            }`}
            onClick={() => {
              setHarnessView("notes");
              selectOnly(null);
            }}
            data-testid="open-harness-notes"
          >
            <FileText size={17} />
            <span>
              <strong>Harness notes</strong>
              <small>Project-wide documentation</small>
            </span>
          </button>
          <button
            className={`harness-notes-button ${
              !selected && harnessView === "images" ? "active" : ""
            }`}
            onClick={() => {
              setHarnessView("images");
              selectOnly(null);
            }}
            data-testid="open-harness-images"
          >
            <Images size={17} />
            <span>
              <strong>Harness images</strong>
              <small>Project documentation photos</small>
            </span>
          </button>

          <button type="button" className="harness-notes-button" onClick={() => setRevisionHistoryOpen(true)}
            data-testid="open-revision-history">
            <History size={17} />
            <span><strong>Revision History</strong><small>Harness revision records</small></span>
          </button>

          <button className="harness-notes-button" onClick={() => setProjectFilesOpen(true)}
            data-testid="open-project-files">
            <Paperclip size={17} />
            <span><strong>Project Files</strong><small>Internal engineering references</small></span>
          </button>

          <div className="component-palette">
            {(Object.keys(KIND_META) as ComponentKind[]).map((kind) => {
              const meta = KIND_META[kind];
              const Icon = meta.icon;
              return (
                <button
                  key={kind}
                  className="palette-item"
                  onClick={() => addComponent(kind)}
                  data-testid={`add-${kind}`}
                >
                  <span className={`palette-icon kind-${kind}`}>
                    <Icon size={17} />
                  </span>
                  <span>
                    <strong>{meta.label}</strong>
                    <small>{meta.description}</small>
                  </span>
                  <Plus size={15} className="palette-plus" />
                </button>
              );
            })}
          </div>

          <div className="library-card">
            <div className="library-title">
              <Library size={16} />
              <strong>User libraries</strong>
            </div>
            <p>
              {activeLibrary?.name ?? "My Components"} ·{" "}
              {activeLibrary?.templates.length ?? 0} templates
            </p>
            <div className="library-actions">
              <button onClick={() => setLibraryOpen(true)}>
                <Library size={14} />
                Manage
              </button>
              <button
                onClick={addSelectionToLibrary}
                disabled={selectedIds.length === 0}
              >
                <Plus size={14} />
                Add selected
              </button>
            </div>
          </div>

          <button className="reset-link" onClick={resetProject}>
            <RotateCcw size={14} />
            Restore example harness
          </button>
        </aside>

        <section className="canvas-section" hidden={topologyHidden}>
          <div className="canvas-toolbar">
            <div className="canvas-context">
              <span className="status-dot" />
              <HarnessViewTabs schematic={false} onChange={setSchematicView} onAssembly={openAssemblyOverview} />
              <span>
                {project.components.length} components · {project.links.length}{" "}
                terminations
              </span>
            </div>
            <div className="canvas-actions">
              <button type="button" className="canvas-toggle" aria-label="Add topology sticky note" disabled={(project.topologyNotes?.length ?? 0) >= TOPOLOGY_NOTE_LIMIT}
                onClick={() => {
                  const viewport = canvasScrollRef.current; if (!viewport) return;
                  const center = viewportZoomAnchor({ x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 }, { x: viewport.scrollLeft, y: viewport.scrollTop }, zoom,
                    { x: workspaceBounds.minX, y: workspaceBounds.minY }).worldPoint;
                  topologyNotesRef.current?.add(center);
                }}><StickyNote size={14} />Add Note</button>
              {pendingPort && (
                <button
                  className="connection-mode"
                  onClick={() => setPendingPort(null)}
                >
                  <span />
                  Connecting
                  <X size={13} />
                </button>
              )}
              <div
                className="canvas-grid-controls"
                role="group"
                aria-label="Grid controls"
              >
                <button
                  className={`canvas-toggle ${showGrid ? "active" : ""}`}
                  type="button"
                  aria-pressed={showGrid}
                  onClick={() => setShowGrid((value) => !value)}
                >
                  Show Grid
                </button>
                <button
                  className={`canvas-toggle ${snapToGridEnabled ? "active" : ""}`}
                  type="button"
                  aria-pressed={snapToGridEnabled}
                  title="Snap component anchors to the visible grid; hold Alt while dragging to bypass"
                  onClick={() => setSnapToGridEnabled((value) => !value)}
                >
                  Snap to Grid
                </button>
              </div>
              <button
                className="icon-button light"
                onClick={zoomToFit}
                aria-label="Zoom to fit harness"
                title="Zoom to fit harness"
              >
                <Maximize2 size={15} />
              </button>
              <button
                className="icon-button light"
                onClick={() => setZoom((value) => Math.max(MIN_ZOOM, value - 0.1))}
                aria-label="Zoom out"
              >
                <ZoomOut size={16} />
              </button>
              <span className="zoom-value">{Math.round(zoom * 100)}%</span>
              <button
                className="icon-button light"
                onClick={() => setZoom((value) => Math.min(MAX_ZOOM, value + 0.1))}
                aria-label="Zoom in"
              >
                <ZoomIn size={16} />
              </button>
            </div>
          </div>

          <div
            className="canvas-scroll"
            ref={canvasScrollRef}
            onScroll={() => setHoveredConnectionMember(null)}
          >
            <div
              className="canvas-zoom"
              style={{
                width: workspaceWidth * zoom,
                height: workspaceHeight * zoom,
              }}
            >
              <div
                className={`canvas ${showGrid ? "grid-visible" : ""}`}
                style={{
                  ...canvasGridStyle,
                  width: workspaceWidth,
                  height: workspaceHeight,
                  transform: `scale(${zoom})`,
                } as CSSProperties}
                data-grid-step={activeGridStep}
                data-workspace-min-x={workspaceBounds.minX}
                data-workspace-min-y={workspaceBounds.minY}
                data-workspace-max-x={workspaceBounds.maxX}
                data-workspace-max-y={workspaceBounds.maxY}
                onPointerDown={onCanvasPointerDown}
                onPointerMove={onCanvasPointerMove}
                onPointerUp={onCanvasPointerUp}
                onPointerCancel={onCanvasPointerUp}
              >
                <svg
                  className="link-layer"
                  width={workspaceWidth}
                  height={workspaceHeight}
                  aria-label="Harness connections"
                >
                  {project.links.map((link) => {
                    const fromNode = project.components.find(
                      (node) => node.id === link.from.nodeId,
                    );
                    const toNode = project.components.find(
                      (node) => node.id === link.to.nodeId,
                    );
                    if (!fromNode || !toNode) return null;
                    const from = worldToWorkspace(
                      nodePoint(fromNode, link.from),
                      workspaceBounds,
                    );
                    const to = worldToWorkspace(
                      nodePoint(toNode, link.to),
                      workspaceBounds,
                    );
                    const bend = Math.max(60, Math.abs(to.x - from.x) * 0.44);
                    const direction = to.x >= from.x ? 1 : -1;
                    const cableNode = CABLE_KINDS.includes(fromNode.kind)
                      ? fromNode
                      : CABLE_KINDS.includes(toNode.kind)
                        ? toNode
                        : undefined;
                    const cablePort = cableNode
                      ? link.from.nodeId === cableNode.id
                        ? link.from
                        : link.to
                      : undefined;
                    const connectionMember =
                      connectionMemberByLink.get(link.id);
                    const connectionMemberKey = connectionMember
                      ? physicalConnectionMemberKey(connectionMember)
                      : cableNode && cablePort?.portId === "shield"
                        ? `${cableNode.id}:shield`
                        : undefined;
                    const conductorId =
                      cableNode && connectionMember
                        ? cableNode.conductorIds[
                            connectionMember.conductorNumber - 1
                          ]
                        : undefined;
                    const isShieldConnection =
                      cableNode !== undefined && cablePort?.portId === "shield";
                    const wireCode =
                      cableNode && isShieldConnection
                        ? (cableNode.shieldColor || "BK")
                        : cableNode && cablePort?.portId.startsWith("wire:")
                          ? (cableNode.colors[
                              parsePortNumber(cablePort.portId) - 1
                            ] ?? "BK")
                        : undefined;
                    const color = wireCode
                      ? getWireColorHex(wireCode)
                      : "#667a86";
                    const stripeColor = wireCode
                      ? getWireColorStripeHex(wireCode)
                      : undefined;
                    const path = `M ${from.x} ${from.y} C ${
                      from.x + bend * direction
                    } ${from.y}, ${to.x - bend * direction} ${to.y}, ${
                      to.x
                    } ${to.y}`;
                    return (
                      <g
                        key={link.id}
                        className={`connection-line ${
                          isShieldConnection ? "shield-connection" : ""
                        } ${
                          connectionMemberKey === hoveredConnectionMember
                            ? "hovered"
                            : ""
                        }`}
                        data-link-id={link.id}
                        data-connection-member-id={connectionMemberKey}
                        data-wire-id={
                          cableNode?.kind === "wire" ? cableNode.id : undefined
                        }
                        data-conductor-id={conductorId}
                        onPointerEnter={
                          connectionMemberKey
                            ? (event) =>
                                showConnectionTooltip(
                                  connectionMemberKey,
                                  event,
                                )
                            : undefined
                        }
                        onPointerMove={
                          connectionMemberKey ? moveConnectionTooltip : undefined
                        }
                        onPointerLeave={
                          connectionMemberKey
                            ? () => setHoveredConnectionMember(null)
                            : undefined
                        }
                      >
                        <path
                          d={path}
                          className="connection-hit"
                          onClick={(event) => {
                            event.stopPropagation();
                            setHoveredConnectionMember(null);
                            removeLink(link.id);
                          }}
                        />
                        <path
                          d={path}
                          className="connection-outline"
                        />
                        <path
                          d={path}
                          stroke={color}
                          className="connection-visible"
                        />
                        {stripeColor && (
                          <path
                            d={path}
                            stroke={stripeColor}
                            className="connection-stripe"
                          />
                        )}
                      </g>
                    );
                  })}
                </svg>

                {project.components.map((node) => {
                  const meta = KIND_META[node.kind];
                  const Icon = meta.icon;
                  const isSelected = selectedIdSet.has(node.id);
                  const rows = getNodeRows(node);
                  const twistedPair = findTwistedPairForWire(project, node.id);
                  const bundlePairCount =
                    node.kind === "bundle"
                      ? project.twistedPairs.filter((pair) =>
                          pair.members.some(
                            (member) =>
                              member.kind === "bundle-conductor" &&
                              member.bundleId === node.id,
                          ),
                        ).length
                      : 0;
                  const pairedMember = twistedPair
                    ? twistedPair.members.find(
                        (member) =>
                          !sameTwistedPairMember(member, {
                            kind: "wire",
                            wireId: node.id,
                          }),
                      )
                    : undefined;
                  return (
                    <article
                      key={node.id}
                      className={`harness-node node-${node.kind} ${
                        isSelected ? "selected" : ""
                      }`}
                      style={{
                        left: node.x - workspaceBounds.minX,
                        top: node.y - workspaceBounds.minY,
                        width: NODE_WIDTH,
                        height: getNodeHeight(node),
                      }}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (dragDidMoveRef.current) {
                          dragDidMoveRef.current = false;
                          return;
                        }
                        if (event.shiftKey) {
                          const nextIds = isSelected
                            ? selectedIds.filter((id) => id !== node.id)
                            : [...selectedIds, node.id];
                          setSelectedIds(nextIds);
                          setSelectedId((current) => {
                            if (!isSelected) return node.id;
                            return current === node.id
                              ? (nextIds[0] ?? null)
                              : current;
                          });
                          setNotice(
                            `${nextIds.length} component${
                              nextIds.length === 1 ? "" : "s"
                            } selected.`,
                          );
                        } else {
                          selectOnly(node.id);
                        }
                      }}
                      data-testid={`node-${node.designator}`}
                      data-topology-component={node.id}
                    >
                      <div
                        className="node-header"
                        onPointerDown={(event) => onDragStart(event, node)}
                        onPointerMove={onDragMove}
                        onPointerUp={onDragEnd}
                        onPointerCancel={onDragEnd}
                      >
                        <span className={`node-kind-icon kind-${node.kind}`}>
                          <Icon size={15} />
                        </span>
                        <div>
                          <strong>{node.designator}</strong>
                          <span>{node.name || meta.singular}</span>
                        </div>
                        <span className="node-kind-label" title={isPurchasedAssembly(node) ? "Purchased Cable Assembly" : undefined}>{isPurchasedAssembly(node) ? "Purchased Assembly" : meta.label}</span>
                        {twistedPair && (
                          <span
                            className="twisted-pair-badge"
                            title={`Paired with ${pairedMember ? getTwistedPairMemberDisplay(project, pairedMember) : "missing member"}`}
                          >
                            <Combine size={10} />
                            {twistedPair.designator || "Twisted pair"}
                            {twistedPair.twistPitch
                              ? ` · ${formatTwistPitchMm(twistedPair.twistPitch)}`
                              : ""}
                          </span>
                        )}
                        {!twistedPair && bundlePairCount > 0 && (
                          <span
                            className="twisted-pair-badge"
                            title={`${bundlePairCount} twisted pair${bundlePairCount === 1 ? "" : "s"} in this bundle`}
                          >
                            <Combine size={10} /> {bundlePairCount} TP
                          </span>
                        )}
                      </div>
                      {node.photo && (
                        <div className="node-photo">
                          <img
                            src={node.photo.dataUrl}
                            alt={node.photo.alt}
                            draggable={false}
                          />
                        </div>
                      )}
                      <div className="node-rows">
                        {Array.from({ length: Math.max(rows, 1) }, (_, index) => {
                          const isCableShield =
                            CABLE_KINDS.includes(node.kind) &&
                            node.shield &&
                            index === node.wireCount;
                          const connectorShield = CONNECTOR_KINDS.includes(node.kind)
                            ? node.shieldTerminations?.[index - node.pinCount]
                            : undefined;
                          const number = index + 1;
                          const isConnectorPin = CONNECTOR_KINDS.includes(
                            node.kind,
                          ) && !connectorShield;
                          const portId = isCableShield
                            ? "shield"
                            : connectorShield
                              ? connectorShieldPortId(connectorShield.id)
                            : isConnectorPin
                              ? `pin:${number}`
                              : `wire:${number}`;
                          const label = isCableShield
                            ? "Shield"
                            : connectorShield
                              ? connectorShieldLabel(connectorShield)
                            : isConnectorPin
                              ? getPinDisplayName(node, number)
                              : node.wireLabels[index] || `Conductor ${number}`;
                          const pinSignal = isConnectorPin
                            ? getConnectedPinSignal(project, node.id, number)
                            : "";
                          const pinTrace = isConnectorPin
                            ? getPinTraceLabel(node, number)
                            : label;
                          const colorCode =
                            CABLE_KINDS.includes(node.kind)
                              ? isCableShield
                                ? (node.shieldColor || "BK")
                                : (node.colors[index] ?? "BK")
                              : undefined;
                          const terminationLink = CONNECTOR_KINDS.includes(
                            node.kind,
                          )
                            ? findConnectorPinLink(project, node.id, number)
                            : undefined;
                          const terminationLabel =
                            getTerminationPartLabel(
                              terminationLink?.termination?.contact,
                            ) ||
                            getTerminationPartLabel(
                              terminationLink?.termination?.seal,
                            ) ||
                            "Termination manufacturing data";
                          return (
                            <div
                              className="node-row"
                              key={`${node.id}-${portId}`}
                              title={
                                isConnectorPin
                                  ? `${node.designator} · Physical pin ${number}${
                                      getConnectorPinLabel(node, number)
                                        ? ` · Label ${getConnectorPinLabel(node, number)}`
                                        : ""
                                    }${pinSignal ? ` · Signal ${pinSignal}` : ""}`
                                  : undefined
                              }
                            >
                              <button
                                className={`port left ${
                                  pendingPort &&
                                  canonicalEndpoint(pendingPort) ===
                                    canonicalEndpoint({
                                      nodeId: node.id,
                                      portId,
                                      side: "left",
                                    })
                                    ? "pending"
                                    : ""
                                } ${
                                  isPortUsed(project, {
                                    nodeId: node.id,
                                    portId,
                                    side: "left",
                                  })
                                    ? "used"
                                    : ""
                                }`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  connectPort({
                                    nodeId: node.id,
                                    portId,
                                    side: "left",
                                  });
                                }}
                                aria-label={`Connect ${node.designator} ${pinTrace} left`}
                              />
                              <span
                                className={`row-swatch ${colorCode ? "wire-color" : ""}`}
                                style={
                                  colorCode
                                    ? {
                                        background:
                                          getWireColorCssBackground(colorCode),
                                      }
                                    : undefined
                                }
                                title={
                                  colorCode
                                    ? getWireColorDisplay(colorCode)
                                    : undefined
                                }
                              >
                                {isCableShield || connectorShield ? (
                                  <Shield size={11} />
                                ) : (
                                  number
                                )}
                              </span>
                              <span className="row-label">{label}</span>
                              {hasWireTerminationData(
                                terminationLink?.termination,
                              ) && (
                                <span
                                  className="termination-badge"
                                  title={terminationLabel}
                                  aria-label={`Termination: ${terminationLabel}`}
                                >
                                  T
                                </span>
                              )}
                              {CABLE_KINDS.includes(node.kind) && (
                                <small>{colorCode}</small>
                              )}
                              <button
                                className={`port right ${
                                  pendingPort &&
                                  canonicalEndpoint(pendingPort) ===
                                    canonicalEndpoint({
                                      nodeId: node.id,
                                      portId,
                                      side: "right",
                                    })
                                    ? "pending"
                                    : ""
                                } ${
                                  isPortUsed(project, {
                                    nodeId: node.id,
                                    portId,
                                    side: "right",
                                  })
                                    ? "used"
                                    : ""
                                }`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  connectPort({
                                    nodeId: node.id,
                                    portId,
                                    side: "right",
                                  });
                                }}
                                aria-label={`Connect ${node.designator} ${pinTrace} right`}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </article>
                  );
                })}

                <TopologyNotesLayer key={project.projectId} ref={topologyNotesRef} notes={project.topologyNotes ?? []} worldBounds={workspaceBounds}
                  gridStep={activeGridStep} snap={snapToGridEnabled} onChange={updateTopologyNotes}
                  onSelect={() => { selectOnly(null); setPendingPort(null); }} onBoundsChange={setTopologyNoteRects}
                  onDragStateChange={active => setDragWorkspaceBounds(active ? calculatedWorkspaceBounds : null)}
                  screenToWorld={point => {
                    const viewport = canvasScrollRef.current!, bounds = viewport.getBoundingClientRect(), view = previousCanvasViewRef.current!;
                    return screenToWorld({ x: point.x - bounds.left - viewport.clientLeft, y: point.y - bounds.top - viewport.clientTop }, {
                      zoom: view.zoom, worldOrigin: { x: view.bounds.minX, y: view.bounds.minY }, screenOrigin: { x: -viewport.scrollLeft, y: -viewport.scrollTop },
                    });
                  }} />

                {marquee && (
                  <div
                    className="selection-marquee"
                    style={{
                      left:
                        Math.min(marquee.startX, marquee.currentX) -
                        workspaceBounds.minX,
                      top:
                        Math.min(marquee.startY, marquee.currentY) -
                        workspaceBounds.minY,
                      width: Math.abs(marquee.currentX - marquee.startX),
                      height: Math.abs(marquee.currentY - marquee.startY),
                    }}
                    aria-hidden="true"
                  />
                )}
              </div>
            </div>
          </div>

          <div className="canvas-footer">
            <div className="notice-bar" role="status">
              <CircleDot size={14} />
              <span>{notice}</span>
              <span className="selection-help">
                Drag empty space to select · Shift-click to add · Alt-drag for
                free movement · ⌘/Ctrl+C/V
              </span>
              {validation.warnings.length > 0 && (
                <span className="warning-count">
                  {validation.warnings.length} warning
                  {validation.warnings.length === 1 ? "" : "s"}
                </span>
              )}
            </div>
            {(validation.errors.length > 0 ||
              validation.warnings.length > 0) && (
              <div
                className="topology-issues"
                aria-label="Current topology validation issues"
                aria-live="polite"
              >
                {validation.errors.length > 0 && (
                  <section className="topology-issue-group topology-errors">
                    <strong>
                      {validation.errors.length} blocking issue
                      {validation.errors.length === 1 ? "" : "s"}
                    </strong>
                    <ul>
                      {validation.errors.map((issue, index) => (
                        <li key={`error-${index}-${issue}`}>{issue}</li>
                      ))}
                    </ul>
                  </section>
                )}
                {validation.warnings.length > 0 && (
                  <section className="topology-issue-group topology-warnings">
                    <strong>
                      {validation.warnings.length} warning
                      {validation.warnings.length === 1 ? "" : "s"}
                    </strong>
                    <ul>
                      {validation.warnings.map((warning, index) => (
                        <li key={`warning-${index}-${warning}`}>{warning}</li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            )}
          </div>
        </section>

        {schematicView && <HarnessSchematic key={project.projectId} project={project}
          onLayoutChange={schematicLayout => commitProject({ ...project, schematicLayout }, "Harness Schematic layout updated.")}
          onTopology={() => setSchematicView(false)} onAssembly={openAssemblyOverview} onUndo={undo} onRedo={redo}
          canUndo={historyState.canUndo} canRedo={historyState.canRedo} />}

        {assemblyOverview !== "closed" && <AssemblyOverview key={project.projectId} project={project} visible={assemblyOverviewOpen}
          onTopology={showAssemblyComponent}
          onSchematic={() => { setAssemblyOverview("hidden"); setSchematicView(true); }}
          onPropertyEditor={id => { setPropertyEditorComponentId(id); setPropertyEditorOpen(true); }}
          onBom={(item, rows) => { setBomPreviewItem(item); setBomPreviewRows(rows); }} />}

        {revisionHistoryOpen && <RevisionHistoryView revision={project.revision} revisionHistory={project.revisionHistory}
          onChange={updateRevisionHistory} onBack={() => setRevisionHistoryOpen(false)} />}

        <aside className="inspector-panel" hidden={topologyHidden}>
          <div className="panel-heading inspector-heading">
            <div>
              <span className="eyebrow">Inspect</span>
              <h2 tabIndex={-1}>
                {selectedIds.length > 1
                  ? `${selectedIds.length} selected`
                  : selected
                    ? selected.designator
                    : "Harness"}
              </h2>
            </div>
            {selected && (
              <button
                className="delete-button"
                onClick={removeSelected}
                aria-label="Delete selected component"
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>

          <div className="inspector-scroll">
            {!selected ? (
              <div className="property-section">
                {harnessView === "images" ? (
                  <div
                    className="harness-images-editor"
                    data-testid="harness-images-editor"
                  >
                    <div className="harness-images-heading">
                      <div>
                        <h3>Harness Images</h3>
                        <p>Project-level assembly and installation documentation.</p>
                      </div>
                      <span>{storageSizeLabel(harnessImageStorageBytes)}</span>
                    </div>
                    <button
                      type="button"
                      className="photo-upload harness-images-upload"
                      onClick={() => harnessImagesInputRef.current?.click()}
                    >
                      <ImagePlus size={20} />
                      <strong>Add images</strong>
                      <span>JPEG or PNG · multiple files supported</span>
                    </button>
                    <input
                      ref={harnessImagesInputRef}
                      type="file"
                      accept="image/jpeg,image/png"
                      multiple
                      hidden
                      onChange={(event) => {
                        const files = event.target.files;
                        if (files?.length) void uploadHarnessImages(files);
                      }}
                    />
                    <input
                      ref={harnessImageReplaceInputRef}
                      type="file"
                      accept="image/jpeg,image/png"
                      hidden
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        const imageId = harnessImageReplaceIdRef.current;
                        if (file && imageId) void replaceHarnessImage(imageId, file);
                      }}
                    />
                    {project.harnessImages.length ? (
                      <div className="harness-image-list">
                        {project.harnessImages.map((image, index) => (
                          <article
                            className="harness-image-card"
                            key={image.id}
                            data-testid={`harness-image-${index + 1}`}
                          >
                            <img
                              src={image.dataUrl}
                              alt={
                                image.title ||
                                image.caption ||
                                image.originalFilename ||
                                `Harness image ${index + 1}`
                              }
                            />
                            <div className="harness-image-file">
                              <strong>
                                {image.originalFilename || `Image ${index + 1}`}
                              </strong>
                              <span>
                                {image.width} × {image.height} px · {image.mimeType}
                              </span>
                            </div>
                            <Field label="Title" hint="optional">
                              <input
                                aria-label={`Harness image ${index + 1} title`}
                                value={image.title ?? ""}
                                onChange={(event) =>
                                  updateHarnessImage(image.id, {
                                    title: event.target.value || undefined,
                                  })
                                }
                                placeholder="Harness routing"
                              />
                            </Field>
                            <Field label="Caption" hint="optional">
                              <textarea
                                rows={4}
                                aria-label={`Harness image ${index + 1} caption`}
                                value={image.caption ?? ""}
                                onChange={(event) =>
                                  updateHarnessImage(image.id, {
                                    caption: event.target.value || undefined,
                                  })
                                }
                                placeholder="Assembly or installation details"
                              />
                            </Field>
                            <div className="harness-image-actions">
                              <button
                                type="button"
                                onClick={() => moveHarnessImage(image.id, -1)}
                                disabled={index === 0}
                                aria-label={`Move harness image ${index + 1} up`}
                              >
                                <ArrowUp size={14} /> Up
                              </button>
                              <button
                                type="button"
                                onClick={() => moveHarnessImage(image.id, 1)}
                                disabled={index === project.harnessImages.length - 1}
                                aria-label={`Move harness image ${index + 1} down`}
                              >
                                <ArrowDown size={14} /> Down
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  harnessImageReplaceIdRef.current = image.id;
                                  harnessImageReplaceInputRef.current?.click();
                                }}
                              >
                                <Upload size={14} /> Replace
                              </button>
                              <button
                                type="button"
                                className="danger"
                                onClick={() => removeHarnessImage(image.id)}
                                aria-label={`Delete harness image ${index + 1}`}
                              >
                                <Trash2 size={14} /> Delete
                              </button>
                            </div>
                          </article>
                        ))}
                      </div>
                    ) : (
                      <div className="empty-selection harness-images-empty">
                        <Images size={22} />
                        <p>No harness images have been added.</p>
                      </div>
                    )}
                    <p className="photo-note">
                      Images are resized, re-encoded, and embedded in this project.
                      Their displayed order is also the HTML and PDF report order.
                    </p>
                  </div>
                ) : (
                  <>
                    <h3>Harness details</h3>
                    <Field label="Title">
                      <input
                        value={project.title}
                        onChange={(event) =>
                          updateProject((draft) => {
                            draft.title = event.target.value;
                          })
                        }
                      />
                    </Field>
                    <div className="field-row">
                      <Field label="Revision">
                        <input
                          value={project.revision}
                          maxLength={REVISION_LENGTH}
                          onChange={(event) =>
                            updateProject((draft) => {
                              draft.revision = event.target.value;
                            })
                          }
                        />
                      </Field>
                      <Field label="Company">
                        <input
                          value={project.company}
                          onChange={(event) =>
                            updateProject((draft) => {
                              draft.company = event.target.value;
                            })
                          }
                        />
                      </Field>
                    </div>
                    <div className="harness-notes-editor">
                      <Field label="Harness notes" hint="Plain text">
                        <textarea
                          rows={16}
                          value={project.notes}
                          onChange={(event) =>
                            updateProject((draft) => {
                              draft.notes = event.target.value;
                            })
                          }
                          placeholder={
                            "Assembly notes\n\n- Route wires away from power rails.\n\nRevision notes"
                          }
                        />
                      </Field>
                      <p>
                        Saved with this project and included in HTML and PDF reports.
                        Validation issues remain separate editor checks.
                      </p>
                    </div>
                    <div className="empty-selection">
                      <CircleDot size={20} />
                      <p>Select a component on the canvas to edit its construction.</p>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <>
                <div className="selection-summary">
                  <span className={`summary-icon kind-${selected.kind}`}>
                    {(() => {
                      const Icon = KIND_META[selected.kind].icon;
                      return <Icon size={18} />;
                    })()}
                  </span>
                  <div>
                    <strong>
                      {selectedIds.length > 1
                        ? `Editing ${selected.designator}`
                        : KIND_META[selected.kind].label}
                    </strong>
                    <span>
                      {selectedIds.length > 1
                        ? `${selectedIds.length} components in selection`
                        : CONNECTOR_KINDS.includes(selected.kind)
                          ? `${selected.pinCount} pins`
                          : `${selected.wireCount} conductor${
                              selected.wireCount === 1 ? "" : "s"
                            }`}
                    </span>
                  </div>
                </div>

                {selectedIds.length === 2 && !selectedTwistedPair && (
                  <div className="property-section twisted-pair-section">
                    <h3>Twisted pair</h3>
                    <p className="section-note">
                      Group two independent single wires without merging their data.
                    </p>
                    <button
                      type="button"
                      className="twisted-pair-create"
                      onClick={createPairFromSelection}
                      disabled={Boolean(pairCreationIssue)}
                    >
                      <Combine size={14} /> Create twisted pair
                    </button>
                    {pairCreationIssue && (
                      <p className="twisted-pair-hint">{pairCreationIssue}</p>
                    )}
                  </div>
                )}

                {selectedTwistedPair && (
                  <div className="property-section twisted-pair-section">
                    <h3>Twisted pair</h3>
                    <p className="section-note">
                      Paired with {getTwistedPairMemberDisplay(
                        project,
                        selectedTwistedPair.members.find(
                          (member) =>
                            !sameTwistedPairMember(member, {
                              kind: "wire",
                              wireId: selected.id,
                            }),
                        ) ?? selectedTwistedPair.members[0],
                      )}. Member wires remain independent.
                    </p>
                    <Field label="Pair designator">
                      <input
                        value={selectedTwistedPair.designator}
                        onChange={(event) =>
                          updateTwistedPair(selectedTwistedPair.id, {
                            designator: event.target.value,
                          })
                        }
                      />
                    </Field>
                    <div className="field-row">
                      {selectedTwistedPair.members.slice(0, 2).map((memberRef, index) => {
                        const member = resolveTwistedPairMember(project, memberRef);
                        return (
                          <Field key={`${selectedTwistedPair.id}-${index}`} label={`Wire ${index === 0 ? "A" : "B"}`}>
                            <div className="paired-wire-color">
                              {member && (
                                <WireColorSwatch code={member.colorCode || "BK"} />
                              )}
                              <span>
                                {member
                                  ? `${member.displayName} · ${getWireColorDisplay(member.colorCode || "BK")}`
                                  : "Missing member"}
                              </span>
                            </div>
                          </Field>
                        );
                      })}
                    </div>
                    <TwistPitchEditor key={selectedTwistedPair.id} value={selectedTwistedPair.twistPitch}
                      onChange={twistPitch => updateTwistedPair(selectedTwistedPair.id, { twistPitch })} />
                    <div className="field-row">
                      <Field label="Direction">
                        <div className="select-wrap">
                          <select
                            value={selectedTwistedPair.twistDirection}
                            onChange={(event) =>
                              updateTwistedPair(selectedTwistedPair.id, {
                                twistDirection: event.target.value as TwistedPair["twistDirection"],
                              })
                            }
                          >
                            <option value="unspecified">Unspecified</option>
                            <option value="S">S</option>
                            <option value="Z">Z</option>
                          </select>
                          <ChevronDown size={13} />
                        </div>
                      </Field>
                    </div>
                    <Field label="Pair notes">
                      <textarea
                        rows={2}
                        value={selectedTwistedPair.note ?? ""}
                        onChange={(event) =>
                          updateTwistedPair(selectedTwistedPair.id, {
                            note: event.target.value,
                          })
                        }
                        placeholder="Optional manufacturing notes"
                      />
                    </Field>
                    <button
                      type="button"
                      className="twisted-pair-remove"
                      onClick={() => removeTwistedPair(selectedTwistedPair.id)}
                    >
                      <Trash2 size={13} /> Remove twisted pair
                    </button>
                  </div>
                )}

                <div className="property-section">
                  <h3>Identity</h3>
                  {selectedIds.length === 1 && supportsPartIdentity(selected.kind) && <div className="part-identity-actions">
                    <button type="button" onClick={() => {
                      try { copyPartIdentity(selected.id); }
                      catch (problem) { setNotice(problem instanceof Error ? problem.message : "Unable to copy identity."); }
                    }}><Copy size={13} /> Copy Identity</button>
                    {identityClipboard && identityClipboard.projectId === project.projectId && identityClipboard.sourceId !== selected.id && identityClipboard.componentType === selected.kind &&
                      <button type="button" onClick={() => setIdentityTargetId(selected.id)}><ClipboardPaste size={13} /> Apply Identity from {identityClipboard.sourceDesignator}</button>}
                  </div>}
                  <div className="field-row designator-row">
                    <Field label="Designator">
                      <input
                        value={selected.designator}
                        onChange={(event) =>
                          updateSelected({ designator: event.target.value })
                        }
                      />
                    </Field>
                    <Field label="Type">
                      <div className="select-wrap">
                        <select
                          value={selected.kind}
                          onChange={(event) => {
                            const kind = event.target.value as ComponentKind;
                            const changingGroup =
                              componentGroup(kind) !==
                              componentGroup(selected.kind);
                            const patch: Partial<HarnessComponent> = {
                              kind,
                              photo:
                                kind === "connector"
                                  ? selected.photo
                                  : undefined,
                              additionalComponents: changingGroup
                                ? undefined
                                : selected.additionalComponents,
                              pinCount: CONNECTOR_KINDS.includes(kind)
                                ? changingGroup
                                  ? 4
                                  : selected.pinCount
                                : 0,
                              wireCount: CABLE_KINDS.includes(kind)
                                ? changingGroup
                                  ? kind === "wire"
                                    ? 1
                                    : 4
                                  : selected.wireCount
                                : 0,
                            };
                            if (changingGroup) {
                              updateProject((draft) => {
                                const node = draft.components.find(
                                  (component) => component.id === selected.id,
                                );
                                if (node) Object.assign(node, patch);
                                draft.links = draft.links.filter(
                                  (link) =>
                                    link.from.nodeId !== selected.id &&
                                    link.to.nodeId !== selected.id,
                                );
                                draft.twistedPairs = withoutTwistedPairsForMembers(
                                  draft.twistedPairs,
                                  new Set([selected.id]),
                                );
                              });
                            } else {
                              updateProject((draft) => {
                                const node = draft.components.find(
                                  (component) => component.id === selected.id,
                                );
                                if (node) Object.assign(node, patch);
                                if (kind !== selected.kind) {
                                  draft.twistedPairs = withoutTwistedPairsForMembers(
                                    draft.twistedPairs,
                                    new Set([selected.id]),
                                  );
                                }
                              });
                            }
                          }}
                        >
                          {(Object.keys(KIND_META) as ComponentKind[]).map(
                            (kind) => (
                              <option key={kind} value={kind}>
                                {KIND_META[kind].label}
                              </option>
                            ),
                          )}
                        </select>
                        <ChevronDown size={13} />
                      </div>
                    </Field>
                  </div>
                  <Field label="Description">
                    <input
                      value={selected.name}
                      onChange={(event) =>
                        updateSelected({ name: event.target.value })
                      }
                    />
                  </Field>
                </div>

                {selected.kind === "connector" && (
                  <div className="property-section">
                    <h3>Connector photo</h3>
                    {selected.photo ? (
                      <div className="photo-editor">
                        <img
                          src={selected.photo.dataUrl}
                          alt={selected.photo.alt}
                        />
                        <Field label="Alternative text">
                          <input
                            value={selected.photo.alt}
                            onChange={(event) =>
                              updateSelected({
                                photo: {
                                  ...selected.photo!,
                                  alt: event.target.value,
                                },
                              })
                            }
                          />
                        </Field>
                        <div className="photo-actions">
                          <button onClick={() => photoInputRef.current?.click()}>
                            <ImagePlus size={14} />
                            Replace
                          </button>
                          <button
                            className="danger"
                            onClick={() =>
                              updateSelected(
                                { photo: undefined },
                                "Connector photo removed.",
                              )
                            }
                          >
                            <Trash2 size={14} />
                            Remove
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        className="photo-upload"
                        onClick={() => photoInputRef.current?.click()}
                      >
                        <ImagePlus size={20} />
                        <strong>Upload connector photo</strong>
                        <span>JPEG, PNG, or WebP · resized locally</span>
                      </button>
                    )}
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      hidden
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) void uploadConnectorPhoto(file);
                      }}
                    />
                    <p className="photo-note">
                      Embedded in WireForm projects, libraries, the topology
                      canvas, and the local WireViz preview. YAML downloads do
                      not include binary image data.
                    </p>
                  </div>
                )}

                {(selected.kind === "cable" || selected.kind === "bundle" || isPurchasedAssembly(selected)) && <PurchasedAssemblySection project={project} component={selected}
                  onChange={patch => {
                    const ids = patch.purchasedAssembly?.includedConnectorIds ?? selected.purchasedAssembly?.includedConnectorIds ?? [];
                    const activating = patch.procurementType === "purchasedAssembly" && !isPurchasedAssembly(selected);
                    const added = ids.filter(id => activating || !selected.purchasedAssembly?.includedConnectorIds.includes(id));
                    const issue = added.map(id => purchasedAssemblyConnectorIssue(project, selected.id, id)).find(Boolean);
                    if (issue) { setNotice(issue); return; }
                    updateSelected(patch, "Purchased Cable Assembly updated.");
                  }} />}
                <div className="property-section">
                  <h3>
                    {CONNECTOR_KINDS.includes(selected.kind)
                      ? "Pins"
                      : "Conductors"}
                  </h3>
                  <Field
                    label={
                      CONNECTOR_KINDS.includes(selected.kind)
                        ? "Pin count"
                        : "Wire count"
                    }
                  >
                    <div className="stepper">
                      <button
                        onClick={() =>
                          updateCount(
                            (CONNECTOR_KINDS.includes(selected.kind)
                              ? selected.pinCount
                              : selected.wireCount) - 1,
                          )
                        }
                        aria-label="Decrease count"
                      >
                        <Minus size={14} />
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={64}
                        value={
                          CONNECTOR_KINDS.includes(selected.kind)
                            ? selected.pinCount
                            : selected.wireCount
                        }
                        onChange={(event) => updateCount(Number(event.target.value))}
                      />
                      <button
                        onClick={() =>
                          updateCount(
                            (CONNECTOR_KINDS.includes(selected.kind)
                              ? selected.pinCount
                              : selected.wireCount) + 1,
                          )
                        }
                        aria-label="Increase count"
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  </Field>
                  {CONNECTOR_KINDS.includes(selected.kind) ? (
                    <>
                      <PinLabelsEditor
                        project={project}
                        connector={selected}
                        onChange={(pin, label) =>
                          updateSelected({
                            pinLabels: setConnectorPinLabel(selected, pin, label),
                          })
                        }
                      />
                      <ConnectorShieldTerminationsEditor
                        project={project}
                        connector={selected}
                        onChange={(shieldTerminations) =>
                          updateSelected({ shieldTerminations })
                        }
                        onDelete={(terminationId) => {
                          const portId = connectorShieldPortId(terminationId);
                          const connected = project.links.some((link) =>
                            [link.from, link.to].some(
                              (port) =>
                                port.nodeId === selected.id && port.portId === portId,
                            ),
                          );
                          if (
                            connected &&
                            !window.confirm(
                              "This shield termination is connected. Remove it and its connection?",
                            )
                          ) return;
                          updateProject((draft) => {
                            const connector = draft.components.find(
                              (component) => component.id === selected.id,
                            );
                            if (!connector) return;
                            connector.shieldTerminations = (
                              connector.shieldTerminations ?? []
                            ).filter((termination) => termination.id !== terminationId);
                            draft.links = draft.links.filter(
                              (link) =>
                                ![link.from, link.to].some(
                                  (port) =>
                                    port.nodeId === selected.id && port.portId === portId,
                                ),
                            );
                          }, "Connector shield termination removed.");
                        }}
                      />
                    </>
                  ) : (
                    selected.kind === "bundle" ? (
                      <div className="bundle-conductor-pairs">
                        <p className="section-note">
                          Select two unpaired conductors to create a twisted pair.
                        </p>
                        <div className="pin-label-table-wrap">
                          <table className="pin-label-table bundle-conductor-table">
                            <thead>
                              <tr>
                                <th aria-label="Select conductor" />
                                <th>Conductor</th>
                                <th>Label</th>
                                <th>Color</th>
                                <th>Length</th>
                                <th>Twisted pair</th>
                              </tr>
                            </thead>
                            <tbody>
                              {Array.from(
                                { length: selected.wireCount },
                                (_, index) => {
                                  const conductorId = selected.conductorIds[index];
                                  const pair = conductorId
                                    ? findTwistedPairForBundleConductor(
                                        project,
                                        selected.id,
                                        conductorId,
                                      )
                                    : undefined;
                                  const ownRef = conductorId
                                    ? bundleConductorMember(selected.id, conductorId)
                                    : undefined;
                                  const counterpart = pair && ownRef
                                    ? pair.members.find(
                                        (member) =>
                                          !sameTwistedPairMember(member, ownRef),
                                      )
                                    : undefined;
                                  const lengthOverride = conductorId
                                    ? getBundleConductorLengthOverride(
                                        selected,
                                        conductorId,
                                      )
                                    : undefined;
                                  const effectiveLength = conductorId
                                    ? getEffectiveBundleConductorLength(
                                        selected,
                                        conductorId,
                                      )
                                    : selected.length;
                                  return (
                                    <tr key={conductorId ?? index}>
                                      <td>
                                        <input
                                          type="checkbox"
                                          aria-label={`Select conductor ${index + 1} for twisted pair`}
                                          checked={
                                            Boolean(conductorId) &&
                                            selectedBundleConductorIds.includes(conductorId)
                                          }
                                          disabled={!conductorId || Boolean(pair)}
                                          onChange={(event) => {
                                            if (!conductorId) return;
                                            setSelectedBundleConductorIds((current) =>
                                              event.target.checked
                                                ? [...current, conductorId].slice(-2)
                                                : current.filter((id) => id !== conductorId),
                                            );
                                          }}
                                        />
                                      </td>
                                      <td>{index + 1}</td>
                                      <td>
                                        <input
                                          aria-label={`Conductor ${index + 1} label`}
                                          value={selected.wireLabels[index] ?? ""}
                                          onChange={(event) => {
                                            const wireLabels = listForCount(
                                              selected.wireLabels,
                                              selected.wireCount,
                                              "",
                                            );
                                            wireLabels[index] = event.target.value;
                                            updateSelected({ wireLabels });
                                          }}
                                        />
                                      </td>
                                      <td>
                                        <input
                                          aria-label={`Conductor ${index + 1} color`}
                                          value={selected.colors[index] ?? ""}
                                          onChange={(event) => {
                                            const colors = listForCount(
                                              selected.colors,
                                              selected.wireCount,
                                              "BK",
                                            );
                                            colors[index] = event.target.value.toUpperCase();
                                            updateSelected({ colors });
                                          }}
                                        />
                                      </td>
                                      <td>
                                        <div className="bundle-length-editor">
                                          <input
                                            aria-label={`Conductor ${index + 1} length override`}
                                            value={lengthOverride ?? ""}
                                            placeholder="Use default"
                                            onChange={(event) => {
                                              if (!conductorId) return;
                                              updateSelected({
                                                conductorLengthOverrides:
                                                  withBundleConductorLengthOverride(
                                                    selected,
                                                    conductorId,
                                                    event.target.value,
                                                  ),
                                              });
                                            }}
                                          />
                                          {lengthOverride !== undefined ? (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                if (!conductorId) return;
                                                updateSelected({
                                                  conductorLengthOverrides:
                                                    withBundleConductorLengthOverride(
                                                      selected,
                                                      conductorId,
                                                      undefined,
                                                    ),
                                                });
                                              }}
                                            >
                                              Use default
                                            </button>
                                          ) : null}
                                          <small>
                                            {effectiveLength || "Missing"}
                                            {lengthOverride === undefined
                                              ? " (default)"
                                              : ""}
                                          </small>
                                        </div>
                                      </td>
                                      <td>
                                        {pair
                                          ? `${pair.designator} / ${counterpart ? getTwistedPairMemberDisplay(project, counterpart) : "missing member"}`
                                          : ""}
                                      </td>
                                    </tr>
                                  );
                                },
                              )}
                            </tbody>
                          </table>
                        </div>
                        <button
                          type="button"
                          className="twisted-pair-create"
                          disabled={selectedBundleConductorIds.length !== 2}
                          onClick={createPairFromBundleSelection}
                        >
                          <Combine size={14} /> Create twisted pair
                        </button>
                        {project.twistedPairs
                          .filter((pair) =>
                            pair.members.every(
                              (member) =>
                                member.kind === "bundle-conductor" &&
                                member.bundleId === selected.id,
                            ),
                          )
                          .map((pair) => (
                            <div className="twisted-pair-section" key={pair.id}>
                              <Field label="Pair designator">
                                <input
                                  value={pair.designator}
                                  onChange={(event) =>
                                    updateTwistedPair(pair.id, {
                                      designator: event.target.value,
                                    })
                                  }
                                />
                              </Field>
                              <p className="section-note">
                                {pair.members
                                  .map((member) =>
                                    getTwistedPairMemberDisplay(project, member),
                                  )
                                  .join(" + ")}
                              </p>
                              <TwistPitchEditor value={pair.twistPitch}
                                onChange={twistPitch => updateTwistedPair(pair.id, { twistPitch })} />
                              <div className="field-row">
                                <Field label="Direction">
                                  <div className="select-wrap">
                                    <select
                                      value={pair.twistDirection}
                                      onChange={(event) =>
                                        updateTwistedPair(pair.id, {
                                          twistDirection: event.target
                                            .value as TwistedPair["twistDirection"],
                                        })
                                      }
                                    >
                                      <option value="unspecified">Unspecified</option>
                                      <option value="S">S</option>
                                      <option value="Z">Z</option>
                                    </select>
                                    <ChevronDown size={13} />
                                  </div>
                                </Field>
                              </div>
                              <Field label="Pair notes">
                                <textarea
                                  rows={2}
                                  value={pair.note ?? ""}
                                  onChange={(event) =>
                                    updateTwistedPair(pair.id, {
                                      note: event.target.value,
                                    })
                                  }
                                />
                              </Field>
                              <button
                                type="button"
                                className="twisted-pair-remove"
                                onClick={() => removeTwistedPair(pair.id)}
                              >
                                <Trash2 size={13} /> Remove twisted pair
                              </button>
                            </div>
                          ))}
                      </div>
                    ) : (
                      <Field label="Wire labels" hint="Comma separated, in order">
                        <textarea
                          rows={2}
                          value={selected.wireLabels.join(", ")}
                          onChange={(event) =>
                            updateSelected({
                              wireLabels: listForCount(
                                csvValues(event.target.value),
                                selected.wireCount,
                                "",
                              ),
                            })
                          }
                        />
                      </Field>
                    )
                  )}

                  {CONNECTOR_KINDS.includes(selected.kind) ? (
                    <Field label="Loops / jumpers" hint="Example: 1-2, 3-4">
                      <input
                        value={selected.loops}
                        onChange={(event) =>
                          updateSelected({ loops: event.target.value })
                        }
                        placeholder={
                          selected.kind === "connector"
                            ? "Optional"
                            : "All ports are common by default"
                        }
                      />
                    </Field>
                  ) : (
                    <>
                      {selected.kind === "wire" ? (
                        <WireColorEditor
                          code={selected.colors[0] || "BK"}
                          onChange={(code) => updateSelected({ colors: [code] })}
                        />
                      ) : (
                        <>
                          <Field label="Wire colors" hint="WireViz codes, comma separated">
                            <input
                              value={selected.colors.join(", ")}
                              onChange={(event) =>
                                updateSelected({
                                  colors: listForCount(
                                    csvValues(event.target.value).map((value) =>
                                      value.toUpperCase(),
                                    ),
                                    selected.wireCount,
                                    "BK",
                                  ),
                                })
                              }
                            />
                          </Field>
                          <div className="color-strip">
                            {selected.colors.slice(0, 12).map((color, index) => (
                              <WireColorSwatch
                                key={`${selected.id}-${index}`}
                                code={color}
                              />
                            ))}
                          </div>
                        </>
                      )}
                      <div className="field-row">
                        <Field label="Gauge">
                          <WireGaugeEditor value={selected.gauge} onChange={(gauge) => updateSelected({ gauge })} />
                        </Field>
                        <Field label="Insulation Thickness">
                          <OptionalNumberPropertyEditor key={selected.id} value={selected.insulationThicknessMm}
                            label="Insulation Thickness" help={INSULATION_THICKNESS_HELP}
                            onChange={(insulationThicknessMm) => updateProject((draft) => {
                              const component = draft.components.find((component) => component.id === selected.id);
                              if (!component) return;
                              if (insulationThicknessMm === undefined) delete component.insulationThicknessMm;
                              else component.insulationThicknessMm = insulationThicknessMm;
                            })} />
                        </Field>
                        <Field
                          label={
                            selected.kind === "bundle"
                              ? "Default length"
                              : "Length"
                          }
                        >
                          <input
                            value={selected.length}
                            onChange={(event) =>
                              updateSelected({ length: event.target.value })
                            }
                            placeholder="1 m"
                          />
                        </Field>
                      </div>
                      <label className="switch-row">
                        <span>
                          <Shield size={15} />
                          Cable shield
                        </span>
                        <input
                          type="checkbox"
                          checked={selected.shield}
                          onChange={(event) => {
                            const shield = event.target.checked;
                            updateProject((draft) => {
                              const node = draft.components.find(
                                (component) => component.id === selected.id,
                              );
                              if (node) node.shield = shield;
                              if (!shield) {
                                draft.links = draft.links.filter(
                                  (link) =>
                                    ![link.from, link.to].some(
                                      (port) =>
                                        port.nodeId === selected.id &&
                                        port.portId === "shield",
                                    ),
                                );
                              }
                            });
                          }}
                        />
                        <span className="switch" />
                      </label>
                      {selected.shield && (
                        <div className="shield-color-control">
                          <h4>Shield color</h4>
                          <WireColorEditor
                            code={selected.shieldColor || "BK"}
                            target="shield"
                            onChange={(shieldColor) =>
                              updateSelected({ shieldColor })
                            }
                          />
                        </div>
                      )}
                    </>
                  )}
                </div>

                {CABLE_KINDS.includes(selected.kind) && (
                  <CableAdditionalComponentsSection
                    project={project}
                    cable={selected}
                    onAdd={addAdditionalComponent}
                    onChange={updateAdditionalComponent}
                    onPlacementChange={updateCableAdditionalPlacement}
                    onDuplicate={duplicateAdditionalComponent}
                    onDelete={deleteAdditionalComponent}
                  />
                )}

                {CONNECTOR_KINDS.includes(selected.kind) && (
                  <>
                    <PinTerminationsSection
                      project={project}
                      connector={selected}
                      onPartChange={updateTerminationPart}
                      onFieldChange={updateTerminationField}
                      onClear={clearTermination}
                      onApplyContact={applyContactToConnector}
                    />
                    <ConnectorAdditionalComponentsSection
                      project={project}
                      connector={selected}
                      onAdd={addAdditionalComponent}
                      onChange={updateAdditionalComponent}
                      onDuplicate={duplicateAdditionalComponent}
                      onDelete={deleteAdditionalComponent}
                    />
                  </>
                )}

                <details className="property-section collapsible" open>
                  <summary>
                    <span>BOM & sourcing</span>
                    <ChevronDown size={14} />
                  </summary>
                  <div className="details-content">
                    <Field label="Manufacturer">
                      <input
                        value={selected.manufacturer}
                        onChange={(event) =>
                          updateSelected({ manufacturer: event.target.value })
                        }
                        placeholder="Optional"
                      />
                    </Field>
                    <Field label="Manufacturer part number">
                      <input
                        value={selected.mpn}
                        onChange={(event) =>
                          updateSelected({ mpn: event.target.value })
                        }
                        placeholder="Optional"
                      />
                    </Field>
                    <div className="field-row">
                      <Field label="Supplier">
                        <input
                          value={selected.supplier}
                          onChange={(event) =>
                            updateSelected({ supplier: event.target.value })
                          }
                          placeholder="Optional"
                        />
                      </Field>
                      <Field label="Supplier P/N">
                        <input
                          value={selected.spn}
                          onChange={(event) =>
                            updateSelected({ spn: event.target.value })
                          }
                          placeholder="Optional"
                        />
                      </Field>
                    </div>
                    <CommentsField value={selected.comments} onChange={value => updateSelected({ comments: value || undefined })} />
                    {supportsApprovedAlternatives(selected.kind) && (
                      <ApprovedAlternativesSection
                        component={selected}
                        onAdd={addApprovedAlternative}
                        onChange={updateApprovedAlternative}
                        onDuplicate={duplicateApprovedAlternative}
                        onDelete={deleteApprovedAlternative}
                      />
                    )}
                  </div>
                </details>

                <div className="property-section">
                  <Field label="Notes">
                    <textarea
                      rows={3}
                      value={selected.notes}
                      onChange={(event) =>
                        updateSelected({ notes: event.target.value })
                      }
                      placeholder="Assembly or construction notes"
                    />
                  </Field>
                </div>
              </>
            )}
          </div>
        </aside>
      </div>

      {showWireVizOutput && <section id="wireviz-output" className="output-drawer" aria-labelledby="wireviz-output-heading"
        onClickCapture={() => { outputActiveRef.current = true; }}
        onFocusCapture={() => { outputActiveRef.current = true; }}>
        <nav className="output-tabs" aria-labelledby="wireviz-output-heading">
          <h2 id="wireviz-output-heading">Output</h2>
          <button
            className={activeOutput === "preview" ? "active" : ""}
            aria-pressed={activeOutput === "preview"}
            onClick={() => setActiveOutput("preview")}
          >
            <Eye size={15} />
            WireViz preview
          </button>
          <button
            className={activeOutput === "yaml" ? "active" : ""}
            aria-pressed={activeOutput === "yaml"}
            onClick={() => setActiveOutput("yaml")}
          >
            <FileCode2 size={15} />
            Generated YAML
          </button>
        </nav>
        <div className="runtime-status">
          {previewStatus === "ready" ? (
            <Check size={14} />
          ) : previewStatus === "error" ? (
            <AlertTriangle size={14} />
          ) : (
            <LoaderCircle size={14} className="spin" />
          )}
          <span>{previewMessage}</span>
          {runtimeVersions && (
            <small>
              WireViz {runtimeVersions.wireviz} · GraphViz WASM
            </small>
          )}
          <a
            className="license-link"
            href="./third-party-notices.txt"
            target="_blank"
            rel="noreferrer"
          >
            Licenses
          </a>
        </div>

        {activeOutput === "preview" ? (
          <div className="preview-surface">
            {previewDataUri ? (
              // The SVG is emitted by the local WireViz worker and isolated as
              // an image data URL rather than injected into the document DOM.
              <img
                src={previewDataUri}
                alt={`WireViz preview of ${project.title}`}
              />
            ) : (
              <div className="preview-placeholder">
                {previewStatus === "error" ? (
                  <AlertTriangle size={26} />
                ) : (
                  <LoaderCircle size={28} className="spin" />
                )}
                <strong>
                  {previewStatus === "error"
                    ? "Preview unavailable"
                    : "Preparing WireViz"}
                </strong>
                <span>{previewMessage}</span>
              </div>
            )}
          </div>
        ) : (
          <div className="yaml-surface">
            <div className="yaml-header">
              <span>{filenameFor(project.title)}.yml</span>
              <button disabled={validation.errors.length > 0}
                onClick={() => {
                  void navigator.clipboard.writeText(yaml);
                  setNotice("YAML copied to the clipboard.");
                }}
              >
                Copy YAML
              </button>
            </div>
            <pre>
              <code>{yaml}</code>
            </pre>
          </div>
        )}
      </section>}

      {projectFilesOpen && (
        <ProjectFilesDialog key={project.projectId}
          attachments={project.attachments ?? []}
          autosaveFailed={autosaveStatus === "error"}
          onClose={() => setProjectFilesOpen(false)}
          onChange={(mutate) => updateProject((draft) => {
            draft.attachments = mutate(draft.attachments ?? []);
          })}
        />
      )}

      {pdfPreview && <DocumentViewer filename={pdfPreview.generated.filename} title="PDF Report Preview"
        downloadLabel="Download PDF" closeLabel="Close PDF report preview" testId="pdf-report-preview"
        onClose={() => {
          setPdfPreview(null);
          reportSettingsRef.current?.querySelector("summary")?.focus();
        }}
        onDownload={() => {
          const generated = pdfPreview.generated;
          void import("./pdf-report").then(({ downloadGeneratedPdf }) => downloadGeneratedPdf(generated));
        }}
        message={<>
          {previewStale && <div className="pdf-report-preview-notice" role="status">
            The project or report settings have changed. This preview shows the earlier report.{" "}
            <button type="button" onClick={() => { returnToReportSettings(); void generatePdfReport(true); }}>Regenerate preview</button>
          </div>}
          {pdfPreview.generated.warnings.length > 0 && <p className="pdf-report-preview-notice" role="status">
            {pdfPreview.generated.warnings.join(" ")}
          </p>}
        </>}
        footer={<footer className="project-viewer-toolbar pdf-report-preview-footer">
          <button type="button" onClick={returnToReportSettings}>Back to Settings</button>
        </footer>}>
        {controls => <PdfDocumentContent source={pdfPreview.generated.blob} controls={controls} initialFit="page" downloadLabel="Download PDF" />}
      </DocumentViewer>}

      {identityTargetId && identityClipboard && <PartIdentityDialog project={project} source={identityClipboard} targetId={identityTargetId}
        onClose={() => setIdentityTargetId(null)} onApply={preview => {
          if (!preview.changes.length) return;
          updateProject(draft => { applyPartIdentity(draft, preview); }, "Part identity applied.");
          setIdentityTargetId(null);
        }} />}

      {propertyEditorOpen && <PropertyEditorDialog key={project.projectId} project={project} initialComponentId={propertyEditorComponentId}
        identityClipboard={identityClipboard} onCopyIdentity={copyPartIdentity}
        onClose={() => setPropertyEditorOpen(false)} onUpdate={updateProject}
        onUndo={undo} onRedo={redo} canUndo={historyState.canUndo} canRedo={historyState.canRedo}
        validation={validation} />}

      {onshapeLengthImport && <OnshapeLengthsDialog key={project.projectId} project={project} file={onshapeLengthImport.file} filename={onshapeLengthImport.filename}
        onClose={() => setOnshapeLengthImport(null)} onApply={preview => {
          if (!preview.changes.length) return;
          updateProject(draft => { applyOnshapeLengths(draft, preview); }, `Imported Onshape lengths for ${preview.changes.length} component(s).`);
          setOnshapeLengthImport(null);
        }} />}

      {bomPreviewRows && <BomPreview rows={bomPreviewRows} item={bomPreviewItem} onClose={() => {
        setBomPreviewRows(null);
        if (!assemblyOverviewOpen) reportSettingsRef.current?.querySelector("summary")?.focus();
      }} onDownload={downloadBom} />}

      {onshapeExportOpen && (
        <div
          className="modal-backdrop onshape-export-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOnshapeExportOpen(false);
          }}
        >
          <section
            className="modal onshape-export-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="onshape-export-title"
          >
            <div className="modal-header">
              <div>
                <h2 id="onshape-export-title">
                  Onshape CSV Export
                </h2>
              </div>
              <button
                className="modal-close"
                onClick={() => setOnshapeExportOpen(false)}
                aria-label="Close Onshape export preview"
              >
                <X size={17} />
              </button>
            </div>
            <div className="import-summary onshape-export-summary">
              <div>
                <strong>{onshapeExport.totals.candidates}</strong>
                <span>physical conductors</span>
              </div>
              <div>
                <strong>{onshapeExport.totals.exported}</strong>
                <span>exportable</span>
              </div>
              <div>
                <strong>{onshapeExport.totals.excluded}</strong>
                <span>excluded</span>
              </div>
              <div>
                <strong>{onshapeIssueCounts.errors}</strong>
                <span>errors</span>
              </div>
              <div>
                <strong>{onshapeIssueCounts.warnings}</strong>
                <span>warnings</span>
              </div>
            </div>
            <div className="modal-body onshape-export-body">
              <section className="onshape-kind-summary" aria-label="Conductor counts">
                {(
                  [
                    ["wire", "Standalone wires"],
                    ["cable-conductor", "Multicore conductors"],
                    ["bundle-conductor", "Bundle conductors"],
                  ] as const
                ).map(([kind, label]) => (
                  <div key={kind}>
                    <strong>{label}</strong>
                    <span>
                      {onshapeExport.totals.byKind[kind].exported} exportable /{" "}
                      {onshapeExport.totals.byKind[kind].candidates} total
                    </span>
                  </div>
                ))}
              </section>

              {onshapeExport.issues.length > 0 && (
                <div className="onshape-issues">
                  {(["error", "warning", "info"] as const).map((severity) => {
                    const severityIssues = onshapeExport.issues.filter(
                      (candidate) => candidate.severity === severity,
                    );
                    if (!severityIssues.length) return null;
                    return (
                      <section
                        key={severity}
                        className={`onshape-issue-group onshape-issue-${severity}`}
                      >
                        <h3>
                          {severity === "info"
                            ? "Information"
                            : `${severity[0].toUpperCase()}${severity.slice(1)}s`}
                        </h3>
                        <ul>
                          {severityIssues.map((candidate, index) => (
                            <li key={`${candidate.code}-${index}`}>
                              <code>{candidate.code}</code> {candidate.message}
                            </li>
                          ))}
                        </ul>
                      </section>
                    );
                  })}
                </div>
              )}

              {onshapeExport.rows.length > 0 && (
                <section className="onshape-preview-section">
                  <h3>CSV preview</h3>
                  <div className="onshape-preview-scroll">
                    <table>
                      <thead>
                        <tr>
                          {ONSHAPE_CSV_COLUMNS.map((column) => (
                            <th key={column.key} data-column={column.key}>
                              {column.heading}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {onshapeExport.rows.map((row) => (
                          <tr key={row.wireId}>
                            {ONSHAPE_CSV_COLUMNS.map((column) => (
                              <td
                                key={column.key}
                                data-column={column.key}
                                title={column.key === "wireId" ? row.wireId : undefined}
                              >
                                {row[column.key]}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {onshapeExportHasWarnings(onshapeExport) &&
                !onshapeExportHasErrors(onshapeExport) && (
                  <label className="onshape-warning-acknowledgement">
                    <input
                      type="checkbox"
                      checked={onshapeWarningsAcknowledged}
                      onChange={(event) =>
                        setOnshapeWarningsAcknowledged(event.target.checked)
                      }
                    />
                    <span>
                      I understand the listed data omissions.
                    </span>
                  </label>
                )}
            </div>
            <div className="modal-footer">
              <button
                className="secondary-button"
                onClick={() => setOnshapeExportOpen(false)}
              >
                Cancel
              </button>
              <button
                className="primary-button"
                onClick={downloadOnshapeCsv}
                disabled={
                  onshapeExportHasErrors(onshapeExport) ||
                  (onshapeExportHasWarnings(onshapeExport) &&
                    !onshapeWarningsAcknowledged)
                }
              >
                <Download size={15} />
                Export CSV
              </button>
            </div>
          </section>
        </div>
      )}

      {importCandidate && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setImportCandidate(null);
          }}
        >
          <section
            className="modal import-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="yaml-import-title"
          >
            <div className="modal-header">
              <div>
                <span className="eyebrow">Compatibility report</span>
                <h2 id="yaml-import-title">Import WireViz YAML</h2>
              </div>
              <button
                className="modal-close"
                onClick={() => setImportCandidate(null)}
                aria-label="Close import report"
              >
                <X size={17} />
              </button>
            </div>
            <div className="import-summary">
              <div>
                <strong>{importCandidate.report.components}</strong>
                <span>components</span>
              </div>
              <div>
                <strong>{importCandidate.report.links}</strong>
                <span>connections</span>
              </div>
              <div>
                <strong>{importCandidate.report.warnings.length}</strong>
                <span>warnings</span>
              </div>
              <div>
                <strong>{importCandidate.report.unsupported.length}</strong>
                <span>unsupported</span>
              </div>
            </div>
            <div className="modal-body import-report">
              <p>
                This creates a new editable WireForm project. YAML comments,
                aliases, formatting, and unsupported fields are not preserved.
              </p>
              {importCandidate.report.warnings.length > 0 && (
                <section>
                  <h3>Warnings</h3>
                  <ul>
                    {importCandidate.report.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </section>
              )}
              {importCandidate.report.unsupported.length > 0 && (
                <section className="unsupported-report">
                  <h3>Not represented in the visual editor</h3>
                  <ul>
                    {importCandidate.report.unsupported.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
            <div className="modal-footer">
              <button
                className="secondary-button"
                onClick={() => setImportCandidate(null)}
              >
                Cancel
              </button>
              <button className="primary-button" onClick={applyWireVizImport}>
                <FileUp size={15} />
                Import project
              </button>
            </div>
          </section>
        </div>
      )}

      {libraryOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setLibraryOpen(false);
          }}
        >
          <section
            className="modal library-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="library-manager-title"
          >
            <div className="modal-header">
              <div>
                <span className="eyebrow">Stored in this browser</span>
                <h2 id="library-manager-title">User library manager</h2>
              </div>
              <button
                className="modal-close"
                onClick={() => setLibraryOpen(false)}
                aria-label="Close library manager"
              >
                <X size={17} />
              </button>
            </div>
            <div className="library-manager-toolbar">
              <label>
                <span>Active library</span>
                <select
                  value={libraries.activeLibraryId}
                  onChange={(event) =>
                    setLibraries((current) => ({
                      ...current,
                      activeLibraryId: event.target.value,
                    }))
                  }
                >
                  {libraries.libraries.map((library) => (
                    <option key={library.id} value={library.id}>
                      {library.name} ({library.templates.length})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Duplicate handling</span>
                <select
                  value={duplicateMode}
                  onChange={(event) =>
                    setDuplicateMode(event.target.value as DuplicateMode)
                  }
                >
                  <option value="keep">Keep both</option>
                  <option value="replace">Replace existing</option>
                  <option value="skip">Skip duplicate</option>
                </select>
              </label>
              <div className="new-library">
                <label>
                  <span>New library</span>
                  <input
                    value={newLibraryName}
                    onChange={(event) => setNewLibraryName(event.target.value)}
                    placeholder="Library name"
                    onKeyDown={(event) => {
                      if (event.key === "Enter") createNamedLibrary();
                    }}
                  />
                </label>
                <button onClick={createNamedLibrary} aria-label="Create library">
                  <Plus size={16} />
                </button>
              </div>
            </div>
            <div className="library-file-actions">
              <button
                onClick={addSelectionToLibrary}
                disabled={selectedIds.length === 0}
              >
                <Plus size={14} />
                Save selection
              </button>
              <button
                onClick={downloadSelectedTemplates}
                disabled={selectedIds.length === 0}
              >
                <Download size={14} />
                Download selection
              </button>
              <button onClick={() => libraryInputRef.current?.click()}>
                <Upload size={14} />
                Import / restore
              </button>
              <button onClick={exportActiveLibrary}>
                <Download size={14} />
                Export library
              </button>
              <button onClick={backupLibraries}>
                <Database size={14} />
                Backup all
              </button>
              <input
                ref={libraryInputRef}
                type="file"
                accept=".json,.wireviz-library.json"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void importLibraryFile(file);
                }}
              />
            </div>
            <div className="active-library-heading">
              <label>
                <span>Library name</span>
                <input
                  value={activeLibrary?.name ?? ""}
                  onChange={(event) => renameActiveLibrary(event.target.value)}
                />
              </label>
              <button
                className="danger-button"
                onClick={deleteActiveLibrary}
                title="Delete active library"
              >
                <Trash2 size={14} />
                Delete library
              </button>
            </div>
            <div className="template-list">
              {activeLibrary && activeLibrary.templates.length > 0 ? (
                activeLibrary.templates.map((template) => (
                  <article className="template-card" key={template.id}>
                    <div className="template-thumbnail">
                      {template.component.photo ? (
                        <img
                          src={template.component.photo.dataUrl}
                          alt={template.component.photo.alt}
                        />
                      ) : template.component.kind === "wire" ? (
                        <WireColorSwatch
                          code={template.component.colors[0] || "BK"}
                          className="large"
                        />
                      ) : (
                        (() => {
                          const Icon = KIND_META[template.component.kind].icon;
                          return <Icon size={20} />;
                        })()
                      )}
                    </div>
                    <div className="template-details">
                      <input
                        value={template.name}
                        onChange={(event) =>
                          updateTemplateName(template.id, event.target.value)
                        }
                        aria-label="Template name"
                      />
                      <span>
                        {KIND_META[template.component.kind].label} ·{" "}
                        {template.component.manufacturer || "Generic"}
                        {template.component.mpn
                          ? ` · ${template.component.mpn}`
                          : ""}
                      </span>
                    </div>
                    <button
                      className="template-add"
                      onClick={() => addTemplateToCanvas(template)}
                    >
                      <Plus size={14} />
                      Add
                    </button>
                    <button
                      className="template-delete"
                      onClick={() => removeTemplate(template.id)}
                      aria-label={`Delete ${template.name}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </article>
                ))
              ) : (
                <div className="library-empty">
                  <Library size={26} />
                  <strong>This library is empty</strong>
                  <span>
                    Select components on the canvas and choose Save selection.
                  </span>
                </div>
              )}
            </div>
            <div className="modal-footer library-footer">
              <span>
                {activeLibrary?.templates.length ?? 0} templates · photos are
                embedded in exports
              </span>
              <button
                className="secondary-button"
                onClick={() => setLibraryOpen(false)}
              >
                Done
              </button>
            </div>
          </section>
        </div>
      )}

      {connectionHoverInfo && (
        <div
          ref={connectionTooltipRef}
          className="connection-hover-tooltip"
          role="tooltip"
          data-connection-member-id={connectionHoverInfo.memberKey}
        >
          <strong>{connectionHoverInfo.primaryText}</strong>
          {connectionHoverInfo.secondaryText && (
            <span>{connectionHoverInfo.secondaryText}</span>
          )}
        </div>
      )}

      <div className="desktop-notice">
        <Cable size={28} />
        <strong>WireForm is designed for desktop</strong>
        <span>Open this editor in a wider browser window to build a harness.</span>
      </div>
    </main>
  );
}


function optionalNumber(value: string) {
  if (value.trim() === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function CommentsField({ value, onChange, label = "Comments" }: {
  value?: string; onChange: (value: string) => void; label?: string;
}) {
  return <Field label={label}>
    <textarea rows={2} maxLength={MAX_PART_COMMENTS_LENGTH} value={value ?? ""}
      onChange={event => onChange(event.target.value)} />
  </Field>;
}

function PurchasedAssemblySection({ project, component, onChange }: {
  project: HarnessProject; component: HarnessComponent; onChange: (patch: Partial<HarnessComponent>) => void;
}) {
  const data = component.purchasedAssembly ?? { manufacturer: "", mpn: "", includedConnectorIds: [] };
  const update = (patch: Partial<typeof data>) => onChange({ purchasedAssembly: { ...data, ...patch } });
  const candidates = purchasedAssemblyCandidates(project, component.id);
  const selected = new Set(data.includedConnectorIds);
  const missing = data.includedConnectorIds.filter(id => !candidates.some(node => node.id === id));
  const errors = resolvePurchasedAssemblies(project).assemblies.find(row => row.parent.id === component.id)?.errors ?? [];
  const alternatives = data.approvedAlternatives ?? [];
  return <div className="property-section purchased-assembly-section">
    <h3>Procurement / Assembly</h3>
    <Field label="Procurement Type"><div className="select-wrap"><select value={component.procurementType ?? "components"}
      onChange={event => onChange({ procurementType: event.target.value as HarnessComponent["procurementType"],
        ...(event.target.value === "purchasedAssembly" ? { purchasedAssembly: data } : {}) })}>
      <option value="components">Individual Components</option><option value="purchasedAssembly">Purchased Cable Assembly</option>
    </select><ChevronDown size={13} /></div></Field>
    {isPurchasedAssembly(component) && <>
      <Field label="Assembly Manufacturer"><input value={data.manufacturer} onChange={event => update({ manufacturer: event.target.value })} /></Field>
      <Field label="Assembly MPN"><input value={data.mpn} onChange={event => update({ mpn: event.target.value })} /></Field>
      <Field label="Assembly Description"><textarea rows={2} value={data.description ?? ""} onChange={event => update({ description: event.target.value })} /></Field>
      <CommentsField value={data.comments} onChange={value => update({ comments: value || undefined })} />
      <ApprovedAlternativesSection component={{ ...component, approvedAlternatives: alternatives }}
        onAdd={() => update({ approvedAlternatives: [...alternatives, createApprovedPartAlternative()] })}
        onChange={(id, patch) => update({ approvedAlternatives: alternatives.map(item => item.id === id ? { ...item, ...patch } : item) })}
        onDuplicate={id => { const item = alternatives.find(item => item.id === id); if (item) update({ approvedAlternatives: [...alternatives, { ...item, id: createApprovedPartAlternative().id }] }); }}
        onDelete={id => update({ approvedAlternatives: alternatives.filter(item => item.id !== id) })} />
      <h4>Included Connectors</h4>
      {!candidates.length && <p className="section-note">Connect this cable or bundle to a connector to select factory-installed connectors.</p>}
      {candidates.map(node => {
        const issue = purchasedAssemblyConnectorIssue(project, component.id, node.id);
        return <div key={node.id} className="assembly-connector-option"><label title={issue}>
          <input type="checkbox" checked={selected.has(node.id)} disabled={Boolean(issue) && !selected.has(node.id)}
            onChange={event => { if (event.target.checked && issue) return; update({ includedConnectorIds: event.target.checked ? [...data.includedConnectorIds, node.id] : data.includedConnectorIds.filter(id => id !== node.id) }); }} />
          <span><strong>{node.designator}</strong> — {[node.name, node.manufacturer, node.mpn].filter(Boolean).join(" / ")}</span>
        </label>{issue && <p className="section-note">{issue}</p>}</div>;
      })}
      {missing.map(id => <label className="assembly-connector-option" key={id}><input type="checkbox" checked onChange={() => update({ includedConnectorIds: data.includedConnectorIds.filter(value => value !== id) })} />
        {project.components.find(node => node.id === id)?.designator ?? id} — missing or no longer connected</label>)}
      <p className="section-note">Purchased Length: {component.length || "Not specified"}</p>
      <p className="section-note">One purchased BOM item. Factory wiring is excluded from manufacturing reports. External accessories remain separate.</p>
      {errors.length > 0 && <ul className="assembly-errors" role="alert">{errors.map(message => <li key={message}>{message}</li>)}</ul>}
      <button type="button" onClick={() => onChange({ procurementType: undefined, purchasedAssembly: undefined })}>Clear assembly configuration</button>
    </>}
  </div>;
}

function ApprovedAlternativesSection({
  component,
  onAdd,
  onChange,
  onDuplicate,
  onDelete,
}: {
  component: HarnessComponent;
  onAdd: () => void;
  onChange: (id: string, patch: Partial<ApprovedPartAlternative>) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const alternatives = component.approvedAlternatives ?? [];
  return (
    <div className="approved-alternatives-section">
      <div className="approved-alternatives-heading">
        <h4>Approved alternatives</h4>
        <button type="button" onClick={onAdd}>
          <Plus size={12} /> Add alternative
        </button>
      </div>
      <p className="section-note">
        Acceptable substitutes for the primary part above. They do not add BOM
        quantity.
      </p>
      {!alternatives.length ? (
        <p className="additional-empty">No approved alternatives.</p>
      ) : (
        <div className="additional-component-list">
          {alternatives.map((alternative, index) => {
            const manufacturer = alternative.manufacturer?.trim() ?? "";
            const mpn = alternative.mpn?.trim() ?? "";
            return (
              <details
                className="additional-component-row approved-alternative-row"
                key={alternative.id}
              >
                <summary>
                  <div>
                    <strong>
                      {[manufacturer, mpn].filter(Boolean).join(" / ") ||
                        `Alternative ${index + 1}`}
                    </strong>
                    <span>{alternative.note?.trim() || "Approved substitute"}</span>
                  </div>
                  <ChevronDown size={13} />
                </summary>
                <div className="additional-component-editor">
                  <div className="field-row">
                    <Field label="Alternative manufacturer">
                      <input
                        value={alternative.manufacturer ?? ""}
                        onChange={(event) =>
                          onChange(alternative.id, {
                            manufacturer: event.target.value,
                          })
                        }
                        placeholder="Optional when MPN is sufficient"
                      />
                    </Field>
                    <Field label="Alternative MPN">
                      <input
                        value={alternative.mpn ?? ""}
                        onChange={(event) =>
                          onChange(alternative.id, { mpn: event.target.value })
                        }
                        placeholder="Approved substitute"
                      />
                    </Field>
                  </div>
                  <Field label="Alternative note">
                    <textarea
                      rows={2}
                      value={alternative.note ?? ""}
                      onChange={(event) =>
                        onChange(alternative.id, { note: event.target.value })
                      }
                      placeholder="Drop-in, revision restriction, color, toolingâ€¦"
                    />
                  </Field>
                  <div className="additional-component-actions">
                    <button
                      type="button"
                      onClick={() => onDuplicate(alternative.id)}
                    >
                      <Copy size={13} /> Duplicate
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => onDelete(alternative.id)}
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  </div>
                </div>
              </details>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ConnectorAdditionalComponentsSection({
  project,
  connector,
  onAdd,
  onChange,
  onDuplicate,
  onDelete,
}: {
  project: HarnessProject;
  connector: HarnessComponent;
  onAdd: (preset: AdditionalComponentPreset) => void;
  onChange: (id: string, patch: Partial<AdditionalComponent>) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const components = connector.additionalComponents ?? [];
  return (
    <div className="property-section additional-components-section connector-additional-components">
      <h3>Additional components</h3>
      <p className="section-note">
        User-authored connector accessories. Pin contacts and seals remain
        termination data.
      </p>
      <div className="additional-preset-grid connector-preset-grid">
        <button type="button" onClick={() => onAdd("secondary-lock-tpa")}>
          <Plus size={12} /> Secondary Lock / TPA
        </button>
        <button type="button" onClick={() => onAdd("connector-generic")}>
          <Plus size={12} /> Generic component
        </button>
      </div>
      {!components.length ? (
        <p className="additional-empty">No connector accessories assigned.</p>
      ) : (
        <div className="additional-component-list">
          {components.map((component, index) => {
            const effective = additionalComponentQuantity(
              project,
              connector,
              component,
            );
            const mode = additionalComponentModeLabel(component.qtyMultiplier);
            const unit = component.unit?.trim() || "pcs";
            const unknownMode =
              component.qtyMultiplier &&
              !CONNECTOR_QUANTITY_MODES.some(
                (option) => option.value === component.qtyMultiplier,
              );
            return (
              <details className="additional-component-row" key={component.id}>
                <summary>
                  <div>
                    <strong>
                      {component.type?.trim() || `Component ${index + 1}`}
                    </strong>
                    <span>
                      {component.manufacturer?.trim() || "Generic"}
                      {component.mpn?.trim() ? ` · ${component.mpn}` : ""} · {mode}
                      {" · "}Calculated {effective ?? "—"} {unit}
                    </span>
                  </div>
                  <ChevronDown size={13} />
                </summary>
                <div className="additional-component-editor">
                  <div className="field-row">
                    <Field label="Type">
                      <input
                        value={component.type ?? ""}
                        onChange={(event) =>
                          onChange(component.id, { type: event.target.value })
                        }
                        placeholder="Required for WireViz"
                      />
                    </Field>
                    <Field label="Subtype / description">
                      <input
                        value={component.subtype ?? ""}
                        onChange={(event) =>
                          onChange(component.id, { subtype: event.target.value })
                        }
                        placeholder="Optional"
                      />
                    </Field>
                  </div>
                  <div className="field-row">
                    <Field label="Manufacturer">
                      <input
                        value={component.manufacturer ?? ""}
                        onChange={(event) =>
                          onChange(component.id, {
                            manufacturer: event.target.value,
                          })
                        }
                        placeholder="Optional"
                      />
                    </Field>
                    <Field label="Manufacturer P/N">
                      <input
                        value={component.mpn ?? ""}
                        onChange={(event) =>
                          onChange(component.id, { mpn: event.target.value })
                        }
                        placeholder="5051520400"
                      />
                    </Field>
                  </div>
                  <div className="field-row">
                    <Field label="Quantity">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={component.qty ?? ""}
                        onChange={(event) =>
                          onChange(component.id, {
                            qty: optionalNumber(event.target.value),
                          })
                        }
                        placeholder="1"
                      />
                    </Field>
                    <Field label="Unit">
                      <input
                        value={component.unit ?? ""}
                        onChange={(event) =>
                          onChange(component.id, { unit: event.target.value })
                        }
                        placeholder="pcs"
                      />
                    </Field>
                  </div>
                  <Field label="Quantity mode">
                    <div className="select-wrap">
                      <select
                        value={component.qtyMultiplier ?? ""}
                        onChange={(event) =>
                          onChange(component.id, {
                            qtyMultiplier: event.target.value || undefined,
                          })
                        }
                      >
                        {unknownMode && (
                          <option value={component.qtyMultiplier}>
                            Unknown: {component.qtyMultiplier}
                          </option>
                        )}
                        {CONNECTOR_QUANTITY_MODES.map((option) => (
                          <option key={option.value || "fixed"} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={13} />
                    </div>
                  </Field>
                  <p className="calculated-quantity">
                    Calculated quantity: <strong>{effective ?? "Unavailable"}</strong>{" "}
                    {effective !== undefined ? unit : ""}
                  </p>
                  <Field label="Accessory notes" hint="WireForm only">
                    <textarea
                      rows={2}
                      value={component.notes ?? ""}
                      onChange={(event) =>
                        onChange(component.id, { notes: event.target.value })
                      }
                      placeholder="Assembly or purchasing notes"
                    />
                  </Field>
                  <details className="additional-advanced">
                    <summary>Part details</summary>
                    <Field label="Internal part number">
                      <input
                        value={component.pn ?? ""}
                        onChange={(event) =>
                          onChange(component.id, { pn: event.target.value })
                        }
                        placeholder="Optional"
                      />
                    </Field>
                    <div className="field-row">
                      <Field label="Supplier">
                        <input
                          value={component.supplier ?? ""}
                          onChange={(event) =>
                            onChange(component.id, {
                              supplier: event.target.value,
                            })
                          }
                          placeholder="Optional"
                        />
                      </Field>
                      <Field label="Supplier P/N">
                        <input
                          value={component.spn ?? ""}
                          onChange={(event) =>
                            onChange(component.id, { spn: event.target.value })
                          }
                          placeholder="Optional"
                        />
                      </Field>
                    </div>
                    <CommentsField value={component.comments} onChange={value => onChange(component.id, { comments: value || undefined })} />
                    <Field label="WireViz background color">
                      <input
                        value={component.bgcolor ?? ""}
                        onChange={(event) =>
                          onChange(component.id, { bgcolor: event.target.value })
                        }
                        placeholder="Optional"
                      />
                    </Field>
                  </details>
                  <div className="additional-component-actions">
                    <button type="button" onClick={() => onDuplicate(component.id)}>
                      <Copy size={13} /> Duplicate
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => onDelete(component.id)}
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  </div>
                </div>
              </details>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CableAdditionalComponentsSection({
  project,
  cable,
  onAdd,
  onChange,
  onPlacementChange,
  onDuplicate,
  onDelete,
}: {
  project: HarnessProject;
  cable: HarnessComponent;
  onAdd: (preset: AdditionalComponentPreset) => void;
  onChange: (id: string, patch: Partial<AdditionalComponent>) => void;
  onPlacementChange: (
    id: string,
    patch: Partial<AdditionalComponentPlacement>,
  ) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const components = cable.additionalComponents ?? [];
  return (
    <div className="property-section additional-components-section">
      <h3>Additional components</h3>
      <p className="section-note">
        Physical cable accessories. Conductor labels above remain signal text.
      </p>
      <div className="additional-preset-grid">
        <button type="button" onClick={() => onAdd("heat-shrink")}>
          <Plus size={12} /> Heat shrink
        </button>
        <button type="button" onClick={() => onAdd("wire-label")}>
          <Plus size={12} /> Wire label
        </button>
        <button type="button" onClick={() => onAdd("ferrite")}>
          <Plus size={12} /> Ferrite
        </button>
        <button type="button" onClick={() => onAdd("generic")}>
          <Plus size={12} /> Generic
        </button>
      </div>
      {!components.length ? (
        <p className="additional-empty">No cable accessories assigned.</p>
      ) : (
        <div className="additional-component-list">
          {components.map((component, index) => {
            const effective = additionalComponentQuantity(
              project,
              cable,
              component,
            );
            const mode = additionalComponentModeLabel(component.qtyMultiplier);
            const unit = component.unit?.trim() || "pcs";
            const placement = component.placement;
            const unknownMode =
              component.qtyMultiplier &&
              !CABLE_QUANTITY_MODES.some(
                (option) => option.value === component.qtyMultiplier,
              );
            return (
              <details className="additional-component-row" key={component.id}>
                <summary>
                  <div>
                    <strong>{component.type?.trim() || `Component ${index + 1}`}</strong>
                    <span>
                      {mode} · Base {component.qty ?? 1} · Calculated {effective ?? "—"} {unit}
                    </span>
                  </div>
                  <ChevronDown size={13} />
                </summary>
                <div className="additional-component-editor">
                  <div className="field-row">
                    <Field label="Type">
                      <input
                        value={component.type ?? ""}
                        onChange={(event) =>
                          onChange(component.id, { type: event.target.value })
                        }
                        placeholder="Required for WireViz"
                      />
                    </Field>
                    <Field label="Subtype / description">
                      <input
                        value={component.subtype ?? ""}
                        onChange={(event) =>
                          onChange(component.id, { subtype: event.target.value })
                        }
                        placeholder="Optional"
                      />
                    </Field>
                  </div>
                  <div className="field-row">
                    <Field label="Manufacturer">
                      <input
                        value={component.manufacturer ?? ""}
                        onChange={(event) =>
                          onChange(component.id, {
                            manufacturer: event.target.value,
                          })
                        }
                        placeholder="Optional"
                      />
                    </Field>
                    <Field label="Manufacturer P/N">
                      <input
                        value={component.mpn ?? ""}
                        onChange={(event) =>
                          onChange(component.id, { mpn: event.target.value })
                        }
                        placeholder="Optional"
                      />
                    </Field>
                  </div>
                  <div className="field-row">
                    <Field label="Base quantity">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={component.qty ?? ""}
                        onChange={(event) =>
                          onChange(component.id, {
                            qty: optionalNumber(event.target.value),
                          })
                        }
                        placeholder="1"
                      />
                    </Field>
                    <Field label="Unit">
                      <input
                        value={component.unit ?? ""}
                        onChange={(event) =>
                          onChange(component.id, { unit: event.target.value })
                        }
                        placeholder="pcs"
                      />
                    </Field>
                  </div>
                  <Field label="Quantity mode">
                    <div className="select-wrap">
                      <select
                        value={component.qtyMultiplier ?? ""}
                        onChange={(event) =>
                          onChange(component.id, {
                            qtyMultiplier: event.target.value || undefined,
                          })
                        }
                      >
                        {unknownMode && (
                          <option value={component.qtyMultiplier}>
                            Unknown: {component.qtyMultiplier}
                          </option>
                        )}
                        {CABLE_QUANTITY_MODES.map((option) => (
                          <option key={option.value || "fixed"} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={13} />
                    </div>
                  </Field>
                  <p className="calculated-quantity">
                    Calculated quantity: <strong>{effective ?? "Unavailable"}</strong>{" "}
                    {effective !== undefined ? unit : ""}
                  </p>
                  <details className="additional-advanced">
                    <summary>Part details</summary>
                    <Field label="Internal part number">
                      <input
                        value={component.pn ?? ""}
                        onChange={(event) =>
                          onChange(component.id, { pn: event.target.value })
                        }
                        placeholder="Optional"
                      />
                    </Field>
                    <div className="field-row">
                      <Field label="Supplier">
                        <input
                          value={component.supplier ?? ""}
                          onChange={(event) =>
                            onChange(component.id, {
                              supplier: event.target.value,
                            })
                          }
                          placeholder="Optional"
                        />
                      </Field>
                      <Field label="Supplier P/N">
                        <input
                          value={component.spn ?? ""}
                          onChange={(event) =>
                            onChange(component.id, { spn: event.target.value })
                          }
                          placeholder="Optional"
                        />
                      </Field>
                    </div>
                    <CommentsField value={component.comments} onChange={value => onChange(component.id, { comments: value || undefined })} />
                    <Field label="WireViz background color">
                      <input
                        value={component.bgcolor ?? ""}
                        onChange={(event) =>
                          onChange(component.id, {
                            bgcolor: event.target.value,
                          })
                        }
                        placeholder="Optional"
                      />
                    </Field>
                  </details>
                  <details className="additional-advanced" open={Boolean(placement)}>
                    <summary>Placement (WireForm only)</summary>
                    <div className="field-row">
                      <Field label="Scope">
                        <div className="select-wrap">
                          <select
                            value={placement?.scope ?? ""}
                            onChange={(event) =>
                              onPlacementChange(component.id, {
                                scope:
                                  (event.target.value as AdditionalComponentPlacement["scope"]) ||
                                  undefined,
                                ...(event.target.value === "termination" && placement?.end === "center" ? { end: undefined } : {}),
                              })
                            }
                          >
                            <option value="">Not specified</option>
                            <option value="cable">Cable</option>
                            <option value="wire">Selected conductors</option>
                            <option value="termination">Termination</option>
                          </select>
                          <ChevronDown size={13} />
                        </div>
                      </Field>
                      <Field label="Position">
                        <div className="select-wrap">
                          <select
                            value={placement?.end ?? ""}
                            onChange={(event) =>
                              onPlacementChange(component.id, {
                                end:
                                  (event.target.value as AdditionalComponentPlacement["end"]) ||
                                  undefined,
                                ...(event.target.value === "center" ? {
                                  offsetMm: undefined,
                                  ...(placement?.scope === "termination" ? { scope: placement.wireIds?.length ? "wire" : "cable" } : {}),
                                } : {}),
                              })
                            }
                          >
                            <option value="">Not specified</option>
                            <option value="from">From</option>
                            <option value="to">To</option>
                            <option value="both">Both ends</option>
                            <option value="center">{CENTER_PLACEMENT_LABEL}</option>
                          </select>
                          <ChevronDown size={13} />
                        </div>
                      </Field>
                    </div>
                    <div className="field-row">
                      {placement?.end !== "center" && <Field label="Offset from end" hint="mm">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={placement?.offsetMm ?? ""}
                          onChange={(event) =>
                            onPlacementChange(component.id, {
                              offsetMm: optionalNumber(event.target.value),
                            })
                          }
                          placeholder="Optional"
                        />
                      </Field>}
                      <Field label="Piece length" hint="mm">
                        <input
                          className="additional-piece-length"
                          type="number"
                          min={0}
                          step="any"
                          value={placement?.pieceLengthMm ?? ""}
                          onChange={(event) =>
                            onPlacementChange(component.id, {
                              pieceLengthMm: optionalNumber(event.target.value),
                            })
                          }
                          placeholder="Optional"
                        />
                      </Field>
                    </div>
                    {placement?.end === "center" && <div className="section-note" role="status">
                      <p>{centerPlacementText(cable, placement)}</p>
                      {resolveCenterPlacement(cable, placement).warnings.map(message => <p key={message}>{message}</p>)}
                    </div>}
                    {(placement?.scope === "wire" ||
                      placement?.scope === "termination" ||
                      placement?.wireIds?.length) && (
                      <Field label="Selected conductors" hint="Comma separated">
                        <input
                          value={placement?.wireIds?.join(", ") ?? ""}
                          onChange={(event) =>
                            onPlacementChange(component.id, {
                              wireIds: csvValues(event.target.value).flatMap(
                                (wireId) => {
                                  if (!wireId) return [];
                                  const number = Number(wireId);
                                  return [
                                    Number.isInteger(number) ? number : wireId,
                                  ];
                                },
                              ),
                            })
                          }
                          placeholder="1, 2, DATA"
                        />
                      </Field>
                    )}
                    <Field label="Placement note">
                      <textarea
                        rows={2}
                        value={placement?.note ?? ""}
                        onChange={(event) =>
                          onPlacementChange(component.id, {
                            note: event.target.value,
                          })
                        }
                        placeholder="Assembly placement details"
                      />
                    </Field>
                  </details>
                  <div className="additional-component-actions">
                    <button type="button" onClick={() => onDuplicate(component.id)}>
                      <Copy size={13} /> Duplicate
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => onDelete(component.id)}
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  </div>
                </div>
              </details>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ConnectorShieldTerminationsEditor({
  project,
  connector,
  onChange,
  onDelete,
}: {
  project: HarnessProject;
  connector: HarnessComponent;
  onChange: (terminations: ConnectorShieldTermination[]) => void;
  onDelete: (terminationId: string) => void;
}) {
  const values = connector.shieldTerminations ?? [];
  const update = (
    id: string,
    field: keyof Omit<ConnectorShieldTermination, "id">,
    value: string,
  ) =>
    onChange(
      values.map((termination) =>
        termination.id === id
          ? { ...termination, [field]: value }
          : termination,
      ),
    );
  return (
    <div className="connector-shield-editor">
      <div className="section-heading-row">
        <div>
          <h4>Shield terminations</h4>
          <p className="section-note">
            Physical shell or chassis terminations; these do not increase pin count.
          </p>
        </div>
        <button
          className="compact-button"
          onClick={() =>
            onChange([
              ...values,
              {
                id: createConnectorShieldTerminationId(),
                label: "Shield",
              },
            ])
          }
        >
          <Plus size={13} /> Add shield
        </button>
      </div>
      {values.map((termination) => {
        const portId = connectorShieldPortId(termination.id);
        const connected = project.links.some((link) =>
          [link.from, link.to].some(
            (port) => port.nodeId === connector.id && port.portId === portId,
          ),
        );
        return (
          <div className="termination-row" key={termination.id}>
            <Field label="Label">
              <input
                value={termination.label ?? ""}
                placeholder="Shield"
                onChange={(event) => update(termination.id, "label", event.target.value)}
              />
            </Field>
            <Field label="Manufacturer">
              <input
                value={termination.manufacturer ?? ""}
                onChange={(event) =>
                  update(termination.id, "manufacturer", event.target.value)
                }
              />
            </Field>
            <Field label="MPN">
              <input
                value={termination.mpn ?? ""}
                onChange={(event) => update(termination.id, "mpn", event.target.value)}
              />
            </Field>
            <Field label="Strip length">
              <input
                value={termination.stripLength ?? ""}
                placeholder="5 mm"
                onChange={(event) =>
                  update(termination.id, "stripLength", event.target.value)
                }
              />
            </Field>
            <Field label="Note">
              <textarea
                rows={2}
                value={termination.note ?? ""}
                onChange={(event) => update(termination.id, "note", event.target.value)}
              />
            </Field>
            <CommentsField value={termination.comments} onChange={value => update(termination.id, "comments", value)} />
            <button className="danger-button" onClick={() => onDelete(termination.id)}>
              <Trash2 size={13} /> Delete{connected ? " connected shield" : ""}
            </button>
          </div>
        );
      })}
    </div>
  );
}

function PinLabelsEditor({
  project,
  connector,
  onChange,
}: {
  project: HarnessProject;
  connector: HarnessComponent;
  onChange: (pin: number, label: string) => void;
}) {
  return (
    <div className="pin-label-editor">
      <div className="pin-label-heading">
        <strong>Pin labels</strong>
        <small>Display metadata; physical pin identity stays numeric</small>
      </div>
      <div className="pin-label-table-wrap">
        <table className="pin-label-table">
          <thead>
            <tr>
              <th>Pin</th>
              <th>Label</th>
              <th>Signal</th>
              <th>Connection</th>
              <th>Contact</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: connector.pinCount }, (_, index) => {
              const pin = index + 1;
              const link = findConnectorPinLink(project, connector.id, pin);
              const signal = getConnectedPinSignal(project, connector.id, pin);
              const contact = getTerminationPartLabel(link?.termination?.contact);
              return (
                <tr key={`${connector.id}-pin-label-${pin}`}>
                  <td title={`Stable physical pin ${pin}`}>{pin}</td>
                  <td>
                    <input
                      aria-label={`Pin ${pin} label`}
                      value={getConnectorPinLabel(connector, pin)}
                      onChange={(event) => onChange(pin, event.target.value)}
                      placeholder={`Pin ${pin}`}
                      maxLength={300}
                    />
                  </td>
                  <td>{signal || "—"}</td>
                  <td>
                    {link
                      ? connectedEndpointLabel(project, connector.id, link)
                      : "Unconnected"}
                  </td>
                  <td>{contact || "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="section-note">
        Blank labels fall back to the physical pin number. Signals remain conductor
        identification text.
      </p>
    </div>
  );
}

function connectedEndpointLabel(
  project: HarnessProject,
  connectorId: string,
  link: TopologyLink,
) {
  const endpoint = oppositePort(link, connectorId);
  const component = project.components.find(
    (candidate) => candidate.id === endpoint.nodeId,
  );
  if (!component) return "Invalid connection";
  const port = endpoint.portId === "shield" ? "shield" : parsePortNumber(endpoint.portId);
  return `${component.designator}:${port}`;
}

function PinTerminationsSection({
  project,
  connector,
  onPartChange,
  onFieldChange,
  onClear,
  onApplyContact,
}: {
  project: HarnessProject;
  connector: HarnessComponent;
  onPartChange: (
    linkId: string,
    partName: "contact" | "seal",
    field: TerminationPartField,
    value: string,
  ) => void;
  onFieldChange: (
    linkId: string,
    field: TerminationField,
    value: string,
  ) => void;
  onClear: (linkId: string) => void;
  onApplyContact: (connectorId: string, linkId: string) => void;
}) {
  return (
    <div className="property-section termination-section">
      <h3>Pin terminations</h3>
      <p className="section-note">
        Contact data belongs to the physical pin-to-conductor connection.
      </p>
      <div className="termination-list">
        {Array.from({ length: connector.pinCount }, (_, index) => {
          const pin = index + 1;
          const link = findConnectorPinLink(project, connector.id, pin);
          const label = getConnectorPinLabel(connector, pin) || "—";
          const traceLabel = getPinTraceLabel(connector, pin);
          if (!link) {
            return (
              <div
                className="termination-empty-row"
                key={`${connector.id}-${pin}`}
                title={`${connector.designator} / ${traceLabel}`}
              >
                <strong>{pin}</strong>
                <span>{label}</span>
                <small>Unconnected</small>
              </div>
            );
          }
          const contactLabel =
            getTerminationPartLabel(link.termination?.contact) || "Add contact";
          return (
            <details className="termination-row" key={link.id}>
              <summary title={`${connector.designator} / ${traceLabel}`}>
                <strong>{pin}</strong>
                <span className="termination-pin-label">{label}</span>
                <small>{connectedEndpointLabel(project, connector.id, link)}</small>
                <span
                  className={
                    link.termination?.contact
                      ? "termination-contact assigned"
                      : "termination-contact"
                  }
                  title={contactLabel}
                >
                  {contactLabel}
                </span>
                <ChevronDown size={13} />
              </summary>
              <div className="termination-editor">
                <TerminationPartEditor
                  title="Contact"
                  defaultType="Crimp contact"
                  part={link.termination?.contact}
                  onChange={(field, value) =>
                    onPartChange(link.id, "contact", field, value)
                  }
                />

                <details className="termination-seal">
                  <summary>
                    Optional wire seal
                    <ChevronDown size={12} />
                  </summary>
                  <TerminationPartEditor
                    title="Seal"
                    defaultType="Wire seal"
                    part={link.termination?.seal}
                    onChange={(field, value) =>
                      onPartChange(link.id, "seal", field, value)
                    }
                  />
                </details>

                <div className="field-row">
                  <Field label="Strip length" hint="Include unit">
                    <input
                      value={link.termination?.stripLength ?? ""}
                      onChange={(event) =>
                        onFieldChange(link.id, "stripLength", event.target.value)
                      }
                      placeholder="5 mm"
                    />
                  </Field>
                  <Field label="Tooling / applicator">
                    <input
                      value={link.termination?.tooling ?? ""}
                      onChange={(event) =>
                        onFieldChange(link.id, "tooling", event.target.value)
                      }
                      placeholder="Optional"
                    />
                  </Field>
                </div>
                <Field label="Termination notes">
                  <textarea
                    rows={2}
                    value={link.termination?.notes ?? ""}
                    onChange={(event) =>
                      onFieldChange(link.id, "notes", event.target.value)
                    }
                    placeholder="Optional assembly notes"
                  />
                </Field>
                <CommentsField label="Termination comments" value={link.termination?.comments}
                  onChange={value => onFieldChange(link.id, "comments", value)} />
                <div className="termination-actions">
                  <button
                    type="button"
                    onClick={() => onApplyContact(connector.id, link.id)}
                    disabled={!link.termination?.contact}
                  >
                    <Copy size={13} />
                    Apply contact to connected pins
                  </button>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => onClear(link.id)}
                    disabled={!hasWireTerminationData(link.termination)}
                  >
                    <Trash2 size={13} />
                    Clear termination
                  </button>
                </div>
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}

function TerminationPartEditor({
  title,
  defaultType,
  part,
  onChange,
}: {
  title: string;
  defaultType: string;
  part: TerminationPart | undefined;
  onChange: (field: TerminationPartField, value: string) => void;
}) {
  return (
    <div className="termination-part-editor">
      <strong>{title}</strong>
      <div className="field-row">
        <Field label="Type">
          <input
            value={part?.type ?? ""}
            onChange={(event) => onChange("type", event.target.value)}
            placeholder={defaultType}
          />
        </Field>
        <Field label="Description / subtype">
          <input
            value={part?.subtype ?? ""}
            onChange={(event) => onChange("subtype", event.target.value)}
            placeholder="Optional"
          />
        </Field>
      </div>
      <Field label="Internal part number">
        <input
          value={part?.pn ?? ""}
          onChange={(event) => onChange("pn", event.target.value)}
          placeholder="Optional"
        />
      </Field>
      <div className="field-row">
        <Field label="Manufacturer">
          <input
            value={part?.manufacturer ?? ""}
            onChange={(event) => onChange("manufacturer", event.target.value)}
            placeholder="Optional"
          />
        </Field>
        <Field label="Manufacturer P/N">
          <input
            value={part?.mpn ?? ""}
            onChange={(event) => onChange("mpn", event.target.value)}
            placeholder="Optional"
          />
        </Field>
      </div>
      <div className="field-row">
        <Field label="Supplier">
          <input
            value={part?.supplier ?? ""}
            onChange={(event) => onChange("supplier", event.target.value)}
            placeholder="Optional"
          />
        </Field>
        <Field label="Supplier P/N">
          <input
            value={part?.spn ?? ""}
            onChange={(event) => onChange("spn", event.target.value)}
            placeholder="Optional"
          />
        </Field>
      </div>
      <CommentsField value={part?.comments} onChange={value => onChange("comments", value)} />
    </div>
  );
}
