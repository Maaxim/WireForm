import assert from "node:assert/strict";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { htmlReportFilenameForTitle } from "../app/html-report.ts";
import { serializeProjectFile } from "../app/model.ts";
import { pdfReportFilenameForTitle } from "../app/pdf-report.ts";
import { drawingFixture } from "../tests/fixtures/assembly-drawing.mjs";

export async function runAssemblyDrawingChecks({ command, evaluate, click, load, readProject, waitFor, setValue, flush, output, exceptions }) {
  const project = drawingFixture();
  const fixture = join(output, "assembly-drawing.wireform.json");
  await writeFile(fixture, serializeProjectFile(project));
  await load(fixture);
  const before = await readProject();
  const options = '[aria-label="Report export options"]';
  const preview = '[data-testid="pdf-report-preview"]';
  const pageInput = '[aria-label="PDF page number"]';
  const toggle = label => `[...document.querySelectorAll('.report-export-settings label')].find(item => item.textContent.trim() === ${JSON.stringify(label)}).querySelector('input')`;
  const drawingOption = toggle("Include Harness Assembly Drawing");
  async function openSettings() {
    if (!await evaluate("document.querySelector('.report-export-settings').open")) await click(options);
  }
  async function button(container, label) {
    assert.ok(await evaluate(`(() => {
      const target = [...document.querySelectorAll(${JSON.stringify(container + " button")})].find(item => item.textContent.trim() === ${JSON.stringify(label)});
      if (!target || target.disabled) return false;
      target.click();
      return true;
    })()`), label);
    await flush();
  }
  async function download(filename, savedName, trigger) {
    await trigger();
    const path = join(output, filename);
    let bytes;
    for (let attempt = 0; attempt < 160; attempt++) {
      try { bytes = await readFile(path); break; }
      catch (error) {
        if (error.code !== "ENOENT") throw error;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }
    assert.ok(bytes, `Missing download ${filename}`);
    await rename(path, join(output, savedName));
    return bytes;
  }
  async function screenshot(filename) {
    const { data } = await command("Page.captureScreenshot", { format: "png" });
    await writeFile(join(output, filename), Buffer.from(data, "base64"));
  }
  async function checkPdf(enabled) {
    await openSettings();
    await button(".report-export-settings", "Preview PDF");
    await waitFor(`document.querySelector('${preview} [data-page="1"] canvas')?.dataset.rendered === 'true'`, "production PDF preview");
    const bytes = await download(pdfReportFilenameForTitle(project.title), enabled ? "drawing-enabled.pdf" : "drawing-disabled.pdf",
      () => button(preview, "Download PDF"));
    const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
    try {
      const pdf = await task.promise;
      const drawings = [];
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number);
        const text = (await page.getTextContent()).items.map(item => item.str).join(" ");
        if (text.includes("Harness Assembly Drawing")) drawings.push({ number, text });
      }
      assert.equal(drawings.length > 0, enabled);
      if (enabled) {
        const text = drawings.map(drawing => drawing.text).join(" ");
        assert.match(text, /Not to scale/);
        assert.match(text, /Conductor lengths: 220–250 mm/);
        for (const { number } of drawings) {
          await setValue(pageInput, String(number));
          await evaluate("document.querySelector('.project-viewer-page-controls form').requestSubmit()");
          await waitFor(`Number(document.querySelector('${pageInput}').value) === ${number} &&
            document.querySelector('[data-page="${number}"] canvas')?.dataset.rendered === 'true'`, `drawing page ${number}`);
          await flush();
          await screenshot(`drawing-pdf-preview-${number}.png`);
        }
      }
    } finally { await task.destroy(); }
    await click('[aria-label="Close PDF report preview"]');
  }

  await openSettings();
  assert.equal(await evaluate(`(${drawingOption}).checked`), true);
  assert.equal(await evaluate(`(${toggle("Include Harness Schematic")}).checked`), false);
  await click(options);
  const enabledName = "drawing-enabled.html";
  const html = await download(htmlReportFilenameForTitle(project.title), enabledName, () => click('[aria-label="Export HTML report"]'));
  assert.match(html.toString("utf8"), /id="harness-assembly-drawing"/);
  await checkPdf(true);
  await openSettings();
  await evaluate(`(${drawingOption}).click()`);
  assert.equal(await evaluate(`(${toggle("Include Assembly Overview")}).checked`), true);
  await click(options);
  const disabled = await download(htmlReportFilenameForTitle(project.title), "drawing-disabled.html", () => click('[aria-label="Export HTML report"]'));
  assert.doesNotMatch(disabled.toString("utf8"), /id="harness-assembly-drawing"/);
  await checkPdf(false);
  assert.deepEqual(await readProject(), before);

  await command("Page.navigate", { url: pathToFileURL(join(output, enabledName)).href });
  const figures = "#harness-assembly-drawing .assembly-drawing-sheet";
  await waitFor(`document.querySelector('${figures} image')`, "self-contained HTML drawing");
  await command("Emulation.setDeviceMetricsOverride", { width: 1180, height: 1180, deviceScaleFactor: 1, mobile: false });
  const count = await evaluate(`document.querySelectorAll('${figures}').length`);
  for (let index = 0; index < count; index++) {
    await evaluate(`document.querySelectorAll('${figures}')[${index}].scrollIntoView()`);
    await flush();
    await screenshot(`drawing-html-sheet-${index + 1}.png`);
  }
  await command("Emulation.setDeviceMetricsOverride", { width: 420, height: 820, deviceScaleFactor: 1, mobile: false });
  assert.ok(await evaluate(`(() => {
    const figure = document.querySelector('${figures}');
    return figure.scrollWidth > figure.clientWidth && figure.getBoundingClientRect().right <= innerWidth;
  })()`), "drawing scrolls horizontally within a narrow report");
  assert.deepEqual(exceptions, []);
  console.log(`HTML and PDF preview drawing checks passed. Reports and screenshots saved in ${output}`);
}
