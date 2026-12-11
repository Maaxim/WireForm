import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Maximize2, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import type { HarnessProject } from "./model";
import { deriveHarnessSchematic } from "./harness-schematic";
import { autoLayoutSchematic, reconcileSchematicLayout, SCHEMATIC_COORDINATE_LIMIT, type HarnessSchematicLayout } from "./schematic-layout";
import { bindTopologyWheelZoom, topologyWheelZoom } from "./topology-zoom";
import { fitBoundsToViewport, screenToWorld, type Point } from "./workspace-bounds";
import { buildHarnessSchematicScene, SCHEMATIC_LOCATION_NOTE, type PlacedSchematicAnnotation, type SchematicSceneEntity } from "./schematic-scene";
import { projectOntoSchematicPath, type SchematicPath } from "./schematic-paths";
import { SchematicSceneDrawing } from "./SchematicSceneDrawing";

export function HarnessViewTabs({ schematic, onChange, assembly, onAssembly }: {
  schematic: boolean; onChange: (schematic: boolean) => void; assembly?: boolean; onAssembly?: () => void;
}) {
  return <nav className="harness-view-tabs" aria-label="Harness views">
    <button type="button" aria-pressed={!schematic && !assembly} onClick={() => onChange(false)}>Harness Topology</button>
    <button type="button" aria-pressed={schematic && !assembly} onClick={() => onChange(true)}>Harness Schematic</button>
    {onAssembly && <button type="button" aria-pressed={Boolean(assembly)} onClick={onAssembly}>Assembly Overview</button>}
  </nav>;
}

interface Props {
  project: HarnessProject;
  onLayoutChange: (layout: HarnessSchematicLayout) => void;
  onTopology: () => void;
  onAssembly: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}
type NodeSelection = { kind: "connector" | "junction" | "annotation"; id: string; adjust?: "marker" | "label" };
type Drag = { pointerId: number; start: Point; startPosition: Point; node?: NodeSelection; layout: HarnessSchematicLayout; annotation?: PlacedSchematicAnnotation; path?: SchematicPath };

export function HarnessSchematic({ project, onLayoutChange, onTopology, onAssembly, onUndo, onRedo, canUndo, canRedo }: Props) {
  const graph = useMemo(() => deriveHarnessSchematic({ components: project.components, links: project.links }), [project.components, project.links]);
  const layout = useMemo(() => reconcileSchematicLayout(graph, project.schematicLayout), [graph, project.schematicLayout]);
  const [preview, setPreview] = useState<{ base: HarnessSchematicLayout; layout: HarnessSchematicLayout } | null>(null);
  const drawn = preview?.base === layout ? preview.layout : layout;
  const [showComponents, setShowComponents] = useState(true);
  const scene = useMemo(() => buildHarnessSchematicScene(project, { graph, layout: drawn, showComponents }), [project, graph, drawn, showComponents]);
  const [selection, setSelection] = useState<NodeSelection | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [view, setView] = useState({ zoom: 0.8, x: 0, y: 0 });
  const [fitMode, setFitMode] = useState(true);
  const [size, setSize] = useState({ width: 1, height: 1 });
  const viewport = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const bounds = scene.bounds;
  const fitView = () => {
    if (!bounds) { setView({ zoom: 0.8, x: size.width / 2, y: size.height / 2 }); return; }
    const fit = fitBoundsToViewport(bounds, size.width, size.height);
    setView({ zoom: fit.zoom, x: size.width / 2 - fit.centerX * fit.zoom, y: size.height / 2 - fit.centerY * fit.zoom });
  };
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => { if (fitMode) fitView(); }, [bounds, size, fitMode]);
  useEffect(() => {
    const active = drag.current;
    drag.current = null;
    if (active && svg.current?.hasPointerCapture(active.pointerId)) svg.current.releasePointerCapture(active.pointerId);
    setPreview(null);
  }, [layout]);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    return bindTopologyWheelZoom(element, (delta, pointer) => {
      const rect = element.getBoundingClientRect();
      const local = { x: pointer.x - rect.left, y: pointer.y - rect.top };
      setFitMode(false);
      setView(current => {
        const zoom = topologyWheelZoom(current.zoom, delta);
        if (zoom === current.zoom) return current;
        const world = screenToWorld(local, { zoom: current.zoom, worldOrigin: { x: 0, y: 0 }, screenOrigin: current });
        return { zoom, x: local.x - world.x * zoom, y: local.y - world.y * zoom };
      });
    });
  }, []);
  useEffect(() => () => {
    const active = drag.current;
    if (active && svg.current?.hasPointerCapture(active.pointerId)) svg.current.releasePointerCapture(active.pointerId);
  }, []);
  const localPoint = (event: React.PointerEvent): Point => {
    const rect = viewport.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const worldPoint = (event: React.PointerEvent) => screenToWorld(localPoint(event), { zoom: view.zoom, worldOrigin: { x: 0, y: 0 }, screenOrigin: view });
  const startDrag = (event: React.PointerEvent, node?: NodeSelection) => {
    if (event.button !== 0 && event.button !== 1) return;
    if (node?.kind === "annotation" && !scene.annotations.find(annotation => annotation.id === node.id)?.presentationStable) return;
    // Center is a physical placement constraint; its label remains independently movable.
    if (node?.kind === "annotation" && node.adjust === "marker" && scene.annotations.find(annotation => annotation.id === node.id)?.centered) {
      event.preventDefault(); event.stopPropagation(); setSelection(node); setSelectedGroup(null); return;
    }
    event.preventDefault(); event.stopPropagation();
    svg.current?.setPointerCapture(event.pointerId);
    setFitMode(false);
    if (node) { setSelection(node); setSelectedGroup(null); }
    else { setSelection(null); setSelectedGroup(null); }
    const annotation = node?.kind === "annotation" ? scene.annotations.find(annotation => annotation.id === node.id) : undefined;
    const point = node ? node.kind === "annotation" ? annotation!.markerPoint! : node.kind === "connector" ? drawn.connectorPositions[node.id] : drawn.junctionPositions[node.id] : view;
    drag.current = { pointerId: event.pointerId, start: node ? worldPoint(event) : localPoint(event), startPosition: point, node, layout: scene.layout,
      annotation, path: scene.paths.find(path => path.id === annotation?.pathId) };
  };
  const move = (event: React.PointerEvent) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const point = active.node ? worldPoint(event) : localPoint(event);
    const position = { x: active.startPosition.x + point.x - active.start.x, y: active.startPosition.y + point.y - active.start.y };
    if (!active.node) { setView(current => ({ ...current, ...position })); return; }
    const clamp = (value: number) => Number(Math.max(-SCHEMATIC_COORDINATE_LIMIT, Math.min(SCHEMATIC_COORDINATE_LIMIT, value)).toFixed(6));
    if (active.annotation) {
      const presentation = { ...active.annotation.presentation };
      if (active.node.adjust === "marker" && active.annotation.inline && active.path) {
        presentation.positionOnPath = projectOntoSchematicPath(active.path, position);
      } else {
        const offset = active.annotation.presentation.labelOffset ?? { x: 0, y: 0 };
        presentation.labelOffset = { x: clamp(offset.x + point.x - active.start.x), y: clamp(offset.y + point.y - active.start.y) };
      }
      active.layout = { ...active.layout, componentPresentation: { ...active.layout.componentPresentation, [active.node.id]: presentation } };
      setPreview({ base: layout, layout: active.layout }); return;
    }
    const key = active.node.kind === "connector" ? "connectorPositions" : "junctionPositions";
    active.layout = { ...active.layout, [key]: { ...active.layout[key], [active.node.id]: { x: clamp(position.x), y: clamp(position.y) } } };
    setPreview({ base: layout, layout: active.layout });
  };
  const finish = (event: React.PointerEvent, cancel = false) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    drag.current = null;
    if (svg.current?.hasPointerCapture(event.pointerId)) svg.current.releasePointerCapture(event.pointerId);
    if (!cancel && active.node) {
      if (active.annotation) {
        if (JSON.stringify(active.layout.componentPresentation?.[active.node.id]) !== JSON.stringify(layout.componentPresentation?.[active.node.id])
          && (active.layout.componentPresentation?.[active.node.id])) onLayoutChange(active.layout);
        setPreview(null); return;
      }
      const positions = active.node.kind === "connector" ? active.layout.connectorPositions : active.layout.junctionPositions;
      const final = positions[active.node.id];
      if (final.x !== active.startPosition.x || final.y !== active.startPosition.y) onLayoutChange(active.layout);
    }
    setPreview(null);
  };
  const zoomButton = (delta: number) => {
    setFitMode(false);
    setView(current => {
      const zoom = topologyWheelZoom(current.zoom, delta);
      const center = { x: size.width / 2, y: size.height / 2 };
      const world = screenToWorld(center, { zoom: current.zoom, worldOrigin: { x: 0, y: 0 }, screenOrigin: current });
      return { zoom, x: center.x - world.x * zoom, y: center.y - world.y * zoom };
    });
  };
  const selected = graph.connectors.find(node => selection?.kind === "connector" && node.id === selection.id);
  const group = graph.groups.find(group => group.id === selectedGroup || group.junctionId === selection?.id);
  const annotation = scene.annotations.find(annotation => selection?.kind === "annotation" && annotation.id === selection.id);
  const selectEntity = (entity: SchematicSceneEntity) => {
    if (entity.kind === "group") { setSelectedGroup(entity.id); setSelection(null); }
    else { setSelection({ kind: entity.kind, id: entity.id }); setSelectedGroup(null); }
  };
  return <section className="harness-schematic" aria-label="Harness Schematic" data-testid="harness-schematic">
    <header className="schematic-toolbar">
      <HarnessViewTabs schematic onChange={schematic => { if (!schematic) onTopology(); }} onAssembly={onAssembly} />
      <div className="schematic-actions">
        <label className="schematic-component-toggle"><input type="checkbox" checked={showComponents} onChange={event => setShowComponents(event.target.checked)} /> Show assembly components</label>
        <button onClick={onUndo} disabled={!canUndo} aria-label="Undo schematic layout">Undo</button>
        <button onClick={onRedo} disabled={!canRedo} aria-label="Redo schematic layout">Redo</button>
        <button onClick={() => { onLayoutChange(autoLayoutSchematic(graph)); setFitMode(true); }} title="Replace schematic positions with automatic layout"><RotateCcw size={14} />Auto Layout</button>
        <button onClick={() => { setFitMode(true); fitView(); }} aria-label="Fit schematic to view"><Maximize2 size={15} /></button>
        <button onClick={() => zoomButton(100)} aria-label="Zoom schematic out"><ZoomOut size={16} /></button>
        <span className="schematic-zoom">{Math.round(view.zoom * 100)}%</span>
        <button onClick={() => zoomButton(-100)} aria-label="Zoom schematic in"><ZoomIn size={16} /></button>
      </div>
    </header>
    <div ref={viewport} className="schematic-viewport">
      <svg ref={svg} width="100%" height="100%" aria-label="Read-only harness connectivity; drag to arrange schematic" onPointerDown={event => startDrag(event)}
        onPointerMove={move} onPointerUp={event => finish(event)} onPointerCancel={event => finish(event, true)} onLostPointerCapture={event => finish(event, true)}>
        <g className="schematic-world" transform={`translate(${view.x} ${view.y}) scale(${view.zoom})`} data-zoom={view.zoom}>
          <SchematicSceneDrawing scene={scene} selectedId={selection?.id ?? selectedGroup ?? undefined} onSelect={selectEntity}
            onDrag={(entity, event, adjust) => { if (entity.kind !== "group") startDrag(event, { kind: entity.kind, id: entity.id, adjust }); }} />
        </g>
      </svg>
      {!graph.connectors.length && !graph.groups.length && <p className="schematic-empty">Add harness components in Harness Topology to start the schematic.</p>}
    </div>
    <footer className="schematic-footer">
      <p>Drag boxes and junctions to arrange · Drag symbols along their path, or drag labels to tidy callouts · Drag background to pan · Ctrl + wheel to zoom.</p>
      <p>{SCHEMATIC_LOCATION_NOTE}</p>
      {annotation && <p className="schematic-selection" role="status">{annotation.label} · {annotation.type} · {annotation.target} · Part: {annotation.partNumber || "—"} · Qty: {annotation.quantityDisplay} · {annotation.status}{annotation.notes ? ` · ${annotation.notes}` : ""}</p>}
      {(selected || group) && <p className="schematic-selection" role="status">{selected ? `${selected.designator} · ${selected.description} · Source: ${selected.id}` : `${group!.label} · ${group!.kind} · Sources: ${group!.sourceElementIds.join(", ")} · ${group!.connectorIds.map(id => graph.connectors.find(node => node.id === id)?.designator).join(" – ") || "No connected connectors"}${group!.incomplete ? " · Includes open or unresolved ends" : ""}`}</p>}
      {scene.annotations.some(annotation => !annotation.anchorPoint) && <details open><summary>Unplaced components</summary><ul>{scene.annotations.filter(annotation => !annotation.anchorPoint).map(annotation => <li key={annotation.id}>{annotation.label} · {annotation.type} · {annotation.target} · Part: {annotation.partNumber || "—"} · {annotation.status}</li>)}</ul></details>}
      {scene.diagnostics.length > 0 && <details><summary>{scene.diagnostics.length} schematic diagnostic{scene.diagnostics.length === 1 ? "" : "s"}</summary><ul>{scene.diagnostics.map(message => <li key={message}>{message}</li>)}</ul></details>}
    </footer>
  </section>;
}
