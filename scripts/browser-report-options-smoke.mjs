// Run via browser-property-editor-smoke.mjs --report-options.
import assert from "node:assert/strict";
import { readFile, rename, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { schematicAssemblyFixture } from "../tests/fixtures/schematic-assemblies.mjs";
import { repairProjectConductorUuids, serializeProjectFile } from "../app/model.ts";
import { htmlReportFilenameForTitle } from "../app/html-report.ts";

export async function runReportOptionChecks({ evaluate, click, load, saved, readProject, output, exceptions }) {
  const project = schematicAssemblyFixture(); repairProjectConductorUuids(project);
  const fixture = join(output, "report-options.wireform.json"); await writeFile(fixture, serializeProjectFile(project)); await load(fixture); await saved();
  const original = await readProject();
  await evaluate(`window.reportPreferenceWrites=0;const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(v,k){if(k==='project-autosave')reportPreferenceWrites++;return put.apply(this,arguments)}`);
  const settings = '[aria-label="Report export options"]', checkbox = '.report-export-settings input[type="checkbox"]';
  await click(settings); assert.equal(await evaluate(`document.querySelector(${JSON.stringify(checkbox)}).checked`), false, "new session defaults off");
  await click(settings); await click(settings);
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(checkbox)}).checked`), false, "checkbox survives closing and reopening settings");
  await click(settings);
  const files = async (filename) => {
    const path = join(output, filename);
    for (let attempt = 0; attempt < 400; attempt++) { try { return { path, bytes: await readFile(path) }; } catch { await new Promise(resolve => setTimeout(resolve, 100)); } }
    throw new Error(`Report not downloaded: ${filename}; ${await evaluate("document.querySelector('.notice-bar').textContent")}`);
  };
  const { DOMMatrix, ImageData, Path2D } = await import("@napi-rs/canvas"); Object.assign(globalThis, { DOMMatrix, ImageData, Path2D });
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const inspectPdf = async bytes => {
    const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, standardFontDataUrl: resolve("node_modules/pdfjs-dist/standard_fonts") + "/" });
    const pdf = await task.promise, texts = [];
    for (let page = 1; page <= pdf.numPages; page++) texts.push((await (await pdf.getPage(page)).getTextContent()).items.map(item => item.str).join(" "));
    const result = { pages: pdf.numPages, texts }; await task.destroy(); return result;
  };
  const htmlFilename = htmlReportFilenameForTitle(project.title), pdfFilename = htmlFilename.replace(/\.html$/, ".pdf");
  await click('[aria-label="Export HTML report"]');
  let file = await files(htmlFilename); const disabledHtml = file.bytes.toString();
  assert.ok(!disabledHtml.includes('id="harness-schematic"')); assert.ok(!disabledHtml.includes('href="#harness-schematic"'));
  assert.ok(disabledHtml.includes('id="connection-mapping"')); await rename(file.path, join(output, "schematic-disabled.html"));
  await click('[aria-label="Export PDF report"]'); file = await files(pdfFilename); const disabledPdf = await inspectPdf(file.bytes);
  assert.ok(!disabledPdf.texts.join(" ").includes("Harness Schematic"));
  const header = `${project.title} — Wiring Harness Report — Rev ${project.revision}`;
  for (const text of disabledPdf.texts) assert.ok(text.replaceAll(header, "").replace(/WireForm|Page\s+\d+\s*\/\s*\d+/g, "").trim().length > 10, "disabled report has no header/footer-only blank pages");
  await rename(file.path, join(output, "schematic-disabled.pdf"));
  await click(settings); assert.equal(await evaluate(`document.querySelector(${JSON.stringify(checkbox)}).checked`), false, "shared choice retained after both exports");
  await click(checkbox); await click(settings);
  await click('[aria-label="Export HTML report"]'); file = await files(htmlFilename); assert.ok(file.bytes.toString().includes('id="harness-schematic"')); await rename(file.path, join(output, "schematic-enabled.html"));
  await click('[aria-label="Export PDF report"]'); file = await files(pdfFilename); const enabledPdf = await inspectPdf(file.bytes);
  assert.ok(enabledPdf.texts.join(" ").includes("Harness Schematic")); assert.ok(enabledPdf.pages > disabledPdf.pages, "schematic pages are truly omitted, not left blank");
  await rename(file.path, join(output, "schematic-enabled.pdf"));
  await click(settings); assert.equal(await evaluate(`document.querySelector(${JSON.stringify(checkbox)}).checked`), true, "explicit enabled selection survives both exports"); await click(settings);
  await new Promise(resolve => setTimeout(resolve, 850));
  assert.equal(await evaluate("reportPreferenceWrites"), 0, "changing export settings does not autosave the harness");
  assert.deepEqual(await readProject(), original); assert.deepEqual(exceptions, []);
  console.log(JSON.stringify({ result: "passed", disabledPages: disabledPdf.pages, enabledPages: enabledPdf.pages,
    verified: ["default disabled", "explicit false/true retained across settings reopening and both exports", "shared HTML/PDF option", "actual enabled/disabled downloads", "no blank PDF pages", "no project/autosave changes"], output }, null, 2));
}
