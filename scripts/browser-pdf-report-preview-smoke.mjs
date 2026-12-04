import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { makeComponent, serializeProjectFile } from "../app/model.ts";
import { pdfReportFilenameForTitle } from "../app/pdf-report.ts";
import { purchasedAssemblyFixture } from "../tests/fixtures/purchased-assemblies.mjs";

const viewer = '[data-testid="pdf-report-preview"]';
const viewport = '[data-testid="pdf-viewport"]';
const pageInput = '[aria-label="PDF page number"]';
const option = '.report-export-settings input[type="checkbox"]';
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

function fixture(title, extraConnectors) {
  const project = purchasedAssemblyFixture();
  project.title = title;
  project.components[5].kind = "bundle";
  project.components[5].approvedAlternatives = [{ id: "wire-option", mpn: "ALT-WIRE-1", note: "Verify all conductor colors before assembly." }];
  project.twistedPairs = [{
    id: "tp1", designator: "TP1", twistDirection: "S",
    members: project.components[5].conductorIds.map(conductorId => ({ kind: "bundle-conductor", bundleId: "c2", conductorId })),
  }];
  for (let index = 0; index < extraConnectors; index++) {
    const connector = makeComponent("connector", index + 10, `detail-${index}`);
    connector.mpn = `BOM-DETAIL-${index}`;
    connector.notes = Array.from({ length: 28 }, (_, line) =>
      `Inspection instruction ${line + 1} for auxiliary connector ${index + 1}.`).join("\n");
    project.components.push(connector);
  }
  return project;
}

export async function runPdfReportPreviewChecks({ command, evaluate, click, load, saved, readProject, waitFor, setValue, key, flush, output, exceptions }) {
  const button = async (container, text) => {
    assert.ok(await evaluate(`(() => {
      const el = [...document.querySelectorAll(${JSON.stringify(container + " button")})].find(button => button.textContent.trim() === ${JSON.stringify(text)});
      if (!el || el.disabled) return false;
      el.click();
      return true;
    })()`), text);
    await flush();
  };
  const viewerButton = text => button(viewer, text);
  const openSettings = async () => {
    if (!await evaluate("document.querySelector('.report-export-settings').open")) await click(".report-export-settings summary");
  };
  const waitPage = (number) => waitFor(
    `document.querySelector('[data-page="${number}"] canvas')?.dataset.rendered === 'true' && Number(document.querySelector('${pageInput}').value) === ${number}`,
    `PDF page ${number} drawn and active`,
  );
  const loadFixture = async (project) => {
    const path = join(output, `${project.title}.wireform.json`);
    await writeFile(path, serializeProjectFile(project));
    await load(path);
  };
  const preview = async () => {
    await openSettings();
    await button(".report-export-settings", "Preview PDF");
    await waitFor(`document.querySelector('${viewer}')`, "preview opens");
    await waitPage(1);
    return evaluate("document.querySelectorAll('[data-page]').length");
  };
  const download = async (filename, trigger) => {
    await trigger();
    for (let attempt = 0; attempt < 400; attempt++) {
      try { return await readFile(join(output, filename)); } catch { await new Promise(done => setTimeout(done, 100)); }
    }
    throw new Error(`Missing PDF download ${filename}`);
  };
  const inspectPdf = async (bytes) => {
    const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
    try {
      const pdf = await task.promise;
      const pages = [];
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number), { width, height } = page.getViewport({ scale: 1 });
        pages.push({ width, height, text: (await page.getTextContent()).items.map(item => item.str).join(" ") });
      }
      return pages;
    } finally { await task.destroy(); }
  };
  const screenshot = async (name) => {
    const { data } = await command("Page.captureScreenshot", { format: "png" });
    await writeFile(join(output, name), Buffer.from(data, "base64"));
  };
  const goTo = async (number, expected = number) => {
    await setValue(pageInput, String(number));
    await evaluate("document.querySelector('.project-viewer-page-controls form').requestSubmit()");
    await flush();
    await waitPage(expected);
  };
  const geometry = (number) => evaluate(`(() => {
    const dialog = document.querySelector('${viewer}').getBoundingClientRect();
    const viewport = document.querySelector('${viewport}').getBoundingClientRect();
    const page = document.querySelector('[data-page="${number}"]').getBoundingClientRect();
    const thumb = document.querySelector('[data-thumbnail="${number}"] canvas')?.getBoundingClientRect();
    return { dialog: dialog.toJSON(), viewport: viewport.toJSON(), page: page.toJSON(), thumb: thumb?.toJSON() };
  })()`);
  const assertFitPage = ({ page, viewport: content }) => {
    assert.ok(page.width <= content.width - 30 && page.height <= content.height - 30);
    assert.ok(page.top >= content.top - 1 && page.bottom <= content.bottom + 1);
  };

  const project = fixture("PDF Preview Representative", 0);
  await loadFixture(project);
  const original = await readProject();
  await evaluate(`window.pdfPreviewStats = { diagrams: 0, writes: 0, buffers: [] };
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function(value) {
      if (value?.type === 'render' && value.requestId.startsWith('report-')) {
        pdfPreviewStats.diagrams++;
        if (pdfPreviewStats.fail) throw new Error('Test diagram generation failure');
        if (pdfPreviewStats.hold) {
          pdfPreviewStats.release = () => this.dispatchEvent(new MessageEvent('message', {
            data: {type: 'result', requestId: value.requestId, svg: '<svg/>'},
          }));
          return;
        }
      }
      return post.apply(this, arguments);
    };
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value, name) {
      if (name === 'project-autosave') pdfPreviewStats.writes++;
      return put.apply(this, arguments);
    };
    const readBlob = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function() {
      const bytes = await readBlob.call(this);
      if (this.type === 'application/pdf') {
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        pdfPreviewStats.buffers.push(Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join(''));
      }
      return bytes;
    };`);
  await openSettings();
  assert.equal(await evaluate(`document.querySelector('${option}').checked`), false);
  await evaluate("pdfPreviewStats.hold = true");
  await button(".report-export-settings", "Preview PDF");
  await waitFor("document.querySelector('.report-export-settings [role=status]')", "generation status");
  assert.ok(await evaluate("[...document.querySelectorAll('.report-export-actions button')].find(button => button.textContent.trim() === 'Preview PDF').disabled"));
  await button(".report-export-settings", "Cancel");
  await evaluate("pdfPreviewStats.release(); pdfPreviewStats.hold = false; pdfPreviewStats.fail = true;");
  await button(".report-export-settings", "Preview PDF");
  await waitFor("document.querySelector('.report-export-settings [role=alert]')?.textContent.includes('Test diagram generation failure')", "generation error");
  assert.ok(!await evaluate(`document.querySelector('${viewer}')`));
  await evaluate("pdfPreviewStats.fail = false; pdfPreviewStats.diagrams = 0;");
  const count = await preview();
  assert.ok(count >= 10);
  assert.ok(!(await readdir(output)).some(name => name.endsWith(".pdf")), "preview does not download");
  const first = await geometry(1);
  assert.ok(first.dialog.width >= 1700 * 0.95 && first.dialog.height >= 1050 * 0.95);
  assertFitPage(first);
  assert.ok(first.page.height > first.page.width);
  await click('[aria-label="Next PDF page"]');
  await waitPage(2);
  await waitFor("document.querySelector('[data-thumbnail=\"2\"] canvas')?.dataset.rendered === 'true'", "landscape thumbnail");
  const second = await geometry(2);
  assertFitPage(second);
  assert.ok(second.page.width > second.page.height && second.thumb.width > second.thumb.height);
  assert.ok(Math.abs(second.page.width / second.page.height - second.thumb.width / second.thumb.height) < 0.005);
  await screenshot("landscape-diagram-preview.png");
  await click('[aria-label="Previous PDF page"]');
  await waitPage(1);
  await click('[data-thumbnail="2"]');
  await waitPage(2);
  await viewerButton("Fit Width");
  const wide = await geometry(2);
  assert.ok(Math.abs(wide.page.width - (wide.viewport.width - 32)) < 18);
  await viewerButton("Hide thumbnails");
  const expanded = await geometry(2);
  assert.ok(expanded.page.width > wide.page.width + 90);
  await viewerButton("Show thumbnails");
  assert.equal(await evaluate("document.querySelector('[aria-current=\"page\"][data-thumbnail]').dataset.thumbnail"), "2");
  await viewerButton("Fit Page");
  assertFitPage(await geometry(2));
  const point = await evaluate(`(() => {
    const r = document.querySelector('[data-page="2"]').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  const zoom = () => evaluate("parseInt(document.querySelector('[aria-label=\"Zoom percentage\"]').textContent, 10)");
  const before = await zoom();
  await command("Input.dispatchMouseEvent", { type: "mouseWheel", ...point, deltaX: 0, deltaY: -280, modifiers: 2 });
  await waitFor(`parseInt(document.querySelector('[aria-label="Zoom percentage"]').textContent, 10) > ${before}`, "Ctrl+wheel zoom");
  const enlarged = await geometry(2);
  assert.ok(Math.abs((point.x - enlarged.page.x) / enlarged.page.width - 0.5) < 0.02);
  assert.ok(Math.abs((point.y - enlarged.page.y) / enlarged.page.height - 0.5) < 0.02);
  const increased = await zoom();
  await command("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 2, mobile: false });
  await waitPage(2);
  assert.equal(await zoom(), increased);
  await waitFor("(() => { const canvas = document.querySelector('[data-page=\"2\"] canvas'); return canvas.width > canvas.clientWidth * 1.5; })()", "high DPI remade canvas");
  const clip = (await geometry(2)).viewport;
  const cursor = { x: Math.round(clip.x + clip.width / 2), y: Math.round(clip.y + clip.height / 2) };
  const left = await evaluate(`document.querySelector('${viewport}').scrollLeft`);
  const dragX = cursor.x + (left > 50 ? 50 : -50);
  await command("Input.dispatchMouseEvent", { type: "mousePressed", ...cursor, button: "left", buttons: 1, clickCount: 1 });
  await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: dragX, y: cursor.y, button: "left", buttons: 1 });
  await command("Input.dispatchMouseEvent", { type: "mouseReleased", x: dragX, y: cursor.y, button: "left", clickCount: 1 });
  assert.ok(Math.abs(await evaluate(`document.querySelector('${viewport}').scrollLeft`) - left) >= 48);
  const top = await evaluate(`document.querySelector('${viewport}').scrollTop`);
  await command("Input.dispatchMouseEvent", { type: "mouseWheel", ...cursor, deltaX: 0, deltaY: 85 });
  await waitFor(`document.querySelector('${viewport}').scrollTop > ${top}`, "ordinary PDF wheel scrolling");
  assert.equal(await zoom(), increased);
  await click('[aria-label="Zoom in"]');
  await click('[aria-label="Zoom out"]');
  assert.equal(await zoom(), increased);
  await waitPage(2);
  await viewerButton("Fit Page");
  await goTo(count + 99, count);
  await evaluate(`document.querySelector('${viewport}').scrollTop = 0`);
  await waitPage(1);
  assert.deepEqual(await readProject(), original);
  assert.equal(await evaluate("pdfPreviewStats.writes"), 0);
  assert.equal(await evaluate("pdfPreviewStats.diagrams"), 1);

  const filename = pdfReportFilenameForTitle(project.title);
  const bytes = await download(filename, () => viewerButton("Download PDF"));
  assert.deepEqual(await evaluate("pdfPreviewStats.buffers"), [hash(bytes)]);
  assert.equal(await evaluate("pdfPreviewStats.diagrams"), 1, "same document without regeneration");
  const originalPages = await inspectPdf(bytes);
  assert.equal(originalPages.length, count);
  assert.ok(originalPages[1].width > originalPages[1].height);
  const text = originalPages.map(page => page.text).join(" ");
  for (const section of ["Harness Diagram", "Connection Mapping", "Twisted Pairs", "Bill of Materials", "PATCH-CAT6A-1M"]) {
    assert.ok(text.includes(section), section);
  }
  assert.ok(!text.includes("Harness Schematic"));
  const bomPage = originalPages.findIndex(page => page.text.includes("Bill of Materials") && page.text.includes("ALT-PATCH")) + 1;
  assert.ok(bomPage, "approved alternatives on BOM page");
  await goTo(bomPage);
  await screenshot("bom-preview.png");
  await rename(join(output, filename), join(output, "preview-without-schematic.pdf"));

  await viewerButton("Back to Settings");
  assert.ok(await evaluate("document.querySelector('.report-export-settings').open"));
  assert.equal(await evaluate(`document.querySelector('${option}').checked`), false);
  await click(option);
  await preview();
  assert.equal(await evaluate("pdfPreviewStats.diagrams"), 2);
  const schematicBytes = await download(filename, () => viewerButton("Download PDF"));
  assert.equal(await evaluate("pdfPreviewStats.buffers.at(-1)"), hash(schematicBytes));
  assert.ok((await inspectPdf(schematicBytes)).some(page => page.text.includes("Harness Schematic")));
  await rename(join(output, filename), join(output, "preview-with-schematic.pdf"));

  await setValue(".title-input", "Changed during preview");
  await waitFor(`document.querySelector('${viewer}').textContent.includes('This preview shows the earlier report')`, "stale preview notice");
  const earlier = await download(filename, () => viewerButton("Download PDF"));
  assert.equal(hash(earlier), hash(schematicBytes), "stale preview downloads the reviewed snapshot");
  await rename(join(output, filename), join(output, "preview-stale-snapshot.pdf"));
  await viewerButton("Back to Settings");
  assert.equal(await evaluate(`document.querySelector('${option}').checked`), true);
  await click(option);
  await click('[aria-label="Export PDF report"]');
  const directBytes = await download(pdfReportFilenameForTitle("Changed during preview"), async () => {});
  assert.ok(!(await inspectPdf(directBytes)).some(page => page.text.includes("Harness Schematic")));
  assert.equal(await evaluate(`Boolean(document.querySelector('${viewer}'))`), false);
  await saved();

  const sizes = [count];
  for (const [minimum, extra] of [[35, 9], [100, 145]]) {
    const large = fixture(`PDF Preview ${minimum} page check`, extra);
    await loadFixture(large);
    const total = await preview();
    sizes.push(total);
    assert.ok(total >= minimum, `Expected at least ${minimum}, got ${total}`);
    const paints = await evaluate(`({
      pages: document.querySelectorAll('.project-viewer-pdf-page canvas').length,
      thumbnails: document.querySelectorAll('.project-viewer-pdf-thumb-page canvas').length
    })`);
    assert.ok(paints.pages < 8 && paints.thumbnails < total / 2, JSON.stringify(paints));
    await goTo(total);
    assert.ok(!await evaluate("document.querySelector('[data-page=\"1\"] canvas')"));
    await key("Escape");
    await waitFor(`!document.querySelector('${viewer}')`, "preview closed");
    assert.equal(await evaluate("document.querySelectorAll('.project-viewer-pdf-page canvas, .project-viewer-pdf-thumb-page canvas').length"), 0);
  }
  assert.deepEqual(exceptions, []);
  console.log(JSON.stringify({ result: "passed", pageCounts: sizes, representativeSha256: hash(bytes), output }, null, 2));
}
