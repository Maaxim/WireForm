import assert from "node:assert/strict";
import test from "node:test";
import { makeComponent, parseProjectFile, serializeProjectFile } from "../app/model.ts";
import { buildHarnessSchematicScene, renderSchematicSvg } from "../app/schematic-scene.ts";
import { schematicSymbol } from "../app/schematic-components.ts";
import { pointOnSchematicPath } from "../app/schematic-paths.ts";
import { normalizeSchematicLayout } from "../app/schematic-layout.ts";
import { buildHarnessReportModel, renderHarnessReportHtml, sanitizeDiagramSvg } from "../app/html-report.ts";
import { buildHarnessPdfDocument, schematicPdfDetailViews } from "../app/pdf-report.ts";
import { schematicAssemblyFixture } from "./fixtures/schematic-assemblies.mjs";
import { DEFAULT_REPORT_EXPORT_OPTIONS, shouldIncludeHarnessSchematic } from "../app/report-export-options.ts";
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><path d="M0 0L200 100"/></svg>';
const source = (project, id) => project.components.find(component => component.id === id);
const annotation = (scene, id) => scene.annotations.find(annotation => annotation.sourceComponentId === id);
const nodes = (value, predicate) => !value || typeof value !== "object" ? [] : [...(predicate(value) ? [value] : []), ...Object.values(value).flatMap(child => nodes(child, predicate))];

test("report visibility defaults omit the schematic while explicit preferences are preserved", () => {
  assert.deepEqual(DEFAULT_REPORT_EXPORT_OPTIONS, { includeHarnessSchematic: false });
  assert.equal(shouldIncludeHarnessSchematic(), false); assert.equal(shouldIncludeHarnessSchematic({}), false);
  assert.equal(shouldIncludeHarnessSchematic({ includeHarnessSchematic: undefined }), false);
  assert.equal(shouldIncludeHarnessSchematic({ includeHarnessSchematic: false }), false);
  assert.equal(shouldIncludeHarnessSchematic({ includeHarnessSchematic: true }), true);
  const report = buildHarnessReportModel(schematicAssemblyFixture(), SVG);
  assert.equal(renderHarnessReportHtml(report), renderHarnessReportHtml(report, { includeHarnessSchematic: false }));
  assert.deepEqual(buildHarnessPdfDocument(report).content, buildHarnessPdfDocument(report, { includeHarnessSchematic: false }).content);
});

for (const [name, options, expected] of [
  ["missing", {}, false], ["undefined", { includeHarnessSchematic: undefined }, false],
  ["explicit false", JSON.parse('{"includeHarnessSchematic":false}'), false],
  ["explicit true", JSON.parse('{"includeHarnessSchematic":true}'), true],
]) test(`${name} preference has consistent HTML/PDF visibility and retains the ordinary diagram`, () => {
  const report = buildHarnessReportModel(schematicAssemblyFixture(), SVG), before = { ...options };
  const html = renderHarnessReportHtml(report, options), pdf = buildHarnessPdfDocument(report, options);
  assert.equal(html.includes('id="harness-schematic"'), expected);
  assert.equal(pdf.content.some(node => node.text === "Harness Schematic"), expected);
  assert.ok(html.includes('id="diagram"')); assert.ok(pdf.content.some(node => node.text === "Harness Diagram"));
  assert.ok(pdf.content.some(node => node.svg === report.diagramSvg)); assert.deepEqual(options, before);
});
test("HTML can omit the entire schematic and contents link while all other sections remain byte-identical", () => {
  const project = schematicAssemblyFixture(true), before = structuredClone(project), report = buildHarnessReportModel(project, SVG);
  const enabled = renderHarnessReportHtml(report, { includeHarnessSchematic: true });
  const disabled = renderHarnessReportHtml(report, { includeHarnessSchematic: false });
  assert.match(enabled, /<section class="report-section" id="harness-schematic">/);
  assert.doesNotMatch(disabled, /id="harness-schematic"|href="#harness-schematic"|id="schematic-full-size"|<h2>Harness Schematic<\/h2>|<h3>Unplaced Components<\/h3>/);
  const withoutSection = enabled.replace(/<section class="report-section" id="harness-schematic">[\s\S]*?<\/section>/, "")
    .replace('<a href="#harness-schematic">Harness schematic</a>', "");
  assert.equal(disabled, withoutSection); assert.deepEqual(project, before);
});
test("PDF omission removes every schematic page and legend node without adding empty placeholders or gaps", () => {
  const report = buildHarnessReportModel(schematicAssemblyFixture(true), SVG);
  const enabled = buildHarnessPdfDocument(report, { includeHarnessSchematic: true });
  const disabled = buildHarnessPdfDocument(report, { includeHarnessSchematic: false });
  const start = enabled.content.findIndex(node => node.text === "Harness Schematic");
  const end = enabled.content.findIndex(node => node.text === "Connection Mapping");
  assert.ok(start >= 0 && end > start);
  assert.ok(enabled.content.slice(start, end).some(node => node.svg));
  assert.deepEqual(disabled.content, [...enabled.content.slice(0, start), ...enabled.content.slice(end)], "all other content and page-break definitions are untouched");
  assert.equal(nodes(disabled.content, node => typeof node.text === "string" && /Harness Schematic|Schematic Assembly Components|Schematic Diagnostics|Unplaced Components/.test(node.text)).length, 0);
});
test("PDF visibility remains off during graphics fallback and is independent of editor schematic geometry", () => {
  const project = schematicAssemblyFixture(), report = buildHarnessReportModel(project, SVG);
  const fallback = buildHarnessPdfDocument(report, { includeHarnessSchematic: false, includeDiagram: false, includeImages: false });
  assert.equal(nodes(fallback.content, node => typeof node.text === "string" && /schematic/i.test(node.text) && node.style !== "coverTitle" && !node.text.includes(project.title)).length, 0);
  assert.ok(fallback.content.some(node => node.text === "Connection Mapping"));
  assert.ok(report.schematic.annotations.length, "render choices do not remove the underlying schematic model");
});

test("P2-A/B/C/D: source instances render once with exact cable/member scope and distinct symbols", () => {
  const project = schematicAssemblyFixture(); const scene = buildHarnessSchematicScene(project);
  assert.equal(scene.annotations.length, 7); assert.equal(scene.entities.filter(entity => entity.kind === "annotation").length, 7);
  assert.equal(annotation(scene, "ferrite").scope, "whole-group"); assert.equal(annotation(scene, "ferrite").symbol, "ferrite");
  assert.equal(annotation(scene, "label").scope, "subset"); assert.match(annotation(scene, "label").target, /cond\. 3 \(W3\)/);
  assert.equal(annotation(scene, "label").inline, false); assert.deepEqual(annotation(scene, "label").memberIds, ["c1-member-3"]);
  assert.equal(annotation(scene, "heat").symbol, "heat-shrink");
  assert.equal(scene.graph.groups.length, 1); assert.equal(scene.graph.groups[0].memberIds.length, 8);
  const labels = scene.entities.filter(entity => entity.kind === "annotation").map(entity => entity.labelBounds);
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
    const a = labels[i], b = labels[j]; assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, "automatic callout labels do not overlap");
  }
});
test("P2-A: one cable ferrite is one inline collar, not eight per-conductor copies", () => {
  const project = schematicAssemblyFixture(); source(project, "c1").additionalComponents = [source(project, "c1").additionalComponents[0]];
  const scene = buildHarnessSchematicScene(project), ferrite = annotation(scene, "ferrite");
  assert.equal(scene.annotations.filter(row => row.sourceComponentId === "ferrite").length, 1); assert.equal(ferrite.inline, true); assert.ok(ferrite.pathId);
  assert.equal((renderSchematicSvg(scene).match(/>F1<\/text>/g) ?? []).length, 1);
});
test("P2-E/F/I/K: branch and termination references are resolved; ambiguous targets stay explicit", () => {
  const scene = buildHarnessSchematicScene(schematicAssemblyFixture(true));
  assert.deepEqual(scene.paths.find(path => path.id === annotation(scene, "label").pathId).connectorIds, ["j2"]);
  assert.equal(annotation(scene, "label").placementConfidence, "explicit");
  assert.equal(annotation(scene, "ferrite").pathId, undefined); assert.ok(annotation(scene, "ferrite").anchorPoint); assert.match(annotation(scene, "ferrite").status, /branch/i);
  assert.equal(annotation(scene, "end").connectorId, "j1"); assert.equal(annotation(scene, "end").scope, "connector");
  assert.equal(annotation(scene, "tpa").connectorId, "j2");
  for (const id of ["missing", "ambiguous"]) { assert.equal(annotation(scene, id).scope, "unplaced"); assert.equal(annotation(scene, id).anchorPoint, undefined); }
  assert.ok(scene.diagnostics.some(value => value.includes("missing"))); assert.equal(scene.annotations.filter(row => row.sourceComponentId === "both").length, 1);
  assert.equal(annotation(scene, "both").quantity, 2);
});
test("both-end termination instances remain single callouts with leaders to every resolved connector", () => {
  const project = schematicAssemblyFixture(), cable = source(project, "c1");
  cable.additionalComponents = [{ id: "both-terminations", type: "Wire label", pn: "BOTH-ENDS", qty: 2, placement: { scope: "termination", end: "both" } }];
  const scene = buildHarnessSchematicScene(project), both = annotation(scene, "both-terminations");
  assert.deepEqual(both.connectorIds, ["j1", "j2"]); assert.equal(both.scope, "connector"); assert.equal(both.associationPoints.length, 2);
  assert.equal(scene.entities.filter(entity => entity.id === both.id).length, 1); assert.equal(both.quantity, 2);
});

test("P2-G/H: independent and ambiguous connected groups preserve actual accessory ownership", () => {
  const project = schematicAssemblyFixture(), cable = source(project, "c1"), other = structuredClone(cable); other.id = "c2"; other.designator = "C2";
  other.additionalComponents = [{ id: "f2", type: "Ferrite", pn: "F2" }]; project.components.push(other);
  project.links.push(...project.links.map(link => ({ ...structuredClone(link), id: `copy-${link.id}`, from: { ...link.from, nodeId: "c2" } })));
  let scene = buildHarnessSchematicScene(project);
  assert.notEqual(annotation(scene, "f2").groupId, annotation(scene, "ferrite").groupId); assert.match(annotation(scene, "f2").target, /C2/);
  const bundle = makeComponent("bundle", 1, "b1"); bundle.designator = "B1"; bundle.additionalComponents = [{ id: "bundle", type: "Heat shrink", pn: "HS-B" }]; project.components.push(bundle);
  project.links.push({ id: "logical-continuity", from: { nodeId: "c1", portId: "wire:1", side: "left" }, to: { nodeId: "b1", portId: "wire:1", side: "right" } });
  scene = buildHarnessSchematicScene(project); assert.equal(scene.annotations.filter(row => row.sourceComponentId === "bundle").length, 1);
  assert.match(annotation(scene, "bundle").target, /bundle B1/); assert.equal(annotation(scene, "bundle").pathId, undefined); assert.ok(annotation(scene, "bundle").anchorPoint);
});
test("multi-member selections produce one scoped annotation and never a whole-cable sleeve", () => {
  const project = schematicAssemblyFixture(true), cable = source(project, "c1");
  cable.additionalComponents = [{ id: "subset", type: "Heat shrink", pn: "HS-SUBSET", placement: { scope: "wire", wireIds: [3, 8], end: "from" } }];
  const scene = buildHarnessSchematicScene(project), item = annotation(scene, "subset");
  assert.deepEqual(item.memberIds, ["c1-member-3", "c1-member-8"]); assert.equal(item.inline, false);
  assert.match(item.target, /cond\. 3/); assert.match(item.target, /cond\. 8/);
  assert.deepEqual(scene.paths.find(path => path.id === item.pathId).connectorIds, ["j1"]);
  assert.equal(scene.entities.filter(entity => entity.id === item.id).length, 1);
});
test("physical end/offset hints establish stable order without being converted into diagram distances", () => {
  const project = schematicAssemblyFixture(), cable = source(project, "c1");
  cable.additionalComponents = [{ id: "far", type: "Ferrite", placement: { scope: "cable", end: "to", offsetMm: 100 } },
    { id: "near", type: "Ferrite", placement: { scope: "cable", end: "to", offsetMm: 20 } }];
  const snapshot = structuredClone(project), scene = buildHarnessSchematicScene(project);
  assert.ok(annotation(scene, "near").presentation.positionOnPath > annotation(scene, "far").presentation.positionOnPath, "nearer the To connector");
  assert.deepEqual(project, snapshot); cable.additionalComponents.reverse();
  assert.deepEqual(buildHarnessSchematicScene(project).annotations, scene.annotations);
  const near = annotation(scene, "near");
  project.schematicLayout = { ...scene.layout, componentPresentation: { [near.id]: { anchorId: near.anchorId, positionOnPath: .7 } } };
  for (const link of project.links) link.from.side = link.from.side === "left" ? "right" : "left";
  const reversed = annotation(buildHarnessSchematicScene(project), "near");
  assert.notEqual(reversed.anchorId, near.anchorId, "reversing stored ends invalidates the old endpoint-specific presentation");
  assert.ok(reversed.presentation.positionOnPath < .5, "new To end is J1; component returns to that end instead of retaining J2 geometry");
});
test("P2-J: all categories and unknown types have discoverable generic/specialized symbols", () => {
  for (const [type, symbol] of [["Ferrite", "ferrite"], ["Wire label", "label"], ["Heat shrink", "heat-shrink"], ["Braided sleeve", "sleeve"], ["Cable tie", "band"], ["Tape", "band"], ["Secondary Lock / TPA", "generic"], ["Unknown custom part", "generic"]]) assert.equal(schematicSymbol(type), symbol);
});
test("standalone wires use their own path; duplicate/unknown member labels are never guessed", () => {
  const project = schematicAssemblyFixture(), cable = source(project, "c1"); cable.kind = "wire"; cable.wireCount = 1;
  cable.additionalComponents = [{ id: "wire", type: "Ferrite", pn: "WIRE-F", placement: { scope: "wire" } }];
  let scene = buildHarnessSchematicScene(project); assert.equal(annotation(scene, "wire").scope, "wire"); assert.ok(annotation(scene, "wire").pathId);
  cable.kind = "bundle"; cable.wireCount = 8; cable.wireLabels = ["DATA", "DATA"];
  cable.additionalComponents[0].placement.wireIds = ["DATA"]; scene = buildHarnessSchematicScene(project);
  assert.equal(annotation(scene, "wire").scope, "unplaced"); assert.match(scene.diagnostics.join(" "), /ambiguous/);
});
test("P2-L/M: presentation fractions and label offsets follow their semantic anchors and survive native save", () => {
  const project = schematicAssemblyFixture(), before = structuredClone(project), first = buildHarnessSchematicScene(project), item = annotation(first, "label");
  project.schematicLayout = { ...first.layout, componentPresentation: { [item.id]: { anchorId: item.anchorId, positionOnPath: .73125, labelOffset: { x: -210.125, y: -280.75 } } } };
  let scene = buildHarnessSchematicScene(project); let placed = annotation(scene, "label");
  assert.deepEqual(placed.anchorPoint, pointOnSchematicPath(scene.paths.find(path => path.id === placed.pathId), .73125));
  project.schematicLayout.connectorPositions.j2.x += 300; scene = buildHarnessSchematicScene(project); placed = annotation(scene, "label");
  assert.deepEqual(placed.anchorPoint, pointOnSchematicPath(scene.paths.find(path => path.id === placed.pathId), .73125));
  assert.deepEqual(project.components, before.components); assert.deepEqual(project.links, before.links);
  const reopened = parseProjectFile(serializeProjectFile(project)).project; assert.deepEqual(reopened.schematicLayout, project.schematicLayout);
  assert.deepEqual(buildHarnessSchematicScene(reopened).annotations.map(row => row.presentation), scene.annotations.map(row => row.presentation));
});
test("P2-R: stale and changed-target geometry is discarded, renamed IDs survive, source deletion removes symbols", () => {
  const project = schematicAssemblyFixture(true), initial = buildHarnessSchematicScene(project), item = annotation(initial, "label");
  project.schematicLayout = { ...initial.layout, componentPresentation: { [item.id]: { anchorId: item.anchorId, positionOnPath: .9, labelOffset: { x: 999, y: 999 } }, ghost: { anchorId: "ghost" } } };
  source(project, "c1").additionalComponents.find(row => row.id === "label").pn = "L1 renamed";
  assert.equal(annotation(buildHarnessSchematicScene(project), "label").presentation.positionOnPath, .9);
  source(project, "c1").additionalComponents.find(row => row.id === "label").placement.wireIds = ["W8"];
  let scene = buildHarnessSchematicScene(project); assert.notEqual(annotation(scene, "label").presentation.anchorId, item.anchorId); assert.equal(scene.layout.componentPresentation, undefined);
  source(project, "c1").additionalComponents = source(project, "c1").additionalComponents.filter(row => row.id !== "label");
  scene = buildHarnessSchematicScene(project); assert.equal(annotation(scene, "label"), undefined);
  const stableProject = schematicAssemblyFixture(), old = buildHarnessSchematicScene(stableProject), ferrite = annotation(old, "ferrite");
  stableProject.schematicLayout = { ...old.layout, componentPresentation: { [ferrite.id]: ferrite.presentation } };
  source(stableProject, "c1").additionalComponents = source(stableProject, "c1").additionalComponents.filter(row => row.id === "ferrite");
  const preserved = annotation(buildHarnessSchematicScene(stableProject), "ferrite");
  assert.equal(preserved.inline, ferrite.inline, "changing density does not change a saved callout's symbol mode");
  assert.deepEqual(preserved.markerPoint, ferrite.markerPoint);
});
test("duplicate IDs remain separate with warnings, without silently reusing incompatible presentation", () => {
  const project = schematicAssemblyFixture(); source(project, "c1").additionalComponents = [{ id: "same", type: "Ferrite" }, { id: "same", type: "Heat shrink" }];
  const scene = buildHarnessSchematicScene(project), rows = scene.annotations.filter(row => row.ownerId === "c1");
  assert.equal(new Set(rows.map(row => row.id)).size, 2); assert.ok(rows.every(row => !row.presentationStable)); assert.match(scene.diagnostics.join(" "), /duplicate/);
});
test("presentation normalization is optional and safely rejects malformed diagram values", () => {
  const base = { version: 1, connectorPositions: {}, junctionPositions: {} }; assert.deepEqual(normalizeSchematicLayout(base), base);
  const valid = { anchorId: "path", positionOnPath: 0, labelOffset: { x: -.127, y: 0 } };
  assert.deepEqual(normalizeSchematicLayout({ ...base, componentPresentation: { valid, invalid: { anchorId: "bad", positionOnPath: 1.1 }, badOffset: { anchorId: "bad", labelOffset: { x: NaN, y: 0 } } } }).componentPresentation, { valid });
});
test("P2-O/P/Q/S/T: HTML and PDF use the same bounded scene with complete legends, escaped text and vector SVG", () => {
  const project = schematicAssemblyFixture(true); source(project, "c1").additionalComponents[0].pn = '<img src=x onerror="alert(1)"> & ferrite';
  const report = buildHarnessReportModel(project, SVG), direct = buildHarnessSchematicScene(project), graphic = renderSchematicSvg(direct);
  assert.deepEqual(report.schematic, direct); assert.doesNotThrow(() => sanitizeDiagramSvg(graphic));
  const html = renderHarnessReportHtml(report, { includeHarnessSchematic: true }); assert.ok(html.includes(graphic)); assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt; &amp; ferrite/); assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /Unplaced Components/); assert.match(html, /MISSING/);
  assert.match(html, /id="schematic-full-size"/); assert.doesNotMatch(html, /<script\b/i);
  const pdf = buildHarnessPdfDocument(report, { includeHarnessSchematic: true }); assert.ok(nodes(pdf.content, node => node.svg === graphic).length); assert.match(JSON.stringify(pdf.content), /MISSING/);
  assert.equal(nodes(pdf.content, node => node.text === "Connection Mapping")[0].pageOrientation, "portrait");
  assert.equal(nodes(buildHarnessPdfDocument(report, { includeHarnessSchematic: true, includeSchematic: false }).content, node => node.svg === graphic).length, 0);
  const bounds = direct.bounds; for (const rect of direct.focusRects) assert.ok(rect.x >= bounds.minX && rect.y >= bounds.minY && rect.x + rect.width <= bounds.maxX && rect.y + rect.height <= bounds.maxY);
  const views = schematicPdfDetailViews(direct); if (views.length) for (const rect of direct.focusRects) assert.ok(views.some(view => rect.x >= view.minX && rect.y >= view.minY && rect.x + rect.width <= view.maxX && rect.y + rect.height <= view.maxY));
  project.components.forEach(component => { delete component.additionalComponents; }); assert.equal(buildHarnessReportModel(project, SVG).schematic.annotations.length, 0);
});
test("P2-Q: dense long-name components remain discoverable with non-overlapping bounded callouts and PDF detail views", () => {
  const project = schematicAssemblyFixture(); source(project, "c1").additionalComponents = Array.from({ length: 24 }, (_, index) => ({ id: `dense-${index}`, pn: `D${index} Engineering component with a long descriptive label ${"Long text ".repeat(15)}`, type: index % 2 ? "Heat shrink" : "Ferrite", mpn: `MPN-${index}` }));
  const scene = buildHarnessSchematicScene(project), html = renderHarnessReportHtml(buildHarnessReportModel(project, SVG), { includeHarnessSchematic: true });
  assert.equal(scene.annotations.length, 25); assert.ok(schematicPdfDetailViews(scene).length > 1);
  for (let index = 0; index < 24; index++) assert.ok(html.includes(`MPN-${index}`));
  const hidden = buildHarnessSchematicScene(project, { showComponents: false }); assert.equal(hidden.entities.filter(entity => entity.kind === "annotation").length, 0); assert.equal(hidden.annotations.length, 25);
});
