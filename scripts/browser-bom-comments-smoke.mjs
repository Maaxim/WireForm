import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { bomFilenameForTitle } from "../app/bom.ts";
import { htmlReportFilenameForTitle } from "../app/html-report.ts";
import { createEmptyProject, makeComponent, serializeProjectFile } from "../app/model.ts";
import { pdfReportFilenameForTitle } from "../app/pdf-report.ts";

export async function runBomCommentsChecks({
  command, evaluate, click, load, saved, readProject, waitFor, setValue, openEditor, tab, begin, save, key, flush, output, exceptions,
}) {
  const project = createEmptyProject(`BOM Comments verification ${Date.now()}`);
  const left = makeComponent("connector", 1, "left");
  const right = makeComponent("connector", 2, "right");
  const wire = makeComponent("wire", 1, "wire");
  left.mpn = right.mpn = "HOUSING";
  left.additionalComponents = [{ id: "lock", type: "Lock", mpn: "LOCK", qty: 1 }];
  project.components = [left, right, wire];
  project.links = [{ id: "lead", from: { nodeId: left.id, portId: "pin:1", side: "right" },
    to: { nodeId: wire.id, portId: "wire:1", side: "left" }, termination: { contact: { mpn: "CONTACT" } } }];
  const path = join(output, "comments.wireform.json");
  await writeFile(path, serializeProjectFile(project));
  await load(path);
  const clickText = async (container, label) => {
    assert.ok(await evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(container + " button")})).some(button => {
      if (button.textContent.trim() !== ${JSON.stringify(label)}) return false; button.click(); return true;
    })`), label);
    await flush();
  };
  const downloadedFile = async filename => {
    for (let attempt = 0; attempt < 100; attempt++) {
      try { return await readFile(join(output, filename)); } catch (error) {
        if (error.code !== "ENOENT") throw error;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }
    throw new Error(`Missing download ${filename}`);
  };
  await click('[data-testid="node-J1"]');
  assert.ok(await evaluate(`(() => {
    const sourcing = Array.from(document.querySelectorAll('.inspector-panel .property-section > summary'))
      .find(summary => summary.textContent.trim() === 'BOM & sourcing').parentElement;
    const textarea = Array.from(sourcing.querySelectorAll('label'))
      .find(label => label.querySelector('span')?.textContent === 'Comments').querySelector('textarea');
    textarea.focus();
    return document.activeElement === textarea;
  })()`));
  const inspectComment = "Inspector\nGrüße";
  await command("Input.insertText", { text: inspectComment });
  await flush();
  await saved();
  const component = async id => (await readProject()).components.find(node => node.id === id);
  assert.equal((await component(left.id)).comments, inspectComment);
  assert.equal((await component(left.id)).notes, "");

  await openEditor();
  await begin("right", "comments");
  await setValue(".property-cell-editor textarea", "Other housing comment");
  await save();
  await saved();
  assert.equal((await component(right.id)).comments, "Other housing comment");
  await tab("BOM Parts");
  await click('.property-editor-table thead input[type="checkbox"]');
  await clickText(".property-selection-toolbar", "Edit Selected");
  await setValue('[aria-label="Action for Comments"]', "set");
  await setValue('[aria-label="New Comments"]', "Bulk instructions\nKeep together");
  await clickText(".property-bulk-modal", "Preview Changes");
  await clickText(".property-bulk-modal", "Apply 3 Changes");
  await saved();
  assert.equal((await readProject()).links[0].termination.contact.comments, "Bulk instructions\nKeep together");
  await click('[aria-label="Undo property change"]');
  await saved();
  assert.equal((await readProject()).links[0].termination.contact.comments, undefined);
  await click('[aria-label="Redo property change"]');
  await saved();
  await clickText(".property-selection-toolbar", "Find & Replace");
  await setValue('[aria-label="Replacement property"]', "comments");
  await setValue('[aria-label="Find text"]', "Bulk");
  await setValue('[aria-label="Replace with"]', "Updated");
  await evaluate(`Array.from(document.querySelectorAll('.property-replace-form label'))
    .find(label => label.textContent.includes('Match entire cell')).querySelector('input:checked')?.click()`);
  await flush();
  await clickText(".property-bulk-modal", "Preview Matches");
  await clickText(".property-bulk-modal", "Replace 3 Values");
  await saved();
  assert.equal((await readProject()).links[0].termination.contact.comments, "Updated instructions\nKeep together");
  await click('[aria-label="Close Property Editor"]');

  await click('[aria-label="Report export options"]');
  await clickText(".report-export-settings", "Preview BOM");
  const preview = '[aria-label="Bill of Materials preview"]';
  const table = await evaluate(`(()=>{const dialog=document.querySelector(${JSON.stringify(preview)});return {
    lastHeader: dialog.querySelector("th:last-child").textContent,
    comments: Array.from(dialog.querySelectorAll("tbody td:last-child"), cell => cell.textContent),
    wrap: getComputedStyle(dialog.querySelector("tbody td:last-child")).whiteSpace,
  }})()`);
  assert.equal(table.lastHeader, "Comments");
  assert.ok(table.comments.includes("J1: Inspector\nGrüße\n\nJ2: Other housing comment"));
  assert.ok(table.comments.includes("Updated instructions\nKeep together"));
  assert.equal(table.wrap, "pre-wrap");
  await clickText(preview, "Download BOM CSV");
  const csv = (await downloadedFile(bomFilenameForTitle(project.title))).toString("utf8");
  assert.match(csv, /,Notes,Comments\r\n/);
  assert.match(csv, /,"J1: Inspector\nGrüße\n\nJ2: Other housing comment"/);
  await key("Escape");
  await waitFor(`!document.querySelector(${JSON.stringify(preview)})`, "BOM preview closes");

  await click('[aria-label="Export HTML report"]');
  const html = (await downloadedFile(htmlReportFilenameForTitle(project.title))).toString("utf8");
  assert.match(html, /id="bom"[\s\S]*?>Comments<\/th>/);
  assert.match(html, /J1: Inspector\nGrüße\n\nJ2: Other housing comment/);

  await click('[aria-label="Report export options"]');
  await clickText(".report-export-settings", "Preview PDF");
  const viewer = '[data-testid="pdf-report-preview"]';
  await waitFor(`document.querySelector('${viewer} [data-page="1"] canvas')?.dataset.rendered === 'true'`, "PDF preview draws the first page");
  await clickText(viewer, "Download PDF");
  const bytes = await downloadedFile(pdfReportFilenameForTitle(project.title));
  const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
  try {
    const pdf = await task.promise;
    const pages = await Promise.all(Array.from({ length: pdf.numPages }, async (_, index) => {
      const page = await pdf.getPage(index + 1);
      return (await page.getTextContent()).items.map(item => item.str).join(" ");
    }));
    const bom = pages.find(text => text.includes("Bill of Materials") && text.includes("Other housing comment"));
    assert.match(bom, /Comments/);
    assert.match(bom, /Updated instructions/);
  } finally { await task.destroy(); }
  assert.deepEqual(exceptions, []);
  console.log("BOM Comments editing, undo/redo, and HTML, PDF preview, and CSV downloads verified.");
}
