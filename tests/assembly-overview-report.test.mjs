import assert from "node:assert/strict";
import test from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { purchasedAssemblyFixture, SAFE_MANUFACTURING_SVG } from "./fixtures/purchased-assemblies.mjs";
import { buildHarnessReportModel, renderHarnessReportHtml } from "../app/html-report.ts";
import { buildHarnessPdfDocument, generateHarnessPdf } from "../app/pdf-report.ts";
import { connectorShieldPortId, createEmptyProject, makeComponent } from "../app/model.ts";
import { shouldIncludeAssemblyOverview } from "../app/report-export-options.ts";

function fixture() {
  const project = purchasedAssemblyFixture("bundle");
  project.twistedPairs[0].twistPitch = { mode: "range", min: 22.5, max: 27.5 };
  const ordinary = makeComponent("bundle", 7, "bundle");
  Object.assign(ordinary, { designator: "B7", name: "Signal bundle", gauge: "12 AWG", length: "2.75 m", mpn: "PRIVATE-MPN" });
  ordinary.colors = ["BUWH", "RD", "GN", "BK"];
  ordinary.additionalComponents = [
    { id: "sleeve-a", type: "Braided sleeve", mpn: "BRAID", qty: 12, unit: "mm", qtyMultiplier: "connectors",
      placement: { end: "both", pieceLengthMm: 12 } },
    { id: "sleeve-b", type: "Braided sleeve", mpn: "BRAID", qty: 4, unit: "mm", placement: { end: "both", pieceLengthMm: 12 } },
    { id: "marker", type: "Marker", qty: 1, placement: { wireIds: [3], scope: "wire", end: "center" } },
  ];
  const wires = [8, 9].map(index => makeComponent("wire", index, `w${index}`));
  project.components.push(ordinary, ...wires);
  project.twistedPairs.push(
    { id: "ordinary", designator: "TP-ORD", twistPitch: { mode: "nominal", value: 18.5 }, twistDirection: "Z",
      members: ordinary.conductorIds.slice(0, 2).map(conductorId => ({ kind: "bundle-conductor", bundleId: ordinary.id, conductorId })) },
    { id: "wires", designator: "TP-WIRES", twistPitch: { mode: "nominal", value: 30 }, twistDirection: "S",
      members: wires.map(wire => ({ kind: "wire", wireId: wire.id })) },
  );
  const normalCable = project.components.find(node => node.id === "c2");
  normalCable.shield = true;
  const j3 = project.components.find(node => node.id === "j3");
  j3.shieldTerminations = [{ id: "shell", label: "Chassis", mpn: "SHELL" }];
  for (const [index, connector] of ["j3", "j4"].entries()) {
    project.links.push({ id: `junction-${index}`, from: { nodeId: ordinary.id, portId: "wire:1", side: index ? "right" : "left" },
      to: { nodeId: connector, portId: "pin:3", side: index ? "left" : "right" } });
  }
  project.links.push({ id: "drain", from: { nodeId: "c2", portId: "shield", side: "left" },
    to: { nodeId: "j3", portId: connectorShieldPortId("shell"), side: "right" } });
  ordinary.comments = "NOT-FOR-ASSEMBLY-OVERVIEW";
  j3.additionalComponents[0].manufacturer = "PRIVATE-VENDOR";
  return project;
}

const section = html => /<section[^>]*id="assembly-overview">([\s\S]*?)<\/section>/.exec(html)?.[1];
const text = html => html.replace(/<[^>]*>/g, "");

test("Assembly Overview is enabled by default after the BOM, with an empty and an explicit off state", () => {
  assert.equal(shouldIncludeAssemblyOverview(), true);
  assert.equal(shouldIncludeAssemblyOverview({ includeAssemblyOverview: false }), false);
  const model = buildHarnessReportModel(fixture(), SAFE_MANUFACTURING_SVG);
  const html = renderHarnessReportHtml(model);
  assert.match(html, /href="#bom">BOM<\/a><a href="#assembly-overview">Assembly Overview<\/a>/);
  assert.match(html, /id="bom"[\s\S]*?<\/section>\s*<section[^>]*id="assembly-overview"/);
  assert.match(JSON.stringify(buildHarnessPdfDocument(model).content), /Bill of Materials[\s\S]*Assembly Overview[\s\S]*Harness Notes/);
  for (const [value, options] of [[model, { includeAssemblyOverview: false }], [buildHarnessReportModel(createEmptyProject(), SAFE_MANUFACTURING_SVG), {}]]) {
    assert.doesNotMatch(renderHarnessReportHtml(value, options), /id="assembly-overview"|href="#assembly-overview"/);
    assert.doesNotMatch(JSON.stringify(buildHarnessPdfDocument(value, options).content), /"Assembly Overview"/);
  }
});

test("compact assembly projection preserves quantity, placement and BOM identity while removing engineering duplicates", () => {
  const project = fixture();
  const baseline = structuredClone(project);
  const model = buildHarnessReportModel(project, SAFE_MANUFACTURING_SVG);
  const bundle = model.assemblyOverview.find(component => component.heading.label === "B7");
  assert.deepEqual(bundle.heading.facts, ["J3, J4"]);
  const components = bundle.children;
  assert.ok(components.some(line => line.label === "Twisted Pair TP-ORD" && line.facts.includes("Pitch 18.5 mm")));
  const conductor = components.find(line => line.label === "Conductor 1");
  assert.equal(conductor.color, "BUWH");
  const bomRef = Number(conductor.facts[0].slice("Item #".length));
  assert.equal(model.bomRows[bomRef - 1].mpn, "PRIVATE-MPN");
  assert.ok(components.some(line => line.label === "Individual conductors (1)"));
  const marked = components.findIndex(line => line.label === "Conductor 3");
  assert.ok(marked >= 0);
  assert.equal(components[marked + 1].label, "Marker");
  assert.ok(components[marked + 1].facts.some(value => value.startsWith("Centred")));
  assert.equal(components[marked + 1].depth, components[marked].depth + 1);
  const sleeve = components.filter(line => line.label === "Braided sleeve");
  assert.equal(sleeve.length, 1);
  assert.ok(sleeve[0].facts.includes("28 mm"));
  assert.ok(sleeve[0].facts.includes("Both ends; 12 mm piece(s)"));
  const factory = model.assemblyOverview.find(component => component.heading.label === "C1");
  assert.ok(factory.children.some(line => line.facts.includes("Pitch 22.5–27.5 mm")));
  assert.deepEqual(factory.children.find(line => line.label === "J1").facts, ["Factory included"]);
  const j3 = model.assemblyOverview.find(component => component.heading.label === "J3");
  assert.ok(j3.children.some(line => line.label === "Crimp contact" && line.facts.includes("2 pcs")));
  assert.equal(j3.children.filter(line => line.label === "Crimp contact").length, 1);
  const cable = model.assemblyOverview.find(component => component.heading.label === "C2");
  assert.ok(cable.heading.facts.includes("Shielded"));
  assert.ok(!cable.children.some(line => line.label === "Shield"));
  assert.ok(model.assemblyOverview.find(component => component.heading.label === "W8").children.some(line => line.label === "Twisted Pair TP-WIRES" && line.facts.includes("With W9")));
  const printable = section(renderHarnessReportHtml(model));
  assert.match(printable, /<strong>B7<\/strong> — Signal bundle/);
  assert.match(printable, /wire-color-swatch[\s\S]*Blue \/ White \(BUWH\)/);
  assert.doesNotMatch(printable, /<table|<details|<script|PRIVATE-MPN|PRIVATE-VENDOR|12 AWG|2\.75 m|NOT-FOR-ASSEMBLY|\bStrip\b|\bPin [0-9]/);
  assert.deepEqual(project, baseline);
});

async function pdfPages(report) {
  const result = await generateHarnessPdf(report);
  assert.deepEqual(result.warnings, []);
  const task = getDocument({ data: new Uint8Array(await result.blob.arrayBuffer()), isEvalSupported: false });
  try {
    const pdf = await task.promise;
    const pages = [];
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      const dimensions = page.getViewport({ scale: 1 });
      pages.push({ ...dimensions, items: (await page.getTextContent()).items });
    }
    return pages;
  } finally { await task.destroy(); }
}

function assemblyPages(pages) {
  let started = false;
  return pages.flatMap(page => {
    const heading = page.items.findIndex(item => item.str === "Assembly Overview");
    if (heading >= 0) started = true;
    if (!started) return [];
    const body = page.items.slice(heading + 1).filter(item =>
      item.str?.trim() && !item.str.includes("Wiring Harness Report") && item.str !== "WireForm" && !/^Page \d+ \/ \d+$/.test(item.str));
    const end = body.findIndex(item => item.str === "Harness Notes");
    if (end >= 0) started = false;
    const items = end < 0 ? body : body.slice(0, end);
    return items.length ? [{ ...page, items, text: items.map(item => item.str).join(" ").replace(/\s+/g, " ") }] : [];
  });
}

test("HTML and a generated PDF present the same assembly facts in the same order", async () => {
  const model = buildHarnessReportModel(fixture(), SAFE_MANUFACTURING_SVG);
  const html = text(section(renderHarnessReportHtml(model)));
  const pdf = assemblyPages(await pdfPages(model)).map(page => page.text).join(" ");
  const markers = ["Twisted Pair TP-WIRES", "Twisted Pair TP-ORD", "Blue / White (BUWH)", "Individual conductors (1)", "Marker",
    "Braided sleeve", "28 mm", "Both ends; 12 mm piece(s)", "Twisted Pair FACTORY-TP", "Pitch 22.5–27.5 mm", "Factory included"];
  for (const output of [html, pdf]) {
    let cursor = 0;
    for (const marker of markers) {
      const position = output.indexOf(marker, cursor);
      assert.ok(position >= cursor, marker);
      cursor = position + marker.length;
    }
  }
});

test("multi-page PDF keeps component headings with their first parts and indents continued rows", async () => {
  const project = createEmptyProject("Assembly report pagination");
  project.notes = "Keep the normal notes section separate.";
  const longDescription = "Engineering service connector with a long assembly description that wraps naturally. ".repeat(9).trim();
  for (let index = 1; index <= 25; index++) {
    const connector = makeComponent("connector", index, `item-${index}`);
    connector.designator = `ASJ${index}`;
    connector.name = index === 8 ? longDescription : "Service connector";
    connector.additionalComponents = Array.from({ length: index === 12 ? 90 : 3 }, (_, part) =>
      ({ id: `part-${part}`, type: `Mount-${index}-${String(part).padStart(3, "0")}`, qty: 1 }));
    project.components.push(connector);
  }
  const pages = assemblyPages(await pdfPages(buildHarnessReportModel(project, SAFE_MANUFACTURING_SVG)));
  assert.ok(pages.length >= 3);
  for (let index = 1; index <= 25; index++) {
    const locations = pages.filter(page => new RegExp(`\\bASJ${index}\\b`).test(page.text));
    assert.equal(locations.length, 1, `ASJ${index} heading appears once`);
    assert.match(locations[0].text, new RegExp(`Mount-${index}-000`));
  }
  assert.ok(pages.filter(page => /Mount-12-/.test(page.text)).length > 1, "the large group flows across pages");
  const entire = pages.map(page => page.text).join(" ");
  for (let index = 0; index < 90; index++) assert.ok(entire.includes(`Mount-12-${String(index).padStart(3, "0")}`));
  assert.equal((entire.match(/Engineering service connector/g) ?? []).length, 9);
  for (const page of pages) {
    assert.ok(page.width > page.height, "the Assembly Overview follows the BOM orientation");
    for (const item of page.items) {
      const x = item.transform[4], y = item.transform[5];
      assert.ok(x >= 42 && x + item.width <= page.width - 41, item.str);
      assert.ok(y > 43, item.str);
      if (/^Mount-12-/.test(item.str)) assert.ok(x >= 58, "continuation lines retain their indentation");
    }
  }
});
