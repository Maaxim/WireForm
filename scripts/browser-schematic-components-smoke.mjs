// Invoked by browser-property-editor-smoke.mjs --schematic-components.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { schematicAssemblyFixture } from "../tests/fixtures/schematic-assemblies.mjs";
import { serializeProjectFile } from "../app/model.ts";
import { buildHarnessSchematicScene, renderSchematicSvg } from "../app/schematic-scene.ts";
import { htmlReportFilenameForTitle } from "../app/html-report.ts";

export async function runSchematicComponentChecks({ command, evaluate, click, load, saved, readProject, waitFor, flush, output, exceptions }) {
  const project = schematicAssemblyFixture(); project.components.find(node => node.id === "c1").additionalComponents = [project.components.find(node => node.id === "c1").additionalComponents[0]];
  const path = join(output, "components.wireform.json"); await writeFile(path, serializeProjectFile(project)); await load(path);
  const original = await readProject();
  await click('.canvas-section .harness-view-tabs button:nth-child(2)'); await flush();
  await waitFor(`document.querySelectorAll('[data-schematic-annotation]').length===2`, "assembly markers");
  const beforeScene = buildHarnessSchematicScene(original), ferrite = beforeScene.annotations.find(row => row.sourceComponentId === "ferrite");
  assert.equal(await evaluate(`document.querySelectorAll('[data-schematic-annotation]').length`), 2);
  assert.equal(ferrite.inline, true);
  const scale = await evaluate(`+document.querySelector('.schematic-world').dataset.zoom`);
  const drag = async (expression, dx, dy) => {
    const rect = await evaluate(`(${expression}).getBoundingClientRect().toJSON()`);
    const start = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    await command("Input.dispatchMouseEvent", { type: "mousePressed", ...start, button: "left", buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 6; i++) await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: start.x + dx * i / 6, y: start.y + dy * i / 6, button: "left", buttons: 1 });
    await command("Input.dispatchMouseEvent", { type: "mouseReleased", x: start.x + dx, y: start.y + dy, button: "left", buttons: 0, clickCount: 1 }); await flush(); await saved();
  };
  const entity = `[...document.querySelectorAll('[data-schematic-annotation]')].find(e=>e.dataset.schematicAnnotation===${JSON.stringify(ferrite.id)})`;
  await drag(`${entity}.querySelector(':scope > rect')`, -35, 0);
  let current = await readProject();
  assert.ok(current.schematicLayout?.componentPresentation?.[ferrite.id], "marker drag commits presentation");
  const markerLayout = current.schematicLayout; const marker = buildHarnessSchematicScene(current).annotations.find(row => row.id === ferrite.id);
  assert.ok(marker.presentation.positionOnPath < ferrite.presentation.positionOnPath);
  await drag(`${entity}.querySelector('[data-component-adjust="label"]')`, 50, -35);
  current = await readProject(); const labelLayout = current.schematicLayout;
  assert.ok(Math.abs(labelLayout.componentPresentation[ferrite.id].labelOffset.x - marker.presentation.labelOffset.x - 50 / scale) < .01);
  assert.deepEqual(current.components, original.components); assert.deepEqual(current.links, original.links);
  await click('[aria-label="Undo schematic layout"]'); await saved(); assert.deepEqual((await readProject()).schematicLayout, markerLayout);
  await click('[aria-label="Redo schematic layout"]'); await saved(); assert.deepEqual((await readProject()).schematicLayout, labelLayout);
  await drag(`document.querySelector('[data-schematic-connector="j2"] rect')`, 70, 25);
  current = await readProject(); assert.deepEqual(current.schematicLayout.componentPresentation, labelLayout.componentPresentation);
  assert.deepEqual(current.components, original.components);
  await evaluate(`window.overlayWrites=0;const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(v,k){if(k==='project-autosave')overlayWrites++;return put.apply(this,arguments)}`);
  const toggle = `document.querySelector('.schematic-component-toggle input')`;
  await evaluate(`${toggle}.click()`); await flush(); assert.equal(await evaluate(`document.querySelectorAll('[data-schematic-annotation]').length`), 0);
  await evaluate(`${toggle}.click()`); await flush(); assert.equal(await evaluate(`document.querySelectorAll('[data-schematic-annotation]').length`), 2);
  await new Promise(resolve => setTimeout(resolve, 850)); assert.equal(await evaluate("overlayWrites"), 0);
  await click('[aria-label="Save WireForm project"]');
  const nativePath = join(output, "simple-schematic-assembly.wireform.json");
  for (let i = 0; i < 200; i++) { try { await readFile(nativePath); break; } catch { await new Promise(resolve => setTimeout(resolve, 100)); } }
  await load(nativePath); await click('.canvas-section .harness-view-tabs button:nth-child(2)'); await flush();
  assert.deepEqual((await readProject()).schematicLayout, current.schematicLayout);
  const screenshot = await command("Page.captureScreenshot", { format: "png" }); await writeFile(join(output, "schematic-component-adjustments.png"), Buffer.from(screenshot.data, "base64"));
  const branched = schematicAssemblyFixture(true), branchPath = join(output, "components-branched.wireform.json");
  // Incomplete placement produces an unplaced callout without bypassing the
  // existing export blocker for an explicitly invalid conductor reference.
  branched.components.find(node => node.id === "c1").additionalComponents.find(item => item.id === "missing").placement.wireIds = [];
  await writeFile(branchPath, serializeProjectFile(branched)); await load(branchPath);
  await click('.canvas-section .harness-view-tabs button:nth-child(2)'); await flush();
  assert.equal(await evaluate(`document.querySelectorAll('[data-schematic-annotation]').length`), 9);
  assert.ok(await evaluate(`document.querySelector('.schematic-footer').textContent.includes('Unplaced components') && document.querySelector('.schematic-footer').textContent.includes('MISSING')`));
  await click('[aria-label="Report export options"]');
  if (!await evaluate(`document.querySelector('.report-export-settings input[type="checkbox"]').checked`)) await click('.report-export-settings input[type="checkbox"]');
  await click('[aria-label="Report export options"]');
  await click('[aria-label="Export HTML report"]');
  assert.ok(!await evaluate(`document.querySelector('.notice-bar').textContent.includes('Resolve validation errors')`), "normal report validation remains in effect");
  const htmlPath = join(output, htmlReportFilenameForTitle(branched.title)); let html;
  for (let i = 0; i < 300; i++) { try { html = await readFile(htmlPath, "utf8"); break; } catch { await new Promise(resolve => setTimeout(resolve, 100)); } }
  const actual = await readProject(); assert.ok(html?.includes(renderSchematicSvg(buildHarnessSchematicScene(actual))), "UI HTML download includes the same shared scene");
  assert.ok(html.includes("Unplaced Components")); assert.ok(!html.includes("data-component-adjust"));
  await click('[aria-label="Export PDF report"]'); const pdfPath = htmlPath.replace(/\.html$/, ".pdf"); let pdf;
  for (let i = 0; i < 300; i++) { try { pdf = await readFile(pdfPath); break; } catch { await new Promise(resolve => setTimeout(resolve, 100)); } }
  assert.equal(pdf?.subarray(0, 5).toString(), "%PDF-");
  await command("Emulation.setDeviceMetricsOverride", { width: 900, height: 800, deviceScaleFactor: 1, mobile: false });
  await command("Page.navigate", { url: pathToFileURL(htmlPath).href });
  await waitFor(`document.querySelector('.schematic-report-diagram svg')`, "offline HTML schematic");
  const fittedWidth = await evaluate(`document.querySelector('.schematic-report-diagram svg').getBoundingClientRect().width`);
  await click('#schematic-full-size');
  assert.ok(await evaluate(`document.querySelector('.schematic-report-diagram svg').getBoundingClientRect().width`) >= fittedWidth, "script-free full-size SVG view remains scrollable");
  assert.equal(await evaluate(`document.scripts.length`), 0);
  assert.deepEqual(exceptions, []);
  console.log(JSON.stringify({ result: "passed", verified: ["one marker per source", "on-path drag", "label offset drag", "undo/redo", "connector-following anchors", "transient visibility toggle", "native save/reload", "unplaced list", "shared HTML download", "PDF download", "offline HTML/full-size view"], output }, null, 2));
}
