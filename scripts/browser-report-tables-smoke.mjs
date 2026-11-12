// Production downloads, native PDF vectors, browser HTML layout and print layout.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pdfmake from "pdfmake/build/pdfmake.js";
import fonts from "pdfmake/build/vfs_fonts.js";
import { createCanvas, DOMMatrix, ImageData, Path2D } from "@napi-rs/canvas";
import { tablePaginationFixture } from "../tests/fixtures/report-tables.mjs";
import { serializeProjectFile } from "../app/model.ts";
import { htmlReportFilenameForTitle, renderHarnessReportHtml } from "../app/html-report.ts";
import { buildHarnessPdfDocument } from "../app/pdf-report.ts";
import { createPdfReportFontMetrics } from "../app/pdf-font-metrics.ts";

export async function runReportTableChecks({ command, evaluate, click, load, saved, readProject, waitFor, flush, output, exceptions }) {
  const { project, report } = tablePaginationFixture();
  const projectPath = join(output, "report-tables.wireform.json"); await writeFile(projectPath, serializeProjectFile(project)); await load(projectPath); await saved();
  const before = await readProject();
  const downloaded = async filename => {
    const path = join(output, filename);
    for (let attempt = 0; attempt < 300; attempt++) { try { return await readFile(path); } catch { await new Promise(resolve => setTimeout(resolve, 100)); } }
    throw new Error(`Download failed: ${filename}; ${await evaluate("document.querySelector('.notice-bar').textContent")}`);
  };
  await click('[aria-label="Export PDF report"]');
  const productionPdf = await downloaded(htmlReportFilenameForTitle(project.title).replace(/\.html$/, ".pdf"));
  assert.equal(productionPdf.subarray(0, 4).toString(), "%PDF");
  assert.deepEqual(await readProject(), before);
  pdfmake.addVirtualFileSystem(fonts);
  const fontMetrics = await createPdfReportFontMetrics(pdfmake);
  Object.assign(globalThis, { DOMMatrix, ImageData, Path2D });
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const bytes = await pdfmake.createPdf(buildHarnessPdfDocument(report, { fontMetrics, includeDiagram: false, includeHarnessSchematic: false })).getBuffer();
  await writeFile(join(output, "table-stress.pdf"), bytes);
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
  const document = await task.promise, renderedPages = [];
  let gotBom = false, gotContinuation = false;
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number), text = (await page.getTextContent()).items.map(item => item.str).join(" ");
    const continuation = text.replace(/\s/g, "").includes("continued");
    if ((!gotBom && text.includes("START_0")) || (!gotContinuation && continuation)) {
      const viewport = page.getViewport({ scale: 1.5 }), canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
      await writeFile(join(output, `table-page-${number}.png`), canvas.toBuffer("image/png"));
      renderedPages.push(number); canvas.width = canvas.height = 1;
      if (continuation) gotContinuation = true; else gotBom = true;
    }
    page.cleanup();
  }
  assert.ok(gotBom && gotContinuation); await task.destroy();
  const productionTask = pdfjs.getDocument({ data: new Uint8Array(productionPdf), isEvalSupported: false }), native = await productionTask.promise;
  assert.ok(native.numPages > 2); await productionTask.destroy();

  const normal = { ...report, bomRows: report.bomRows.filter(row => !row.mpn.startsWith("ZZZ") && !row.description.startsWith("TALL-LINE")) };
  const htmlPath = join(output, "tables.html"), pathologicalPath = join(output, "pathological-tables.html");
  await writeFile(htmlPath, renderHarnessReportHtml(normal)); await writeFile(pathologicalPath, renderHarnessReportHtml(report));
  const navigate = async path => { await command("Page.navigate", { url: pathToFileURL(path).href }); await waitFor("document.querySelector('#bom .report-table')", "HTML report table"); await flush(); };
  await navigate(htmlPath);
  const geometry = () => evaluate(`Array.from(document.querySelectorAll('.report-table')).map(table=>({width:table.getBoundingClientRect().width,container:table.parentElement.clientWidth,rows:[...table.rows].map(row=>({height:row.getBoundingClientRect().height,cells:[...row.cells].map(cell=>({height:cell.getBoundingClientRect().height,overflow:cell.scrollWidth-cell.clientWidth}))}))}))`);
  let tables = await geometry(); assert.ok(tables.length > 5);
  assert.ok(tables.every(table => Math.abs(table.width - table.container) < 2), "all normal HTML tables fill their content container");
  assert.ok(tables.every(table => table.rows.every(row => row.cells.every(cell => Math.abs(cell.height - row.height) < 1))), "row cells share automatic heights");
  assert.ok(await evaluate(`Array.from(document.querySelectorAll('.wire-color-value>span:last-child')).every(span=>{const r=document.createRange();r.selectNodeContents(span);return r.getClientRects().length===1})`), "common bi-colors remain together at normal width");
  await evaluate(`document.querySelector('#bom').scrollIntoView()`); await flush();
  const screenshot = await command("Page.captureScreenshot", { format: "png" }); await writeFile(join(output, "table-html.png"), Buffer.from(screenshot.data, "base64"));
  await command("Emulation.setDeviceMetricsOverride", { width: 620, height: 800, deviceScaleFactor: 1, mobile: false }); await flush();
  assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"), "narrow reports contain horizontal scrolling inside table wrappers");
  await navigate(pathologicalPath); await command("Emulation.setEmulatedMedia", { media: "print" }); await flush();
  tables = await geometry(); assert.ok(tables.every(table => table.width <= table.container + 2), "pathological print tables stay within printable container");
  assert.ok(tables.every(table => table.rows.every(row => row.cells.every(cell => cell.overflow < 3))), "print text is not clipped horizontally");
  const printed = await command("Page.printToPDF", { printBackground: true, preferCSSPageSize: true }); await writeFile(join(output, "html-printed.pdf"), Buffer.from(printed.data, "base64"));
  await command("Emulation.setEmulatedMedia", { media: "screen" });
  assert.deepEqual(exceptions, []);
  console.log(JSON.stringify({ result: "passed", renderedPages, verified: ["actual production PDF download/font metrics", "full-width browser tables", "automatic row/cell heights", "bi-color grouping", "narrow screens", "print pathological tokens", "real PDF repeated headers and continuation screenshots"], output }, null, 2));
}
