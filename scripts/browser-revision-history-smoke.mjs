import assert from "node:assert/strict";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import YAML from "yaml";
import { serializeProjectFile } from "../app/model.ts";
import { purchasedAssemblyFixture } from "../tests/fixtures/purchased-assemblies.mjs";

export async function runRevisionHistoryChecks({ command, evaluate, click, load, saved, readProject, waitFor, setValue, flush, output, exceptions }) {
  const project = purchasedAssemblyFixture("cable", false);
  project.title = "Harness Revision Test";
  project.revision = "Z";
  const path = join(output, "revision-fixture.wireform.json");
  await writeFile(path, serializeProjectFile(project));
  await load(path);
  const view = ".revision-history-view";
  const rows = `${view} tbody tr`;
  const settings = ".report-export-settings";
  const preview = '[data-testid="pdf-report-preview"]';
  const historyOption = `${settings} label:nth-of-type(2) input`;
  const schematicOption = `${settings} label:first-of-type input`;
  const openHistory = () => click('[data-testid="open-revision-history"]');
  const add = () => click(`${view} header .primary-button`);
  const save = () => click(`${view} button[type="submit"]`);
  const readOrder = async () => (await readProject()).revisionHistory.map(entry => entry.revision);
  const readRevision = () => evaluate("document.querySelector('.revision-chip').textContent.trim()");
  const waitSave = async () => { await saved(); return readProject(); };
  const undo = async () => { await click('[aria-label="Undo"]'); await saved(); };
  const redo = async () => { await click('[aria-label="Redo"]'); await saved(); };
  const download = async (name, trigger) => {
    await trigger();
    for (let attempt = 0; attempt < 160; attempt++) {
      try { return await readFile(join(output, name)); } catch { /* Wait for Chrome to finish writing the download. */ }
      await new Promise(done => setTimeout(done, 100));
    }
    throw new Error(`Missing download ${name}`);
  };
  const button = async (container, label) => {
    const pressed = await evaluate(`(() => {
      const button = [...document.querySelectorAll(${JSON.stringify(container + " button")})]
        .find(item => item.textContent.trim() === ${JSON.stringify(label)});
      if (!button || button.disabled) return false;
      button.click();
      return true;
    })()`);
    assert.ok(pressed, label);
    await flush();
  };
  const openSettings = async () => {
    if (!await evaluate(`document.querySelector('${settings}').open`)) await click(`${settings} summary`);
  };

  await openHistory();
  assert.equal(await evaluate(`document.querySelector('${view} tbody').textContent.trim()`), "No revision entries yet.");
  assert.match(await evaluate(`document.querySelector('${view} [role="status"]').textContent`), /Z has no corresponding history entry/);
  assert.ok(await evaluate(`document.querySelector('${view} table').offsetWidth >= document.querySelector('.workspace').offsetWidth - 40`));
  await add();
  assert.equal(await evaluate(`document.querySelector('${view} input[aria-label="Revision"]').value`), "AA");
  assert.ok(await evaluate(`document.querySelector('${view} input[type=date]').value === new Date().toLocaleDateString('sv-SE')`));
  assert.ok(await evaluate(`document.querySelector('${view} input[type=checkbox]').checked`));
  assert.equal(await evaluate(`document.querySelector('${view} form').checkValidity()`), false);
  await setValue(`${view} textarea`, "REVIEW HISTORY FIRST LINE\nSecond line with geprüft <&>\nThird line\nFourth line");
  await setValue(`${view} input[aria-label="Author"]`, "Zoë");
  await setValue(`${view} input[aria-label="Approved by"]`, "Müller");
  await save();
  const first = (await waitSave()).revisionHistory[0];
  assert.equal(await readRevision(), "REV AA");
  assert.equal(first.approvedBy, "Müller");
  await undo();
  assert.equal(await readRevision(), "REV Z");
  assert.deepEqual(await readOrder(), []);
  await redo();
  assert.equal((await readProject()).revisionHistory[0].id, first.id);

  await add();
  await setValue(`${view} input[aria-label="Revision"]`, "01");
  await setValue(`${view} input[type=date]`, "2025-01-03");
  await setValue(`${view} textarea`, "REVIEW HISTORY BACKDATED");
  await click(`${view} input[type=checkbox]`);
  await save(); await saved();
  assert.deepEqual(await readOrder(), ["AA", "01"]);
  assert.equal(await readRevision(), "REV AA");
  assert.ok(await evaluate(`document.querySelector('${rows}:first-child').offsetHeight > document.querySelector('${rows}:last-child').offsetHeight`));

  await add();
  await setValue(`${view} input[aria-label="Revision"]`, "01");
  await setValue(`${view} textarea`, "DUPLICATE HISTORY");
  await save();
  assert.match(await evaluate(`document.querySelector('${view} [role=alert]').textContent`), /already in the history/);
  assert.deepEqual(await readOrder(), ["AA", "01"]);
  await button(view, "Cancel");
  await click('[aria-label="Edit revision AA"]');
  await setValue(`${view} input[aria-label="Revision"]`, "02");
  await save(); await saved();
  assert.equal(await readRevision(), "REV 02");
  assert.equal((await readProject()).revisionHistory[0].id, first.id);
  await undo(); assert.equal(await readRevision(), "REV AA");
  await redo(); assert.equal(await readRevision(), "REV 02");

  await click('[aria-label="Set revision 01 as current"]'); await saved();
  assert.equal(await readRevision(), "REV 01");
  await undo(); assert.equal(await readRevision(), "REV 02");
  await redo(); assert.equal(await readRevision(), "REV 01");
  await click('[aria-label="Delete revision 01"]'); await saved();
  assert.deepEqual(await readOrder(), ["02"]);
  assert.match(await evaluate(`document.querySelector('${view} [role=status]').textContent`), /01 has no corresponding history entry/);
  await undo(); assert.deepEqual(await readOrder(), ["02", "01"]);
  await redo(); assert.equal(await readRevision(), "REV 01");
  await undo();
  await click('[aria-label="Move revision 01 up"]'); await saved();
  assert.deepEqual(await readOrder(), ["01", "02"]);
  await undo(); assert.deepEqual(await readOrder(), ["02", "01"]);
  await redo(); assert.deepEqual(await readOrder(), ["01", "02"]);
  await button(view, "Harness Topology");
  await click('[data-testid="open-harness-notes"]');
  await setValue('.inspector-panel input[maxlength="160"]', "02");
  await saved();
  await openHistory();
  assert.match(await evaluate(`document.querySelector('${rows}[data-current=true]').textContent`), /^02Current/);
  const expected = (await readProject()).revisionHistory;
  const name = "harness-revision-test";
  const nativeName = `${name}.wireform.json`;
  const native = await download(nativeName, () => click('[aria-label="Save WireForm project"]'));
  assert.deepEqual(JSON.parse(native).project.revisionHistory, expected);
  await click('[aria-label="New empty project"]');
  await waitFor("document.querySelector('.title-input').value === 'Untitled Harness'", "new project");
  await load(join(output, nativeName));
  await evaluate("window.beforeRevisionReload = true");
  await command("Page.reload");
  await waitFor("!window.beforeRevisionReload && document.querySelector('.title-input')?.value === 'Harness Revision Test'", "revision autosave restored");
  await saved();
  await openHistory();
  assert.deepEqual((await readProject()).revisionHistory, expected);
  const screenshot = await command("Page.captureScreenshot", { format: "png" });
  await writeFile(join(output, "revision-history.png"), Buffer.from(screenshot.data, "base64"));

  await openSettings();
  assert.equal(await evaluate(`document.querySelector('${historyOption}').checked`), true);
  assert.equal(await evaluate(`document.querySelector('${schematicOption}').checked`), false);
  const checkReports = async (included) => {
    const html = await download(`${name}.html`, () => click('[aria-label="Export HTML report"]'));
    assert.equal(html.includes(Buffer.from('id="revision-history"')), included);
    assert.equal(html.includes(Buffer.from("REVIEW HISTORY BACKDATED")), included);
    assert.ok(html.includes(Buffer.from("<dt>Revision</dt><dd>02</dd>")));
    await rename(join(output, `${name}.html`), join(output, `revision-history-${included}.html`));
    await openSettings();
    await button(settings, "Preview PDF");
    await waitFor(`document.querySelector('${preview} [data-page="1"] canvas[data-rendered=true]')`, "PDF preview first page");
    if (included) {
      const { data } = await command("Page.captureScreenshot", { format: "png" });
      await writeFile(join(output, "revision-history-pdf.png"), Buffer.from(data, "base64"));
    }
    const bytes = await download(`${name}.pdf`, () => button(preview, "Download PDF"));
    const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
    try {
      const pdf = await task.promise;
      const text = (await (await pdf.getPage(1)).getTextContent()).items.map(item => item.str).join(" ");
      assert.equal(text.includes("Revision History"), included);
      assert.equal(text.includes("REVIEW HISTORY BACKDATED"), included);
      assert.match(text, /Wiring Harness Report — Rev 02/);
    } finally { await task.destroy(); }
    await rename(join(output, `${name}.pdf`), join(output, `revision-history-${included}.pdf`));
    await button(preview, "Back to Settings");
    assert.equal(await evaluate(`document.querySelector('${historyOption}').checked`), included);
  };
  await checkReports(true);
  await click(historyOption);
  assert.equal(await evaluate(`document.querySelector('${schematicOption}').checked`), false);
  await checkReports(false);
  const yaml = YAML.parse(String(await download(`${name}.yml`, () => click(".top-actions .primary-button"))));
  assert.equal(yaml.metadata.revision, "02");
  assert.equal(yaml.metadata.revisionHistory, undefined);
  assert.equal(yaml.revisionHistory, undefined);
  assert.deepEqual((await readProject()).revisionHistory, expected);
  assert.deepEqual(exceptions, []);
  console.log(JSON.stringify({ result: "passed", revisions: expected.map(entry => entry.revision), output }, null, 2));
}
