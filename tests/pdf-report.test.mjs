import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const bom = await import("../app/bom.ts");
const htmlReport = await import("../app/html-report.ts");
const model = await import("../app/model.ts");
const pdfReport = await import("../app/pdf-report.ts");

const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAA";
const SAFE_SVG = `<svg width="240pt" height="120pt" viewBox="0 0 240 120" xmlns="http://www.w3.org/2000/svg"><rect x="1" y="1" width="238" height="118" fill="white" stroke="black"/><text x="12" y="60">Harness µ Ω ° ± ×</text></svg>`;

function component(kind, id, designator) {
  const value = model.makeComponent(kind, 1, id);
  value.designator = designator;
  return value;
}

function projectFixture() {
  const project = model.createEmptyProject("Prüfstand µ Harness");
  project.revision = "C";
  project.company = "Müller & Söhne";
  project.notes = "Assembly notes\n\n- Verify ±0.2 mm\n- Torque 2 N·m";

  const x1 = component("connector", "x1", "X1");
  x1.name = "Control connector";
  x1.pinCount = 2;
  x1.pinLabels = ["CAN_H", "CAN_L"];
  x1.manufacturer = "Molex";
  x1.mpn = "123456";
  x1.photo = {
    dataUrl: PIXEL,
    fileName: "x1.png",
    mimeType: "image/png",
    width: 1,
    height: 1,
    alt: "X1 connector",
  };
  x1.approvedAlternatives = [
    { id: "alt-x1", manufacturer: "TE Connectivity", mpn: "ABC123", note: "Drop-in" },
  ];
  x1.additionalComponents = [
    {
      id: "acc-x1",
      type: "Secondary Lock / TPA",
      manufacturer: "Molex",
      mpn: "5051520400",
      qty: 1,
      unit: "pcs",
    },
  ];

  const w1 = component("wire", "w1", "W1");
  w1.name = "CAN high";
  w1.wireCount = 1;
  w1.wireLabels = ["CAN_H"];
  w1.colors = ["WH"];
  w1.length = "0.22 m";
  w1.gauge = "24 AWG";
  w1.manufacturer = "Alpha Wire";
  w1.mpn = "6713";
  w1.approvedAlternatives = [
    { id: "alt-w1", manufacturer: "Wire GmbH", mpn: "ALT-001", note: "Prototype" },
  ];
  w1.additionalComponents = [
    {
      id: "acc-w1",
      type: "Wire label",
      manufacturer: "Brady",
      mpn: "B-342",
      qty: 1,
      qtyMultiplier: "terminations",
      unit: "pcs",
      placement: { scope: "termination", end: "both", note: "Near connector" },
    },
  ];

  const w2 = component("wire", "w2", "W2");
  w2.name = "CAN low";
  w2.wireCount = 1;
  w2.wireLabels = ["CAN_L"];
  w2.colors = ["BU"];
  w2.length = "0.22 m";
  w2.gauge = "24 AWG";

  const c1 = component("cable", "c1", "C1");
  c1.name = "Power cable";
  c1.wireCount = 2;
  c1.length = "1.5 m";
  c1.approvedAlternatives = [
    { id: "alt-c1", manufacturer: "Cable Co", mpn: "C-ALT" },
  ];

  const b1 = component("bundle", "b1", "B1");
  b1.name = "Loose wire bundle";
  b1.wireCount = 3;
  b1.length = "0.5 m";
  b1.approvedAlternatives = [
    { id: "alt-b1", manufacturer: "Bundle Co", mpn: "B-ALT" },
  ];

  project.components = [x1, w1, w2, c1, b1];
  project.links = [
    {
      id: "link-x1-w1",
      from: { nodeId: x1.id, portId: "pin:1", side: "right" },
      to: { nodeId: w1.id, portId: "wire:1", side: "left" },
      termination: {
        contact: { manufacturer: "TE", mpn: "CONTACT-1" },
        seal: { manufacturer: "TE", mpn: "SEAL-1" },
        stripLength: "5 mm",
        tooling: "Applicator 42",
        notes: "Inspect crimp",
      },
    },
    {
      id: "link-x1-w2",
      from: { nodeId: x1.id, portId: "pin:2", side: "right" },
      to: { nodeId: w2.id, portId: "wire:1", side: "left" },
      termination: { contact: { manufacturer: "TE", mpn: "CONTACT-2" } },
    },
  ];
  project.twistedPairs = [
    {
      id: "pair-1",
      designator: "TP1",
      members: [w1.id, w2.id],
      twistPitch: { mode: "nominal", value: 25 },
      twistDirection: "Z",
      note: "Data pair",
    },
  ];
  return project;
}

function visit(value, callback) {
  if (value === null || value === undefined || typeof value === "function") return;
  callback(value);
  if (Array.isArray(value)) {
    for (const item of value) visit(item, callback);
  } else if (typeof value === "object") {
    for (const item of Object.values(value)) visit(item, callback);
  }
}

function allText(value) {
  const values = [];
  visit(value, (item) => {
    if (typeof item === "string" || typeof item === "number") values.push(String(item));
  });
  return values.join("\n");
}

function findNodes(value, predicate) {
  const nodes = [];
  visit(value, (item) => {
    if (typeof item === "object" && !Array.isArray(item) && predicate(item)) nodes.push(item);
  });
  return nodes;
}

test("PDF renderer consumes the shared report model and native BOM rows", async () => {
  const project = projectFixture();
  const before = structuredClone(project);
  const report = htmlReport.buildHarnessReportModel(project, SAFE_SVG);
  assert.deepEqual(report.bomRows, bom.buildBomRows(project));

  const definition = pdfReport.buildHarnessPdfDocument(report);
  assert.deepEqual(project, before, "PDF definition generation must not mutate project state");
  const coverTable = definition.content.find((node) => node.table);
  assert.deepEqual(coverTable.table.body.map((row) => row.map((cell) => cell.text)), [
    ["PROJECT / HARNESS", project.title],
    ["COMPANY", project.company],
    ["REVISION", project.revision],
  ]);
  const rendered = allText(definition.content);
  for (const expected of [
    "Prüfstand µ Harness",
    "Müller & Söhne",
    "REVISION",
    "C",
    "TE Connectivity",
    "ABC123",
    "Secondary Lock / TPA",
    "5051520400",
    "CONTACT-1",
    "SEAL-1",
    "5 mm",
    "Applicator 42",
    "Wire label",
    "B-342",
    "Wire GmbH",
    "Cable Co",
    "Bundle Co",
    "TP1",
    "25 mm",
    "Assembly notes",
    "±0.2 mm",
  ]) {
    assert.match(rendered, new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.doesNotMatch(rendered, /Validation/i);
});

test("PDF uses sanitized diagram SVG as vector input and embeds valid connector images", () => {
  const report = htmlReport.buildHarnessReportModel(projectFixture(), SAFE_SVG);
  const definition = pdfReport.buildHarnessPdfDocument(report, { includeHarnessSchematic: true });
  const diagramLayout = pdfReport.choosePdfDiagramLayout(report.diagramSvg);
  const svgNodes = findNodes(definition.content, (node) => typeof node.svg === "string");
  assert.ok(svgNodes.length >= 2, "original diagram and shared schematic are vector inputs");
  assert.equal(svgNodes[0].svg, report.diagramSvg);
  assert.deepEqual(svgNodes[0].fit, diagramLayout.fit);

  const imageNodes = findNodes(definition.content, (node) => typeof node.image === "string");
  assert.equal(imageNodes.length, 1);
  assert.equal(imageNodes[0].image, PIXEL);
  assert.match(allText(definition.content), /X1 connector/);
});

test("PDF diagram orientation chooses the larger printable scale and restores portrait", () => {
  const svg = (width, height) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><path d="M0 0L${width} ${height}" /></svg>`;
  const wide = pdfReport.choosePdfDiagramLayout(svg(1600, 300));
  const tall = pdfReport.choosePdfDiagramLayout(svg(300, 1600));
  const square = pdfReport.choosePdfDiagramLayout(svg(800, 800));

  assert.equal(wide.pageOrientation, "landscape");
  assert.equal(tall.pageOrientation, "portrait");
  assert.equal(square.pageOrientation, "portrait");
  assert.ok(Math.abs(wide.fit[0] - (841.89 - 42 - 42)) < 0.001);
  assert.ok(Math.abs(tall.fit[1] - (841.89 - 54 - 44 - 40)) < 0.001);
  assert.equal(
    wide.scale,
    Math.min(wide.fit[0] / wide.diagramWidth, wide.fit[1] / wide.diagramHeight),
  );
  assert.equal(
    tall.scale,
    Math.min(tall.fit[0] / tall.diagramWidth, tall.fit[1] / tall.diagramHeight),
  );

  const report = htmlReport.buildHarnessReportModel(projectFixture(), svg(1600, 300));
  const definition = pdfReport.buildHarnessPdfDocument(report);
  const headings = findNodes(
    definition.content,
    (node) => node.style === "sectionHeading",
  );
  const diagramHeading = headings.find((node) => node.text === "Harness Diagram");
  const mappingHeading = headings.find((node) => node.text === "Connection Mapping");
  assert.equal(diagramHeading.pageOrientation, "landscape");
  assert.equal(mappingHeading.pageOrientation, "portrait");
  const svgNode = findNodes(definition.content, (node) => typeof node.svg === "string")[0];
  assert.equal(svgNode.svg, report.diagramSvg);
  assert.deepEqual(svgNode.fit, wide.fit);
});

test("every report table fills its active page width including landscape BOM and content-only tables", () => {
  const definition = pdfReport.buildHarnessPdfDocument(htmlReport.buildHarnessReportModel(projectFixture(), SAFE_SVG), { includeHarnessSchematic: true, includeAssemblyOverview: false });
  let orientation = definition.pageOrientation;
  function check(content, available) {
    if (!content || typeof content !== "object") return;
    if (Array.isArray(content)) { content.forEach(node => check(node, available)); return; }
    if (content.pageOrientation) orientation = content.pageOrientation;
    const width = available ?? pdfReport.getPdfPageContentArea(orientation).width;
    if (content.table) {
      const chrome = content.layout === "noBorders" ? 8 : content.table.widths.length * 8 + (content.table.widths.length + 1) * .5;
      assert.ok(Math.abs(content.table.widths.reduce((sum, value) => sum + value, 0) + chrome - width) < 1e-8);
      assert.equal(content.table.dontBreakRows, true); assert.equal(content.table.heights, undefined);
    }
    if (content.stack) check(content.stack, width);
    if (content.columns) {
      const gap = content.columnGap ?? 0, fixed = content.columns.reduce((sum, column) => sum + (typeof column.width === "number" ? column.width : 0), 0);
      const flexible = content.columns.filter(column => typeof column.width !== "number").length;
      for (const column of content.columns) check(column, typeof column.width === "number" ? column.width : (width - fixed - gap * (content.columns.length - 1)) / flexible);
    }
  }
  check(definition.content);
});

test("page geometry handles selected orientation, custom sizes, unequal margins and border/padding chrome", () => {
  const settings = { pageSize: { width: 612, height: 792 }, pageMargins: [30, 40, 50, 60] };
  assert.deepEqual(pdfReport.getPdfPageContentArea("portrait", settings), { width: 532, height: 692 });
  assert.deepEqual(pdfReport.getPdfPageContentArea("landscape", settings), { width: 712, height: 512 });
  assert.equal(pdfReport.getPdfTableContentWidth(3, "landscape", settings), 712 - 24 - 2);
  const definition = pdfReport.buildHarnessPdfDocument(htmlReport.buildHarnessReportModel(projectFixture(), SAFE_SVG), settings);
  assert.deepEqual(definition.pageSize, settings.pageSize); assert.deepEqual(definition.pageMargins, settings.pageMargins);
});

test("ordinary rows remain intact and oversized rows get bounded, marked continuations with no dropped text", () => {
  const metrics = { width: value => value.length * 4, lineHeight: () => 10 };
  const header = [{ text: "Item", style: "tableHeader" }, { text: "Approved alternatives", style: "tableHeader" }];
  const long = Array.from({ length: 200 }, (_, index) => `Line ${index + 1} contact information`).join("\n");
  const body = [header, [{ text: "1", style: "tableCell" }, { text: "Short", style: "tableCell" }], [{ text: "2", style: "tableCell" }, { text: long, style: "tableCell" }]];
  const before = structuredClone(body), result = pdfReport.preparePdfTableRows(body, [45, 230], { orientation: "portrait", fontMetrics: metrics, pageSize: { width: 400, height: 500 } });
  assert.equal(result.body[1], body[1]); assert.deepEqual(body, before);
  assert.ok(result.body.length > body.length); assert.ok(result.body.slice(3).every(row => /Row 2 \(continued\)/.test(row[0].text)));
  const restored = result.body.slice(2).map(row => row[1].text).join("\n"); assert.equal(restored, long);
  assert.ok(result.sourceRows.slice(2).every(index => index === 2));
});

test("PDF cable summary omits endpoint lists while retaining physical metadata", () => {
  const report = htmlReport.buildHarnessReportModel(projectFixture(), SAFE_SVG);
  const definition = pdfReport.buildHarnessPdfDocument(report);
  const tables = findNodes(definition.content, (node) => node.table?.body);
  const cableTable = tables.find((node) => {
    const headings = node.table.body[0].map((cell) => cell.text);
    return headings.includes("Designator") && headings.includes("Cond.");
  });
  assert.ok(cableTable);
  const headings = cableTable.table.body[0].map((cell) => cell.text);
  assert.ok(!headings.includes("From"));
  assert.ok(!headings.includes("To"));
  for (const expected of ["W1", "Alpha Wire", "6713", "0.22 m", "1", "24 AWG"]) {
    assert.match(allText(cableTable), new RegExp(expected.replace(".", "\\.")));
  }
  const terminationTable = tables.find((node) =>
    node.table.body[0].some((cell) => cell.text === "Strip"),
  );
  assert.ok(terminationTable);
  assert.match(allText(terminationTable), /CONTACT-1/);
  const conductorTable = tables.find((node) => {
    const headings = node.table.body[0].map((cell) => cell.text);
    return headings.includes("Conductor") && headings.includes("Color");
  });
  assert.ok(conductorTable);
  assert.match(allText(conductorTable), /Red \(RD\)/);
});

test("PDF pinout is compact while Terminations remains authoritative", () => {
  const project = projectFixture();
  project.components.find((item) => item.id === "w1").colors = ["OGWH"];
  project.components.find((item) => item.id === "w2").colors = ["GNWH"];
  const report = htmlReport.buildHarnessReportModel(project, SAFE_SVG);
  const definition = pdfReport.buildHarnessPdfDocument(report);
  const tables = findNodes(definition.content, (node) => node.table?.body);
  const pinout = tables.find((node) => {
    const headings = node.table.body[0].map((cell) => cell.text);
    return headings.includes("Pin") && headings.includes("Wire / Conductor") && headings.includes("Color");
  });
  assert.ok(pinout);
  assert.deepEqual(
    pinout.table.body[0].map((cell) => cell.text),
    ["Pin", "Label", "Wire / Conductor", "Color"],
  );
  assert.ok(pinout.table.widths.every((width) => typeof width === "number"));
  assert.ok(
    Math.abs(
      pinout.table.widths.reduce((sum, width) => sum + width, 0) -
        pdfReport.getPdfTableContentWidth(pinout.table.widths.length, "landscape"),
    ) < 0.02,
  );
  assert.ok(pinout.table.widths[0] < pinout.table.widths[1]);
  assert.ok(pinout.table.widths[1] < pinout.table.widths[2]);
  assert.ok(pinout.table.widths[3] > 100);
  const firstColorCell = pinout.table.body[1][3];
  assert.equal(firstColorCell.columns[0].width, 28);
  assert.equal(firstColorCell.columns[1].text, "Orange / White (OGWH)");
  assert.equal(firstColorCell.columns[1].noWrap, true);
  assert.equal(firstColorCell.columns[0].canvas.length, 3);
  assert.match(allText(pinout), /W1/);
  assert.match(allText(pinout), /Orange \/ White \(OGWH\)/);
  assert.match(allText(pinout), /Green \/ White \(GNWH\)/);
  assert.doesNotMatch(allText(pinout), /24 AWG|CONTACT-1|SEAL-1|5 mm/);

  const terminations = tables.find((node) =>
    node.table.body[0].some((cell) => cell.text === "Strip"),
  );
  assert.ok(terminations);
  assert.match(allText(terminations), /CONTACT-1/);
  assert.match(allText(terminations), /SEAL-1/);
  assert.match(allText(terminations), /5 mm/);
});

test("PDF and HTML share safe compact one-pin connector classification", () => {
  const project = projectFixture();
  const simple = component("connector", "x2", "X2");
  simple.pinCount = 1;
  simple.name = "Blade receptacle";
  simple.manufacturer = "TE";
  simple.mpn = "FASTON-1";
  simple.pinLabels = ["L"];
  const special = component("connector", "x3", "X3");
  special.pinCount = 1;
  special.name = "Service connector";
  special.notes = "Install after test";
  project.components.push(simple, special);
  const report = htmlReport.buildHarnessReportModel(project, SAFE_SVG);
  assert.deepEqual(
    report.connectors.map(({ designator, compact }) => ({ designator, compact })),
    [
      { designator: "X1", compact: false },
      { designator: "X2", compact: true },
      { designator: "X3", compact: false },
    ],
  );
  const html = htmlReport.renderHarnessReportHtml(report);
  assert.match(html, /Simple One-Pin Connectors/);
  assert.match(html, /FASTON-1/);
  assert.match(html, /Install after test/);

  const definition = pdfReport.buildHarnessPdfDocument(report);
  const compactTable = findNodes(definition.content, (node) => {
    const headings = node.table?.body?.[0]?.map((cell) => cell.text) ?? [];
    return headings.includes("Designator") && headings.includes("Pin label");
  })[0];
  assert.ok(compactTable);
  assert.match(allText(compactTable), /X2/);
  assert.match(allText(compactTable), /FASTON-1/);
  assert.match(allText(compactTable), /Blade receptacle/);
  assert.match(allText(compactTable), /L/);
  assert.doesNotMatch(allText(compactTable), /X1|X3/);
  const subsectionHeadings = findNodes(
    definition.content,
    (node) => node.style === "subsectionHeading",
  ).map((node) => node.text);
  assert.ok(subsectionHeadings.includes("X1"));
  assert.ok(subsectionHeadings.includes("X3"));
  assert.ok(!subsectionHeadings.includes("X2"));
});

test("PDF restores pair color swatches and keeps bundle conductor TP context", () => {
  const project = projectFixture();
  const bundle = project.components.find((item) => item.designator === "B1");
  bundle.wireCount = 2;
  bundle.wireLabels = ["PAIR_H", "PAIR_L"];
  bundle.colors = ["BUWH", "WHBU"];
  project.twistedPairs.push({
    id: "pair-bundle",
    designator: "TP2",
    members: [
      { kind: "bundle-conductor", bundleId: bundle.id, conductorId: bundle.conductorIds[0] },
      { kind: "bundle-conductor", bundleId: bundle.id, conductorId: bundle.conductorIds[1] },
    ],
    twistPitch: { mode: "nominal", value: 30 },
    twistDirection: "S",
  });
  const definition = pdfReport.buildHarnessPdfDocument(
    htmlReport.buildHarnessReportModel(project, SAFE_SVG),
  );
  const tables = findNodes(definition.content, (node) => node.table?.body);
  const pairs = tables.find((node) =>
    node.table.body[0].some((cell) => cell.text === "Pair"),
  );
  assert.deepEqual(
    pairs.table.body[0].map((cell) => cell.text),
    [
      "Pair",
      "Member A",
      "Member A color",
      "Member B",
      "Member B color",
      "Pitch",
      "Direction",
      "Notes",
    ],
  );
  assert.match(allText(pairs), /Blue \/ White \(BUWH\)/);
  assert.match(allText(pairs), /White \/ Blue \(WHBU\)/);
  const pairCanvases = findNodes(pairs, (node) => Array.isArray(node.canvas));
  assert.ok(
    pairCanvases.some(
      (node) =>
        node.canvas[0]?.color === "#3f74b8" &&
        node.canvas[1]?.color === "#f5f5f1",
    ),
  );
  assert.ok(
    pairCanvases.some(
      (node) =>
        node.canvas[0]?.color === "#f5f5f1" &&
        node.canvas[1]?.color === "#3f74b8",
    ),
  );
  const conductors = tables.find((node) => {
    const headings = node.table.body[0].map((cell) => cell.text);
    return headings.includes("Conductor") && headings.includes("Twisted pair");
  });
  assert.ok(conductors);
  assert.match(allText(conductors), /Blue \/ White \(BUWH\)/);
  assert.match(allText(conductors), /TP2 \/ B1:PAIR_L/);
});

test("PDF Bundle Conductors reserves width and no-wraps common bicolor values", () => {
  const project = projectFixture();
  const bundle = project.components.find((item) => item.designator === "B1");
  bundle.wireCount = 2;
  bundle.wireLabels = ["PAIR_H", "PAIR_L"];
  bundle.colors = ["GNYE", "OGWH"];
  bundle.gauge = "12 AWG";
  bundle.length = "50 cm";
  project.twistedPairs.push({
    id: "pair-bundle-layout",
    designator: "TP2",
    members: [
      {
        kind: "bundle-conductor",
        bundleId: bundle.id,
        conductorId: bundle.conductorIds[0],
      },
      {
        kind: "bundle-conductor",
        bundleId: bundle.id,
        conductorId: bundle.conductorIds[1],
      },
    ],
    twistDirection: "S",
  });
  const definition = pdfReport.buildHarnessPdfDocument(
    htmlReport.buildHarnessReportModel(project, SAFE_SVG),
  );
  const conductors = findNodes(definition.content, (node) => {
    const headings = node.table?.body?.[0]?.map((cell) => cell.text) ?? [];
    return headings.includes("Conductor") && headings.includes("Twisted pair");
  })[0];
  assert.ok(conductors);
  assert.ok(conductors.table.widths.every((width) => typeof width === "number"));
  assert.ok(
    Math.abs(
      conductors.table.widths.reduce((sum, width) => sum + width, 0) -
        pdfReport.getPdfTableContentWidth(conductors.table.widths.length, "landscape"),
    ) < 0.02,
  );
  assert.ok(conductors.table.widths[2] > conductors.table.widths[0]);
  assert.ok(conductors.table.widths[2] > conductors.table.widths[3]);
  assert.ok(conductors.table.widths[2] > conductors.table.widths[4]);
  assert.match(allText(conductors), /Green \/ Yellow \(GNYE\)/);
  assert.match(allText(conductors), /Orange \/ White \(OGWH\)/);
  assert.match(allText(conductors), /12 AWG/);
  assert.match(allText(conductors), /50 cm/);
  assert.match(allText(conductors), /TP2/);
  const noWrapColorText = findNodes(
    conductors,
    (node) =>
      node.noWrap === true &&
      /(?:Green \/ Yellow|Orange \/ White)/.test(String(node.text ?? "")),
  );
  assert.equal(noWrapColorText.length, 2);
  const swatches = findNodes(conductors, (node) => Array.isArray(node.canvas));
  assert.ok(swatches.length >= 2);
});

test("PDF groups accessories per cable and retains report-only BOM ranges", () => {
  const project = projectFixture();
  const w2 = project.components.find((component) => component.designator === "W2");
  w2.additionalComponents = [
    {
      id: "acc-w2",
      type: "Heat shrink",
      subtype: "Blue",
      qty: 2,
      unit: "pcs",
      placement: { end: "both" },
    },
  ];
  const w3 = component("wire", "w3", "W3");
  project.components.push(w3);
  const nativeBom = bom.buildBomRows(project);
  const report = htmlReport.buildHarnessReportModel(project, SAFE_SVG);
  assert.deepEqual(report.bomRows, nativeBom);
  assert.equal(
    report.cables.find((cable) => cable.designator === "W1")
      .additionalComponents[0].calculatedQuantity,
    1,
  );
  assert.equal(
    report.cables.find((cable) => cable.designator === "W2")
      .additionalComponents[0].calculatedQuantity,
    2,
  );
  const rawDesignators = ["W1", "W2", "W4"];
  const rawSnapshot = [...rawDesignators];
  report.bomRows = [
    {
      category: "Wire",
      manufacturer: "Alpha",
      mpn: "WIRE",
      description: "Test wire",
      quantity: 3,
      unit: "pcs",
      designators: rawDesignators,
      approvedAlternatives: [],
      notes: "",
    },
  ];
  const definition = pdfReport.buildHarnessPdfDocument(report);
  const subsectionHeadings = findNodes(
    definition.content,
    (node) => node.style === "subsectionHeading",
  ).map((node) => node.text);
  assert.ok(subsectionHeadings.includes("W1 Additional Components"));
  assert.ok(subsectionHeadings.includes("W2 Additional Components"));
  assert.ok(!subsectionHeadings.includes("W3 Additional Components"));
  assert.ok(!subsectionHeadings.includes("Cable Additional Components"));
  const accessoryTables = findNodes(definition.content, (node) => {
    const headings = node.table?.body?.[0]?.map((cell) => cell.text) ?? [];
    return headings.includes("Component") && headings.includes("Placement");
  });
  assert.equal(accessoryTables.length, 2);
  const labelItem = nativeBom.findIndex((row) => row.category === "Wire label") + 1;
  const shrinkItem = nativeBom.findIndex((row) => row.category === "Heat shrink") + 1;
  assert.match(allText(accessoryTables[0]), new RegExp(`Wire label, Item #${labelItem}, 1 pcs`));
  assert.match(allText(accessoryTables[0]), /Near connector/);
  assert.match(allText(accessoryTables[1]), new RegExp(`Heat shrink, Item #${shrinkItem}, 2 pcs`));
  assert.match(allText(accessoryTables[1]), /Both ends/);
  const bomTable = findNodes(definition.content, (node) =>
    node.table?.body?.[0]?.some((cell) => cell.text === "Designators"),
  )[0];
  assert.match(allText(bomTable), /W1–W2, W4/);
  assert.match(allText(bomTable), /3/);
  assert.deepEqual(rawDesignators, rawSnapshot);
});

test("connector image alternative text is shared by HTML and PDF", () => {
  const project = projectFixture();
  const alternativeText =
    "Panel-side receptacle, keyed version\nAußenmontage – 90° / µ-version <script>";
  project.components[0].photo.alt = alternativeText;

  const report = htmlReport.buildHarnessReportModel(project, SAFE_SVG);
  assert.equal(report.connectors[0].photo.alt, alternativeText);

  const html = htmlReport.renderHarnessReportHtml(report);
  assert.match(
    html,
    /Panel-side receptacle, keyed version\nAußenmontage – 90° \/ µ-version &lt;script&gt;/,
  );
  assert.doesNotMatch(html, /<script>.*Panel-side receptacle/s);

  const definition = pdfReport.buildHarnessPdfDocument(report);
  const alternativeNodes = findNodes(
    definition.content,
    (node) => node.text === alternativeText,
  );
  assert.equal(alternativeNodes.length, 1);
  assert.equal(alternativeNodes[0].style, "smallText");
  assert.match(allText(definition.content), /Molex/);
  assert.match(allText(definition.content), /123456/);
  assert.match(allText(definition.content), /TE Connectivity/);
  assert.match(allText(definition.content), /Secondary Lock \/ TPA/);
  assert.match(allText(definition.content), /CONTACT-1/);
  assert.match(allText(definition.content), /SEAL-1/);
});

test("blank connector image alternative text creates no HTML caption or PDF text block", () => {
  const project = projectFixture();
  project.components[0].photo.alt = "";
  const report = htmlReport.buildHarnessReportModel(project, SAFE_SVG);
  assert.equal(report.connectors[0].photo.alt, "");

  const html = htmlReport.renderHarnessReportHtml(report);
  assert.doesNotMatch(html, /<figcaption>/);
  assert.match(html, /alt="X1 connector image"/);

  const definition = pdfReport.buildHarnessPdfDocument(report);
  const imageNodes = findNodes(definition.content, (node) => typeof node.image === "string");
  assert.equal(imageNodes.length, 1);
  assert.equal(
    findNodes(definition.content, (node) => node.style === "smallText" && node.text === "").length,
    0,
  );
});

test("missing or invalid connector image is omitted without changing report content", () => {
  const project = projectFixture();
  project.components[0].photo.dataUrl = "https://example.com/connector.png";
  const report = htmlReport.buildHarnessReportModel(project, SAFE_SVG);
  const definition = pdfReport.buildHarnessPdfDocument(report);
  assert.equal(findNodes(definition.content, (node) => "image" in node).length, 0);
  assert.match(allText(definition.content), /Control connector/);
});

test("PDF BOM is the shared model output and alternatives do not add quantity", () => {
  const project = projectFixture();
  const report = htmlReport.buildHarnessReportModel(project, SAFE_SVG);
  const connectorRow = report.bomRows.find((row) => row.mpn === "123456");
  assert.equal(connectorRow.quantity, 1);
  assert.equal(connectorRow.approvedAlternatives.length, 1);

  const definition = pdfReport.buildHarnessPdfDocument(report);
  const tables = findNodes(definition.content, (node) => node.table?.body);
  const bomTable = tables.find((node) => allText(node.table.body[0]).includes("Item"));
  assert.ok(bomTable, "expected PDF BOM table");
  assert.equal(bomTable.table.body.length, report.bomRows.length + 1);
  assert.equal(bomTable.table.headerRows, 1);
  assert.equal(bomTable.table.keepWithHeaderRows, 1);
});

test("all PDF engineering tables repeat headers and footer has page numbering", () => {
  const report = htmlReport.buildHarnessReportModel(projectFixture(), SAFE_SVG);
  const definition = pdfReport.buildHarnessPdfDocument(report, { includeAssemblyOverview: false });
  const tables = findNodes(definition.content, (node) => node.table?.body);
  assert.ok(tables.length >= 8);
  for (const node of tables) {
    if (node.layout === "noBorders") continue;
    assert.equal(node.table.headerRows, 1);
    assert.equal(node.table.keepWithHeaderRows, 1);
  }
  assert.equal(typeof definition.footer, "function");
  assert.match(allText(definition.footer(3, 12, { width: 595, height: 842, orientation: "portrait" })), /Page 3 \/ 12/);
});

test("PDF filename uses the HTML report sanitization convention", () => {
  assert.equal(pdfReport.pdfReportFilenameForTitle(" Harness: Rev Ä / 7 "), "harness-rev-7.pdf");
  assert.equal(pdfReport.pdfReportFilenameForTitle("***"), "wireform-harness.pdf");
});

test("graphics fallback document omits SVG and images but keeps engineering text", () => {
  const report = htmlReport.buildHarnessReportModel(projectFixture(), SAFE_SVG);
  const definition = pdfReport.buildHarnessPdfDocument(report, {
    includeDiagram: false,
    includeImages: false,
  });
  assert.equal(findNodes(definition.content, (node) => "svg" in node || "image" in node).length, 0);
  assert.match(allText(definition.content), /could not be embedded/);
  assert.match(allText(definition.content), /CONTACT-1/);
});

test("the shared PDF generator returns the complete document without downloading it", async () => {
  const model = htmlReport.buildHarnessReportModel(projectFixture(), SAFE_SVG);
  const generated = await pdfReport.generateHarnessPdf(model, "preview.pdf", {
    includeHarnessSchematic: true,
    includeImages: false,
  });
  assert.equal(generated.filename, "preview.pdf");
  assert.equal(generated.blob.type, "application/pdf");
  assert.equal(await generated.blob.slice(0, 4).text(), "%PDF");
  assert.deepEqual(generated.warnings, []);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(await generated.blob.arrayBuffer()), isEvalSupported: false });
  try {
    const pdf = await task.promise;
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      pages.push((await (await pdf.getPage(number)).getTextContent()).items.map(item => item.str).join(" "));
    }
    assert.ok(pages.some(text => text.includes("Harness Schematic")));
    assert.ok(pages.some(text => text.includes("Bill of Materials") && text.includes("Page")));
    assert.equal(await generated.blob.slice(0, 4).text(), "%PDF");
  } finally { await task.destroy(); }
});

test("PDF implementation lazy-loads pdfmake and consumes model BOM without aggregating", async () => {
  const source = await readFile(new URL("../app/pdf-report.ts", import.meta.url), "utf8");
  const studio = await readFile(new URL("../app/HarnessStudio.tsx", import.meta.url), "utf8");
  assert.match(source, /import\("pdfmake\/build\/pdfmake\.js"\)/);
  assert.match(source, /model\.bomRows/);
  assert.doesNotMatch(source, /buildBomRows\s*\(/);
  assert.match(studio, /await import\(\s*"\.\/pdf-report"\s*\)/);
  assert.match(studio, /Export native PDF harness report/);
  assert.match(studio, /Unable to generate the PDF report/);
});
