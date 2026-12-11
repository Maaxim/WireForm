import assert from "node:assert/strict";
import test from "node:test";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { buildAssemblyDrawingGraph, resolveAssemblyDrawingPlacement } from "../app/assembly-drawing-model.ts";
import { layoutAssemblyDrawing } from "../app/assembly-drawing.ts";
import { buildAssemblyOverview } from "../app/assembly-overview.ts";
import { buildReportBom } from "../app/bom.ts";
import { buildHarnessReportModel, renderHarnessReportHtml } from "../app/html-report.ts";
import { createEmptyProject, makeComponent } from "../app/model.ts";
import { buildHarnessPdfDocument, choosePdfDiagramLayout, generateHarnessPdf } from "../app/pdf-report.ts";
import { shouldIncludeHarnessAssemblyDrawing } from "../app/report-export-options.ts";
import { drawingFixture } from "./fixtures/assembly-drawing.mjs";
import { SAFE_MANUFACTURING_SVG } from "./fixtures/purchased-assemblies.mjs";

const projection = project => {
  const bom = buildReportBom(project);
  return { bom, graph: buildAssemblyDrawingGraph(project, buildAssemblyOverview(project, { bom }).root, bom) };
};
const drawingSection = html => /<section[^>]*id="harness-assembly-drawing">([\s\S]*?)<\/section>/.exec(html)?.[1];

test("physical drawing resolves cyclic, parallel, branched, shielded, purchased and disconnected components", () => {
  const project = drawingFixture();
  const snapshot = structuredClone(project);
  const { graph, bom } = projection(project);
  assert.equal(graph.groups.length, 3);
  assert.deepEqual(new Set(graph.groups.find(group => group.runIds.includes("bundle")).connectorIds), new Set(["j3", "j4", "j5"]));
  assert.equal(graph.groups.filter(group => group.runIds.length === 0)[0].connectorIds[0], "j6");
  const bundle = graph.runs.find(run => run.id === "bundle");
  assert.deepEqual(bundle.dimension, { min: 220, max: 250, complete: true });
  assert.ok(bundle.conductorBomItems.length > 1);
  assert.ok(bundle.conductorBomItems.every(item => bom.rows[item - 1].designators.some(ref => ref.startsWith("B9"))));
  assert.deepEqual(bundle.endpoints.to, [{ connectorId: "j4", conductors: [0] }, { connectorId: "j5", conductors: [1] }]);
  assert.deepEqual(bundle.pairs, [{ name: "TP9", pitch: "18.5 mm" }]);
  assert.equal(bundle.accessories[0].placement.status, "ambiguous");
  assert.match(bundle.accessories[0].placement.reason, /Branch midpoint/);
  const purchased = graph.runs.find(run => run.id === "c1");
  assert.equal(purchased.kind, "purchased");
  assert.deepEqual(purchased.pairs, [{ name: "FACTORY-TP", pitch: "25–30 mm" }]);
  assert.equal(bom.rows[purchased.bomItem - 1].mpn, "PATCH-CAT6A-1M");
  const factory = graph.connectors.find(connector => connector.id === "j1");
  assert.equal(factory.factoryOwner, "C1");
  assert.equal(factory.bomItem, undefined);
  assert.deepEqual(factory.parts.filter(part => /Crimp/i.test(part.label)),
    [{ label: "Crimp contact", included: true, quantity: "8 pcs" }]);
  const service = graph.connectors.find(connector => connector.id === "j3");
  const contacts = service.parts.filter(part => /Crimp/i.test(part.label));
  assert.equal(contacts.length, 1);
  assert.equal(contacts[0].quantity, "2 pcs");
  assert.equal(bom.rows[contacts[0].bomItem - 1].mpn, "NORMAL-CONTACT");
  const cable = graph.runs.find(run => run.id === "c2");
  assert.equal(cable.shieldColor, "BK");
  assert.deepEqual(cable.endpoints.from, [{ connectorId: "j3", conductors: [-1, 0, 1] }]);
  assert.deepEqual(project, snapshot);

  const reversed = { ...project, components: [...project.components].reverse(),
    links: [...project.links].reverse().map(link => ({ ...link, from: link.to, to: link.from })) };
  assert.deepEqual(projection(reversed).graph, graph);
});

test("placements preserve endpoint ordering, split pieces, offsets and centre positions", () => {
  const project = drawingFixture();
  const { graph, bom } = projection(project);
  const wire = graph.runs.find(run => run.id === "wire");
  assert.equal(wire.color, "BUWH");
  assert.deepEqual(wire.endpoints.from, [{ connectorId: "j4", conductors: [0] }]);
  const [shrink, center, from, to, tie, unspecified] = wire.accessories;
  assert.equal(shrink.quantity, 40);
  assert.equal(shrink.pieceLengthMm, 20);
  assert.deepEqual(shrink.placement.positions, [{ end: "from", fraction: 0 }, { end: "to", fraction: 1 }]);
  assert.equal(bom.rows[shrink.bomItem - 1].quantity, 40);
  assert.deepEqual(center.placement.positions, [{ fraction: 0.5 }]);
  assert.equal(center.placement.description, "Centred at 300 mm");
  assert.equal(from.placement.description, "120 mm from J4 (From end)");
  assert.equal(from.placement.positions[0].fraction, 0.2);
  assert.equal(to.placement.description, "121.5 mm from J3 (To end)");
  assert.equal(to.placement.positions[0].fraction, 1 - 121.5 / 600);
  assert.equal(tie.placement.status, "resolved");
  assert.deepEqual(unspecified.placement.positions, []);
  const component = project.components.find(node => node.id === "wire");
  const names = new Map(graph.connectors.map(connector => [connector.id, connector.designator]));
  assert.equal(resolveAssemblyDrawingPlacement({ ...component, length: "" }, component.additionalComponents[1], wire.endpoints, names).status, "ambiguous");
  assert.equal(resolveAssemblyDrawingPlacement(component, component.additionalComponents[2], { ...wire.endpoints, from: [] }, names).status, "ambiguous");
  const layout = layoutAssemblyDrawing(graph);
  const blocks = layout.flatMap(sheet => sheet.blocks);
  const markers = blocks.find(block => block.kind === "run" && block.run.id === "wire").markers;
  assert.equal(markers.filter(marker => marker.accessory === shrink).length, 2);
  assert.notEqual(markers.find(marker => marker.accessory === from).dy, markers.find(marker => marker.accessory === tie).dy);
});

test("optional drawing is vector, defaults on, and is independent of the other report sections", () => {
  assert.equal(shouldIncludeHarnessAssemblyDrawing(), true);
  const model = buildHarnessReportModel(drawingFixture(), SAFE_MANUFACTURING_SVG);
  const html = renderHarnessReportHtml(model);
  const section = drawingSection(html);
  assert.match(html, /href="#diagram">Diagram<\/a><a href="#harness-assembly-drawing"/);
  assert.match(html, /id="diagram"[\s\S]*?<\/section>\s*<section[^>]*id="harness-assembly-drawing"/);
  assert.match(section, /<svg[\s\S]*?Not to scale/);
  assert.match(section, /<image\b[^>]*href="data:image\/png/);
  assert.match(section, /Heat shrink · Item #\d+ · 20 mm each · 40 mm total/);
  assert.match(section, /Conductor lengths: 220–250 mm/);
  assert.match(section, /BOM items: #\d+/);
  assert.match(section, /25–30 mm pitch/);
  assert.match(section, /18.5 mm pitch/);
  assert.match(section, /Branch routing unspecified/);
  assert.match(section, /Unspecified &lt;reference&gt; &amp; part/);
  assert.doesNotMatch(section, /FACTORY-SIGNAL|FACTORY-CONTACT|PATCH-CAT6A|EXTERNAL-FERRITE|Pin [0-9]|<text[^>]*>\d+:\d+/);
  for (const includeHarnessAssemblyDrawing of [true, false]) {
    const options = { includeHarnessAssemblyDrawing, includeAssemblyOverview: false, includeHarnessSchematic: true };
    const selected = renderHarnessReportHtml(model, options);
    assert.equal(Boolean(drawingSection(selected)), includeHarnessAssemblyDrawing);
    assert.match(selected, /id="harness-schematic"/);
    assert.doesNotMatch(selected, /id="assembly-overview"/);
    const headings = buildHarnessPdfDocument(model, options).content.filter(node => node.headlineLevel === 1).map(node => node.text);
    const diagramIndex = headings.indexOf("Harness Diagram");
    const expectedDrawings = includeHarnessAssemblyDrawing
      ? model.assemblyDrawing.map((_, index) => index ? `Harness Assembly Drawing · Sheet ${index + 1}` : "Harness Assembly Drawing")
      : [];
    assert.deepEqual(headings.filter(heading => heading.startsWith("Harness Assembly Drawing")), expectedDrawings);
    assert.deepEqual(headings.slice(diagramIndex, diagramIndex + 2 + expectedDrawings.length),
      ["Harness Diagram", ...expectedDrawings, "Harness Schematic"]);
    assert.ok(headings.includes("Bill of Materials"));
  }
  const empty = buildHarnessReportModel(createEmptyProject(), SAFE_MANUFACTURING_SVG);
  assert.equal(drawingSection(renderHarnessReportHtml(empty)), undefined);
  assert.doesNotMatch(JSON.stringify(buildHarnessPdfDocument(empty).content), /Harness Assembly Drawing/);
  const simple = createEmptyProject();
  simple.components.push(makeComponent("connector", 1, "j1"));
  const shortSheet = buildHarnessReportModel(simple, SAFE_MANUFACTURING_SVG).assemblyDrawing[0];
  assert.equal(choosePdfDiagramLayout(shortSheet.svg).pageOrientation, "landscape");
});

test("large drawings paginate deterministically without splitting symbols or duplicating physical blocks", () => {
  const project = drawingFixture();
  for (let index = 10; index < 31; index++) {
    const connector = makeComponent("connector", index, `item-${index}`);
    connector.additionalComponents = Array.from({ length: index === 12 ? 90 : 3 }, (_, part) =>
      ({ id: `part-${part}`, type: `Mount-${index}-${String(part).padStart(3, "0")}`, qty: 1 }));
    project.components.push(connector);
  }
  const { graph } = projection(project);
  const layout = layoutAssemblyDrawing(graph);
  assert.deepEqual(layoutAssemblyDrawing(projection({ ...project, components: [...project.components].reverse() }).graph), layout);
  assert.ok(layout.length >= 5);
  const drawn = new Set(), runIds = new Set();
  for (const sheet of layout) {
    let bottom = 0;
    for (const block of sheet.blocks) {
      assert.ok(block.y >= bottom);
      bottom = block.y + block.height;
      assert.ok(bottom < sheet.height);
      if (block.kind === "run") {
        assert.ok(!runIds.has(block.run.id));
        runIds.add(block.run.id);
      }
      const connectors = block.kind === "run" ? block.owners.filter(Boolean) : block.kind === "connector" ? [block.connector] : [];
      for (const connector of connectors) {
        assert.ok(!drawn.has(connector.id));
        drawn.add(connector.id);
      }
    }
    assert.ok(sheet.height <= 895);
  }
  assert.equal(drawn.size, graph.connectors.length);
  assert.equal(runIds.size, graph.runs.length);
  assert.ok(layout.some(sheet => sheet.blocks.some(block => block.kind === "callout" && /continued/.test(block.caption))));
  const model = buildHarnessReportModel(project, SAFE_MANUFACTURING_SVG);
  assert.equal(model.assemblyDrawing.length, layout.length);
  for (const sheet of model.assemblyDrawing) assert.ok(choosePdfDiagramLayout(sheet.svg).scale >= 0.63);
});

test("actual PDF uses the shared drawing vectors, embedded photos, labels and page bounds", async () => {
  const model = buildHarnessReportModel(drawingFixture(), SAFE_MANUFACTURING_SVG);
  const { blob, warnings } = await generateHarnessPdf(model);
  assert.deepEqual(warnings, []);
  const loading = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false });
  try {
    const pdf = await loading.promise;
    const sheets = [];
    let diagramPage, mappingPage;
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      const items = (await page.getTextContent()).items.filter(item => item.str?.trim());
      if (items.some(item => item.str === "Harness Diagram")) diagramPage = index;
      if (items.some(item => item.str === "Connection Mapping")) mappingPage = index;
      if (!items.some(item => item.str.startsWith("Harness Assembly Drawing"))) continue;
      const drawing = items.filter(item => item.str !== "WireForm" && !item.str.includes("Wiring Harness Report") && !/^Page \d+ \/ \d+$/.test(item.str));
      const [,, width, height] = page.view;
      sheets.push({ page: index, text: drawing.map(item => item.str).join(" "), drawing, width, height, ops: (await page.getOperatorList()).fnArray });
    }
    assert.equal(sheets.length, model.assemblyDrawing.length);
    assert.deepEqual(sheets.map(sheet => sheet.page), sheets.map((_, index) => diagramPage + index + 1));
    assert.equal(mappingPage, diagramPage + sheets.length + 1);
    const allText = sheets.map(sheet => sheet.text).join(" ");
    for (const label of ["C1", "Purchased assembly", "Item #", "Not to scale", "Heat shrink", "40 mm total",
      "220–250 mm", "Centred at 300 mm", "120 mm from J4", "25–30 mm pitch", "18.5 mm pitch"]) assert.ok(allText.includes(label), label);
    assert.ok(sheets.some(sheet => sheet.ops.includes(OPS.paintImageXObject) || sheet.ops.includes(OPS.paintInlineImageXObject)));
    assert.ok(sheets.some(sheet => sheet.height > sheet.width), "dense sheets should use portrait");
    for (const sheet of sheets) {
      assert.ok(sheet.ops.includes(OPS.constructPath));
      for (const item of sheet.drawing) {
        assert.ok(item.transform[4] >= 41 && item.transform[4] + item.width <= sheet.width - 40, item.str);
        assert.ok(item.transform[5] > 44 && item.transform[5] < sheet.height - 44, item.str);
      }
    }
  } finally { await loading.destroy(); }
});
