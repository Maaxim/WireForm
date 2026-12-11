import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createEmptyProject, makeComponent, serializeProjectFile } from "../app/model.ts";
import { pdfReportFilenameForTitle } from "../app/pdf-report.ts";
import { formatTwistPitch } from "../app/twist-pitch.ts";
import { createTwistedPair, bundleConductorMember, wireMember } from "../app/twisted-pair.ts";

export async function runTwistPitchChecks({
  evaluate, click, load, saved, readProject, waitFor, setValue, openEditor, tab, begin, save, flush, output, exceptions,
}) {
  const project = createEmptyProject(`Twist pitch verification ${Date.now()}`);
  const wires = [1, 2, 3].map(index => makeComponent("wire", index, `wire-${index}`));
  const bundle = makeComponent("bundle", 4, "bundle");
  bundle.designator = "B1";
  project.components = [...wires, bundle];
  const standalone = createTwistedPair(project, wires.slice(0, 2).map(wire => wireMember(wire.id)));
  project.twistedPairs.push({ ...standalone, twistPitchMm: 15 });
  const bundled = createTwistedPair(project, bundle.conductorIds.slice(0, 2).map(id => bundleConductorMember(bundle.id, id)));
  project.twistedPairs.push({ ...bundled, twistPitch: { mode: "nominal", value: 60 } });
  const path = join(output, "twist-pitch.wireform.json");
  await writeFile(path, serializeProjectFile(project));
  await load(path);

  const clickText = async (container, label) => {
    assert.ok(await evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(container + " button")})).some(button => {
      if (button.textContent.trim() !== ${JSON.stringify(label)} || button.disabled) return false;
      button.click();
      return true;
    })`), label);
    await flush();
  };
  const pitches = async () => (await readProject()).twistedPairs.map(pair => formatTwistPitch(pair.twistPitch));
  const cells = (selector = "") => evaluate(`[...document.querySelectorAll('td[data-property="twistPitch"]${selector}')].map(cell => cell.textContent.trim())`);
  await click('[data-testid="node-W1"]');
  await openEditor();
  await tab("Conductors");
  assert.deepEqual(await cells('[data-component-id="wire-2"]'), ["15"]);
  assert.ok(await evaluate(`document.querySelector('td[data-property="twistPitch"][data-component-id="wire-3"]').getAttribute('aria-readonly') === 'true'`));
  await begin("wire-1", "twistPitch");
  const singleInput = '.property-cell-editor [aria-label="Twist pitch (mm)"]';
  await setValue(singleInput, "0");
  assert.equal(await evaluate(`document.querySelector('${singleInput}').getAttribute('aria-invalid')`), "true");
  await click('.property-cell-editor button[type="submit"]');
  assert.deepEqual(await pitches(), ["15", "60"]);
  await setValue(singleInput, "21.875-23.5");
  await save();
  await saved();
  assert.deepEqual(await cells('[data-component-id="wire-2"]'), ["21.875–23.5"]);
  await click('[aria-label="Close Property Editor"]');
  const inspector = ".inspector-panel .twist-pitch-editor";
  const mode = `${inspector} select`;
  const nominal = `${inspector} [aria-label="Twist pitch (mm)"]`;
  const minimum = `${inspector} [aria-label="Minimum (mm)"]`;
  const maximum = `${inspector} [aria-label="Maximum (mm)"]`;
  const value = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).value`);
  assert.equal(await value(mode), "range");
  assert.equal(await value(minimum), "21.875");
  assert.equal(await value(maximum), "23.5");
  assert.ok(await evaluate(`(() => {
    const min = document.querySelector(${JSON.stringify(minimum)}).getBoundingClientRect();
    const max = document.querySelector(${JSON.stringify(maximum)}).getBoundingClientRect();
    return min.top === max.top && min.right < max.left && min.width === max.width;
  })()`), "range bounds align side by side");
  await setValue(maximum, "20");
  assert.match(await evaluate(`document.querySelector('${inspector} [role="alert"]').textContent`), /at least the minimum/);
  assert.deepEqual(await pitches(), ["21.875–23.5", "60"]);
  await setValue(mode, "nominal");
  assert.equal(await value(nominal), "");
  assert.deepEqual(await pitches(), ["21.875–23.5", "60"]);
  await setValue(nominal, "24.125");
  await saved();
  assert.deepEqual(await pitches(), ["24.125", "60"]);
  await setValue(mode, "range");
  await setValue(minimum, "24.5");
  assert.deepEqual(await pitches(), ["24.125", "60"]);
  await setValue(maximum, "27.75");
  await saved();
  assert.deepEqual(await pitches(), ["24.5–27.75", "60"]);
  await setValue(mode, "unspecified");
  await saved();
  assert.deepEqual(await pitches(), ["", "60"]);

  await openEditor();
  await tab("Conductors");
  await click('.property-editor-table thead input[type="checkbox"]');
  const start = () => clickText(".property-selection-toolbar", "Edit Selected");
  const action = '[aria-label="Action for Twist pitch (mm)"]';
  const apply = async () => {
    await clickText(".property-bulk-modal", "Preview Changes");
    const labels = await evaluate(`[...document.querySelectorAll('.property-preview-table tbody tr')].map(row => row.cells[0].textContent)`);
    assert.deepEqual(labels.sort(), ["TP1", "TP2"]);
    await clickText(".property-bulk-modal", "Apply 2 Changes");
    await saved();
  };
  await start();
  await setValue(action, "set");
  await setValue('[data-bulk-property="twistPitch"] [aria-label="Twist pitch (mm)"]', "42.125 - 46.25");
  await apply();
  assert.deepEqual(await pitches(), ["42.125–46.25", "42.125–46.25"]);
  await click('[aria-label="Undo property change"]');
  await saved();
  assert.deepEqual(await pitches(), ["", "60"]);
  await click('[aria-label="Redo property change"]');
  await saved();
  assert.deepEqual(await pitches(), ["42.125–46.25", "42.125–46.25"]);
  await start();
  await setValue(action, "clear");
  await apply();
  assert.deepEqual(await pitches(), ["", ""]);
  await click('[aria-label="Undo property change"]');
  await saved();
  assert.deepEqual(await pitches(), ["42.125–46.25", "42.125–46.25"]);
  await click('[aria-label="Close Property Editor"]');
  await click('[aria-label="Report export options"]');
  await clickText(".report-export-settings", "Preview PDF");
  await waitFor(`document.querySelector('[data-testid="pdf-report-preview"] [data-page="1"] canvas')?.dataset.rendered === 'true'`, "PDF preview draws the updated report");
  await clickText('[data-testid="pdf-report-preview"]', "Download PDF");
  const pdfPath = join(output, pdfReportFilenameForTitle(project.title));
  let bytes;
  for (let attempt = 0; attempt < 50; attempt++) {
    try { bytes = await readFile(pdfPath); break; }
    catch (error) {
      if (error.code !== "ENOENT") throw error;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  assert.ok(bytes, "the preview's PDF was downloaded");
  const loading = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
  try {
    const pdf = await loading.promise;
    const pages = await Promise.all(Array.from({ length: pdf.numPages }, async (_, index) => {
      const page = await pdf.getPage(index + 1);
      return (await page.getTextContent()).items.map(item => item.str).join(" ");
    }));
    assert.ok(pages.some(page => page.includes("42.125–46.25 mm")), "the rendered PDF retains the displayed range and units");
  } finally { await loading.destroy(); }
  assert.deepEqual(exceptions, []);
  console.log("Twist pitch cell editing, shared bulk changes, undo/redo, and PDF preview verified.");
}
