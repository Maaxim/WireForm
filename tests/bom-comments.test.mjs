import test from "node:test";
import assert from "node:assert/strict";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { additionalComponentToWireViz } from "../app/additional-components.ts";
import { buildBomRows, buildPurchasedAssemblyBomItems, serializeBomCsv } from "../app/bom.ts";
import { buildHarnessReportModel, renderHarnessReportHtml } from "../app/html-report.ts";
import { componentToTemplate, createLibrary, instantiateTemplate, parseLibraryFile, serializeLibrary } from "../app/library.ts";
import { cloneProject, connectorShieldPortId, createEmptyProject, makeComponent, parseProjectFile, serializeProjectFile } from "../app/model.ts";
import { buildOnshapeCableWireExport, serializeOnshapeCableWireCsv } from "../app/onshape-export.ts";
import { extractPartIdentity, previewPartIdentity, applyPartIdentity } from "../app/part-identity.ts";
import { buildHarnessPdfDocument, generateHarnessPdf } from "../app/pdf-report.ts";
import { applyPropertyEdit, buildPropertyRows, validatePropertyEdit } from "../app/property-editor.ts";
import { applyPropertyTransaction, createBulkPropertyTransaction, createFindReplaceTransaction, previewPropertyTransaction } from "../app/property-transactions.ts";
import { collectConnectorAdditionalComponents } from "../app/termination.ts";
import { purchasedAssemblyFixture, SAFE_MANUFACTURING_SVG } from "./fixtures/purchased-assemblies.mjs";

const rowFor = (project, mpn) => buildBomRows(project).find(row => row.mpn === mpn);
const partRef = (project, kind, id) => buildPropertyRows(project, "bom-parts")
  .find(row => row.ref.part.kind === kind && row.ref.part.id === id).ref;
const reportFor = project => buildHarnessReportModel(project, SAFE_MANUFACTURING_SVG);
const withoutBomComments = project => buildBomRows(project).map(({ comments, ...row }) => {
  assert.ok(comments === undefined || typeof comments === "string");
  return row;
});

function fixture() {
  const project = createEmptyProject("BOM Comments");
  const first = makeComponent("connector", 1, "first");
  const second = makeComponent("connector", 2, "second");
  const wire = makeComponent("wire", 1, "wire");
  Object.assign(first, { mpn: "HOUSING", notes: "Connector notes", approvedAlternatives: [{ id: "alt", mpn: "ALT", note: "Alternative note" }] });
  Object.assign(second, { mpn: "OTHER" });
  Object.assign(wire, { mpn: "WIRE", length: "1 m", shield: true });
  first.additionalComponents = [{ id: "lock", type: "Lock", mpn: "LOCK", qty: 1, notes: "Accessory notes" }];
  wire.additionalComponents = [{ id: "sleeve", type: "Sleeve", mpn: "SLEEVE", qty: 1, placement: { end: "center", note: "Placement note" } }];
  first.shieldTerminations = [{ id: "chassis", label: "Chassis", mpn: "SHELL", note: "Shield note" }];
  project.components = [first, second, wire];
  project.links = [
    { id: "contact", from: { nodeId: first.id, portId: "pin:1", side: "right" }, to: { nodeId: wire.id, portId: "wire:1", side: "left" },
      termination: { contact: { mpn: "CONTACT" }, seal: { mpn: "SEAL" }, stripLength: "7 mm", notes: "Termination notes" } },
    { id: "open-data", from: { nodeId: wire.id, portId: "wire:1", side: "right" }, to: { nodeId: second.id, portId: "pin:1", side: "left" } },
    { id: "shield", from: { nodeId: first.id, portId: connectorShieldPortId("chassis"), side: "right" }, to: { nodeId: wire.id, portId: "shield", side: "left" } },
  ];
  return { project, first, second, wire, termination: project.links[0].termination };
}

test("native JSON, libraries and BOM keep Comments independent across component and part types", () => {
  const { project, first, wire, termination } = fixture();
  const bundle = makeComponent("bundle", 2, "bundle");
  const cable = makeComponent("cable", 3, "cable");
  Object.assign(bundle, { length: "1 m", mpn: "BUNDLE" });
  Object.assign(cable, { length: "2 m", mpn: "CABLE" });
  project.components.push(bundle, cable);
  const baseline = buildBomRows(project);
  first.comments = 'Keep <marker>, "A"\nMüller Δ';
  wire.comments = "Wire comment";
  bundle.comments = "Bundle comment";
  cable.comments = "Cable comment";
  first.additionalComponents[0].comments = "Lock comment";
  wire.additionalComponents[0].comments = "Sleeve comment";
  first.shieldTerminations[0].comments = "Shield component comment";
  termination.comments = "Connection comment";
  termination.contact.comments = "Contact comment";
  termination.seal.comments = "Seal comment";
  project.links[2].termination = { comments: "Shield connection comment" };
  const restored = parseProjectFile(serializeProjectFile(project)).project;
  assert.deepEqual(JSON.parse(JSON.stringify(restored.components)), project.components);
  assert.deepEqual(JSON.parse(JSON.stringify(restored.links)), project.links);
  assert.deepEqual(withoutBomComments(restored), baseline);
  assert.equal(rowFor(restored, "HOUSING").notes, "Connector notes");
  for (const [mpn, comment] of [
    ["HOUSING", first.comments], ["WIRE", wire.comments], ["BUNDLE", bundle.comments], ["CABLE", cable.comments],
    ["LOCK", "Lock comment"], ["SLEEVE", "Sleeve comment"], ["CONTACT", "Contact comment"], ["SEAL", "Seal comment"],
    ["SHELL", "Shield component comment"],
  ]) assert.ok(rowFor(restored, mpn).comments.includes(comment), mpn);
  assert.match(rowFor(restored, "CONTACT").comments, /J1:1: Connection comment/);
  assert.match(rowFor(restored, "SEAL").comments, /J1:1: Connection comment/);
  assert.match(rowFor(restored, "SHELL").comments, /J1:Chassis: Shield connection comment/);
  assert.equal(restored.components[1].comments ?? "", "");

  const original = createLibrary("Comments");
  original.templates = [componentToTemplate(first)];
  const restoredLibrary = parseLibraryFile(serializeLibrary(original)).library;
  assert.equal(restoredLibrary.templates[0].component.comments, first.comments);
  assert.equal(instantiateTemplate(restoredLibrary.templates[0], 5).additionalComponents[0].comments, "Lock comment");
});

test("a consolidated BOM row deduplicates comments and labels distinct or partial sources", () => {
  const project = createEmptyProject();
  project.components = [10, 4, 2, 1].map(index => ({ ...makeComponent("connector", index),
    mpn: "SAME", comments: index === 4 ? undefined : index === 10 ? "Separate\ncomment" : "Shared\ncomment" }));
  const [item] = buildBomRows(project);
  assert.equal(item.quantity, 4);
  assert.equal(item.comments, "J1, J2: Shared\ncomment\n\nJ10: Separate\ncomment");
  project.components.reverse();
  assert.deepEqual(buildBomRows(project), [item]);
  project.components.find(component => component.designator === "J10").comments = "Shared\r\ncomment";
  assert.equal(rowFor(project, "SAME").comments, "J1, J2, J10: Shared\ncomment");
  project.components.find(component => component.designator === "J4").comments = "Shared\ncomment";
  assert.equal(rowFor(project, "SAME").comments, "Shared\ncomment");
});

test("Comments are editable in the Property Editor and nested edits use the same atomic bulk and replacement transactions", () => {
  const { project, wire } = fixture();
  const connector = buildPropertyRows(project, "connectors")[0];
  const standalone = buildPropertyRows(project, "conductors").find(row => row.component === wire);
  for (const row of [connector, standalone]) {
    assert.ok(applyPropertyEdit(project, { target: row.ref, propertyId: "comments", newValue: "EDIT\nGrüße" }));
    assert.equal(row.component.comments, "EDIT\nGrüße");
  }
  const parts = [
    partRef(project, "accessory", "lock"), partRef(project, "contact", "contact"), partRef(project, "seal", "contact"),
    partRef(project, "termination", "contact"), partRef(project, "termination", "open-data"), partRef(project, "shield", "chassis"),
  ];
  const before = cloneProject(project);
  const bulk = previewPropertyTransaction(project, createBulkPropertyTransaction("bom-parts", parts, { comments: { action: "set", value: "BULK\ntext" } }));
  assert.deepEqual(bulk.issues, []);
  assert.deepEqual(project, before);
  assert.equal(applyPropertyTransaction(project, bulk), parts.length);
  const after = cloneProject(project);
  assert.equal(after.links[0].termination.contact.comments, "BULK\ntext");
  assert.equal(after.links[0].termination.seal.comments, "BULK\ntext");
  assert.equal(after.links[1].termination.comments, "BULK\ntext");
  assert.equal(after.links[0].termination.notes, before.links[0].termination.notes);
  assert.equal(after.components[0].additionalComponents[0].comments, "BULK\ntext");
  const replace = createFindReplaceTransaction(project, "bom-parts", parts,
    { propertyId: "comments", find: "BULK\n", replacement: "REPLACED\n", caseSensitive: true, wholeCell: false });
  const review = previewPropertyTransaction(project, replace);
  assert.equal(applyPropertyTransaction(project, review), parts.length);
  assert.equal(project.links[0].termination.comments, "REPLACED\ntext");
  const clear = previewPropertyTransaction(project,
    createBulkPropertyTransaction("bom-parts", parts, { comments: { action: "clear" } }));
  assert.equal(applyPropertyTransaction(project, clear), parts.length);
  assert.deepEqual(project, before, "clearing Comments restores the original record shapes");
  const tooLong = validatePropertyEdit(project, { target: parts[0], propertyId: "comments", newValue: "X".repeat(4_001) });
  assert.match(tooLong.error, /4000/);
});

test("a contact comment alone preserves native metadata without creating a BOM item", () => {
  const { project } = fixture();
  const before = buildBomRows(project);
  project.links[1].termination = { contact: { comments: "Pending part selection" } };
  const restored = parseProjectFile(serializeProjectFile(project)).project;
  assert.deepEqual(buildBomRows(restored), before);
  assert.equal(restored.links[1].termination.contact.comments, "Pending part selection");
  assert.equal(reportFor(restored).terminations.some(row => row.connector === "J2"), false);
  assert.equal(collectConnectorAdditionalComponents(restored, "second").length, 0);
});

test("part identity copies component, accessory, contact, and termination comments", () => {
  const { project, first, second, termination } = fixture();
  first.comments = "Housing copy";
  first.additionalComponents[0].comments = "Accessory copy";
  termination.comments = "Crimp instruction";
  termination.contact.comments = "Contact copy";
  // Match the source pin and shield topology for the identity operation.
  second.shieldTerminations = [{ id: "target-shield", label: "Chassis" }];
  project.links.push({ id: "target-shield", from: { nodeId: second.id, portId: connectorShieldPortId("target-shield"), side: "left" },
    to: { nodeId: "wire", portId: "shield", side: "right" } });
  const preview = previewPartIdentity(project, extractPartIdentity(project, first.id), [second.id]);
  assert.deepEqual(preview.errors, []);
  applyPartIdentity(project, preview);
  assert.equal(project.components[1].comments, "Housing copy");
  assert.equal(project.components[1].additionalComponents[0].comments, "Accessory copy");
  assert.equal(project.links[1].termination.comments, "Crimp instruction");
  assert.equal(project.links[1].termination.contact.comments, "Contact copy");
});

test("purchased assemblies use their own Comments and identity copying preserves destination procurement", () => {
  const project = purchasedAssemblyFixture();
  const source = project.components.find(node => node.id === "c1");
  const destination = project.components.find(node => node.id === "c2");
  destination.procurementType = "purchasedAssembly";
  destination.purchasedAssembly = { manufacturer: "Destination maker", mpn: "ASSY-2", includedConnectorIds: ["j3", "j4"], description: "Destination kit" };
  const baseline = cloneProject(project);
  applyPropertyEdit(project, { target: partRef(project, "assembly", source.id), propertyId: "comments", newValue: "Assembly instructions\nKeep together" });
  const restored = parseProjectFile(serializeProjectFile(project)).project;
  assert.equal(rowFor(restored, source.purchasedAssembly.mpn).comments, "Assembly instructions\nKeep together");
  assert.deepEqual(buildPurchasedAssemblyBomItems(restored), buildPurchasedAssemblyBomItems(baseline));
  // Use matching physical pin counts on the two ends of the identity test.
  source.wireCount = destination.wireCount;
  source.conductorIds = source.conductorIds.slice(0, source.wireCount);
  source.conductorUuids = Object.fromEntries(source.conductorIds.map(id => [id, source.conductorUuids[id]]));
  project.links = project.links.filter(link => ![link.from, link.to].some(port => port.nodeId === source.id && /^wire:[3-9]/.test(port.portId)));
  const preview = previewPartIdentity(project, extractPartIdentity(project, source.id), [destination.id]);
  assert.deepEqual(preview.errors, []);
  applyPartIdentity(project, preview);
  assert.deepEqual(project.components.find(node => node.id === destination.id).purchasedAssembly,
    { ...destination.purchasedAssembly, comments: "Assembly instructions\nKeep together" });
});

test("BOM comments append the final column, escape text, and stay out of WireViz and Onshape", () => {
  const { project, first, wire, termination } = fixture();
  const noComments = reportFor(project);
  assert.doesNotMatch(renderHarnessReportHtml(noComments), />Comments<\/th>/);
  assert.doesNotMatch(JSON.stringify(buildHarnessPdfDocument(noComments).content), /"Comments"/);
  const wirevizBefore = [collectConnectorAdditionalComponents(project, first.id),
    additionalComponentToWireViz(project, wire, wire.additionalComponents[0])];
  const onshapeBefore = serializeOnshapeCableWireCsv(buildOnshapeCableWireExport(project).rows);
  first.comments = 'Keep <marker>, "A"\nZürich';
  termination.contact.comments = "Dedicated contact";
  wire.additionalComponents[0].comments = "Dedicated sleeve";
  const report = reportFor(project);
  const csv = serializeBomCsv(report.bomRows);
  assert.ok(csv.split("\r\n")[0].endsWith(",Notes,Comments"));
  assert.match(csv, /,"Keep <marker>, ""A""\nZürich"\r\n/);
  const html = renderHarnessReportHtml(report);
  assert.match(html, />Comments<\/th><\/tr>/);
  assert.match(html, /Keep &lt;marker&gt;, &quot;A&quot;\nZürich/);
  const pdf = buildHarnessPdfDocument(report);
  const header = pdf.content.find(node => node.table?.body[0]?.[0]?.text === "Item").table.body[0];
  assert.equal(header.at(-1).text, "Comments");
  assert.deepEqual([collectConnectorAdditionalComponents(project, first.id),
    additionalComponentToWireViz(project, wire, wire.additionalComponents[0])], wirevizBefore);
  assert.equal(serializeOnshapeCableWireCsv(buildOnshapeCableWireExport(project).rows), onshapeBefore);
});

test("multiline BOM comments paginate in the generated PDF with repeated headers", async () => {
  const { project, first } = fixture();
  const lines = Array.from({ length: 170 }, (_, index) => `BOM-COMMENT-${String(index).padStart(3, "0")} – geprüft`);
  first.comments = lines.join("\n");
  const generated = await generateHarnessPdf(reportFor(project));
  const task = getDocument({ data: new Uint8Array(await generated.blob.arrayBuffer()), isEvalSupported: false });
  try {
    const pdf = await task.promise;
    const commentPages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });
      const items = (await page.getTextContent()).items;
      const comments = items.filter(item => item.str?.startsWith("BOM-COMMENT"));
      if (!comments.length) continue;
      assert.ok(items.some(item => item.str === "Comments"), "Comments header repeats");
      assert.ok(width > height);
      for (const item of comments) {
        assert.ok(item.transform[4] >= 42 && item.transform[4] + item.width <= width - 42);
        assert.ok(item.transform[5] >= 43, "comment clears the footer");
      }
      commentPages.push(comments.map(item => item.str));
    }
    assert.ok(commentPages.length > 1);
    assert.deepEqual(commentPages.flat(), lines);
  } finally { await task.destroy(); }
});
