import assert from "node:assert/strict";
import test from "node:test";
import pdfmake from "pdfmake/build/pdfmake.js";
import fonts from "pdfmake/build/vfs_fonts.js";
import { tablePaginationFixture } from "./fixtures/report-tables.mjs";
import { buildHarnessPdfDocument, getPdfPageContentArea } from "../app/pdf-report.ts";
import { createPdfReportFontMetrics } from "../app/pdf-font-metrics.ts";

pdfmake.addVirtualFileSystem(fonts);
const metrics = await createPdfReportFontMetrics(pdfmake);
const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");

test("PDF metrics use real regular/bold Roboto advances and line heights", () => {
  assert.ok(metrics.width("WWW", 7.5) > metrics.width("iii", 7.5) * 3);
  assert.ok(metrics.lineHeight(7.5) > 7.5);
  assert.notEqual(metrics.width("Manufacturer", 7.5), metrics.width("Manufacturer", 7.5, true));
  assert.equal(metrics.width("Green / Yellow (GNYE)", 7.5), metrics.width("Green / Yellow (GNYE)", 7.5));
});

for (const pageSize of [undefined, { width: 612, height: 792 }]) test(`real ${pageSize ? "Letter" : "A4"} PDF: full-width landscape tables, intact rows, repeated headers, safe tall-row continuation`, async () => {
  const { report, project } = tablePaginationFixture(), before = JSON.stringify({ report, project });
  const options = { fontMetrics: metrics, pageSize, includeDiagram: false, includeHarnessSchematic: false, includeImages: false };
  const definition = buildHarnessPdfDocument(report, options);
  const bytes = await pdfmake.createPdf(definition).getBuffer(); assert.equal(Buffer.from(bytes).subarray(0, 4).toString(), "%PDF");
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true });
  const document = await task.promise, pages = [];
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number), viewport = page.getViewport({ scale: 1 }), text = await page.getTextContent();
    const rendered = text.items.map(item => item.str).join(" ");
    assert.ok(rendered.includes("Report table pagination — Wiring Harness Report"), `page ${number} retains the report header`);
    pages.push(rendered);
    const bom = rendered.includes("Mega-Fit") || rendered.includes("TALL-LINE") || rendered.includes("continued");
    if (bom) {
      assert.ok(viewport.width > viewport.height, "existing landscape section orientation is preserved");
      for (const heading of ["Item", "Category", "Manufacturer", "MPN", "Description", "Qty", "Unit", "Approved"]) assert.ok(rendered.includes(heading), `${heading} repeats on BOM page ${number}`);
    }
    for (const item of text.items) {
      if (!item.str.trim() || item.str.includes("Report table pagination") || item.str === "WireForm" || /^Page \d+ \/ \d+$/.test(item.str)) continue;
      const left = item.transform[4], right = left + item.width;
      assert.ok(left >= 41 && right <= viewport.width - 41, `text remains within horizontal margins on page ${number}: ${item.str}`);
      const bottom = viewport.height - item.transform[5];
      assert.ok(bottom <= viewport.height - 43, `text does not overlap footer: ${item.str}`);
    }
    page.cleanup();
  }
  for (let index = 0; index < 65; index++) if (index !== 35) {
    const starts = pages.flatMap((text, page) => text.includes(`START_${index} `) ? [page] : []);
    const ends = pages.flatMap((text, page) => new RegExp(`\\bEND_${index}\\b`).test(text) ? [page] : []);
    assert.equal(starts.length, 1, `row ${index} appears exactly once`); assert.deepEqual(starts, ends, `ordinary row ${index} remains intact`);
  }
  const allText = pages.join(" ");
  for (let line = 0; line < 180; line++) assert.ok(allText.includes(`TALL-LINE-${String(line).padStart(4, "0")}`), `tall row line ${line} retained`);
  assert.match(allText.replace(/\s/g, ""), /continued/); assert.ok((allText.match(/Z/g) ?? []).length >= 1200, "pathological MPN is fully preserved");
  assert.ok(pages.length < 35, "no runaway blank-page loop");
  assert.deepEqual(getPdfPageContentArea("landscape", options).width, (pageSize?.height ?? 841.89) - 84);
  assert.equal(JSON.stringify({ report, project }), before, "rendering never mutates report data or project");
  await task.destroy();
});
