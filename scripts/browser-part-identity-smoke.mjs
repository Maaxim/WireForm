// Production-browser check through browser-property-editor-smoke.mjs --part-identity.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createEmptyProject, makeComponent, serializeProjectFile } from "../app/model.ts";

export async function runPartIdentityChecks({ command, evaluate, click, load, saved, readProject, waitFor, flush, key, output, exceptions }) {
  const project = createEmptyProject("Part identity verification");
  for (const kind of ["connector", "wire", "cable", "bundle"]) for (let index = 1; index <= 2; index++) {
    const node = makeComponent(kind, index, `${kind}-${index}`);
    node.designator = `${{ connector: "J", wire: "W", cable: "C", bundle: "B" }[kind]}${index}`;
    node.mpn = index === 1 ? `SOURCE-${kind}` : `OLD-${kind}`; node.manufacturer = index === 1 ? "Source maker" : "Old maker";
    node.additionalComponents = [{ id: `${node.id}-extra`, type: index === 1 ? "TPA" : "Heat shrink", mpn: index === 1 ? "NEW-EXTRA" : "OLD-EXTRA", qty: index }];
    node.approvedAlternatives = [{ id: `${node.id}-alternative`, mpn: index === 1 ? "NEW-ALT" : "OLD-ALT" }];
    if (kind === "bundle") node.conductorLengthOverrides = { [node.conductorIds[1]]: index === 1 ? "750 mm" : "350 mm" };
    if (kind !== "connector") node.insulationThicknessMm = index === 1 ? .127 : .5;
    if (kind === "connector") node.shieldTerminations = [{ id: `${node.id}-shell`, label: "Shell", mpn: index === 1 ? "NEW-SHELL" : "OLD-SHELL" }];
    project.components.push(node);
  }
  const wire = project.components.find(node => node.id === "wire-1"), cable = project.components.find(node => node.id === "cable-1");
  project.links = ["connector-1", "connector-2"].map((id, index) => ({ id: `termination-${index}`, from: { nodeId: id, portId: "pin:1", side: "right" },
    to: { nodeId: index ? cable.id : wire.id, portId: "wire:1", side: "left" }, termination: { contact: { mpn: index ? "OLD-CONTACT" : "NEW-CONTACT" }, stripLength: index ? "5 mm" : "7.5 mm" } }));
  // A separate destination for the destructive pin-reduction check.
  const unsafe = makeComponent("connector", 3, "unsafe"); unsafe.designator = "J3"; unsafe.pinCount = 8; project.components.push(unsafe);
  project.links.push({ id: "unsafe-link", from: { nodeId: unsafe.id, portId: "pin:7", side: "right" }, to: { nodeId: cable.id, portId: "wire:2", side: "left" } });
  for (const [owner, pin] of [["wire-2", 2], ["cable-2", 3]]) project.links.push({ id: `destination-${owner}`,
    from: { nodeId: "connector-2", portId: `pin:${pin}`, side: "right" }, to: { nodeId: owner, portId: "wire:1", side: "left" } });
  const fixturePath = join(output, "identity.wireform.json"); await writeFile(fixturePath, serializeProjectFile(project)); await load(fixturePath); await saved();
  const initial = await readProject();
  await evaluate(`window.identityWrites=0;const originalPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(v,k){if(k==='project-autosave')identityWrites++;return originalPut.apply(this,arguments)}`);
  const action = async text => { await evaluate(`[...document.querySelectorAll('.part-identity-actions button')].find(e=>e.textContent.trim().startsWith(${JSON.stringify(text)})).click()`); await flush(); };
  const modal = '[aria-label="Apply Identity Preview"]';
  const button = async text => { await evaluate(`[...document.querySelectorAll('${modal} button')].find(e=>e.textContent===${JSON.stringify(text)}).click()`); await flush(); };
  const select = designator => click(`[data-testid="node-${designator}"]`);
  const view = async () => { await action("Apply Identity"); await waitFor(`document.querySelector('${modal}')`, "identity preview"); };
  await select("J1"); await action("Copy Identity");
  assert.equal(await evaluate(`document.querySelectorAll('.part-identity-actions button').length`), 1, "cannot apply to self");
  // Copy is a snapshot, even when the source changes before preview.
  await evaluate(`(()=>{const input=[...document.querySelectorAll('.inspector-panel label')].find(e=>e.querySelector('span')?.textContent==='Manufacturer part number').querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'LATER');input.dispatchEvent(new Event('input',{bubbles:true}))})()`); await saved();
  const snapshotWrites = await evaluate("identityWrites");
  await select("W2"); assert.equal(await evaluate(`document.querySelectorAll('.part-identity-actions button').length`), 1, "types cannot cross");
  await select("J2"); await view();
  assert.match(await evaluate(`document.querySelector('${modal}').textContent`), /Source: J1.*SOURCE-connector/s);
  assert.equal(await evaluate(`document.querySelector('${modal} .primary-button').disabled`), false);
  await evaluate(`[...document.querySelectorAll('${modal} .identity-change')].find(e=>e.querySelector('summary').textContent.startsWith('Termination pin:1')).open=true`);
  assert.match(await evaluate(`document.querySelector('${modal}').textContent`), /OLD-CONTACT/);
  assert.match(await evaluate(`document.querySelector('${modal}').textContent`), /NEW-CONTACT/);
  await command("Emulation.setDeviceMetricsOverride", { width: 600, height: 800, deviceScaleFactor: 1, mobile: false }); await flush();
  assert.ok(await evaluate(`(()=>{const r=document.querySelector('${modal}').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()`), "narrow preview fits viewport");
  await command("Emulation.setDeviceMetricsOverride", { width: 1700, height: 1050, deviceScaleFactor: 1, mobile: false }); await flush();
  await button("Cancel"); await new Promise(resolve => setTimeout(resolve, 900));
  assert.equal(await evaluate("identityWrites"), snapshotWrites, "copy/selection/preview/cancel do not autosave");
  await view(); await button("Apply Identity"); await waitFor(`!document.querySelector('${modal}')`, "applied"); await saved();
  assert.equal(await evaluate("identityWrites"), snapshotWrites + 1, "one apply autosaves once");
  let current = await readProject(), target = current.components.find(node => node.id === "connector-2");
  assert.equal(target.mpn, "SOURCE-connector"); assert.equal(target.designator, "J2");
  assert.equal(target.shieldTerminations[0].id, "connector-2-shell");
  assert.equal(current.links.find(link => link.id === "termination-1").termination.contact.mpn, "NEW-CONTACT");
  assert.deepEqual(current.links.map(link => [link.id, link.from, link.to]), initial.links.map(link => [link.id, link.from, link.to]));
  // One normal app undo restores nested parts and the connected termination together.
  await key("z", "KeyZ", 2); await saved(); current = await readProject();
  assert.equal(current.components.find(node => node.id === "connector-2").mpn, "OLD-connector");
  assert.equal(current.links.find(link => link.id === "termination-1").termination.contact.mpn, "OLD-CONTACT");
  await key("z", "KeyZ", 10); await saved();
  const beforeNoOp = await evaluate("identityWrites");
  await view(); assert.match(await evaluate(`document.querySelector('${modal}').textContent`), /already has this identity/);
  assert.equal(await evaluate(`document.querySelector('${modal} .primary-button').disabled`), true); await key("Escape");
  await select("J3"); await view(); assert.match(await evaluate(`document.querySelector('${modal} [role="alert"]').textContent`), /pin:7.*removed/);
  assert.equal(await evaluate(`document.querySelector('${modal} .primary-button').disabled`), true); await button("Cancel");
  await new Promise(resolve => setTimeout(resolve, 900)); assert.equal(await evaluate("identityWrites"), beforeNoOp, "no-op and rejected operations do not autosave");
  for (const [kind, prefix] of [["wire", "W"], ["cable", "C"], ["bundle", "B"]]) {
    await select(`${prefix}1`); await action("Copy Identity"); await select(`${prefix}2`); await view();
    assert.equal(await evaluate(`document.querySelector('${modal} .primary-button').disabled`), false, kind);
    const screenshot = await command("Page.captureScreenshot", { format: "png" }); await writeFile(join(output, `identity-${kind}.png`), Buffer.from(screenshot.data, "base64"));
    await button("Apply Identity"); await saved(); current = await readProject();
    const before = initial.components.find(node => node.id === `${kind}-2`), result = current.components.find(node => node.id === `${kind}-2`);
    assert.equal(result.mpn, `SOURCE-${kind}`); assert.equal(result.insulationThicknessMm, .127);
    assert.deepEqual(result.conductorIds, before.conductorIds); assert.deepEqual(result.conductorUuids, before.conductorUuids);
    if (kind === "bundle") assert.equal(result.conductorLengthOverrides[result.conductorIds[1]], "750 mm");
  }
  const beforeReload = await readProject(); await writeFile(join(output, "identity-result.wireform.json"), serializeProjectFile(beforeReload));
  await load(join(output, "identity-result.wireform.json")); await saved();
  await select("B1"); assert.equal(await evaluate(`document.querySelectorAll('.part-identity-actions button').length`), 1, "project replacement clears clipboard even for same project ID");
  const result = await readProject(); assert.deepEqual(result, beforeReload);
  assert.deepEqual(exceptions, []);
  console.log(JSON.stringify({ result: "passed", verified: ["all four inspector types", "snapshot", "type/self safety", "compact responsive preview", "preview/cancel autosave isolation", "atomic apply", "one undo/redo", "pin contact mapping", "shield ID", "UUID preservation", "no-op", "connected-pin rejection", "native save/load", "clipboard reset"], output }, null, 2));
}
