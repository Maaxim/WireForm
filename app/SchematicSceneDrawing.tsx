import { createElement } from "react";
import type { HarnessSchematicScene, SchematicPrimitive, SchematicSceneEntity } from "./schematic-scene";

function Shape({ primitive }: { primitive: SchematicPrimitive }) {
  const attributes = Object.fromEntries(Object.entries(primitive.attrs).map(([key, value]) => [key.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()), value]));
  return createElement(primitive.tag, attributes, primitive.text);
}
export function SchematicSceneDrawing({ scene, selectedId, onSelect, onDrag }: {
  scene: HarnessSchematicScene;
  selectedId?: string;
  onSelect: (entity: SchematicSceneEntity) => void;
  onDrag: (entity: SchematicSceneEntity, event: React.PointerEvent, part: "marker" | "label") => void;
}) {
  return <><g pointerEvents="none">{scene.backgroundPrimitives.map((primitive, index) => <Shape key={index} primitive={primitive} />)}</g>{scene.entities.map(entity => <g key={`${entity.kind}:${entity.id}`} role="button" tabIndex={0}
    className={`schematic-${entity.kind} ${selectedId === entity.id ? "selected" : ""}`}
    {...{ [`data-schematic-${entity.kind}`]: entity.id }} data-inferred={entity.inferred}
    aria-label={entity.title} onFocus={() => onSelect(entity)} onPointerDown={event => {
      event.stopPropagation(); onSelect(entity); if (entity.kind !== "group") onDrag(entity, event, "marker");
    }}>
    <title>{entity.title}</title>
    {entity.kind === "junction" && <circle className="schematic-junction-hit" cx={entity.position!.x} cy={entity.position!.y} r={16} />}
    {entity.primitives.map((primitive, index) => <Shape key={index} primitive={primitive} />)}
    {entity.pathIds?.map(id => { const path = scene.paths.find(path => path.id === id)!; return <line key={id} className="schematic-line-hit" x1={path.from.x} y1={path.from.y} x2={path.to.x} y2={path.to.y} />; })}
    {entity.labelPrimitives && <g data-component-adjust="label" onPointerDown={event => { event.stopPropagation(); onSelect(entity); onDrag(entity, event, "label"); }}>
      {entity.labelPrimitives.map((primitive, index) => <Shape key={index} primitive={primitive} />)}
    </g>}
  </g>)}</>;
}
