import type { HarnessSchematicGraph } from "./harness-schematic.ts";
import { schematicAttachment, SCHEMATIC_BOX, type HarnessSchematicLayout } from "./schematic-layout.ts";
import type { Point } from "./workspace-bounds.ts";
import type { SchematicPathRef } from "./schematic-components.ts";

export interface SchematicPath extends SchematicPathRef { from: Point; to: Point }
export function buildSchematicPaths(graph: HarnessSchematicGraph, layout: HarnessSchematicLayout): SchematicPath[] {
  const incident = new Map(graph.connectors.map(node => [node.id, graph.groups.filter(group => group.connectorIds.includes(node.id)).map(group => group.id).sort()]));
  const attach = (id: string, groupId: string, toward: Point, extra = 0) => {
    const all = incident.get(id)!;
    const slot = (all.indexOf(groupId) - (all.length - 1) / 2) * Math.min(14, 44 / Math.max(1, all.length - 1));
    return schematicAttachment(layout.connectorPositions[id], toward, slot + extra);
  };
  return graph.groups.flatMap(group => {
    const center = group.junctionId ? layout.junctionPositions[group.junctionId] : undefined;
    const id = (suffix: string) => JSON.stringify([group.id, ...group.connectorIds, suffix]);
    if (!center) {
      const [a, b] = group.connectorIds;
      const boxA = layout.connectorPositions[a], boxB = layout.connectorPositions[b];
      return [{ id: id("direct"), groupId: group.id, connectorIds: [a, b],
        from: attach(a, group.id, { x: boxB.x + SCHEMATIC_BOX.width / 2, y: boxB.y + SCHEMATIC_BOX.height / 2 }),
        to: attach(b, group.id, { x: boxA.x + SCHEMATIC_BOX.width / 2, y: boxA.y + SCHEMATIC_BOX.height / 2 }) }];
    }
    const returning = group.connectorIds.length === 1 && !group.incomplete;
    return group.connectorIds.flatMap(connectorId => (returning ? [-12, 12] : [0]).map(slot => ({
      id: id(`${connectorId}:${slot}`), groupId: group.id, connectorIds: [connectorId], from: attach(connectorId, group.id, center, slot), to: center,
    })));
  });
}
export function pointOnSchematicPath(path: SchematicPath, t: number): Point {
  return { x: path.from.x + (path.to.x - path.from.x) * t, y: path.from.y + (path.to.y - path.from.y) * t };
}
export function projectOntoSchematicPath(path: SchematicPath, point: Point) {
  const dx = path.to.x - path.from.x, dy = path.to.y - path.from.y;
  return Math.max(0, Math.min(1, ((point.x - path.from.x) * dx + (point.y - path.from.y) * dy) / (dx * dx + dy * dy || 1)));
}
