import assert from "node:assert/strict";
import test from "node:test";
import { makeComponent, cloneProject, parseProjectFile, serializeProjectFile, normalizeProject } from "../app/model.ts";
import { resolveCenterPlacement, centerPlacementText } from "../app/additional-component-placement.ts";
import { validateAdditionalComponents, additionalComponentToWireViz, cloneAdditionalComponentsWithNewIds } from "../app/additional-components.ts";
import { componentToTemplate, instantiateTemplate, createLibrary, serializeLibrary, parseLibraryFile } from "../app/library.ts";
import { extractPartIdentity, previewPartIdentity, applyPartIdentity } from "../app/part-identity.ts";
import { buildPropertyRows } from "../app/property-editor.ts";
import { createBulkPropertyTransaction, previewPropertyTransaction, applyPropertyTransaction } from "../app/property-transactions.ts";
import { buildHarnessSchematicScene, renderSchematicSvg } from "../app/schematic-scene.ts";
import { pointOnSchematicPath } from "../app/schematic-paths.ts";
import { buildHarnessReportModel, renderHarnessReportHtml } from "../app/html-report.ts";
import { buildHarnessPdfDocument } from "../app/pdf-report.ts";
import { buildBomRows } from "../app/bom.ts";
import { buildOnshapeCableWireExport, serializeOnshapeCableWireCsv } from "../app/onshape-export.ts";
import { schematicAssemblyFixture } from "./fixtures/schematic-assemblies.mjs";

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><path d="M0 0L200 100"/></svg>';
const placement = { scope: "cable", end: "center", pieceLengthMm: 100 };
function fixture(kind = "cable", length = "1000 mm") {
  const project = schematicAssemblyFixture(), owner = project.components.find(node => node.id === "c1");
  owner.kind = kind; owner.length = length;
  if (kind === "wire") {
    owner.wireCount = 1; owner.conductorIds = owner.conductorIds.slice(0, 1); owner.colors = ["RD"]; owner.wireLabels = ["signal"];
    project.links = project.links.filter(link => link.from.portId === "wire:1");
  }
  owner.additionalComponents = [{ id: "centered", type: "Heat shrink", mpn: "HS-1", qty: 1, placement: { ...placement } }];
  project.components.forEach(node => { if (node !== owner) delete node.additionalComponents; });
  return { project, owner, part: owner.additionalComponents[0] };
}
const row = scene => scene.annotations.find(annotation => annotation.sourceComponentId === "centered");

for (const kind of ["wire", "cable", "bundle"]) test(`${kind}: midpoint and occupied region use the current parent length`, () => {
  const { project, owner, part } = fixture(kind), before = cloneProject(project);
  for (const [length, center] of [[200, 100], [500, 250], [600, 300], [750, 375], [1000, 500]]) {
    owner.length = `${length} mm`;
    const result = resolveCenterPlacement(owner, part.placement);
    assert.equal(result.resolved, true); assert.deepEqual(result.warnings, []);
    assert.deepEqual(result.targets, [{ parentLengthMm: length, centerMm: center, startMm: center - 50, endMm: center + 50 }]);
    assert.equal(centerPlacementText(owner, part.placement), `Centred (${center} mm)`);
    assert.deepEqual(part.placement, placement, "derived distances are never written to the placement");
  }
  assert.deepEqual(project, before, "restoring the original length restores the exact project; resolving is read-only");
});

test("bundle-level center uses default length; selected conductors use their individual overrides", () => {
  const { owner, part } = fixture("bundle", "600 mm");
  owner.conductorLengthOverrides = { [owner.conductorIds[0]]: "800 mm", [owner.conductorIds[1]]: "750 mm" };
  assert.equal(resolveCenterPlacement(owner, part.placement).targets[0].centerMm, 300);
  part.placement = { ...placement, scope: "wire", wireIds: [1, "W2", 3] };
  const result = resolveCenterPlacement(owner, part.placement);
  assert.deepEqual(result.targets.map(target => target.centerMm), [400, 375, 300]);
  assert.deepEqual(result.targets.map(target => target.conductorId), owner.conductorIds.slice(0, 3));
  assert.equal(centerPlacementText(owner, part.placement), "Centred (conductor 1: 400 mm; conductor 2: 375 mm; conductor 3: 300 mm)");
});

test("multicore cable center ignores conductor overrides and never sums member lengths", () => {
  const { owner, part } = fixture("cable", "600 mm");
  owner.conductorLengthOverrides = { [owner.conductorIds[0]]: "800 mm" };
  part.placement = { ...placement, scope: "wire", wireIds: [1, 2] };
  assert.deepEqual(resolveCenterPlacement(owner, part.placement).targets.map(target => target.centerMm), [300, 300]);
});

test("selected-member Center anchors its callout at the midpoint without becoming a whole-bundle collar", () => {
  const { project, owner, part } = fixture("bundle", "600 mm");
  owner.conductorLengthOverrides = { [owner.conductorIds[0]]: "800 mm" };
  part.placement = { ...placement, scope: "wire", wireIds: [1] };
  const scene = buildHarnessSchematicScene(project), annotation = row(scene);
  assert.equal(annotation.scope, "subset"); assert.equal(annotation.inline, false);
  assert.deepEqual(annotation.memberIds, [owner.conductorIds[0]]);
  assert.match(annotation.target, /Centred \(400 mm\)/);
  assert.deepEqual(annotation.anchorPoint, pointOnSchematicPath(scene.paths.find(path => path.id === annotation.pathId), .5));
});

test("length units and decimal values resolve without losing the midpoint", () => {
  const { owner, part } = fixture();
  for (const [length, center] of [["1 m", 500], ["50 cm", 250], ["10 in", 127], ["750.5 mm", 375.25]]) {
    owner.length = length; assert.equal(resolveCenterPlacement(owner, part.placement).targets[0].centerMm, center);
  }
  delete part.placement.pieceLengthMm;
  const target = resolveCenterPlacement(owner, part.placement).targets[0];
  assert.equal(target.startMm, target.centerMm); assert.equal(target.endMm, target.centerMm);
});

for (const length of ["", "0 mm", "-50 mm", "NaN m", "Infinity mm", "invalid"]) test(`invalid/missing parent length ${JSON.stringify(length)} remains unresolved and never becomes zero`, () => {
  const { project, owner, part } = fixture("cable", length), before = cloneProject(project);
  const result = resolveCenterPlacement(owner, part.placement);
  assert.equal(result.resolved, false); assert.equal(result.targets[0].centerMm, undefined);
  assert.match(result.warnings.join(" "), /valid parent length/);
  assert.match(centerPlacementText(owner, part.placement), /Centred \(unresolved/);
  const scene = buildHarnessSchematicScene(project); assert.equal(row(scene).anchorPoint, undefined);
  assert.match(validateAdditionalComponents(project).warnings.join(" "), /Centred placement is unresolved/);
  assert.doesNotThrow(() => renderHarnessReportHtml(buildHarnessReportModel(project, svg)));
  assert.doesNotThrow(() => buildHarnessPdfDocument(buildHarnessReportModel(project, svg), { includeHarnessSchematic: true }));
  assert.deepEqual(project, before);
  owner.length = "800 mm";
  assert.equal(resolveCenterPlacement(owner, part.placement).targets[0].centerMm, 400);
  assert.equal(row(buildHarnessSchematicScene(project)).presentation.positionOnPath, .5);
});

test("missing/ambiguous conductor selections and termination/connector scope are safe", () => {
  const { owner } = fixture("bundle");
  owner.wireLabels = owner.wireLabels.map(() => "duplicate");
  for (const override of [{ scope: "wire" }, { wireIds: [99] }, { wireIds: ["duplicate"] }, { scope: "termination" }]) {
    const result = resolveCenterPlacement(owner, { ...placement, ...override });
    assert.equal(result.resolved, false); assert.ok(result.warnings.length);
  }
  assert.equal(resolveCenterPlacement(makeComponent("connector", 1, "j1"), placement).resolved, false);
});

test("overlong pieces retain their full extent and warn instead of being clipped", () => {
  const { project, owner, part } = fixture("cable", "80 mm");
  const result = resolveCenterPlacement(owner, part.placement);
  assert.equal(result.resolved, true);
  assert.deepEqual(result.targets[0], { parentLengthMm: 80, centerMm: 40, startMm: -10, endMm: 90 });
  assert.match(validateAdditionalComponents(project).warnings.join(" "), /exceeds the parent length/);
  assert.equal(part.placement.pieceLengthMm, 100);
});

test("invalid piece lengths and missing bundle member identities remain unresolved", () => {
  const { owner, part } = fixture("bundle");
  for (const pieceLengthMm of [-1, NaN, Infinity]) {
    const result = resolveCenterPlacement(owner, { ...placement, pieceLengthMm });
    assert.equal(result.resolved, false); assert.match(result.warnings.join(" "), /invalid piece length/);
  }
  part.placement = { ...placement, scope: "wire", wireIds: [1] };
  owner.conductorIds = [];
  assert.equal(resolveCenterPlacement(owner, part.placement).targets[0].centerMm, undefined);
});

for (const type of ["Ferrite", "Wire label", "Heat shrink", "Cable sleeve", "Custom accessory"]) test(`${type} uses a centered schematic symbol and survives layout/length updates`, () => {
  const { project, owner, part } = fixture(); part.type = type;
  const scene = buildHarnessSchematicScene(project), annotation = row(scene), path = scene.paths.find(path => path.id === annotation.pathId);
  assert.equal(annotation.inline, true); assert.deepEqual(annotation.anchorPoint, pointOnSchematicPath(path, .5));
  assert.deepEqual(annotation.markerPoint, annotation.anchorPoint);
  project.schematicLayout = { ...scene.layout, componentPresentation: { [annotation.id]: { ...annotation.presentation, positionOnPath: .15, labelOffset: { x: 30, y: 100 } } } };
  const centered = row(buildHarnessSchematicScene(project));
  assert.equal(centered.presentation.positionOnPath, .5); assert.deepEqual(centered.presentation.labelOffset, { x: 30, y: 100 });
  owner.length = "800 mm";
  assert.match(row(buildHarnessSchematicScene(project)).target, /Centred \(400 mm\)/);
  assert.deepEqual(part.placement, placement);
});

test("branched schematic keeps a group callout and does not guess a physical branch center", () => {
  const project = schematicAssemblyFixture(true), owner = project.components.find(node => node.id === "c1");
  owner.additionalComponents = [{ id: "centered", type: "Ferrite", placement: { ...placement } }];
  const annotation = row(buildHarnessSchematicScene(project));
  assert.equal(annotation.pathId, undefined); assert.equal(annotation.scope, "whole-group");
  assert.match(annotation.status, /branched schematic/); assert.match(annotation.target, /Centred \(500 mm\)/);
});

test("save/load, schema-4 compatibility, duplication and library normalization preserve relative Center", () => {
  const { project, owner, part } = fixture("bundle");
  const restored = parseProjectFile(serializeProjectFile(project)).project;
  assert.deepEqual(restored.components.find(node => node.id === owner.id).additionalComponents[0], part);
  const legacy = normalizeProject({ ...project, schemaVersion: 4 }).project;
  assert.equal(legacy.components.find(node => node.id === owner.id).additionalComponents[0].placement.end, "center");
  const duplicate = cloneProject(project); duplicate.components.find(node => node.id === owner.id).length = "800 mm";
  const cloned = cloneAdditionalComponentsWithNewIds(owner.additionalComponents);
  assert.notEqual(cloned[0].id, part.id); assert.deepEqual(cloned[0].placement, part.placement);
  const library = createLibrary(); library.templates = [componentToTemplate(owner)];
  const template = parseLibraryFile(serializeLibrary(library)).library.templates[0];
  const inserted = instantiateTemplate(template, 3); inserted.length = "800 mm";
  assert.equal(inserted.additionalComponents[0].placement.end, "center");
  assert.equal(resolveCenterPlacement(inserted, inserted.additionalComponents[0].placement).targets[0].centerMm, 400);
  assert.equal(resolveCenterPlacement(owner, part.placement).targets[0].centerMm, 500);
});

test("multi-target Part Identity copies Center as a relative mode with fresh accessory identities", () => {
  const { project, owner } = fixture("bundle", "600 mm");
  for (const id of ["destination-a", "destination-b"]) project.components.push(makeComponent("bundle", 2, id));
  const review = previewPartIdentity(project, extractPartIdentity(project, owner.id), ["destination-a", "destination-b"]);
  assert.deepEqual(review.errors, []); applyPartIdentity(project, review);
  const copied = project.components.filter(node => node.id.startsWith("destination"));
  assert.equal(new Set(copied.flatMap(node => node.additionalComponents.map(part => part.id))).size, 2);
  for (const target of copied) {
    target.length = "800 mm";
    assert.deepEqual(target.additionalComponents[0].placement, placement);
    assert.equal(resolveCenterPlacement(target, target.additionalComponents[0].placement).targets[0].centerMm, 400);
  }
});

test("Property Editor bulk length edits recalculate Center without extra model updates", () => {
  const { project, owner } = fixture("bundle", "600 mm"), initial = cloneProject(project);
  const refs = buildPropertyRows(project, "bundles").map(row => row.ref);
  const preview = previewPropertyTransaction(project, createBulkPropertyTransaction("bundles", refs, { length: { action: "set", value: "800 mm" } }));
  assert.deepEqual(preview.issues, []); applyPropertyTransaction(project, preview);
  const updated = project.components.find(node => node.id === owner.id);
  assert.equal(resolveCenterPlacement(updated, updated.additionalComponents[0].placement).targets[0].centerMm, 400);
  assert.deepEqual(updated.additionalComponents, initial.components.find(node => node.id === owner.id).additionalComponents);
});

test("HTML and PDF use the same Centred description; BOM/Onshape/WireViz data remain unchanged", () => {
  const { project, owner, part } = fixture();
  const snapshot = cloneProject(project);
  const bom = buildBomRows(project), csv = serializeOnshapeCableWireCsv(buildOnshapeCableWireExport(project).rows), wireviz = additionalComponentToWireViz(project, owner, part);
  part.placement = { ...placement, offsetMm: 900 };
  const report = buildHarnessReportModel(project, svg);
  assert.match(report.cables[0].additionalComponents[0].placement, /Centred \(500 mm\)/);
  const html = renderHarnessReportHtml(report, { includeHarnessSchematic: true });
  assert.match(html, /Centred \(500 mm\)/); assert.doesNotMatch(html, /900 mm offset/);
  const pdf = buildHarnessPdfDocument(report, { includeHarnessSchematic: true });
  assert.ok(JSON.stringify(pdf.content).includes("Centred (500 mm)"));
  assert.ok(renderSchematicSvg(buildHarnessSchematicScene(project)).includes("Centred (500 mm)"));
  part.placement = { scope: "cable", end: "from", offsetMm: 20, pieceLengthMm: 100 };
  assert.deepEqual(buildBomRows(project), bom);
  assert.equal(serializeOnshapeCableWireCsv(buildOnshapeCableWireExport(project).rows), csv);
  assert.deepEqual(additionalComponentToWireViz(project, owner, part), wireviz);
  const fromReport = buildHarnessReportModel(project, svg);
  assert.match(fromReport.cables[0].additionalComponents[0].placement, /20 mm from/);
  assert.deepEqual(snapshot.components.find(node => node.id === owner.id).additionalComponents[0].placement, placement);
});
