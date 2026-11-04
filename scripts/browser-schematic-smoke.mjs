// Run via browser-property-editor-smoke.mjs --schematic against a production preview.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createEmptyProject, makeComponent, serializeProjectFile } from "../app/model.ts";
import { deriveHarnessSchematic } from "../app/harness-schematic.ts";
import { autoLayoutSchematic } from "../app/schematic-layout.ts";

export async function runSchematicChecks({ command, evaluate, click, load, saved, readProject, waitFor, flush, key, output, exceptions }) {
  const project = createEmptyProject("Schematic Phase One verification");
  for (let index = 1; index <= 5; index++) {
    const node = makeComponent("connector", index, `j${index}`); node.designator = `J${index}`; node.pinCount = 16;
    node.x = 150 + (index % 3) * 300; node.y = Math.floor(index / 3) * 400 + 80; project.components.push(node);
  }
  const attach = (component, id, pin, side) => project.links.push({ id: `${component.id}-${id}-${pin}-${side}`,
    from: { nodeId: id, portId: `pin:${pin}`, side: side === "left" ? "right" : "left" }, to: { nodeId: component.id, portId: `wire:${pin}`, side } });
  for (const [id, kind, count] of [["c1", "cable", 8], ["c2", "cable", 2], ["b1", "bundle", 2], ["w1", "wire", 1]]) {
    const node = makeComponent(kind, 1, id); node.designator = id.toUpperCase(); node.wireCount = count;
    node.conductorIds = Array.from({ length: count }, (_, index) => `${id}-${index}`); node.colors = ["GNYE", "BUWH", "BK", "RD"];
    node.x = 1100; node.y = project.components.length * 90; project.components.push(node);
    for (let pin = 1; pin <= count; pin++) { attach(node, "j1", pin, "left"); attach(node, id === "c1" && pin > 4 ? "j3" : id === "w1" ? "j4" : "j2", pin, "right"); }
  }
  project.components.find(node => node.id === "c1").shield = true;
  project.components[0].shieldTerminations = [{ id: "shell", label: "Shield" }];
  project.links.push({ id: "shield", from: { nodeId: "j1", portId: "connector-shield:shell", side: "right" }, to: { nodeId: "c1", portId: "shield", side: "left" } });
  project.twistedPairs = [{ id: "tp1", designator: "TP1", members: [{ kind: "bundle-conductor", bundleId: "b1", conductorId: "b1-0" }, { kind: "bundle-conductor", bundleId: "b1", conductorId: "b1-1" }], twistDirection: "S" }];
  const path = join(output, "schematic.wireform.json"); await writeFile(path, serializeProjectFile(project)); await load(path);
  const original = await readProject();
  await evaluate(`window.schematicWrites=0;const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(v,k){if(k==='project-autosave')schematicWrites++;return put.apply(this,arguments)}`);
  const open = async () => { await click('.canvas-section .harness-view-tabs button:nth-child(2)'); await waitFor(`document.querySelector('[data-testid="harness-schematic"]')`, "schematic"); await flush(); };
  await open();
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('.inspector-panel')).display`), "none", "electrical inspector is outside schematic view");
  assert.equal(await evaluate(`document.querySelector('[aria-label="Copy selected components"]').disabled`), true);
  assert.equal(await evaluate(`document.querySelectorAll('[data-schematic-connector]').length`), 5);
  assert.equal(await evaluate(`document.querySelectorAll('[data-schematic-group]').length`), 4);
  assert.equal(await evaluate(`document.querySelectorAll('[data-schematic-junction]').length`), 1);
  await new Promise(resolve => setTimeout(resolve, 850)); assert.equal(await evaluate("schematicWrites"), 0, "opening and automatic initial placement do not autosave");
  const worldView = () => evaluate(`(()=>{const e=document.querySelector('.schematic-world'),m=e.getCTM();return {zoom:m.a,x:m.e,y:m.f,viewport:document.querySelector('.schematic-viewport').getBoundingClientRect().toJSON()}})()`);
  let view = await worldView(); const point = { x: Math.round(view.viewport.x + view.viewport.width * .6), y: Math.round(view.viewport.y + view.viewport.height * .5) };
  const world = s => ({ x: (point.x - s.viewport.x - s.x) / s.zoom, y: (point.y - s.viewport.y - s.y) / s.zoom });
  const beforeWheel = world(view); const beforeView = view;
  await command("Input.dispatchMouseEvent", { type: "mouseWheel", ...point, deltaX: 0, deltaY: -80, modifiers: 2 }); await flush();
  view = await worldView(); assert.ok(Math.abs(world(view).x - beforeWheel.x) < .01, JSON.stringify({ beforeView, view, beforeWheel, after: world(view) })); assert.ok(Math.abs(world(view).y - beforeWheel.y) < .01, JSON.stringify({ beforeView, view, beforeWheel, after: world(view) }));
  const drag = async (selector, dx, dy, checkPreview = false) => {
    const rect = await evaluate(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`);
    const start = selector === '.schematic-viewport' ? { x: rect.x + 15, y: rect.y + 15 } : { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    await command("Input.dispatchMouseEvent", { type: "mousePressed", ...start, button: "left", buttons: 1, clickCount: 1 });
    const linesBefore = await evaluate(`document.querySelector('.schematic-world')?.innerHTML`);
    for (let index = 1; index <= 6; index++) await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: start.x + dx * index / 6, y: start.y + dy * index / 6, button: "left", buttons: 1 });
    await flush();
    if (checkPreview) {
      assert.equal((await readProject()).schematicLayout, undefined, "drag preview does not mutate project");
      assert.notEqual(await evaluate(`document.querySelector('.schematic-world').innerHTML`), linesBefore, "incident geometry updates during drag");
    }
    await command("Input.dispatchMouseEvent", { type: "mouseReleased", x: start.x + dx, y: start.y + dy, button: "left", buttons: 0, clickCount: 1 });
    await flush(); await saved();
  };
  const defaults = autoLayoutSchematic(deriveHarnessSchematic(original));
  const scale = view.zoom;
  await drag('[data-schematic-connector="j1"]', -60, 40, true);
  let current = await readProject();
  assert.ok(Math.abs(current.schematicLayout.connectorPositions.j1.x - defaults.connectorPositions.j1.x + 60 / scale) < .001);
  assert.ok(Math.abs(current.schematicLayout.connectorPositions.j1.y - defaults.connectorPositions.j1.y - 40 / scale) < .001);
  const firstLayout = current.schematicLayout;
  await drag('[data-schematic-junction]', 60, 30); current = await readProject(); const manual = current.schematicLayout;
  assert.notDeepEqual(manual.junctionPositions, firstLayout.junctionPositions);
  assert.deepEqual(current.components, original.components); assert.deepEqual(current.links, original.links); assert.deepEqual(current.twistedPairs, original.twistedPairs);
  await click('[aria-label="Undo schematic layout"]'); await saved(); assert.deepEqual((await readProject()).schematicLayout, firstLayout);
  await click('[aria-label="Redo schematic layout"]'); await saved(); assert.deepEqual((await readProject()).schematicLayout, manual);
  await key("Delete"); await flush(); assert.equal((await readProject()).components.length, original.components.length, "schematic Delete cannot alter electrical data");
  const beforePan = await worldView();
  await drag('.schematic-viewport', 35, 25); view = await worldView(); assert.ok(view.x !== beforePan.x || view.y !== beforePan.y);
  const writes = await evaluate("schematicWrites");
  await click('[aria-label="Zoom schematic out"]'); await click('[aria-label="Fit schematic to view"]');
  await new Promise(resolve => setTimeout(resolve, 850)); assert.equal(await evaluate("schematicWrites"), writes, "zoom and pan do not autosave");
  const screenshot = await command("Page.captureScreenshot", { format: "png" }); await writeFile(join(output, "schematic-manual.png"), Buffer.from(screenshot.data, "base64"));
  await click('.harness-schematic .harness-view-tabs button:first-child');
  await evaluate(`document.querySelector('[data-testid="node-J1"] .node-header').scrollIntoView({block:'center',inline:'center'})`); await flush();
  await drag('[data-testid="node-J1"] .node-header', 60, 0);
  current = await readProject(); assert.notEqual(current.components.find(node => node.id === "j1").x, original.components.find(node => node.id === "j1").x);
  assert.deepEqual(current.schematicLayout, manual, "topology move leaves schematic positions unchanged");
  await open();
  await evaluate(`[...document.querySelectorAll('.schematic-actions button')].find(e=>e.textContent==='Auto Layout').click()`); await flush(); await saved();
  assert.deepEqual((await readProject()).schematicLayout, autoLayoutSchematic(deriveHarnessSchematic(current)));
  await click('[aria-label="Undo schematic layout"]'); await saved(); assert.deepEqual((await readProject()).schematicLayout, manual);
  await click('[aria-label="Save WireForm project"]');
  const savedPath = join(output, "schematic-phase-one-verification.wireform.json");
  for (let attempt = 0; attempt < 100; attempt++) { try { await readFile(savedPath); break; } catch { await new Promise(resolve => setTimeout(resolve, 100)); } }
  await load(savedPath); await open(); assert.deepEqual((await readProject()).schematicLayout, manual);
  assert.deepEqual(exceptions, []);
  console.log(JSON.stringify({ result: "passed", connectors: 5, physicalGroups: 4, inferredJunctions: 1,
    verified: ["derived 1:n grouping", "cursor zoom", "live connector/junction dragging at zoom", "one-step undo/redo", "pan/fit isolation", "read-only connectivity", "independent topology positions", "reset/undo", "native save/reload"], output }, null, 2));
}
