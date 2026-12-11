import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { purchasedAssemblyFixture, SAFE_MANUFACTURING_SVG } from "./fixtures/purchased-assemblies.mjs";
import { resolvePurchasedAssemblies, manufacturingProject, purchasedAssemblyCandidates, purchasedAssemblyConnectorIssue, remapPurchasedAssembly } from "../app/purchased-assemblies.ts";
import { cloneProject, parseProjectFile, serializeProjectFile } from "../app/model.ts";
import { buildBomRows, buildPurchasedAssemblyBomItems, serializeBomCsv } from "../app/bom.ts";
import { buildHarnessReportModel, renderHarnessReportHtml } from "../app/html-report.ts";
import { buildHarnessPdfDocument } from "../app/pdf-report.ts";
import { buildOnshapeCableWireExport, serializeOnshapeCableWireCsv } from "../app/onshape-export.ts";
import { extractPartIdentity, previewPartIdentity, applyPartIdentity } from "../app/part-identity.ts";
import { buildPropertyRows, propertyColumns, propertyIsReadOnly } from "../app/property-editor.ts";
import { componentToTemplate } from "../app/library.ts";

const parent = project => project.components.find(node => node.id === "c1");
const errors = project => resolvePurchasedAssemblies(project).errors.join("\n");

for (const kind of ["cable", "bundle"]) {
  test(`${kind}: optional procurement metadata preserves old projects and ordinary BOM`, () => {
    const project = purchasedAssemblyFixture(kind, false), before = JSON.stringify(buildBomRows(project));
    const restored = parseProjectFile(serializeProjectFile(project)).project;
    assert.equal(parent(restored).procurementType, undefined);
    assert.equal(JSON.stringify(buildBomRows(restored)), before);
    assert.deepEqual(resolvePurchasedAssemblies(project).errors, []);
  });
  test(`${kind}: metadata, membership and physical UUIDs survive native save/reload, cloning and designator changes`, () => {
    const original = purchasedAssemblyFixture(kind), restored = cloneProject(parseProjectFile(serializeProjectFile(original)).project);
    assert.deepEqual(parent(restored).purchasedAssembly, parent(original).purchasedAssembly);
    assert.deepEqual(parent(restored).conductorIds, parent(original).conductorIds);
    assert.deepEqual(parent(restored).conductorUuids, parent(original).conductorUuids);
    restored.components[0].designator = "RENAMED";
    assert.equal(errors(restored), "");
    const classification = resolvePurchasedAssemblies(restored);
    assert.equal(classification.assemblies[0].internalConductorIds.length, 8);
    assert.equal(classification.factoryLinkIds.size, 16);
    assert.ok(classification.connectorIds.has("j1"));
  });
  test(`${kind}: one assembly replaces raw cable, factory housings/locks/contacts; external accessories and normal parts survive`, () => {
    const project = purchasedAssemblyFixture(kind), before = JSON.stringify(project), rows = buildBomRows(project);
    const assembly = rows.find(row => row.category === "Purchased Cable Assembly");
    assert.equal(assembly.mpn, "PATCH-CAT6A-1M"); assert.equal(assembly.manufacturer, "Assembly supplier");
    assert.equal(assembly.quantity, 1); assert.equal(assembly.unit, "pcs"); assert.equal(assembly.approvedAlternatives[0].mpn, "ALT-PATCH");
    for (const pn of ["RAW-CABLE-PN", "FACTORY-HOUSING", "FACTORY-LOCK", "FACTORY-CONTACT-1"]) assert.ok(!rows.some(row => row.mpn === pn), pn);
    for (const pn of ["NORMAL-CABLE-PN", "NORMAL-HOUSING", "NORMAL-LOCK", "NORMAL-CONTACT", "EXTERNAL-FERRITE", "EXTERNAL-LABEL", "EXTERNAL-CONNECTOR-LABEL"]) assert.ok(rows.some(row => row.mpn === pn), pn);
    const ordinary = cloneProject(project); delete parent(ordinary).procurementType;
    assert.equal(rows.find(row => row.mpn === "EXTERNAL-LABEL").quantity, buildBomRows(ordinary).find(row => row.mpn === "EXTERNAL-LABEL").quantity);
    assert.equal(JSON.stringify(project), before);
  });
  test(`${kind}: shared HTML/PDF model omits factory instructions and retains assembly/accessory summaries`, () => {
    const project = purchasedAssemblyFixture(kind), before = JSON.stringify(project);
    const report = buildHarnessReportModel(project, SAFE_MANUFACTURING_SVG);
    assert.deepEqual(report.connectors.map(node => node.designator), ["J3", "J4"]);
    assert.deepEqual(report.cables.map(node => node.designator), ["C2"]);
    assert.equal(report.connectionMapping.length, 2); assert.equal(report.terminations.length, 4);
    assert.equal(report.purchasedAssemblies[0].includedConnectors, "J1, J2");
    assert.equal(report.purchasedAssemblies[0].length, "1000 mm");
    assert.deepEqual(report.bomRows, buildBomRows(project));
    assert.equal(report.schematic.graph.groups.length, 1);
    assert.ok(!report.schematic.graph.connectors.some(node => node.id === "j1"));
    const options = { includeHarnessSchematic: true, includeAssemblyOverview: false, includeHarnessAssemblyDrawing: false };
    const html = renderHarnessReportHtml(report, options);
    const pdf = JSON.stringify(buildHarnessPdfDocument(report, options));
    for (const output of [html, pdf, serializeBomCsv(report.bomRows)]) {
      for (const text of ["FACTORY-SIGNAL", "FACTORY-CONTACT", "FACTORY-HOUSING", "FACTORY-LOCK", "RAW-CABLE-PN", "FACTORY-TP"]) assert.ok(!output.includes(text), text);
      for (const text of ["PATCH-CAT6A-1M", "EXTERNAL-FERRITE", "EXTERNAL-LABEL", "EXTERNAL-CONNECTOR-LABEL", "NORMAL-CONTACT"]) assert.ok(output.includes(text), text);
    }
    assert.ok(!renderHarnessReportHtml(report).includes('id="harness-schematic"'));
    assert.equal(JSON.stringify(project), before);
  });
  test(`${kind}: Onshape physical conductor IDs and all CSV fields remain byte-identical`, () => {
    const project = purchasedAssemblyFixture(kind);
    const before = serializeOnshapeCableWireCsv(buildOnshapeCableWireExport(project).rows);
    const unchanged = cloneProject(project); delete parent(unchanged).procurementType; delete parent(unchanged).purchasedAssembly;
    assert.equal(serializeOnshapeCableWireCsv(buildOnshapeCableWireExport(unchanged).rows), before);
    assert.equal(buildOnshapeCableWireExport(project).rows.length, 10);
  });
}

test("candidate connectors come from actual connectivity including dedicated shield endpoints and require explicit selection", () => {
  const project = purchasedAssemblyFixture();
  assert.deepEqual(purchasedAssemblyCandidates(project, "c1").map(node => node.id), ["j1", "j2"]);
  parent(project).purchasedAssembly.includedConnectorIds = [];
  assert.match(errors(project), /Select at least one/);
  assert.deepEqual(parent(project).purchasedAssembly.includedConnectorIds, []);
  assert.match(purchasedAssemblyConnectorIssue(project, "c1", "j3"), /not connected/);
});

for (const [name, mutate, expected] of [
  ["missing manufacturer", p => { parent(p).purchasedAssembly.manufacturer = " "; }, /manufacturer is required/],
  ["missing assembly MPN never uses raw MPN", p => { parent(p).purchasedAssembly.mpn = ""; }, /Assembly MPN is required/],
  ["missing included connector", p => { p.components = p.components.filter(node => node.id !== "j1"); }, /missing or invalid/],
  ["unrelated connector", p => { parent(p).purchasedAssembly.includedConnectorIds.push("j3"); }, /not connected/],
  ["duplicate membership", p => { parent(p).purchasedAssembly.includedConnectorIds.push("j1"); }, /must be unique/],
  ["disconnected connector", p => { p.links = p.links.filter(link => link.to.nodeId !== "j1"); }, /not connected/],
  ["dangling conductor", p => { p.links[0].from.portId = "wire:99"; }, /dangling or invalid/],
  ["dangling physical pin", p => { p.links[0].to.portId = "pin:99"; }, /dangling or invalid/],
  ["invalid dedicated shield", p => { p.links[0].to.portId = "connector-shield:missing"; }, /dangling or invalid/],
  ["ambiguous conductor end", p => { p.links.push({ ...structuredClone(p.links[0]), id: "duplicate" }); }, /ambiguous physical endpoint/],
  ["ambiguous conductor identities", p => { parent(p).conductorIds[0] = parent(p).conductorIds[1]; }, /identities are missing or ambiguous/],
  ["standalone wires cannot be purchased cable assemblies", p => { parent(p).kind = "wire"; }, /requires a cable or bundle/],
]) test(`${name}: invalid configuration is preserved and manufacturing exports fail clearly`, () => {
  const project = purchasedAssemblyFixture(); mutate(project); const before = JSON.stringify(project);
  assert.match(errors(project), expected);
  for (const generate of [() => buildBomRows(project), () => buildHarnessReportModel(project, SAFE_MANUFACTURING_SVG), () => manufacturingProject(project)]) assert.throws(generate, /Resolve Purchased Cable Assembly errors/);
  assert.equal(JSON.stringify(project), before);
});

test("shared connector membership and unrelated wiring are rejected, never automatically reassigned", () => {
  const project = purchasedAssemblyFixture(), c2 = project.components.find(node => node.id === "c2");
  project.links.find(link => link.from.nodeId === "c2").to.nodeId = "j1";
  c2.procurementType = "purchasedAssembly"; c2.purchasedAssembly = { manufacturer: "S", mpn: "OTHER", includedConnectorIds: ["j1"] };
  assert.match(errors(project), /already belongs/); assert.match(errors(project), /outside this assembly/);
  assert.match(purchasedAssemblyConnectorIssue(project, "c2", "j1"), /already belongs/);
  assert.match(purchasedAssemblyConnectorIssue(project, "c1", "j1"), /already belongs|outside this assembly/);
  assert.deepEqual(parent(project).purchasedAssembly.includedConnectorIds, ["j1", "j2"]);
});

test("dedicated shield metadata and contacts are retained natively, factory shield items excluded from BOM", () => {
  const project = purchasedAssemblyFixture(), cable = parent(project); cable.shield = true;
  project.components[0].shieldTerminations = [{ id: "shell", label: "Shield", mpn: "FACTORY-SHELL", manufacturer: "Shell supplier" }];
  project.links.push({ id: "shield", from: { nodeId: "c1", portId: "shield", side: "left" }, to: { nodeId: "j1", portId: "connector-shield:shell", side: "right" } });
  assert.equal(errors(project), "");
  assert.ok(!buildBomRows(project).some(row => row.mpn === "FACTORY-SHELL"));
  assert.ok(serializeProjectFile(project).includes("FACTORY-SHELL"));
  assert.ok(resolvePurchasedAssemblies(project).factoryLinkIds.has("shield"));
});

test("unfinished pigtail termination instructions remain for non-included endpoints", () => {
  const project = purchasedAssemblyFixture(); parent(project).purchasedAssembly.includedConnectorIds = ["j1"];
  const report = buildHarnessReportModel(project, SAFE_MANUFACTURING_SVG);
  assert.equal(report.terminations.filter(row => row.connector === "J2").length, 8);
  assert.ok(report.connectors.some(row => row.designator === "J2"));
  assert.ok(buildBomRows(project).some(row => row.mpn === "FACTORY-HOUSING" && row.quantity === 1));
});

test("identical complete assemblies aggregate, distinct MPNs remain separate, conflicting lengths/metadata block export", () => {
  const project = purchasedAssemblyFixture(), second = purchasedAssemblyFixture();
  for (const node of second.components.filter(node => ["c1", "j1", "j2"].includes(node.id))) {
    node.id += "-copy"; node.designator += "copy";
    if (node.purchasedAssembly) node.purchasedAssembly.includedConnectorIds = ["j1-copy", "j2-copy"];
    project.components.push(node);
  }
  project.links.push(...second.links.filter(link => link.from.nodeId === "c1").map(link => ({ ...link, id: `${link.id}-copy`, from: { ...link.from, nodeId: "c1-copy" }, to: { ...link.to, nodeId: `${link.to.nodeId}-copy` } })));
  assert.equal(buildBomRows(project).find(row => row.mpn === "PATCH-CAT6A-1M").quantity, 2);
  const other = project.components.find(node => node.id === "c1-copy"); other.length = "2 m";
  assert.match(errors(project), /conflicting lengths/);
  other.purchasedAssembly.mpn = "PATCH-CAT6A-2M";
  assert.equal(buildBomRows(project).filter(row => row.category === "Purchased Cable Assembly").length, 2);
  other.length = "1 m"; other.purchasedAssembly.mpn = "PATCH-CAT6A-1M"; other.purchasedAssembly.description = "Conflicting variant";
  assert.match(errors(project), /conflicting lengths or procurement/);
});

test("whole-subgraph manufacturing projection never mutates source or leaves dangling references", () => {
  const project = purchasedAssemblyFixture("bundle"), before = JSON.stringify(project), result = manufacturingProject(project);
  assert.deepEqual(result.components.map(node => node.id), ["j3", "j4", "c2"]);
  assert.ok(result.links.every(link => [link.from, link.to].every(port => result.components.some(node => node.id === port.nodeId))));
  assert.equal(result.twistedPairs.length, 0); assert.equal(JSON.stringify(project), before);
  const ordinary = purchasedAssemblyFixture("cable", false); assert.equal(manufacturingProject(ordinary), ordinary);
});

test("standard WireViz supplemental BOM preserves assemblies and external accessories, without duplicate normal parts", () => {
  const project = purchasedAssemblyFixture(), items = buildPurchasedAssemblyBomItems(project);
  assert.equal(items.find(row => row.mpn === "PATCH-CAT6A-1M").qty, 1);
  for (const pn of ["EXTERNAL-FERRITE", "EXTERNAL-LABEL", "EXTERNAL-CONNECTOR-LABEL"]) assert.ok(items.some(row => row.mpn === pn), pn);
  for (const pn of ["NORMAL-CABLE-PN", "NORMAL-HOUSING", "NORMAL-LOCK", "NORMAL-CONTACT", "FACTORY-LOCK", "FACTORY-CONTACT-1"]) assert.ok(!items.some(row => row.mpn === pn), pn);
  for (const item of items) assert.deepEqual(Object.keys(item), ["description", "qty", "unit", "manufacturer", "mpn", "designators"]);
});

test("assembly metadata uses existing escaping and absent procurement remains compatible with schema-4 files", () => {
  const project = purchasedAssemblyFixture("cable", false), file = JSON.parse(serializeProjectFile(project));
  file.schemaVersion = 4; file.project.schemaVersion = 4;
  const old = parseProjectFile(JSON.stringify(file)).project;
  assert.equal(parent(old).procurementType, undefined); assert.equal(parent(old).purchasedAssembly, undefined);
  parent(old).procurementType = "purchasedAssembly";
  parent(old).purchasedAssembly = { manufacturer: 'Maker, "A"', mpn: '<Part & "MPN">', description: '<script>Untrusted</script>', includedConnectorIds: ["j1", "j2"] };
  const report = buildHarnessReportModel(old, SAFE_MANUFACTURING_SVG), html = renderHarnessReportHtml(report);
  assert.ok(!html.includes('<script>Untrusted</script>')); assert.ok(html.includes('&lt;script&gt;Untrusted&lt;/script&gt;'));
  assert.ok(serializeBomCsv(report.bomRows).includes('"Maker, ""A"""'));
  const malformed = JSON.parse(serializeProjectFile(old)); malformed.project.components.find(node => node.id === "c1").purchasedAssembly.includedConnectorIds = "j1,j2";
  assert.throws(() => parseProjectFile(JSON.stringify(malformed)), /list of connector IDs/);
});

test("invalid assembly endpoints survive native round-trip and remain invalid until repaired", () => {
  const project = purchasedAssemblyFixture(); project.links[0].to.portId = "pin:99";
  const restored = parseProjectFile(serializeProjectFile(project)).project;
  assert.deepEqual(restored.links, project.links); assert.match(errors(restored), /dangling or invalid/);
  parent(project).purchasedAssembly.includedConnectorIds.push("deleted-connector");
  assert.match(errors(parseProjectFile(serializeProjectFile(project)).project), /deleted-connector/);
});

test("purchased-only schematic has a supplied component callout, external accessories, and no fake electrical graph", () => {
  const project = purchasedAssemblyFixture(); project.components = project.components.filter(node => ["c1", "j1", "j2"].includes(node.id));
  project.links = project.links.filter(link => link.from.nodeId === "c1");
  const report = buildHarnessReportModel(project, SAFE_MANUFACTURING_SVG);
  assert.equal(report.schematic.graph.groups.length, 0); assert.equal(report.schematic.paths.length, 0);
  assert.equal(report.schematic.entities.length, 1);
  assert.ok(report.diagramSvg.includes("PATCH-CAT6A-1M"));
  assert.ok(report.diagramSvg.includes("External accessory on C1"));
  const html = renderHarnessReportHtml(report, { includeHarnessSchematic: true });
  assert.ok(html.includes('id="schematic-full-size"')); assert.ok(html.includes("External accessory on C1"));
  const definition = JSON.stringify(buildHarnessPdfDocument(report, { includeHarnessSchematic: true }));
  assert.ok(definition.includes("purchased") || definition.includes("Purchased Cable Assembly"));
});

test("part identity preserves instance procurement and membership; incompatible reconfiguration is rejected", () => {
  const project = purchasedAssemblyFixture();
  for (const link of project.links.filter(link => link.from.nodeId === "c1" && Number(link.from.portId.slice(5)) > 2)) delete link.termination;
  const snapshot = extractPartIdentity(project, "c1");
  assert.ok(!("purchasedAssembly" in snapshot.identity)); assert.ok(!("procurementType" in snapshot.identity));
  const preview = previewPartIdentity(project, snapshot, ["c2"]);
  assert.equal(preview.errors.length, 0); applyPartIdentity(project, preview);
  assert.equal(project.components.find(node => node.id === "c2").procurementType, undefined);
  const source = project.components.find(node => node.id === "c2"); source.wireCount = 2; source.conductorIds = source.conductorIds.slice(0, 2);
  const invalid = previewPartIdentity(project, extractPartIdentity(project, "c2"), ["c1"]);
  assert.ok(invalid.errors.length > 0);
  assert.deepEqual(parent(project).purchasedAssembly.includedConnectorIds, ["j1", "j2"]);
});

test("copy/paste remaps membership only for copied connectors; libraries never capture project relationships", () => {
  const project = purchasedAssemblyFixture(), cable = parent(project);
  assert.deepEqual(remapPurchasedAssembly(cable, new Map([["j1", "new-j1"], ["j2", "new-j2"]])).includedConnectorIds, ["new-j1", "new-j2"]);
  assert.deepEqual(remapPurchasedAssembly(cable, new Map()).includedConnectorIds, []);
  assert.notEqual(remapPurchasedAssembly(cable, new Map()).approvedAlternatives[0].id, cable.purchasedAssembly.approvedAlternatives[0].id);
  const template = componentToTemplate(cable);
  assert.equal(template.component.procurementType, undefined); assert.equal(template.component.purchasedAssembly, undefined);
});

test("property editor shows read-only procurement fields without unrestricted structural bulk edits", () => {
  for (const kind of ["cable", "bundle"]) {
    const project = purchasedAssemblyFixture(kind), category = kind === "cable" ? "cables" : "bundles", row = buildPropertyRows(project, category).find(row => row.component.id === "c1");
    for (const id of ["procurementType", "assemblyManufacturer", "assemblyMpn"]) {
      const column = propertyColumns(category).find(column => column.id === id); assert.ok(column.get(row)); assert.ok(propertyIsReadOnly(column, row));
    }
  }
});

test("manufacturing UI exports use projection while topology preview and Onshape keep the original project", async () => {
  const source = await readFile(new URL("../app/HarnessStudio.tsx", import.meta.url), "utf8");
  assert.match(source, /const wirevizDocument = useMemo\(\(\) => buildWireVizDocument\(project\)/);
  assert.match(source, /const manufacturingDocument = buildManufacturingWireVizDocument\(project\)/);
  assert.match(source, /document: manufacturingDocument/);
  assert.match(source, /buildWireVizDocument\(manufacturingProject\(project\)\)/);
  assert.match(source, /buildOnshapeCableWireExport\(project\)/);
});
