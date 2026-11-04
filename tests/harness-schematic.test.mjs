import assert from "node:assert/strict";
import test from "node:test";
import { createEmptyProject, makeComponent, parseProjectFile, serializeProjectFile, cloneProject } from "../app/model.ts";
import { deriveHarnessSchematic } from "../app/harness-schematic.ts";
import { autoLayoutSchematic, reconcileSchematicLayout, normalizeSchematicLayout, schematicAttachment, SCHEMATIC_BOX } from "../app/schematic-layout.ts";

function fixture() {
  const project = createEmptyProject("Schematic branching fixture");
  for (let index = 1; index <= 4; index++) {
    const connector = makeComponent("connector", index, `j${index}`); connector.designator = `J${index}`; connector.pinCount = 16;
    project.components.push(connector);
  }
  return project;
}
function physical(project, id, kind = "cable", count = 8) {
  const component = makeComponent(kind, project.components.length, id);
  component.designator = id.toUpperCase(); component.wireCount = count;
  component.conductorIds = Array.from({ length: count }, (_, index) => `${id}-member-${index}`);
  project.components.push(component); return component;
}
function attach(project, component, connectorId, number, side) {
  project.links.push({ id: `${component.id}-${connectorId}-${number}-${side}`, from: { nodeId: connectorId, portId: `pin:${number}`, side: side === "left" ? "right" : "left" },
    to: { nodeId: component.id, portId: `wire:${number}`, side } });
}
function between(project, component, a, b) {
  for (let number = 1; number <= component.wireCount; number++) { attach(project, component, a, number, "left"); attach(project, component, b, number, "right"); }
}
function branching() {
  const project = fixture(), cable = physical(project, "c1");
  for (let number = 1; number <= cable.wireCount; number++) { attach(project, cable, "j1", number, "left"); attach(project, cable, number < 5 ? "j2" : "j3", number, "right"); }
  return project;
}
const groupFor = (graph, id) => graph.groups.find(group => group.sourceElementIds.includes(id));

test("A/B: eight-core cable is one group; two parallel cables remain distinct", () => {
  const project = fixture(), first = physical(project, "c1"); between(project, first, "j1", "j2");
  let graph = deriveHarnessSchematic(project);
  assert.equal(graph.groups.length, 1); assert.equal(graph.groups[0].memberIds.length, 8);
  assert.deepEqual(graph.groups[0].connectorIds, ["j1", "j2"]); assert.equal(graph.groups[0].junctionId, undefined);
  between(project, physical(project, "c2"), "j1", "j2"); graph = deriveHarnessSchematic(project);
  assert.equal(graph.groups.length, 2); assert.notEqual(graph.groups[0].id, graph.groups[1].id);
  assert.deepEqual(graph.groups.map(group => group.kind), ["cable", "cable"]);
  const box = { x: 100, y: 100 }, toward = { x: 500, y: 132 };
  assert.notDeepEqual(schematicAttachment(box, toward, -7), schematicAttachment(box, toward, 7), "parallel groups have separate ports");
});
test("C/D: only a shared physical group receives an inferred branch junction", () => {
  const project = branching(), graph = deriveHarnessSchematic(project), group = graph.groups[0];
  assert.deepEqual(group.connectorIds, ["j1", "j2", "j3"]); assert.equal(group.branchStatus, "inferred"); assert.ok(group.junctionId); assert.equal(group.incomplete, false);
  const layout = autoLayoutSchematic(graph), hub = layout.junctionPositions[group.junctionId];
  assert.ok(hub.x > layout.connectorPositions.j1.x + SCHEMATIC_BOX.width && hub.x < layout.connectorPositions.j2.x,
    "initial branch hub sits in the gap between connector columns");
  const independent = fixture();
  ["j2", "j3", "j4"].forEach((to, index) => between(independent, physical(independent, `c${index}`), "j1", to));
  assert.ok(deriveHarnessSchematic(independent).groups.every(group => !group.junctionId));
});
test("E/F: flat model makes ambiguous cable-to-bundle continuity explicitly logical, without double depiction", () => {
  const project = fixture(), cable = physical(project, "c1", "cable", 1), bundle = physical(project, "b1", "bundle", 1);
  attach(project, cable, "j1", 1, "left"); attach(project, bundle, "j2", 1, "right");
  project.links.push({ id: "ambiguous", from: { nodeId: cable.id, portId: "wire:1", side: "right" }, to: { nodeId: bundle.id, portId: "wire:1", side: "left" } });
  const graph = deriveHarnessSchematic(project);
  assert.equal(graph.groups.length, 1); assert.equal(graph.groups[0].kind, "logical");
  assert.deepEqual(graph.groups[0].sourceElementIds, ["b1", "c1"]); assert.equal(graph.groups[0].memberIds.length, 2);
  assert.match(graph.diagnostics.join(" "), /no containment metadata/);
  const wire = physical(project, "w1", "wire", 1); between(project, wire, "j1", "j2");
  assert.equal(groupFor(deriveHarnessSchematic(project), "w1").kind, "wire");
});
test("F/G: standalone wires, missing references, open groups, direct links and all defined connectors remain visible", () => {
  const project = fixture(); const wire = physical(project, "w1", "wire", 1); attach(project, wire, "j1", 1, "left");
  attach(project, wire, "missing", 1, "right"); physical(project, "empty", "bundle", 2);
  project.links.push({ id: "direct", from: { nodeId: "j2", portId: "pin:1", side: "right" }, to: { nodeId: "j3", portId: "pin:1", side: "left" } });
  const graph = deriveHarnessSchematic(project);
  assert.equal(graph.connectors.length, 4); assert.equal(graph.groups.length, 3);
  assert.deepEqual(groupFor(graph, "w1").connectorIds, ["j1"]); assert.equal(groupFor(graph, "w1").incomplete, true);
  assert.deepEqual(groupFor(graph, "empty").connectorIds, []); assert.ok(groupFor(graph, "empty").junctionId);
  assert.ok(graph.groups.some(group => group.kind === "logical" && group.linkIds.includes("direct")));
  assert.match(graph.diagnostics.join(" "), /unresolved endpoint missing/);
  assert.doesNotThrow(() => autoLayoutSchematic(graph));
});
test("shield terminals and explicit splice/junction components reuse canonical connector resolution", () => {
  const project = fixture(), cable = physical(project, "shielded", "cable", 1); between(project, cable, "j1", "j2"); cable.shield = true;
  project.components.find(node => node.id === "j3").shieldTerminations = [{ id: "shell", label: "Chassis" }];
  project.links.push({ id: "shield", from: { nodeId: "j3", portId: "connector-shield:shell", side: "right" }, to: { nodeId: cable.id, portId: "shield", side: "left" } });
  project.components.find(node => node.id === "j4").kind = "splice";
  const graph = deriveHarnessSchematic(project);
  assert.deepEqual(graph.groups[0].connectorIds, ["j1", "j2", "j3"]); assert.equal(graph.groups[0].branchStatus, "inferred");
  assert.equal(graph.connectors.find(node => node.id === "j4").kind, "splice");
});
test("same-connector return paths stay complete instead of being labeled open", () => {
  const project = fixture(), wire = physical(project, "loop", "wire", 1); between(project, wire, "j1", "j1");
  const group = deriveHarnessSchematic(project).groups[0];
  assert.deepEqual(group.connectorIds, ["j1"]); assert.equal(group.incomplete, false); assert.ok(group.junctionId);
  assert.doesNotThrow(() => autoLayoutSchematic(deriveHarnessSchematic(project)));
});
test("H/I/J/L: optional v1 layout saves exactly, clones, and never changes topology coordinates", () => {
  const project = branching(), topology = structuredClone(project.components), graph = deriveHarnessSchematic(project);
  assert.equal(parseProjectFile(serializeProjectFile(project)).project.schematicLayout, undefined);
  project.schematicLayout = autoLayoutSchematic(graph);
  project.schematicLayout.connectorPositions.j1 = { x: -123.456789, y: 432.125 };
  project.schematicLayout.junctionPositions[graph.groups[0].junctionId] = { x: 987.75, y: -321.25 };
  const restored = parseProjectFile(serializeProjectFile(project)).project;
  assert.deepEqual(restored.schematicLayout, project.schematicLayout); assert.deepEqual(cloneProject(restored).schematicLayout, project.schematicLayout);
  assert.deepEqual(project.components, topology);
  const before = structuredClone(project.schematicLayout); project.components[0].x += 1000;
  assert.deepEqual(reconcileSchematicLayout(deriveHarnessSchematic(project), before), before);
  assert.equal(restored.schemaVersion, 5);
});
test("K: reconciliation retains surviving manual positions, places additions, removes ghosts, preserves renames", () => {
  const project = branching(); let graph = deriveHarnessSchematic(project); const saved = autoLayoutSchematic(graph);
  saved.connectorPositions.j1 = { x: 300, y: 400 }; saved.connectorPositions.ghost = { x: 1, y: 2 }; saved.junctionPositions.ghost = { x: 0, y: 0 };
  project.components.find(node => node.id === "j1").designator = "J99";
  project.components = project.components.filter(node => node.id !== "j4");
  project.components.push(makeComponent("connector", 9, "new")); graph = deriveHarnessSchematic(project);
  const reconciled = reconcileSchematicLayout(graph, saved);
  assert.deepEqual(reconciled.connectorPositions.j1, { x: 300, y: 400 }); assert.ok(reconciled.connectorPositions.new);
  assert.equal(reconciled.connectorPositions.ghost, undefined); assert.equal(reconciled.connectorPositions.j4, undefined); assert.equal(reconciled.junctionPositions.ghost, undefined);
  assert.deepEqual(reconciled.junctionPositions[graph.groups[0].junctionId], saved.junctionPositions[graph.groups[0].junctionId]);
  assert.deepEqual(graph.groups[0].id, deriveHarnessSchematic(branching()).groups[0].id);
  project.links = project.links.filter(link => link.from.nodeId !== "j3");
  graph = deriveHarnessSchematic(project); assert.equal(graph.groups[0].junctionId, undefined);
  assert.deepEqual(reconcileSchematicLayout(graph, reconciled).junctionPositions, {});
});
test("M: deterministic graph/layout handles cycles, disconnected elements and reordered source arrays", () => {
  const project = branching(); between(project, physical(project, "c2"), "j2", "j3"); between(project, physical(project, "c3"), "j1", "j3");
  const snapshot = structuredClone(project), graph = deriveHarnessSchematic(project), initial = autoLayoutSchematic(graph);
  assert.deepEqual(deriveHarnessSchematic(project), graph); assert.deepEqual(autoLayoutSchematic(graph), initial); assert.deepEqual(project, snapshot);
  project.components.reverse(); project.links.reverse();
  assert.deepEqual(deriveHarnessSchematic(project), graph); assert.deepEqual(autoLayoutSchematic(deriveHarnessSchematic(project)), initial);
  assert.deepEqual(reconcileSchematicLayout(graph, initial), initial);
});
test("layout normalization safely ignores invalid/unknown geometry without touching old projects", () => {
  assert.equal(normalizeSchematicLayout(undefined), undefined); assert.equal(normalizeSchematicLayout({ version: 2 }), undefined);
  const result = normalizeSchematicLayout({ version: 1, connectorPositions: { a: { x: NaN, y: 1 }, b: { x: Infinity, y: 0 }, c: { x: "1", y: 2 }, d: { x: -5.125, y: 0 }, e: { x: 1e20, y: 0 } }, junctionPositions: [] });
  assert.deepEqual(result, { version: 1, connectorPositions: { d: { x: -5.125, y: 0 } }, junctionPositions: {} });
  const project = fixture(); project.schemaVersion = 4;
  assert.equal(parseProjectFile(serializeProjectFile(project)).project.schematicLayout, undefined);
});
test("N: connector attachment geometry follows freely moved boxes without using real wire lengths", () => {
  const box = { x: -140, y: 250 };
  assert.equal(schematicAttachment(box, { x: 800, y: 282 }).x, box.x + SCHEMATIC_BOX.width);
  assert.equal(schematicAttachment(box, { x: -800, y: 282 }).x, box.x);
  assert.equal(schematicAttachment(box, { x: -56, y: -1000 }).y, box.y);
  assert.equal(schematicAttachment(box, { x: -56, y: 1000 }).y, box.y + SCHEMATIC_BOX.height);
});
