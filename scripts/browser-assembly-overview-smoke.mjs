import assert from "node:assert/strict";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { htmlReportFilenameForTitle } from "../app/html-report.ts";
import { createEmptyProject, makeComponent, serializeProjectFile } from "../app/model.ts";
import { pdfReportFilenameForTitle } from "../app/pdf-report.ts";
import { purchasedAssemblyFixture } from "../tests/fixtures/purchased-assemblies.mjs";

export async function runAssemblyOverviewChecks({ command, evaluate, click, load, saved, readProject, waitFor,
  setValue, begin, save, flush, output, exceptions }) {
  const project = purchasedAssemblyFixture("bundle");
  project.title = `Assembly Overview ${Date.now()}`;
  project.twistedPairs[0].twistPitch = { mode: "range", min: 22.5, max: 27.5 };
  project.components.find(node => node.id === "c1").additionalComponents[0].comments = "Verify ferrite orientation\nBefore acceptance.";
  const writeProject = async (project, name) => {
    const file = join(output, name);
    await writeFile(file, serializeProjectFile(project));
    await load(file);
  };
  await writeProject(project, "assembly-overview.wireform.json");
  const original = await readProject();
  const overview = '.assembly-overview:not([hidden])';
  const clickText = async (container, label) => {
    assert.ok(await evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(container + " button")})).some(button => {
      if (button.textContent.trim() !== ${JSON.stringify(label)} || button.disabled) return false;
      button.click();
      return true;
    })`), label);
    await flush();
  };
  const open = () => clickText(".canvas-section:not([hidden]) .harness-view-tabs", "Assembly Overview");
  const rows = () => evaluate(`Array.from(document.querySelectorAll('${overview} tbody [data-component-id]'), row => row.dataset.componentId)`);
  const component = id => `${overview} [data-component-id="${id}"]`;
  await checkReportExports({ project, output, evaluate, click, clickText, waitFor, flush });
  await open();
  assert.deepEqual(await rows(), ["j3", "j4", "c2", "c1"]);
  await click(`${overview} [aria-label="Expand J3"]`);
  assert.match(await evaluate(`document.querySelector('${overview} tbody').textContent`), /NORMAL-CONTACT2 pcs/);
  await click(`${overview} [aria-label="Expand Crimp contact"]`);
  assert.match(await evaluate(`document.querySelector('${overview} tbody').textContent`), /Pin 1/);

  await setValue('[aria-label="Search assembly"]', "FERRITE ORIENTATION");
  assert.deepEqual(await rows(), ["c1"]);
  assert.match(await evaluate(`document.querySelector('${overview} tbody').textContent`), /C1[\s\S]*Additional components[\s\S]*Ferrite/);
  await setValue('[aria-label="Search assembly"]', "");
  assert.ok(await evaluate(`Boolean(document.querySelector('${overview} [aria-label="Collapse Crimp contact"]'))`));
  await setValue('[aria-label="Assembly component type"]', "purchased");
  assert.deepEqual(await rows(), ["c1"]);
  await click(`${overview} [aria-label="Expand C1"]`);
  assert.match(await evaluate(`document.querySelector('${overview} tbody').textContent`), /22\.5–27\.5 mm/);
  await click(`${overview} [aria-label="Expand Factory-included connectors"]`);
  assert.deepEqual(await rows(), ["c1", "j1", "j2"]);
  assert.match(await evaluate(`document.querySelector('${component("j1")}').textContent`), /Factory included/);
  await setValue('[aria-label="Assembly component type"]', "");
  await clickText(component("j3"), "C2");
  assert.ok(await evaluate(`document.querySelector('${component("c2")}').dataset.selected`));
  assert.deepEqual(await readProject(), original, "selection, search, boxes and navigation are read-only");

  await clickText(`${overview} .assembly-selection`, "Show in Property Editor");
  assert.equal(await evaluate(`document.querySelector('[aria-label="Filter value"]').value`), "value:C2");
  await begin("c2", "mpn");
  await setValue('.property-cell-editor [aria-label="Cell value"]', "C2-UPDATED");
  await save();
  await saved();
  await click('[aria-label="Close Property Editor"]');
  assert.match(await evaluate(`document.querySelector('${component("c2")}').textContent`), /C2-UPDATED/);
  assert.ok(await evaluate(`Boolean(document.querySelector('${overview} [aria-label="Collapse Factory-included connectors"]'))`));
  await click(`${component("c2")} button[title^="Locate BOM item"]`);
  assert.match(await evaluate(`document.querySelector('.bom-preview-table [data-located-item="true"]').textContent`), /C2-UPDATED/);
  await clickText('[aria-label="Bill of Materials preview"]', "Close");
  await clickText(`${overview} .assembly-selection`, "Show in Harness Topology");
  assert.equal(await evaluate(`document.querySelector('.inspector-heading h2').textContent.trim()`), "C2");
  await open();
  await clickText(`${overview} .assembly-selection`, "Edit properties");
  await waitFor(`document.activeElement?.matches('.inspector-heading h2')`, "component inspector receives focus");
  await click('[aria-label="Delete selected component"]');
  await saved();
  await open();
  assert.ok(!(await rows()).includes("c2"));
  assert.equal(await evaluate(`document.querySelector('${overview} .assembly-selection') === null`), true);

  const large = createEmptyProject(`Large assembly ${Date.now()}`);
  for (let index = 1; index <= 180; index++) {
    const cable = makeComponent("cable", index, `large-${index}`);
    cable.manufacturer = "Long manufacturer name for engineering verification";
    cable.mpn = `LONG-MANUFACTURER-PART-NUMBER-FOR-VERIFICATION-${index}`;
    cable.comments = "Maintain clearance around this interface. ".repeat(20);
    large.components.push(cable);
  }
  await writeProject(large, "large-assembly-overview.wireform.json");
  await open();
  await clickText(overview, "Expand all");
  for (const width of [1700, 1120]) {
    await command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await flush();
    assert.ok(await evaluate(`(() => {
      const scroller = document.querySelector('${overview} .assembly-scroll');
      const table = scroller.querySelector('table');
      const comment = table.querySelector('.assembly-comment:not(:empty)');
      return scroller.clientWidth >= innerWidth - 20 && table.offsetWidth >= scroller.clientWidth
        && scroller.scrollHeight > scroller.clientHeight
        && table.tBodies[0].rows.length === 150 && getComputedStyle(comment).overflowWrap === 'normal';
    })()`), `bounded, full-width and scrollable rows at ${width}px`);
  }
  await clickText(`${overview} .assembly-pagination`, "Next");
  assert.match(await evaluate(`document.querySelector('${overview} .assembly-pagination').textContent`), /151–300 of/);
  await clickText(overview, "Collapse all");
  assert.equal((await rows()).length, 0);
  assert.deepEqual(exceptions, []);
  console.log("Assembly Overview navigation, live edits, BOM location, and responsive large-table checks passed.");
}

async function checkReportExports({ project, output, evaluate, click, clickText, waitFor, flush }) {
  const menu = ".report-export-settings";
  const options = '[aria-label="Report export options"]';
  const viewer = '[data-testid="pdf-report-preview"]';
  const getToggle = `[...document.querySelectorAll('${menu} label')]
    .find(label => label.textContent.trim() === 'Include Assembly Overview').querySelector('input')`;
  const openOptions = async () => {
    if (!await evaluate(`document.querySelector('${menu}').open`)) await click(options);
  };
  const readDownload = async (filename, prefix) => {
    const path = join(output, filename);
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        const content = await readFile(path);
        await rename(path, join(output, `${prefix}-${filename}`));
        return content;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }
    throw new Error(`Missing download ${filename}`);
  };
  const downloadHtml = async prefix => {
    await click('[aria-label="Export HTML report"]');
    return (await readDownload(htmlReportFilenameForTitle(project.title), prefix)).toString("utf8");
  };
  const previewReport = async prefix => {
    await openOptions();
    await clickText(menu, "Preview PDF");
    await waitFor(`document.querySelector('${viewer} [data-page="1"] canvas')?.dataset.rendered === 'true'`, "production PDF preview");
    await clickText(viewer, "Download PDF");
    const bytes = await readDownload(pdfReportFilenameForTitle(project.title), prefix);
    await click('[aria-label="Close PDF report preview"]');
    const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
    try {
      const pdf = await task.promise;
      const items = await Promise.all(Array.from({ length: pdf.numPages }, async (_, index) =>
        (await (await pdf.getPage(index + 1)).getTextContent()).items.map(item => item.str)));
      return items.flat();
    } finally { await task.destroy(); }
  };
  await openOptions();
  assert.equal(await evaluate(`(${getToggle}).checked`), true);
  await click(options);
  assert.match(await downloadHtml("enabled"), /id="assembly-overview"/);
  const included = await previewReport("enabled");
  assert.ok(included.includes("Assembly Overview"));
  assert.ok(included.join(" ").includes("Pitch 22.5–27.5 mm"));
  await openOptions();
  await evaluate(`(${getToggle}).click()`);
  await flush();
  await click(options);
  await openOptions();
  assert.equal(await evaluate(`(${getToggle}).checked`), false);
  await click(options);
  assert.doesNotMatch(await downloadHtml("disabled"), /id="assembly-overview"|href="#assembly-overview"/);
  assert.ok(!(await previewReport("disabled")).includes("Assembly Overview"));
}
