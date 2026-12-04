import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createTopologyNoteId, serializeProjectFile } from "../app/model.ts";
import { createTopologyNote } from "../app/topology-notes.ts";
import { schematicAssemblyFixture } from "../tests/fixtures/schematic-assemblies.mjs";
import { htmlReportFilenameForTitle } from "../app/html-report.ts";
import { bomFilenameForTitle } from "../app/bom.ts";
import { onshapeCsvFilenameForTitle } from "../app/onshape-export.ts";

export async function runTopologyNoteChecks({ command, evaluate, click, load, saved, readProject, waitFor, setValue, key, flush, output, exceptions }) {
  const project = schematicAssemblyFixture(); project.title = "Topology Sticky Notes"; project.notes = "Public Harness Notes remain available";
  const bundle = project.components.find(component => component.id === "c1"); bundle.kind = "bundle"; bundle.shield = true; bundle.shieldColor = "GNYE";
  bundle.conductorLengthOverrides = { [bundle.conductorIds[0]]: "1200 mm" };
  project.components[0].shieldTerminations = [{ id: "shell", label: "Chassis" }];
  project.links.push({ id: "shield", from: { nodeId: "c1", portId: "shield", side: "left" }, to: { nodeId: "j1", portId: "connector-shield:shell", side: "right" } });
  project.twistedPairs = [{ id: "tp", designator: "TP1", members: bundle.conductorIds.slice(0, 2).map(conductorId => ({ kind: "bundle-conductor", bundleId: bundle.id, conductorId })), twistDirection: "S" }];
  const path = join(output, "sticky-notes.wireform.json"); await writeFile(path, serializeProjectFile(project)); await load(path);
  if (!await evaluate("document.querySelector('[role=menuitemcheckbox]').getAttribute('aria-checked') === 'true'")) {
    await click(".tools-menu summary"); await click("[role=menuitemcheckbox]"); await click(".tools-menu summary");
  }
  await waitFor(`document.body.textContent.includes('Preview rendered locally')`, "initial WireViz preview"); await new Promise(resolve => setTimeout(resolve, 700));
  const original = await readProject();
  await evaluate(`window.noteWrites=0;window.noteWorkerPosts=0;const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(v,k){if(k==='project-autosave')noteWrites++;return put.apply(this,arguments)};const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(v){if(v?.type==='render')noteWorkerPosts++;return post.apply(this,arguments)}`);
  const notes = () => readProject().then(project => project.topologyNotes ?? []);
  const article = '[data-topology-note]';
  const button = async text => { await evaluate(`[...document.querySelectorAll('.topology-note-edit-actions button')].find(button=>button.textContent===${JSON.stringify(text)}).click()`); await flush(); };
  const trustedClick = async selector => {
    const rect = await evaluate(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`), point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    await command("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", buttons: 1, clickCount: 1 });
    await command("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", buttons: 0, clickCount: 1 }); await flush();
  };
  const metrics = () => evaluate(`(()=>{const n=document.querySelector('${article}'),t=n?.querySelector('.topology-note-text'),v=document.querySelector('.canvas-scroll'),c=document.querySelector('.canvas');return {
    count:document.querySelectorAll('${article}').length,id:n?.dataset.topologyNote,x:+n?.dataset.noteWorldX,y:+n?.dataset.noteWorldY,width:n?.offsetWidth,height:n?.offsetHeight,
    textWidth:t?.clientWidth,textScrollWidth:t?.scrollWidth,font:n?getComputedStyle(n).fontSize:null,zoom:new DOMMatrix(getComputedStyle(c).transform).a,
    origin:{x:+c.dataset.workspaceMinX,y:+c.dataset.workspaceMinY},scroll:{x:v.scrollLeft,y:v.scrollTop},viewport:{x:v.getBoundingClientRect().left,y:v.getBoundingClientRect().top,width:v.clientWidth,height:v.clientHeight},
    rect:n?.getBoundingClientRect().toJSON()}})()`);
  const edit = async text => {
    await evaluate(`document.querySelector('.topology-note-content').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
    await waitFor(`document.querySelector('.topology-note-editor')`, "text editor"); await setValue('.topology-note-editor', text);
  };
  const choose = async () => {
    await evaluate(`document.querySelector('.topology-note-text').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerId:99}))`); await flush();
  };
  const initial = await metrics(), center = { x: initial.origin.x + (initial.scroll.x + initial.viewport.width / 2) / initial.zoom, y: initial.origin.y + (initial.scroll.y + initial.viewport.height / 2) / initial.zoom };
  await click('[aria-label="Add topology sticky note"]'); await waitFor(`document.querySelector('.topology-note-editor')`, "new draft");
  let current = await metrics(); assert.ok(Math.abs(current.x - center.x) < 100); assert.ok(Math.abs(current.y - center.y) < 100);
  assert.equal((await notes()).length, 0); await key("Escape"); await flush();
  assert.equal(await evaluate(`document.querySelectorAll('${article}').length`), 0);
  await click('[aria-label="Add topology sticky note"]'); await setValue('.topology-note-editor', "Check J4");
  await button("Done"); await saved(); let first = (await notes())[0], short = await metrics();
  assert.equal(first.text, "Check J4"); assert.equal(first.color, "yellow"); assert.equal(first.fontSize, 14);
  assert.ok(short.width >= 100 && short.width <= 160); assert.equal(await evaluate("noteWrites"), 1);
  const created = await notes(); await click('[aria-label="Undo"]'); await saved(); assert.equal((await notes()).length, 0);
  await click('[aria-label="Redo"]'); await saved(); assert.deepEqual(await notes(), created);
  const long = "Verify cable routing and connector orientation before final assembly. ".repeat(6) + "\nKeep shield bonds local.\nUnicode µ Ω 接続";
  await edit(long); current = await metrics(); assert.ok(current.width > short.width); assert.ok(current.width <= 400); assert.ok(current.height > short.height);
  assert.ok(await evaluate(`(()=>{const e=document.querySelector('.topology-note-editor');return e.scrollHeight<=e.clientHeight+2})()`), "editing text is never clipped");
  await button("Done"); await saved();
  await click('[aria-label="Undo"]'); await saved(); assert.equal((await notes())[0].text, "Check J4");
  await click('[aria-label="Redo"]'); await saved(); assert.equal((await notes())[0].text, long);
  await edit("A".repeat(250)); await button("Done"); await saved(); current = await metrics();
  assert.ok(current.width <= 400); assert.ok(current.textScrollWidth <= current.textWidth + 1, "unbroken text wraps");
  await edit("Check J4"); await button("Done"); await saved(); current = await metrics();
  assert.equal(current.width, short.width); assert.equal(current.height, short.height, "shortening shrinks the sticker");
  await edit("Line 1\nLine 2\nLine 3\n"); await button("Done"); await saved(); assert.ok((await metrics()).height > short.height);
  await edit("Check J4"); await button("Done"); await saved();
  await click('[aria-label="Increase note font size"]'); await saved(); assert.equal((await notes())[0].fontSize, 15);
  await click('[aria-label="Undo"]'); await saved(); assert.equal((await notes())[0].fontSize, 14);
  await click('[aria-label="Redo"]'); await saved(); assert.equal((await notes())[0].fontSize, 15);
  for (let i = 0; i < 9; i++) await click('[aria-label="Increase note font size"]'); await saved();
  current = await metrics(); assert.equal(current.font, "24px"); assert.ok(current.width > short.width); assert.ok(current.height > short.height);
  for (let i = 0; i < 10; i++) await click('[aria-label="Decrease note font size"]'); await saved();
  assert.equal((await metrics()).width, short.width); await click('[aria-label="Note color blue"]'); await saved();
  assert.equal((await notes())[0].color, "blue");
  await click('[aria-label="Undo"]'); await saved(); assert.equal((await notes())[0].color, "yellow");
  await click('[aria-label="Redo"]'); await saved(); assert.equal((await notes())[0].color, "blue");
  const writes = await evaluate("noteWrites"); await edit("Uncommitted text"); await key("Escape"); await new Promise(resolve => setTimeout(resolve, 850));
  assert.equal((await notes())[0].text, "Check J4"); assert.equal(await evaluate("noteWrites"), writes);
  const nativeControlKey = async (key, code, virtual) => {
    await command("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code, modifiers: 2, windowsVirtualKeyCode: virtual, nativeVirtualKeyCode: virtual });
    await command("Input.dispatchKeyEvent", { type: "keyUp", key, code, modifiers: 2, windowsVirtualKeyCode: virtual, nativeVirtualKeyCode: virtual }); await flush();
  };
  await edit("Check J4"); await nativeControlKey("a", "KeyA", 65);
  assert.deepEqual(await evaluate(`(()=>{const e=document.querySelector('.topology-note-editor');return [e.selectionStart,e.selectionEnd]})()`), [0, 8]);
  await command("Input.insertText", { text: "Native edit undo" }); await flush();
  await nativeControlKey("z", "KeyZ", 90); assert.equal(await evaluate(`document.querySelector('.topology-note-editor').value`), "Check J4");
  await key("Escape"); assert.equal(await evaluate("noteWrites"), writes, "native text undo never invokes document undo");
  await edit("Committed by clicking outside\nCheck J4"); await trustedClick('[aria-label="Zoom to fit harness"]'); await saved();
  assert.equal((await notes())[0].text, "Committed by clicking outside\nCheck J4");
  await edit('PRIVATE-STICKY-CONTENT\n<img src=x onerror="window.noteExecuted=true">'); await button("Done"); await saved();
  assert.equal(await evaluate("Boolean(window.noteExecuted)"), false); assert.equal(await evaluate(`!!document.querySelector('.topology-note-text img')`), false);
  assert.equal((await notes())[0].id, first.id);
  const panToNote = async () => { await evaluate(`(()=>{const n=document.querySelector('${article}'),v=document.querySelector('.canvas-scroll'),c=document.querySelector('.canvas'),z=new DOMMatrix(getComputedStyle(c).transform).a;v.scrollLeft=(+n.dataset.noteWorldX- +c.dataset.workspaceMinX)*z-v.clientWidth*.3;v.scrollTop=(+n.dataset.noteWorldY- +c.dataset.workspaceMinY)*z-v.clientHeight*.35})()`); await flush(); };
  const zoomTo = async target => {
    for (let attempt = 0; attempt < 10; attempt++) { const s = await metrics(); if (Math.abs(s.zoom - target) < .0001) return;
      await command("Input.dispatchMouseEvent", { type: "mouseWheel", x: s.viewport.x + s.viewport.width / 2, y: s.viewport.y + s.viewport.height / 2, deltaX: 0, deltaY: -Math.log(target / s.zoom) / .001, modifiers: 2 }); await flush(); }
    throw new Error("Unable to reach zoom " + target);
  };
  const move = async (dx, dy, modifiers) => {
    await panToNote(); const bounds = await evaluate(`document.querySelector('.topology-note-handle').getBoundingClientRect().toJSON()`), x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
    await command("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1, modifiers });
    for (let i = 1; i <= 5; i++) { await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + dx * i / 5, y: y + dy * i / 5, button: "left", buttons: 1, modifiers }); await flush(); }
    return async () => { await command("Input.dispatchMouseEvent", { type: "mouseReleased", x: x + dx, y: y + dy, button: "left", buttons: 0, clickCount: 1, modifiers }); await flush(); await saved(); };
  };
  for (const zoom of [.5, 1, 1.25]) {
    await zoomTo(zoom); const old = (await notes())[0], count = await evaluate("noteWrites"); const release = await move(80, 40, 1);
    await new Promise(resolve => setTimeout(resolve, 750)); assert.equal(await evaluate("noteWrites"), count, "drag preview has no autosave");
    await release(); const moved = (await notes())[0];
    assert.ok(Math.abs(moved.x - old.x - 80 / zoom) < 3); assert.ok(Math.abs(moved.y - old.y - 40 / zoom) < 3);
    assert.equal(await evaluate("noteWrites"), count + 1, "one drag commits once");
    await click('[aria-label="Undo"]'); await saved(); assert.equal((await notes())[0].x, old.x);
    await click('[aria-label="Redo"]'); await saved(); assert.equal((await notes())[0].x, moved.x);
  }
  await zoomTo(1); let release = await move(37, 19, 0); await release(); current = await metrics();
  const step = await evaluate(`+document.querySelector('.canvas').dataset.gridStep`);
  assert.ok(Math.abs(current.x % step) < .00001); assert.ok(Math.abs(current.y % step) < .00001);
  const beforeCancelledDrag = (await notes())[0], cancelWrites = await evaluate("noteWrites");
  release = await move(40, 30, 1); await key("Escape"); await release(); await new Promise(resolve => setTimeout(resolve, 750));
  assert.deepEqual((await notes())[0], beforeCancelledDrag); assert.equal(await evaluate("noteWrites"), cancelWrites);
  await panToNote(); const anchored = (await notes())[0], beforePan = await metrics();
  await evaluate(`document.querySelector('.canvas-scroll').scrollLeft+=${beforePan.scroll.x > 50 ? -50 : 50}`); await flush(); current = await metrics();
  const panDelta = current.scroll.x - beforePan.scroll.x; assert.ok(Math.abs(panDelta) > 0);
  assert.ok(Math.abs(current.rect.x - beforePan.rect.x + panDelta) < 2); assert.deepEqual((await notes())[0], anchored);
  await click('[aria-label="Zoom to fit harness"]'); await flush(); assert.deepEqual((await notes())[0], anchored);
  await choose(); await click('[aria-label="Duplicate sticky note"]'); await saved();
  let pair = await notes(); assert.equal(pair.length, 2); assert.notEqual(pair[0].id, pair[1].id); assert.equal(pair[1].x, pair[0].x + 25); assert.equal(pair[1].y, pair[0].y + 25);
  await click('[aria-label="Undo"]'); await saved(); assert.equal((await notes()).length, 1);
  await click('[aria-label="Redo"]'); await saved(); assert.deepEqual(await notes(), pair);
  await evaluate("window.confirm=()=>false"); await click('[aria-label="Delete sticky note"]'); await flush(); assert.equal((await notes()).length, 2);
  await evaluate("window.confirm=()=>true"); await click('[aria-label="Delete sticky note"]'); await saved(); assert.equal((await notes()).length, 1);
  await click('[aria-label="Undo"]'); await saved(); assert.equal((await notes()).length, 2); await click('[aria-label="Redo"]'); await saved();
  const currentProject = await readProject(); assert.deepEqual(currentProject.components, original.components); assert.deepEqual(currentProject.links, original.links);
  assert.equal(await evaluate("noteWorkerPosts"), 0, "all note operations and undo/redo skip Graphviz");
  const many = structuredClone(currentProject); many.topologyNotes = Array.from({ length: 60 }, (_, index) => ({ ...createTopologyNote(createTopologyNoteId(), { x: index === 0 ? -1800 : 50 + index % 8 * 220, y: index === 0 ? -700 : 50 + Math.floor(index / 8) * 150 }),
    text: `PRIVATE-STICKY-NOTE-${index}\nEngineering reference`, color: ["yellow", "blue", "green", "pink"][index % 4] }));
  const manyPath = join(output, "many-notes.wireform.json"); await writeFile(manyPath, serializeProjectFile(many)); await load(manyPath);
  await waitFor(`document.querySelectorAll('${article}').length===60`, "60 notes"); await saved(); await flush();
  assert.ok(await evaluate(`+document.querySelector('.canvas').dataset.workspaceMinX < -1800`));
  await click('[aria-label="Zoom to fit harness"]'); await flush(); const beforeResize = await notes();
  await command("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false }); await flush(); assert.deepEqual(await notes(), beforeResize);
  await command("Emulation.setDeviceMetricsOverride", { width: 1700, height: 1050, deviceScaleFactor: 1, mobile: false }); await flush();
  await new Promise(resolve => setTimeout(resolve, 800)); assert.equal(await evaluate("noteWorkerPosts"), 0);
  const screenshot = await command("Page.captureScreenshot", { format: "png" }); await writeFile(join(output, "topology-sticky-notes.png"), Buffer.from(screenshot.data, "base64"));
  const final = await readProject(), reopenPath = join(output, "notes-reopened.wireform.json"); await writeFile(reopenPath, serializeProjectFile(final)); await load(reopenPath); await saved();
  assert.deepEqual((await readProject()).topologyNotes, final.topologyNotes);
  const downloaded = async filename => { for (let attempt = 0; attempt < 400; attempt++) { try { return await readFile(join(output, filename)); } catch { await new Promise(resolve => setTimeout(resolve, 100)); } } throw new Error("Not downloaded: " + filename); };
  await click('[aria-label="Save WireForm project"]'); const native = JSON.parse((await downloaded('topology-sticky-notes.wireform.json')).toString()); assert.equal(native.project.topologyNotes.length, 60);
  await click('[aria-label="Report export options"]'); const checkbox = '.report-export-settings input[type="checkbox"]'; if (!await evaluate(`document.querySelector('${checkbox}').checked`)) await click(checkbox); await click('[aria-label="Report export options"]');
  await click('[aria-label="Export HTML report"]'); const reportName = htmlReportFilenameForTitle(final.title), html = (await downloaded(reportName)).toString();
  assert.ok(!html.includes("PRIVATE-STICKY")); assert.ok(html.includes("Public Harness Notes")); assert.ok(html.includes('id="harness-schematic"'));
  await click('[aria-label="Export PDF report"]'); const pdfBytes = await downloaded(reportName.replace(/\.html$/, '.pdf'));
  const { DOMMatrix, ImageData, Path2D } = await import("@napi-rs/canvas"); Object.assign(globalThis, { DOMMatrix, ImageData, Path2D });
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(pdfBytes), isEvalSupported: false, standardFontDataUrl: resolve('node_modules/pdfjs-dist/standard_fonts') + '/' });
  const pdf = await task.promise, texts = []; for (let i = 1; i <= pdf.numPages; i++) texts.push((await (await pdf.getPage(i)).getTextContent()).items.map(item => item.str).join(' ')); await task.destroy();
  assert.ok(!texts.join(' ').includes('PRIVATE-STICKY')); assert.ok(texts.join(' ').includes('Public Harness Notes'));
  await click('[aria-label="Export BOM CSV"]'); assert.ok(!(await downloaded(bomFilenameForTitle(final.title))).toString().includes('PRIVATE-STICKY'));
  await evaluate(`[...document.querySelectorAll('.top-actions button')].find(button=>button.textContent.includes('Download YAML')).click()`);
  assert.ok(!(await downloaded('topology-sticky-notes.yml')).toString().includes('PRIVATE-STICKY'));
  await click('[aria-label="Export Onshape CSV"]');
  const acknowledgement = '.onshape-export-modal input[type="checkbox"]'; if (await evaluate(`!!document.querySelector('${acknowledgement}')`)) await click(acknowledgement);
  assert.equal(await evaluate(`document.querySelector('.onshape-export-modal .modal-footer .primary-button').disabled`), false);
  await click('.onshape-export-modal .modal-footer .primary-button'); assert.ok(!(await downloaded(onshapeCsvFilenameForTitle(final.title))).toString().includes('PRIVATE-STICKY'));
  assert.deepEqual(exceptions, []);
  console.log(JSON.stringify({ result: 'passed', notes: 60, verified: ['draft cancellation', 'viewport-center creation', 'actual intrinsic sizing/growing/shrinking', 'word/long-string/multiline wrapping', 'font sizing', 'color', 'plain-text safety', 'native textarea undo', 'commit on outside click', 'drag at 50/100/125% and Alt bypass', 'grid snapping', 'one drag/one undo/autosave', 'pan/wheel/fit/resize stability', 'duplicate/delete/cancel/undo/redo', '60 measured notes/dynamic bounds', 'zero Graphviz renders', 'native save/reopen', 'actual HTML/PDF/BOM/Onshape/WireViz isolation'], output }, null, 2));
}
