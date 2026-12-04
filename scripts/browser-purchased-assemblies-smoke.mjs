import assert from "node:assert/strict";
import { readFile, writeFile, rename } from "node:fs/promises";
import { join, resolve } from "node:path";
import YAML from "yaml";
import { purchasedAssemblyFixture } from "../tests/fixtures/purchased-assemblies.mjs";
import { serializeProjectFile } from "../app/model.ts";
import { htmlReportFilenameForTitle } from "../app/html-report.ts";
import { bomFilenameForTitle } from "../app/bom.ts";
import { buildOnshapeCableWireExport, serializeOnshapeCableWireCsv, onshapeCsvFilenameForTitle } from "../app/onshape-export.ts";

export async function runPurchasedAssemblyChecks({ command, evaluate, click, load, saved, readProject, waitFor, setValue, flush, output, exceptions }) {
  const fixture = purchasedAssemblyFixture("cable", false), path = join(output, "purchased-fixture.wireform.json");
  await writeFile(path, serializeProjectFile(fixture)); await load(path);
  if (!await evaluate("document.querySelector('[role=menuitemcheckbox]').getAttribute('aria-checked') === 'true'")) {
    await click(".tools-menu summary"); await click("[role=menuitemcheckbox]"); await click(".tools-menu summary");
  }
  await waitFor(`document.body.textContent.includes('Preview rendered locally')`, "original topology preview");
  const original = await readProject(), onshape = serializeOnshapeCableWireCsv(buildOnshapeCableWireExport(original).rows);
  await click('[data-testid="node-C1"]');
  const field = label => `.purchased-assembly-section .field:has(> span:first-child) ${label}`;
  const sectionField = async (label, value) => {
    const selector = await evaluate(`(()=>{const e=[...document.querySelectorAll('.purchased-assembly-section .field')].find(e=>e.querySelector('span')?.textContent===${JSON.stringify(label)})?.querySelector('input,textarea,select');if(!e)throw Error('Missing field');e.dataset.assemblyField='active';return '[data-assembly-field="active"]'})()`);
    await setValue(selector, value); await evaluate(`document.querySelector('${selector}')?.removeAttribute('data-assembly-field')`);
  };
  assert.equal(await evaluate(`document.querySelector('.purchased-assembly-section select').value`), "components");
  await setValue(field('select'), "purchasedAssembly");
  await saved(); await click('[aria-label="Undo"]'); await saved();
  assert.equal((await readProject()).components.find(node => node.id === "c1").procurementType, undefined);
  await click('[aria-label="Redo"]'); await saved();
  assert.equal((await readProject()).components.find(node => node.id === "c1").purchasedAssembly?.manufacturer ?? "", "");
  await sectionField("Assembly Manufacturer", "Assembly supplier"); await sectionField("Assembly MPN", "PATCH-CAT6A-1M"); await sectionField("Assembly Description", "CAT6A patch cable 1 m");
  await waitFor(`document.querySelector('.assembly-errors')`, "explicit membership required");
  await evaluate(`document.querySelectorAll('.assembly-connector-option input')[0].click()`); await flush();
  await evaluate(`document.querySelectorAll('.assembly-connector-option input')[1].click()`); await flush(); await saved();
  let project = await readProject(), cable = project.components.find(node => node.id === "c1");
  assert.deepEqual(cable.purchasedAssembly.includedConnectorIds, ["j1", "j2"]);
  assert.equal(await evaluate(`!!document.querySelector('.assembly-errors')`), false);
  await sectionField("Assembly MPN", "TEMPORARY-ASSEMBLY-PN"); await saved(); await click('[aria-label="Undo"]'); await saved();
  assert.equal((await readProject()).components.find(node => node.id === "c1").purchasedAssembly.mpn, "PATCH-CAT6A-1M");
  await click('[aria-label="Redo"]'); await saved(); await click('[aria-label="Undo"]'); await saved();
  assert.equal(await evaluate(`document.querySelectorAll('.harness-node').length`), fixture.components.length);
  assert.ok(await evaluate(`document.querySelector('[data-testid="node-C1"] .node-kind-label').textContent.includes('Purchased')`));
  assert.deepEqual(project.links, original.links); assert.deepEqual(cable.conductorUuids, original.components.find(node => node.id === "c1").conductorUuids);
  const undo = async title => { await click(`[aria-label="${title}"]`); await saved(); };
  await undo("Undo"); assert.deepEqual((await readProject()).components.find(node => node.id === "c1").purchasedAssembly.includedConnectorIds, ["j1"]);
  await undo("Redo"); assert.deepEqual((await readProject()).components.find(node => node.id === "c1").purchasedAssembly.includedConnectorIds, ["j1", "j2"]);
  const configured = (await readProject()).components.find(node => node.id === "c1").purchasedAssembly;
  await setValue('.purchased-assembly-section select', "components"); await saved();
  assert.equal(await evaluate(`!!document.querySelector('.purchased-assembly-section .assembly-connector-option')`), false);
  await undo("Undo");
  await evaluate(`[...document.querySelectorAll('.purchased-assembly-section button')].find(button=>button.textContent==='Clear assembly configuration').click()`); await flush(); await saved();
  assert.equal((await readProject()).components.find(node => node.id === "c1").purchasedAssembly, undefined);
  await undo("Undo"); assert.deepEqual((await readProject()).components.find(node => node.id === "c1").purchasedAssembly, configured);
  await click('[data-testid="node-J1"]');
  const designator = await evaluate(`(()=>{const e=[...document.querySelectorAll('.inspector .field,.properties-panel .field,.property-section .field')].find(e=>e.querySelector('span')?.textContent==='Designator')?.querySelector('input');e.dataset.renameConnector='yes';return '[data-rename-connector="yes"]'})()`);
  await setValue(designator, "J10"); await saved(); await click('[data-testid="node-C1"]');
  assert.ok(await evaluate(`document.querySelector('.purchased-assembly-section').textContent.includes('J10')`));
  assert.deepEqual((await readProject()).components.find(node => node.id === "c1").purchasedAssembly.includedConnectorIds, ["j1", "j2"]);
  await undo("Undo"); await saved();
  project = await readProject();
  const downloaded = async filename => {
    for (let attempt = 0; attempt < 450; attempt++) { try { return await readFile(join(output, filename)); } catch { await new Promise(resolve => setTimeout(resolve, 100)); } }
    throw Error(`Not downloaded ${filename}: ${await evaluate("document.querySelector('.notice-bar').textContent")}`);
  };
  await click('[aria-label="Save WireForm project"]');
  const nativeName = "purchased-cable-assembly-verification.wireform.json", native = JSON.parse((await downloaded(nativeName)).toString());
  assert.deepEqual(native.project.links, original.links); await load(join(output, nativeName)); await saved();
  assert.deepEqual((await readProject()).components.find(node => node.id === "c1").purchasedAssembly, project.components.find(node => node.id === "c1").purchasedAssembly);
  const exportChecks = text => {
    for (const forbidden of ["FACTORY-SIGNAL", "FACTORY-CONTACT", "FACTORY-HOUSING", "FACTORY-LOCK", "RAW-CABLE-PN"]) assert.ok(!text.includes(forbidden), forbidden);
    for (const present of ["PATCH-CAT6A-1M", "EXTERNAL-FERRITE", "EXTERNAL-LABEL", "EXTERNAL-CONNECTOR-LABEL", "NORMAL-CONTACT"]) assert.ok(text.includes(present), present);
  };
  await click('[aria-label="Export BOM CSV"]'); exportChecks((await downloaded(bomFilenameForTitle(project.title))).toString());
  await click('[aria-label="Report export options"]'); const option = '.report-export-settings input[type="checkbox"]';
  assert.equal(await evaluate(`document.querySelector('${option}').checked`), false); await click(option); await click('[aria-label="Report export options"]');
  await click('[aria-label="Export HTML report"]');
  const htmlName = htmlReportFilenameForTitle(project.title), html = (await downloaded(htmlName)).toString();
  exportChecks(html); assert.ok(html.includes('id="harness-schematic"')); assert.ok(html.includes("Purchased Cable Assemblies"));
  await click('[aria-label="Export PDF report"]'); const bytes = await downloaded(htmlName.replace(/\.html$/, ".pdf"));
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, standardFontDataUrl: resolve("node_modules/pdfjs-dist/standard_fonts") + "/" });
  const pdf = await task.promise, texts = [];
  for (let page = 1; page <= pdf.numPages; page++) texts.push((await (await pdf.getPage(page)).getTextContent()).items.map(item => item.str).join(" "));
  const header = `${project.title} — Wiring Harness Report — Rev ${project.revision}`;
  for (const text of texts) assert.ok(text.replaceAll(header, "").replace(/WireForm|Page\s+\d+\s*\/\s*\d+/g, "").trim().length > 10, "no header/footer-only blank pages");
  const pages = pdf.numPages; await task.destroy(); exportChecks(texts.join(" "));
  await evaluate(`[...document.querySelectorAll('.top-actions button')].find(button=>button.textContent.includes('Download YAML')).click()`);
  const yaml = (await downloaded("purchased-cable-assembly-verification.yml")).toString(), document = YAML.parse(yaml); exportChecks(yaml);
  assert.deepEqual(Object.keys(document.connectors), ["J3", "J4"]); assert.deepEqual(Object.keys(document.cables), ["C2"]);
  assert.equal(document.additional_bom_items.find(item => item.mpn === "PATCH-CAT6A-1M").qty, 1);
  for (const route of document.connections) for (const node of route) for (const ref of Object.keys(node)) assert.ok(document.connectors[ref] || document.cables[ref]);
  await click('[aria-label="Export Onshape CSV"]'); const acknowledgement = '.onshape-export-modal input[type="checkbox"]';
  if (await evaluate(`!!document.querySelector('${acknowledgement}')`)) await click(acknowledgement);
  await click('.onshape-export-modal .modal-footer .primary-button'); assert.equal((await downloaded(onshapeCsvFilenameForTitle(project.title))).toString(), onshape);
  // A later topology change is retained, marked invalid, and blocked from manufacturing export.
  const invalid = structuredClone(project); invalid.title = "Invalid shared purchased assembly";
  invalid.links.find(link => link.from.nodeId === "c2").to.nodeId = "j1";
  await writeFile(join(output, "invalid.wireform.json"), serializeProjectFile(invalid)); await load(join(output, "invalid.wireform.json")); await click('[data-testid="node-C1"]');
  assert.ok(await evaluate(`document.querySelector('.assembly-errors').textContent.includes('outside this assembly')`));
  await click('[aria-label="Export BOM CSV"]'); assert.ok(await evaluate(`document.querySelector('.notice-bar').textContent.includes('outside this assembly')`));
  assert.deepEqual((await readProject()).links, invalid.links);
  // Purchased-only files must still produce valid empty physical graphs and a summary.
  const only = purchasedAssemblyFixture(); only.title = "Purchased only";
  only.components = only.components.filter(node => ["c1", "j1", "j2"].includes(node.id)); only.links = only.links.filter(link => link.from.nodeId === "c1");
  await writeFile(join(output, "only.wireform.json"), serializeProjectFile(only)); await load(join(output, "only.wireform.json"));
  await click('[aria-label="Export HTML report"]'); const onlyHtml = (await downloaded(htmlReportFilenameForTitle(only.title))).toString();
  assert.ok(onlyHtml.includes("PATCH-CAT6A-1M")); assert.ok(!onlyHtml.includes("FACTORY-CONTACT"));
  assert.ok(onlyHtml.split('id="diagram"')[1].split('</section>')[0].includes("PATCH-CAT6A-1M"), "purchased-only diagram has a labeled supplied component");
  await rename(join(output, htmlName), join(output, "verified-purchased-assemblies.html"));
  await click('[data-testid="node-C1"]'); const screenshot = await command("Page.captureScreenshot", { format: "png" }); await writeFile(join(output, "purchased-inspector.png"), Buffer.from(screenshot.data, "base64"));
  const bundle = purchasedAssemblyFixture("bundle"); bundle.title = "Purchased bundle";
  const bundleParent = bundle.components.find(node => node.id === "c1"); bundleParent.conductorLengthOverrides = { [bundleParent.conductorIds[0]]: "1500 mm" };
  await writeFile(join(output, "bundle.wireform.json"), serializeProjectFile(bundle)); await load(join(output, "bundle.wireform.json")); await click('[data-testid="node-C1"]');
  assert.equal(await evaluate(`document.querySelector('.purchased-assembly-section select').value`), "purchasedAssembly");
  assert.deepEqual((await readProject()).components.find(node => node.id === "c1").conductorLengthOverrides, bundleParent.conductorLengthOverrides);
  assert.deepEqual(exceptions, []);
  console.log(JSON.stringify({ result: "passed", pdfPages: pages, verified: ["default components", "assembly configuration", "explicit membership", "stable connector IDs through rename", "membership undo/redo", "topology retained", "native save/reopen", "HTML/PDF/BOM filtering", "external accessories", "standard WireViz supplemental BOM", "byte-identical Onshape CSV", "invalid shared connector blocked", "purchased-only empty graph"], output }, null, 2));
}
