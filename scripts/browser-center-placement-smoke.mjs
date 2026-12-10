// Production-browser check via browser-property-editor-smoke.mjs --center-placement.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { makeComponent, serializeProjectFile } from "../app/model.ts";
import { schematicAssemblyFixture } from "../tests/fixtures/schematic-assemblies.mjs";
import { buildHarnessSchematicScene } from "../app/schematic-scene.ts";
import { htmlReportFilenameForTitle } from "../app/html-report.ts";

export async function runCenterPlacementChecks({ command, evaluate, click, load, saved, readProject, waitFor, setValue, flush, output, exceptions }) {
  const project = schematicAssemblyFixture();
  project.title = "Center placement verification";
  const cable = project.components.find(node => node.id === "c1"); cable.length = "600 mm";
  cable.additionalComponents = [{ id: "ferrite", type: "Ferrite", qty: 1, placement: { scope: "cable", end: "from", offsetMm: 30, pieceLengthMm: 100 } }];
  for (const [kind, designator] of [["wire", "W1"], ["bundle", "B1"]]) {
    const owner = makeComponent(kind, 2, designator); owner.designator = designator; owner.length = "600 mm";
    owner.additionalComponents = [{ id: `${kind}-label`, type: "Wire label", placement: { scope: "termination" } }];
    project.components.push(owner);
  }
  const path = join(output, "center-placement.wireform.json"); await writeFile(path, serializeProjectFile(project)); await load(path);
  const field = label => `.inspector-panel label.field[data-center-field="${label}"]`;
  const tagFields = async () => evaluate(`document.querySelectorAll('.inspector-panel label.field').forEach(e=>e.dataset.centerField=e.querySelector(':scope > span')?.childNodes[0]?.textContent.trim())`);
  const select = async id => {
    await click(`[data-testid="node-${id}"]`);
    await evaluate(`document.querySelector('.additional-component-row').open=true`); await flush(); await tagFields();
  };
  for (const id of ["C1", "W1", "B1"]) {
    await select(id);
    const options = await evaluate(`[...document.querySelector(${JSON.stringify(`${field("Position")} select`)}).options].map(e=>e.textContent)`);
    assert.ok(options.includes("Centred")); assert.ok(options.includes("From")); assert.ok(options.includes("Both ends"));
    await setValue(`${field("Position")} select`, "center"); await saved(); await tagFields();
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(`${field("Offset from end")} input`)})`), null);
    assert.match(await evaluate(`document.querySelector('.additional-advanced [role="status"]').textContent`), /Centred \(300 mm\)/);
    let owner = (await readProject()).components.find(node => node.designator === id);
    assert.equal(owner.additionalComponents[0].placement.end, "center");
    assert.notEqual(owner.additionalComponents[0].placement.scope, "termination", "Centred exits termination scope");
    assert.equal(owner.additionalComponents[0].placement.offsetMm, undefined);
    await setValue(`${field(id === "B1" ? "Default length" : "Length")} input`, "800 mm"); await saved();
    assert.match(await evaluate(`document.querySelector('.additional-advanced [role="status"]').textContent`), /Centred \(400 mm\)/);
    owner = (await readProject()).components.find(node => node.designator === id);
    assert.equal(owner.additionalComponents[0].placement.end, "center"); assert.equal(owner.additionalComponents[0].placement.offsetMm, undefined);
  }
  await select("C1"); await setValue(`${field("Position")} select`, "to"); await saved(); await tagFields();
  assert.ok(await evaluate(`!!document.querySelector(${JSON.stringify(`${field("Offset from end")} input`)})`));
  await setValue(`${field("Position")} select`, "center"); await saved(); await tagFields();
  await setValue(`${field("Length")} input`, ""); await saved();
  assert.match(await evaluate(`document.querySelector('.additional-advanced [role="status"]').textContent`), /unresolved/);
  await setValue(`${field("Length")} input`, "1000 mm"); await saved();
  const current = await readProject(), scene = buildHarnessSchematicScene(current), annotation = scene.annotations.find(row => row.sourceComponentId === "ferrite");
  assert.equal(annotation.presentation.positionOnPath, .5); assert.match(annotation.target, /Centred \(500 mm\)/);
  await click('.canvas-section .harness-view-tabs button:nth-child(2)');
  await waitFor(`document.querySelector('[data-schematic-annotation]')`, "centered schematic marker");
  assert.ok(await evaluate(`[...document.querySelectorAll('[data-schematic-annotation] title')].some(e=>e.textContent.includes('Centred (500 mm)'))`));
  await evaluate(`window.centerWrites=0;const original=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(v,k){if(k==='project-autosave')centerWrites++;return original.apply(this,arguments)}`);
  const marker = await evaluate(`([...document.querySelectorAll('[data-schematic-annotation]')].find(e=>e.dataset.schematicAnnotation===${JSON.stringify(annotation.id)}).querySelector(':scope > rect')).getBoundingClientRect().toJSON()`);
  const transform = await evaluate(`document.querySelector('.schematic-world').getAttribute('transform')`);
  const pointer = { x: marker.x + marker.width / 2, y: marker.y + marker.height / 2 };
  await command("Input.dispatchMouseEvent", { type: "mousePressed", ...pointer, button: "left", buttons: 1, clickCount: 1 });
  await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: pointer.x + 50, y: pointer.y + 10, button: "left", buttons: 1 });
  await command("Input.dispatchMouseEvent", { type: "mouseReleased", x: pointer.x + 50, y: pointer.y + 10, button: "left", buttons: 0, clickCount: 1 });
  await flush(); await new Promise(resolve => setTimeout(resolve, 900)); assert.equal(await evaluate("centerWrites"), 0);
  assert.equal(await evaluate(`document.querySelector('.schematic-world').getAttribute('transform')`), transform, "dragging a constrained marker does not pan the viewport");
  const screenshot = await command("Page.captureScreenshot", { format: "png" }); await writeFile(join(output, "center-placement.png"), Buffer.from(screenshot.data, "base64"));
  const savedPath = join(output, "center-reopened.wireform.json"); await writeFile(savedPath, serializeProjectFile(current));
  await load(savedPath); assert.deepEqual((await readProject()).components, current.components);
  const download = async filename => {
    for (let attempt = 0; attempt < 400; attempt++) {
      try { return await readFile(join(output, filename)); } catch { await new Promise(resolve => setTimeout(resolve, 100)); }
    }
    throw new Error(`Report not downloaded: ${filename}`);
  };
  await click('[aria-label="Report export options"]');
  const checkbox = '.report-export-settings input[type="checkbox"]';
  if (!await evaluate(`document.querySelector('${checkbox}').checked`)) await click(checkbox);
  await click('[aria-label="Report export options"]');
  await click('[aria-label="Export HTML report"]');
  const filename = htmlReportFilenameForTitle(project.title), html = (await download(filename)).toString();
  assert.ok(html.includes('id="harness-schematic"')); assert.ok(html.includes("Centred (500 mm)"));
  await click('[aria-label="Report export options"]');
  await evaluate(`[...document.querySelectorAll('.report-export-actions button')].find(button => button.textContent.trim() === 'Preview PDF').click()`);
  const preview = '[data-testid="pdf-report-preview"]';
  await waitFor(`document.querySelector('${preview} [data-page="1"] canvas[data-rendered=true]')`, "PDF preview renders");
  await evaluate(`[...document.querySelectorAll('${preview} header button')].find(button => button.textContent.trim() === 'Download PDF').click()`);
  const pdfBytes = await download(filename.replace(/\.html$/, ".pdf"));
  const { DOMMatrix, ImageData, Path2D } = await import("@napi-rs/canvas"); Object.assign(globalThis, { DOMMatrix, ImageData, Path2D });
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(pdfBytes), isEvalSupported: false, standardFontDataUrl: resolve("node_modules/pdfjs-dist/standard_fonts") + "/" });
  const pdf = await task.promise, texts = [];
  for (let page = 1; page <= pdf.numPages; page++) texts.push((await (await pdf.getPage(page)).getTextContent()).items.map(item => item.str).join(" "));
  assert.ok(texts.join(" ").includes("Centred (500 mm)")); await task.destroy();
  assert.deepEqual(exceptions, []);
  console.log(JSON.stringify({ result: "passed", verified: ["Centred dropdown for cable/wire/bundle", "termination scope transition", "offset hidden", "dynamic parent length", "unresolved missing length", "existing end modes", "schematic midpoint", "constrained marker drag", "native reopen", "no derived autosave", "HTML export and PDF preview download"], output }, null, 2));
}
