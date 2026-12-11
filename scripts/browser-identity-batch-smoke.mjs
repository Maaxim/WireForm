// Run via browser-property-editor-smoke.mjs --identity-batch against the production preview.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createEmptyProject, makeComponent, serializeProjectFile, isUuidV4 } from "../app/model.ts";
import { applyPartIdentity, extractPartIdentity, previewPartIdentity } from "../app/part-identity.ts";

const node = (project, id) => project.components.find(component => component.id === id);
function fixture() {
  const project = createEmptyProject("Property Editor identity batches");
  for (let index = 1; index <= 6; index++) {
    const connector = makeComponent("connector", index, `j${index}`), cable = makeComponent("cable", index + 20, `route-${index}`), opposite = makeComponent("connector", index + 10, `far-${index}`);
    connector.name = "Batch connectors"; connector.mpn = index === 1 ? "SOURCE-CONNECTOR" : `OLD-${index}`;
    connector.pinCount = index === 6 ? 8 : 4; connector.pinLabels = index === 1 ? ["A1", "B2", "", ""] : ["Old", "", "", ""];
    connector.manufacturer = index === 1 ? "Source maker" : "Old maker";
    connector.shieldTerminations = [{ id: `shell-${index}`, label: "Shell", mpn: index === 1 ? "SOURCE-SHELL" : "OLD-SHELL", stripLength: "20 mm" }];
    connector.additionalComponents = [{ id: `accessory-${index}`, type: index === 1 ? "TPA" : "Ferrite", mpn: index === 1 ? "SOURCE-TPA" : "OLD-FERRITE", qty: 1 }];
    connector.approvedAlternatives = [{ id: `alternative-${index}`, mpn: index === 1 ? "SOURCE-ALT" : "OLD-ALT" }];
    cable.name = "Endpoint cable"; cable.shield = true; opposite.name = "Far end";
    project.components.push(connector, cable, opposite);
    for (let pin = 1; pin <= 2; pin++) {
      project.links.push({ id: `near-${index}-${pin}`, from: { nodeId: connector.id, portId: `pin:${pin}`, side: "right" }, to: { nodeId: cable.id, portId: `wire:${pin}`, side: "left" },
        termination: { contact: { mpn: index === 1 ? `CONTACT-${pin}` : `OLD-CONTACT-${pin}` }, stripLength: index === 1 ? `${pin === 1 ? 7.5 : 5} mm` : "6 mm" } });
      project.links.push({ id: `far-${index}-${pin}`, from: { nodeId: opposite.id, portId: `pin:${pin}`, side: "left" }, to: { nodeId: cable.id, portId: `wire:${pin}`, side: "right" }, termination: { contact: { mpn: "OPPOSITE" }, stripLength: "9 mm" } });
    }
    project.links.push({ id: `shield-${index}`, from: { nodeId: connector.id, portId: `connector-shield:shell-${index}`, side: "right" }, to: { nodeId: cable.id, portId: "shield", side: "left" } });
  }
  project.links.push({ id: "unsafe-pin", from: { nodeId: "j6", portId: "pin:8", side: "right" }, to: { nodeId: "route-6", portId: "wire:3", side: "left" } });
  applyPartIdentity(project, previewPartIdentity(project, extractPartIdentity(project, "j1"), ["j4"]));
  for (const kind of ["wire", "cable", "bundle"]) for (let index = 1; index <= 3; index++) {
    const component = makeComponent(kind, index, `${kind}-${index}`);
    component.designator = `${{ wire: "W", cable: "C", bundle: "B" }[kind]}${index}`; component.name = `Batch ${kind}s`;
    component.mpn = index === 1 ? `SOURCE-${kind}` : `OLD-${kind}-${index}`; component.insulationThicknessMm = index === 1 ? .127 : .5;
    component.gauge = index === 1 ? "14 AWG" : "22 AWG"; component.colors = component.colors.map(() => index === 1 ? "BUWH" : "BK");
    component.length = index === 1 ? "650 mm" : "300 mm";
    component.additionalComponents = [{ id: `${component.id}-extra`, type: "Heat shrink", mpn: index === 1 ? "SOURCE-EXTRA" : "OLD", qty: 2 }];
    component.approvedAlternatives = [{ id: `${component.id}-alt`, mpn: index === 1 ? "SOURCE-ALT" : "OLD" }];
    if (kind === "cable" && index > 1) {
      component.wireCount = 2; component.conductorIds = component.conductorIds.slice(0, 2);
      component.conductorUuids = Object.fromEntries(component.conductorIds.map(id => [id, component.conductorUuids[id]]));
    }
    if (kind === "bundle") {
      component.conductorLengthOverrides = { [component.conductorIds[1]]: index === 1 ? "750.127 mm" : "350 mm" };
      if (index < 3) project.twistedPairs.push({ id: `${component.id}-pair`, designator: `TP${index}`, members: component.conductorIds.slice(0, 2).map(conductorId => ({ kind: "bundle-conductor", bundleId: component.id, conductorId })), twistDirection: "Z", twistPitch: { mode: "nominal", value: index === 1 ? 60 : 40 } });
    }
    project.components.push(component);
  }
  project.attachments = [{ id: "private", filename: "Private.txt", mimeType: "text/plain", sizeBytes: 1, data: "YQ==" }];
  return project;
}

export async function runIdentityBatchChecks({ command, evaluate, click, load, saved, readProject, waitFor, flush, setValue, openEditor, tab, output, exceptions }) {
  const project = fixture(), fixturePath = join(output, "identity-batch.wireform.json");
  await writeFile(fixturePath, serializeProjectFile(project)); await load(fixturePath); await saved(); const initial = await readProject();
  await evaluate(`window.identityBatchWrites=0;const originalPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(v,k){if(k==='project-autosave')identityBatchWrites++;return originalPut.apply(this,arguments)}`);
  const selected = id => click(`[data-select-component="${id}"]`);
  const toolbar = async label => { await evaluate(`[...document.querySelectorAll('.property-selection-toolbar button')].find(e=>e.textContent.trim()===${JSON.stringify(label)}).click()`); await flush(); };
  const modal = '[aria-label="Apply Identity Preview"]';
  const modalButton = async label => { await evaluate(`[...document.querySelectorAll('${modal} button')].find(e=>e.textContent.trim()===${JSON.stringify(label)}).click()`); await flush(); };
  const filter = async (column, value) => { await setValue('[aria-label="Filter column"]', column); await setValue('[aria-label="Filter value"]', `value:${value}`); };
  const preview = async () => { await toolbar("Apply Identity"); await waitFor(`document.querySelector('${modal}')`, "identity batch preview"); };
  const counts = () => evaluate(`document.querySelector('[data-testid="identity-counts"]').textContent`);
  const apply = async label => { await modalButton(label); await waitFor(`!document.querySelector('${modal}')`, "batch applied"); await saved(); };
  const noWrites = async expected => { await new Promise(resolve => setTimeout(resolve, 900)); assert.equal(await evaluate("identityBatchWrites"), expected); };

  await click('[data-testid="node-J1"]');
  await evaluate(`[...document.querySelectorAll('.part-identity-actions button')].find(e=>e.textContent.includes('Copy Identity')).click()`); await flush();
  await openEditor(); assert.match(await evaluate(`document.querySelector('.property-identity-source').textContent`), /J1 \(connector\)/);
  assert.equal(await evaluate(`document.querySelector('[data-testid="apply-selected-identity"]').disabled`), true);
  await filter("name", "Batch connectors"); for (const id of ["j1", "j2", "j3", "j4"]) await selected(id);
  await click('.property-editor-table th[data-property="mpn"] button'); await filter("designator", "J2");
  assert.match(await evaluate(`document.querySelector('[data-testid="property-selection-summary"]').textContent`), /4 selected.*1 visible.*3 hidden/);
  await preview(); assert.match(await counts(), /2 require changes.*1 already matching.*0 incompatible/);
  assert.match(await evaluate(`document.querySelector('[data-testid="identity-scope"]').textContent`), /4 selected.*1 visible.*3 hidden.*Source J1 excluded/s);
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('[data-identity-target]')].map(e=>e.dataset.identityTarget)`), ["j2", "j3", "j4"]);
  assert.ok(await evaluate(`(()=>{const r=document.querySelector('${modal}').getBoundingClientRect();return r.width/innerWidth>.95&&r.height/innerHeight>.93})()`));
  await click('[aria-label="Details for J2"]');
  await evaluate(`[...document.querySelectorAll('.identity-change')].find(e=>e.querySelector('summary').textContent.startsWith('Additional components')).open=true`); await flush();
  assert.match(await evaluate(`document.querySelector('.identity-target-details').textContent`), /existing entries replaced/);
  assert.match(await evaluate(`document.querySelector('.identity-target-details').textContent`), /OLD-FERRITE/);
  const screenshot = await command("Page.captureScreenshot", { format: "png" }); await writeFile(join(output, "identity-batch-preview.png"), Buffer.from(screenshot.data, "base64"));
  await command("Emulation.setDeviceMetricsOverride", { width: 620, height: 800, deviceScaleFactor: 1, mobile: false }); await flush();
  assert.ok(await evaluate(`(()=>{const r=document.querySelector('${modal}').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()`));
  await command("Emulation.setDeviceMetricsOverride", { width: 1700, height: 1050, deviceScaleFactor: 1, mobile: false }); await flush();
  await modalButton("Cancel"); await noWrites(0);
  await preview(); await apply("Apply to 2 connectors"); assert.equal(await evaluate("identityBatchWrites"), 1);
  let current = await readProject(); for (const id of ["j2", "j3"]) {
    assert.equal(node(current, id).mpn, "SOURCE-CONNECTOR"); assert.equal(node(current, id).shieldTerminations[0].id, `shell-${id.slice(1)}`);
    for (let pin = 1; pin <= 2; pin++) assert.equal(current.links.find(entry => entry.id === `near-${id.slice(1)}-${pin}`).termination.contact.mpn, `CONTACT-${pin}`);
  }
  assert.equal(node(current, "j5").mpn, "OLD-5"); assert.deepEqual(node(current, "j4"), node(initial, "j4"));
  assert.deepEqual(current.links.filter(entry => entry.id.startsWith("far-")), initial.links.filter(entry => entry.id.startsWith("far-")));
  assert.deepEqual(node(current, "j1"), node(initial, "j1"));
  assert.equal(await evaluate(`document.querySelector('[aria-label="Filter value"]').value`), "value:J2");
  assert.match(await evaluate(`document.querySelector('.property-bulk-result').textContent`), /Identity applied to 2 connectors.*1 already matched/);
  await click('[aria-label="Undo property change"]'); await saved(); current = await readProject(); assert.equal(node(current, "j2").mpn, "OLD-2"); assert.equal(current.links.find(entry => entry.id === "near-3-1").termination.contact.mpn, "OLD-CONTACT-1");
  await click('[aria-label="Redo property change"]'); await saved(); const afterRedo = await readProject(); assert.equal(node(afterRedo, "j3").mpn, "SOURCE-CONNECTOR");
  const baseline = await evaluate("identityBatchWrites"); await preview(); assert.match(await counts(), /0 require changes.*3 already matching/);
  assert.equal(await evaluate(`document.querySelector('${modal} .primary-button').disabled`), true); await modalButton("Cancel");
  await toolbar("Clear Selection"); await filter("name", "Batch connectors"); for (const id of ["j2", "j3", "j6"]) await selected(id);
  await preview(); assert.match(await counts(), /1 incompatible/);
  assert.match(await evaluate(`document.querySelector('[data-identity-target="j6"]').textContent`), /Incompatible.*pin:8.*removed/s);
  assert.equal(await evaluate(`document.querySelector('${modal} .primary-button').disabled`), true); await modalButton("Cancel"); await noWrites(baseline);
  assert.deepEqual(await readProject(), afterRedo, "invalid/cancelled batch leaves every target unchanged");

  // Row actions and inspectors share the same clipboard in both directions.
  await click('[data-copy-identity="j2"]'); await click('[aria-label="Close Property Editor"]'); await click('[data-testid="node-J5"]');
  assert.match(await evaluate(`document.querySelector('.part-identity-actions').textContent`), /Apply Identity from J2/); await openEditor();
  await tab("Cables"); assert.match(await evaluate(`document.querySelector('[data-testid="apply-selected-identity"]').title`), /copied connector identity is retained/);
  await filter("name", "Batch cables"); await click('[data-copy-identity="cable-1"]'); await click('.property-editor-table thead input[type="checkbox"]'); await preview();
  assert.match(await counts(), /2 require changes/); await apply("Apply to 2 cables"); current = await readProject();
  for (const id of ["cable-2", "cable-3"]) {
    const before = node(initial, id), result = node(current, id); assert.equal(result.insulationThicknessMm, .127); assert.equal(result.wireCount, 4);
    for (const [conductor, uuid] of Object.entries(before.conductorUuids)) assert.equal(result.conductorUuids[conductor], uuid);
  }
  const uuids = current.components.flatMap(component => Object.values(component.conductorUuids ?? {})); assert.ok(uuids.every(isUuidV4)); assert.equal(new Set(uuids).size, uuids.length);

  await tab("Bundles"); await click('[data-copy-identity="bundle-1"]'); await click('.property-editor-table thead input[type="checkbox"]'); await preview(); await apply("Apply to 2 bundles"); current = await readProject();
  for (const id of ["bundle-2", "bundle-3"]) { const result = node(current, id); assert.equal(result.length, "650 mm"); assert.deepEqual(result.conductorLengthOverrides, { [result.conductorIds[1]]: "750.127 mm" }); }
  assert.equal(current.twistedPairs.find(pair => pair.id === "bundle-2-pair").twistPitch?.value, 60); assert.equal(current.twistedPairs.length, 3);
  await click('[aria-label="Undo property change"]'); await saved(); assert.equal(node(await readProject(), "bundle-2").length, "300 mm");
  await click('[aria-label="Redo property change"]'); await saved();

  await tab("Conductors"); await filter("parent", "W1"); await click('[data-copy-identity="wire-1"]');
  await filter("parent", "W2"); await selected("wire-2"); await filter("parent", "B1");
  assert.equal(await evaluate(`document.querySelectorAll('[data-copy-identity]').length`), 0, "bundle members have no whole-part copy action");
  await selected("bundle-1"); assert.equal(await evaluate(`document.querySelector('[data-testid="apply-selected-identity"]').disabled`), true);
  await selected("bundle-1"); await filter("parent", "W3"); await selected("wire-3"); await preview();
  assert.match(await evaluate(`document.querySelector('[data-testid="identity-scope"]').textContent`), /2 selected.*1 visible.*1 hidden/s); await apply("Apply to 2 wires"); current = await readProject();
  for (const id of ["wire-2", "wire-3"]) { assert.equal(node(current, id).mpn, "SOURCE-wire"); assert.deepEqual(node(current, id).conductorUuids, node(initial, id).conductorUuids); }
  const children = current.components.flatMap(component => [...(component.additionalComponents ?? []), ...(component.approvedAlternatives ?? []), ...(component.shieldTerminations ?? [])].map(child => child.id));
  assert.equal(new Set(children).size, children.length); assert.deepEqual(current.attachments, initial.attachments);

  const large = createEmptyProject("Large identity batch"); large.components = Array.from({ length: 126 }, (_, index) => {
    const component = makeComponent("connector", index + 1, `large-${index}`); component.mpn = index ? "OLD" : "LARGE-SOURCE";
    component.additionalComponents = [{ id: `old-${index}`, type: "TPA", mpn: index ? "OLD" : "SOURCE" }]; return component;
  });
  const largePath = join(output, "large-identity.wireform.json"); await writeFile(largePath, serializeProjectFile(large)); await load(largePath); await openEditor();
  assert.equal(await evaluate(`document.querySelector('[data-testid="apply-selected-identity"]').disabled`), true, "new project clears clipboard");
  await click('[data-copy-identity="large-0"]'); await click('.property-editor-table thead input[type="checkbox"]'); await preview();
  assert.equal(await evaluate(`document.querySelectorAll('[data-identity-target]').length`), 40, "only a preview page is mounted");
  assert.equal(await evaluate(`document.querySelectorAll('.identity-change').length`), 0, "nested diffs mount on demand");
  await evaluate(`document.querySelector('[aria-label="Identity preview pages"] button:last-child').click()`); await flush();
  assert.equal(await evaluate(`document.querySelectorAll('[data-identity-target]').length`), 40); await apply("Apply to 125 connectors");
  assert.ok((await readProject()).components.every(component => component.mpn === "LARGE-SOURCE")); assert.ok(await evaluate(`!!document.querySelector('[data-testid="property-editor"]')`));
  assert.deepEqual(exceptions, []);
  console.log(JSON.stringify({ result: "passed", verified: ["shared inspector/row clipboard", "source exclusion", "hidden selected targets", "actual nested diffs", "mixed matching/changed batch", "atomic invalid rejection", "one undo/redo", "one autosave", "no-op/cancel isolation", "all four types", "shield and contact mapping", "UUIDs and pair references", "large paginated preview", "responsive layout", "retained Property Editor query"], output }, null, 2));
}
