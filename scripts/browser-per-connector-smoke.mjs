import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import YAML from "yaml";
import { createEmptyProject, makeComponent, serializeProjectFile } from "../app/model.ts";

export async function runPerConnectorChecks({ evaluate, click, load, saved, readProject, waitFor, setValue, flush, output, exceptions }) {
  const project = createEmptyProject("Per connector verification");
  const left = makeComponent("connector", 1, "left");
  const right = makeComponent("connector", 2, "right");
  const spare = makeComponent("connector", 3, "spare");
  const wire = makeComponent("wire", 1, "wire");
  wire.additionalComponents = [{ id: "sleeve", type: "Heat shrink", mpn: "HS-END", qty: 20, unit: "mm" }];
  project.components = [left, wire, right, spare];
  project.links = [
    { id: "left-link", from: { nodeId: left.id, portId: "pin:1", side: "right" }, to: { nodeId: wire.id, portId: "wire:1", side: "left" } },
    { id: "right-link", from: { nodeId: wire.id, portId: "wire:1", side: "right" }, to: { nodeId: right.id, portId: "pin:1", side: "left" } },
  ];
  const path = join(output, "per-connector.wireform.json");
  await writeFile(path, serializeProjectFile(project));
  await load(path);
  await click('[data-testid="node-W1"]');
  const row = ".additional-components-section .additional-component-row";
  await click(`${row} > summary`);
  const picker = `${row} select:has(option[value="connectors"])`;
  const labels = await evaluate(`Array.from(document.querySelector('${picker}').options, option => option.label)`);
  assert.deepEqual(labels,
    ["Fixed quantity", "Per conductor", "Per termination", "Per connector", "Per cable length", "Per total conductor length"]);
  await setValue(picker, "connectors");
  const checkSummary = async quantity => assert.equal(
    await evaluate(`document.querySelector('${row} > summary span').textContent.trim()`),
    `Per connector · Base 20 · Calculated ${quantity} mm`,
  );
  await checkSummary(40);
  for (const [id, quantity] of [["right-link", 20], ["left-link", 0]]) {
    await evaluate(`document.querySelector('[data-link-id="${id}"] .connection-hit').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
    await flush();
    await checkSummary(quantity);
  }
  await click('[data-testid="node-W1"] .port.right');
  await click('[data-testid="node-J3"] .port.left');
  await checkSummary(20);
  await saved();
  const persisted = await readProject();
  assert.equal(persisted.links.length, 1);
  assert.ok(persisted.links[0].to.nodeId === spare.id);
  assert.deepEqual(persisted.components.find(node => node.id === wire.id).additionalComponents[0],
    { ...wire.additionalComponents[0], qtyMultiplier: "connectors" });

  if (!await evaluate("Boolean(document.querySelector('#wireviz-output'))")) {
    await click(".tools-menu summary"); await click('[role="menuitemcheckbox"]'); await click(".tools-menu summary");
  }
  await click("#wireviz-output nav button:first-of-type");
  await waitFor(`/Heat shrink[^<]*20(?:\\.0)? mm/.test(decodeURIComponent(document.querySelector('#wireviz-output .preview-surface img')?.src ?? ''))`,
    "WireViz renders the resolved quantity");
  await click("#wireviz-output nav button:nth-of-type(2)");
  const yaml = YAML.parse(await evaluate("document.querySelector('.yaml-surface code').textContent"));
  assert.deepEqual(yaml.cables.W1.additional_components[0], { type: "Heat shrink", mpn: "HS-END", qty: 20, unit: "mm" });
  assert.deepEqual(exceptions, []);
  console.log(JSON.stringify({ result: "passed", verifiedQuantitiesMm: [40, 20, 0, 20], output }, null, 2));
}
