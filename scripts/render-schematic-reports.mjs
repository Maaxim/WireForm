// Generate real pdfmake reports and render the resulting PDF pages locally with PDF.js.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import pdfmake from "pdfmake/build/pdfmake.js";
import fonts from "pdfmake/build/vfs_fonts.js";
import { createCanvas, DOMMatrix, ImageData, Path2D } from "@napi-rs/canvas";
import { schematicAssemblyFixture } from "../tests/fixtures/schematic-assemblies.mjs";
import { buildHarnessReportModel, renderHarnessReportHtml } from "../app/html-report.ts";
import { buildHarnessPdfDocument } from "../app/pdf-report.ts";
import { buildHarnessSchematicScene, renderSchematicSvg } from "../app/schematic-scene.ts";
import { serializeProjectFile } from "../app/model.ts";

globalThis.DOMMatrix = DOMMatrix; globalThis.ImageData = ImageData; globalThis.Path2D = Path2D;
const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
pdfmake.addVirtualFileSystem(fonts);
const output = resolve(process.argv[2] ?? `work/schematic-phase2-reports/run-${Date.now()}`); await mkdir(output, { recursive: true });
const sourceSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 100"><path d="M20 50L480 50" fill="none" stroke="#216d75"/><text x="30" y="35">Original Harness Diagram retained</text></svg>';
const results = [];
for (const variant of ["simple", "branched", "dense-wide"]) {
  const project = schematicAssemblyFixture(variant === "branched");
  if (variant === "simple") {
    const initial = buildHarnessSchematicScene(project), ferrite = initial.annotations.find(row => row.sourceComponentId === "ferrite");
    project.schematicLayout = { ...initial.layout, componentPresentation: { [ferrite.id]: { anchorId: ferrite.anchorId, positionOnPath: .37,
      labelOffset: { x: ferrite.presentation.labelOffset.x + 20, y: ferrite.presentation.labelOffset.y - 20 } } } };
  }
  if (variant === "dense-wide") {
    const cable = project.components.find(component => component.id === "c1");
    cable.additionalComponents.push(...Array.from({ length: 18 }, (_, index) => ({ id: `dense-${index}`, type: index % 2 ? "Heat shrink" : "Ferrite", pn: `D${index} long engineering reference name ${"Assembly part ".repeat(10)}`, mpn: `DENSE-PN-${index}` })));
    project.schematicLayout = buildHarnessSchematicScene(project).layout;
    project.schematicLayout.connectorPositions.j2 = { x: 2400, y: 100 };
  }
  const report = buildHarnessReportModel(project, sourceSvg), definition = buildHarnessPdfDocument(report, { includeHarnessSchematic: true });
  await writeFile(join(output, `${variant}.wireform.json`), serializeProjectFile(project));
  await writeFile(join(output, `${variant}.html`), renderHarnessReportHtml(report, { includeHarnessSchematic: true }));
  await writeFile(join(output, `${variant}.svg`), renderSchematicSvg(report.schematic));
  const bytes = Buffer.from(await pdfmake.createPdf(definition).getBuffer()); await writeFile(join(output, `${variant}.pdf`), bytes);
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true,
    standardFontDataUrl: resolve("node_modules/pdfjs-dist/standard_fonts") + "/" });
  const document = await task.promise, text = [], drawings = [];
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number), pageText = (await page.getTextContent()).items.map(item => item.str).join(" "); text.push(pageText);
    if (pageText.includes("Harness Schematic") || pageText.includes("Schematic Assembly Components")) {
      const operators = await page.getOperatorList();
      assert.ok(!operators.fnArray.includes(pdfjs.OPS.paintImageXObject), "schematic page remains vector, with no rasterized screenshot");
      const viewport = page.getViewport({ scale: 1.5 }), canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
      const filename = `${variant}-page-${number}.png`; await writeFile(join(output, filename), canvas.toBuffer("image/png"));
      drawings.push({ page: number, filename, width: viewport.width, height: viewport.height });
      canvas.width = canvas.height = 1;
    }
    page.cleanup();
  }
  const fullText = text.join(" ");
  for (const annotation of report.schematic.annotations) {
    assert.ok(fullText.includes(annotation.partNumber || annotation.label.split(" ")[0]), `PDF retains ${annotation.label}`);
  }
  assert.ok(drawings.length, "real schematic pages render");
  if (variant === "branched") assert.ok(fullText.includes("Unplaced Components"));
  if (variant === "dense-wide") assert.ok(drawings.some(page => page.width > page.height), "wide schematic has landscape pages");
  results.push({ variant, pages: document.numPages, annotations: report.schematic.annotations.length, drawings });
  await task.destroy();
}
await writeFile(join(output, "verification.json"), JSON.stringify(results, null, 2));
console.log(JSON.stringify({ result: "passed", output, cases: results.map(({ variant, pages, annotations, drawings }) => ({ variant, pages, annotations, renderedSchematicPages: drawings.length })) }, null, 2));
