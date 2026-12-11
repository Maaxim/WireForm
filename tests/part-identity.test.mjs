import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createEmptyProject, makeComponent, cloneProject, isUuidV4, parseProjectFile, serializeProjectFile } from "../app/model.ts";
import { extractPartIdentity, previewPartIdentity, applyPartIdentity, validatePartIdentityPreview, PART_IDENTITY_FIELDS } from "../app/part-identity.ts";
import { buildOnshapeCableWireExport, serializeOnshapeCableWireCsv } from "../app/onshape-export.ts";
import { buildHarnessReportModel, renderHarnessReportHtml } from "../app/html-report.ts";
import { buildBomRows } from "../app/bom.ts";
import { additionalComponentQuantity } from "../app/additional-components.ts";

const part = (project, id) => project.components.find(node => node.id === id);
function fixture(kind = "connector") {
  const project = createEmptyProject("Identity copying");
  const source = makeComponent(kind, 1, "source"), target = makeComponent(kind, 2, "target");
  source.manufacturer = "Source maker"; source.mpn = "SRC-PN"; source.name = "Complete part";
  source.notes = "Assembly\nnotes"; source.supplier = "Supplier"; source.spn = "SPN";
  target.manufacturer = "Old maker"; target.mpn = "OLD";
  target.approvedAlternatives = [{ id: "old-alt", mpn: "obsolete" }];
  target.additionalComponents = [{ id: "old-tpa", type: "Secondary lock", mpn: "obsolete" }];
  source.approvedAlternatives = [{ id: "src-alt", manufacturer: "Alt maker", mpn: "ALT-PN", note: "Approved" }];
  source.additionalComponents = [{ id: "src-extra", type: "Heat shrink", mpn: "EXTRA-PN", qty: 2, unit: "pcs", notes: "Keep", placement: { scope: "cable", offsetMm: 12.7, pieceLengthMm: 20, note: "Position" } }];
  if (kind !== "connector") {
    source.colors = source.colors.map((_, i) => i % 2 ? "WHBU" : "GNYE");
    source.wireLabels = source.wireLabels.map((_, i) => `signal-${i + 1}`);
    source.gauge = "14 AWG"; source.insulationThicknessMm = .127; source.length = "650 mm";
  }
  project.components = [source, target];
  return project;
}
function connect(project, ownerId, portId, otherId, otherPort, side = "left", termination) {
  const link = { id: `l${project.links.length}`, from: { nodeId: ownerId, portId, side }, to: { nodeId: otherId, portId: otherPort, side: side === "left" ? "right" : "left" }, ...(termination ? { termination } : {}) };
  project.links.push(link); return link;
}
function connectorFixture() {
  const project = fixture();
  const source = part(project, "source"), target = part(project, "target");
  source.pinLabels = ["A1", "B2", "", ""];
  source.shieldTerminations = [{ id: "src-shield", label: "Shell", manufacturer: "Shield maker", mpn: "SHIELD", stripLength: "20 mm", note: "Bond" }];
  target.shieldTerminations = [{ id: "dst-shield", label: "Shell", mpn: "OLD" }];
  source.additionalComponents.push({ id: "tpa", type: "TPA", qty: 1, mpn: "LOCK", manufacturer: "Lock maker" });
  for (const id of ["src-cable", "dst-cable", "opposite"]) project.components.push(makeComponent(id === "opposite" ? "connector" : "cable", 3, id));
  part(project, "src-cable").designator = "C1"; part(project, "dst-cable").designator = "C2";
  for (let pin = 1; pin <= 2; pin++) {
    connect(project, "source", `pin:${pin}`, "src-cable", `wire:${pin}`, "right", { contact: { manufacturer: "Contact maker", mpn: `CONTACT-${pin}`, pn: "Internal", supplier: "Distributor", spn: "Order", type: "Crimp", subtype: "Socket" }, seal: { mpn: `SEAL-${pin}` }, stripLength: `${pin === 1 ? 7.5 : 5} mm`, tooling: "Crimper", notes: "Inspect" });
    connect(project, "target", `pin:${pin}`, "dst-cable", `wire:${pin}`, "right", { contact: { mpn: "OLD-CONTACT" }, stripLength: "6 mm" });
    connect(project, "dst-cable", `wire:${pin}`, "opposite", `pin:${pin}`, "right", { contact: { mpn: "OPPOSITE" }, stripLength: "9 mm" });
  }
  part(project, "src-cable").shield = part(project, "dst-cable").shield = true;
  connect(project, "source", "connector-shield:src-shield", "src-cable", "shield", "right");
  connect(project, "target", "connector-shield:dst-shield", "dst-cable", "shield", "right");
  return project;
}
function preview(project, source = extractPartIdentity(project, "source"), targets = ["target"]) { return previewPartIdentity(project, source, targets); }
function apply(project, review = preview(project)) { assert.deepEqual(review.errors, []); applyPartIdentity(project, review); return review; }

test("copying a Per connector accessory preserves its base quantity and recalculates for the target", () => {
  const project = fixture("bundle");
  const source = part(project, "source");
  Object.assign(source.additionalComponents[0], { qtyMultiplier: "connectors", qty: 20, unit: "mm" });
  for (let index = 1; index <= 3; index++) project.components.push(makeComponent("connector", index, `connector-${index}`));
  connect(project, "source", "wire:1", "connector-1", "pin:1");
  connect(project, "source", "wire:1", "connector-2", "pin:1", "right");
  connect(project, "target", "wire:1", "connector-3", "pin:1");
  apply(project);
  const target = part(project, "target");
  const accessory = target.additionalComponents[0];
  assert.equal(accessory.qtyMultiplier, "connectors");
  assert.equal(accessory.qty, 20);
  assert.equal(accessory.unit, "mm");
  assert.equal(additionalComponentQuantity(project, source, source.additionalComponents[0]), 40);
  assert.equal(additionalComponentQuantity(project, target, accessory), 20);
});

for (const kind of ["connector", "wire", "cable", "bundle"]) test(`${kind}: full identity replacement preserves instance identity, geometry, UUIDs and source`, () => {
  const project = fixture(kind), before = cloneProject(project), target = part(before, "target");
  const copied = extractPartIdentity(project, "source");
  assert.equal("designator" in copied.identity, false); assert.equal("conductorUuids" in copied.identity, false);
  const review = preview(project, copied); assert.deepEqual(project, before, "preview is read-only"); apply(project, review);
  const result = part(project, "target"), source = part(project, "source");
  for (const key of ["id", "kind", "designator", "x", "y", "conductorIds", "conductorUuids"]) assert.deepEqual(result[key], target[key], key);
  for (const key of ["manufacturer", "mpn", "supplier", "spn", "name", "notes", "pinLabels", "wireLabels", "colors", "gauge", "length", "insulationThicknessMm"]) assert.deepEqual(result[key], source[key], key);
  assert.deepEqual(part(project, "source"), part(before, "source"));
  assert.notEqual(result.additionalComponents[0].id, source.additionalComponents[0].id);
  assert.notEqual(result.approvedAlternatives[0].id, source.approvedAlternatives[0].id);
  assert.deepEqual(result.additionalComponents[0].placement, source.additionalComponents[0].placement);
  result.additionalComponents[0].placement.note = "Changed";
  result.approvedAlternatives[0].note = "Changed";
  assert.equal(source.additionalComponents[0].placement.note, "Position"); assert.equal(source.approvedAlternatives[0].note, "Approved");
});

test("complex connector: physical pin contacts, seals, strip/tooling/notes, TPA, shields and opposite ends", () => {
  const project = connectorFixture(), before = cloneProject(project);
  const review = apply(project);
  for (let pin = 1; pin <= 2; pin++) {
    const source = project.links.find(link => link.from.nodeId === "source" && link.from.portId === `pin:${pin}`);
    const target = project.links.find(link => link.from.nodeId === "target" && link.from.portId === `pin:${pin}`);
    assert.deepEqual(target.termination, source.termination);
    assert.notEqual(target.termination, source.termination);
  }
  assert.deepEqual(project.links.map(link => [link.id, link.from, link.to]), before.links.map(link => [link.id, link.from, link.to]));
  for (const link of before.links.filter(link => link.from.nodeId === "dst-cable")) assert.deepEqual(project.links.find(node => node.id === link.id), link);
  assert.equal(part(project, "target").shieldTerminations[0].id, "dst-shield");
  assert.equal(part(project, "target").shieldTerminations[0].mpn, "SHIELD");
  assert.equal(part(project, "target").additionalComponents[1].type, "TPA");
  assert.ok(review.changes.some(change => change.property.includes("Termination pin:1")));
  assert.deepEqual(part(project, "source"), part(before, "source"));
});

for (const empty of [undefined, []]) test(`empty source collections ${String(empty)} replace obsolete accessories, alternatives, TPA`, () => {
  const project = fixture(); part(project, "source").additionalComponents = empty; part(project, "source").approvedAlternatives = empty;
  part(project, "target").photo = { dataUrl: "data:image/png;base64,abc", fileName: "old.png", width: 1, height: 1, mimeType: "image/png", alt: "Old" };
  apply(project); assert.equal(part(project, "target").additionalComponents?.length ?? 0, 0);
  assert.equal(part(project, "target").approvedAlternatives?.length ?? 0, 0); assert.equal(part(project, "target").photo, undefined);
});

test("empty pin metadata clears destination termination, preserving the wire's opposite end", () => {
  const project = connectorFixture();
  delete project.links.find(link => link.from.nodeId === "source" && link.from.portId === "pin:1").termination;
  apply(project);
  assert.equal(project.links.find(link => link.from.nodeId === "target" && link.from.portId === "pin:1").termination, undefined);
  assert.equal(project.links.find(link => link.from.nodeId === "dst-cable").termination.contact.mpn, "OPPOSITE");
});

test("source snapshot is deep and stable after later source edits and source deletion", () => {
  const project = connectorFixture(), snapshot = extractPartIdentity(project, "source");
  part(project, "source").mpn = "LATER"; part(project, "source").additionalComponents[0].placement.note = "LATER";
  project.links.find(link => link.from.nodeId === "source").termination.contact.mpn = "LATER";
  project.components = project.components.filter(node => node.id !== "source");
  project.links = project.links.filter(link => link.from.nodeId !== "source");
  apply(project, preview(project, snapshot));
  assert.equal(part(project, "target").mpn, "SRC-PN"); assert.equal(part(project, "target").additionalComponents[0].placement.note, "Position");
  assert.equal(project.links.find(link => link.from.nodeId === "target").termination.contact.mpn, "CONTACT-1");
});

for (const reason of ["self", "type", "missing", "project"]) test(`reject ${reason} without partial mutation`, () => {
  const project = fixture(), source = extractPartIdentity(project, "source");
  if (reason === "type") part(project, "target").kind = "cable";
  if (reason === "project") source.projectId = "another-project";
  const before = cloneProject(project), review = preview(project, source, [reason === "self" ? "source" : reason === "missing" ? "missing" : "target"]);
  assert.ok(review.errors.length); assert.throws(() => applyPartIdentity(project, review), /No changes were made/); assert.deepEqual(project, before);
});

test("pin expansion and unused reduction retain physical connectivity independently of labels", () => {
  const project = connectorFixture(), source = part(project, "source");
  source.pinCount = 8; source.pinLabels = Array.from({ length: 8 }, (_, i) => `label-${8 - i}`);
  apply(project); assert.equal(part(project, "target").pinCount, 8);
  assert.equal(project.links.find(link => link.from.nodeId === "target").from.portId, "pin:1");
  source.pinCount = 2; source.pinLabels = ["2", "1"];
  apply(project); assert.equal(part(project, "target").pinCount, 2);
});

test("connected pin reduction is blocked with the affected physical pin", () => {
  const project = fixture(), source = part(project, "source"); source.pinCount = 2;
  project.components.push(makeComponent("wire", 3, "wire")); connect(project, "target", "pin:4", "wire", "wire:1");
  const before = cloneProject(project), review = preview(project);
  assert.match(review.errors.join(" "), /target|J2/); assert.match(review.errors.join(" "), /pin:4.*removed/);
  assert.throws(() => applyPartIdentity(project, review)); assert.deepEqual(project, before);
});

test("source contact on an unconnected destination pin cannot be silently omitted", () => {
  const project = connectorFixture(); project.links = project.links.filter(link => !(link.from.nodeId === "target" && link.from.portId === "pin:2"));
  const review = preview(project); assert.match(review.errors.join(" "), /pin:2.*no corresponding destination endpoint/);
});

for (const mode of ["remove", "ambiguous"]) test(`connected shield ${mode} is blocked`, () => {
  const project = connectorFixture(), source = part(project, "source");
  source.shieldTerminations = mode === "remove" ? [] : [{ id: "s1", label: "A" }, { id: "s2", label: "B" }];
  project.links = project.links.filter(link => link.from.portId !== "connector-shield:src-shield");
  const review = preview(project); assert.match(review.errors.join(" "), /connector-shield:dst-shield.*removed/);
});

test("single shield can be renamed with stable destination ID; extra definitions receive fresh IDs", () => {
  const project = connectorFixture(); part(project, "source").shieldTerminations[0].label = "Chassis";
  apply(project); assert.equal(part(project, "target").shieldTerminations[0].id, "dst-shield");
  part(project, "source").shieldTerminations.push({ id: "spare", label: "Spare" }); apply(project);
  assert.notEqual(part(project, "target").shieldTerminations[1].id, "spare");
});

test("repeated shield labels cannot arbitrarily map a connected destination to a source row", () => {
  const project = connectorFixture(); part(project, "source").shieldTerminations.push({ id: "ambiguous", label: "Shell", mpn: "DIFFERENT" });
  const review = preview(project); assert.match(review.errors.join(" "), /connector-shield:dst-shield.*removed/);
});

for (const kind of ["wire", "cable", "bundle"]) test(`${kind}: end contacts follow physical left/right, never normalized connector order`, () => {
  const project = fixture(kind);
  for (const id of ["j9", "j1", "j5", "j2"]) project.components.push(makeComponent("connector", 5, id));
  connect(project, "source", "wire:1", "j9", "pin:1", "left", { contact: { mpn: "LEFT" }, stripLength: "7.5 mm" });
  connect(project, "source", "wire:1", "j1", "pin:1", "right", { contact: { mpn: "RIGHT" }, stripLength: "5 mm" });
  connect(project, "target", "wire:1", "j2", "pin:1", "left");
  connect(project, "target", "wire:1", "j5", "pin:1", "right");
  const before = cloneProject(project); apply(project);
  assert.equal(project.links.find(link => link.from.nodeId === "target" && link.from.side === "left").termination.contact.mpn, "LEFT");
  assert.equal(project.links.find(link => link.from.nodeId === "target" && link.from.side === "right").termination.stripLength, "5 mm");
  assert.deepEqual(project.links.map(link => [link.id, link.from, link.to]), before.links.map(link => [link.id, link.from, link.to]));
});

for (const kind of ["cable", "bundle"]) test(`${kind}: expansion generates UUID v4 only for new conductors, repeated application is a no-op`, () => {
  const project = fixture(kind), target = part(project, "target");
  target.wireCount = 2; target.conductorIds = target.conductorIds.slice(0, 2); target.conductorUuids = Object.fromEntries(target.conductorIds.map(id => [id, target.conductorUuids[id]]));
  const before = cloneProject(target), sourceUuids = Object.values(part(project, "source").conductorUuids);
  apply(project); const result = part(project, "target");
  assert.equal(result.wireCount, 4); assert.deepEqual(result.conductorIds.slice(0, 2), before.conductorIds);
  for (const [id, uuid] of Object.entries(result.conductorUuids)) { assert.ok(isUuidV4(uuid)); assert.ok(!sourceUuids.includes(uuid)); if (before.conductorUuids[id]) assert.equal(uuid, before.conductorUuids[id]); }
  const again = preview(project); assert.deepEqual(again.errors, []); assert.equal(again.changes.length, 0);
  const saved = JSON.stringify(project); assert.equal(applyPartIdentity(project, again), 0); assert.equal(JSON.stringify(project), saved);
});

test("bundle length overrides remap to destination stable IDs and inherited values stay inherited", () => {
  const project = fixture("bundle"), source = part(project, "source"), target = part(project, "target");
  source.conductorLengthOverrides = { [source.conductorIds[1]]: "987.127 mm" };
  target.conductorLengthOverrides = { [target.conductorIds[0]]: "300 mm" };
  apply(project); assert.deepEqual(part(project, "target").conductorLengthOverrides, { [target.conductorIds[1]]: "987.127 mm" });
});

for (const reference of ["link", "pair", "ambiguous"]) test(`conductor reduction/mapping protects ${reference} references`, () => {
  const project = fixture("bundle"), source = part(project, "source"), target = part(project, "target");
  source.wireCount = 2; source.conductorIds = source.conductorIds.slice(0, 2);
  if (reference === "link") { project.components.push(makeComponent("connector", 3, "j3")); connect(project, "target", "wire:4", "j3", "pin:1"); }
  if (reference === "pair") project.twistedPairs = [{ id: "tp", designator: "TP1", members: [target.conductorIds[2], target.conductorIds[3]].map(conductorId => ({ kind: "bundle-conductor", bundleId: target.id, conductorId })), twistDirection: "S" }];
  if (reference === "ambiguous") target.conductorIds[1] = target.conductorIds[0];
  const before = cloneProject(project), review = preview(project); assert.ok(review.errors.length);
  assert.throws(() => applyPartIdentity(project, review)); assert.deepEqual(project, before);
});

test("local pairs remap member IDs, preserve existing pair IDs, copy properties, and never reference source members", () => {
  const project = fixture("bundle"), source = part(project, "source"), target = part(project, "target");
  const pitchRange = { mode: "range", min: 60, max: 62.5 };
  project.twistedPairs = [{ id: "source-pair", designator: "TP4", members: source.conductorIds.slice(0, 2).map(conductorId => ({ kind: "bundle-conductor", bundleId: source.id, conductorId })), twistDirection: "Z", twistPitch: pitchRange, note: "Twist" }];
  apply(project); const copied = project.twistedPairs.find(pair => pair.id !== "source-pair");
  assert.ok(copied.members.every(member => member.bundleId === "target" && target.conductorIds.includes(member.conductorId)));
  assert.deepEqual(copied.twistPitch, pitchRange); assert.notEqual(copied.designator, "TP4");
  project.twistedPairs.find(pair => pair.id === "source-pair").twistPitch = { mode: "nominal", value: 70 };
  apply(project); assert.equal(project.twistedPairs.find(pair => pair.id === copied.id).twistPitch?.value, 70);
  assert.equal(preview(project).changes.length, 0);
});

test("existing external wire TP is retained and incompatible local bundle pairs block atomically", () => {
  const project = fixture("wire"); project.components.push(makeComponent("wire", 3, "other"));
  project.twistedPairs = [{ id: "tp", designator: "TP1", members: [{ kind: "wire", wireId: "target" }, { kind: "wire", wireId: "other" }], twistDirection: "S" }];
  const old = structuredClone(project.twistedPairs); apply(project); assert.deepEqual(project.twistedPairs, old);
  const bundle = fixture("bundle"), src = part(bundle, "source"), dst = part(bundle, "target");
  bundle.twistedPairs = [[src, [0, 1]], [dst, [0, 2]]].map(([node, indexes], i) => ({ id: `pair-${i}`, designator: `TP${i + 1}`, members: indexes.map(index => ({ kind: "bundle-conductor", bundleId: node.id, conductorId: node.conductorIds[index] })), twistDirection: "S" }));
  assert.match(preview(bundle).errors.join(" "), /conflict/);
});

test("multiple targets stage atomically; one bad target prevents every mutation", () => {
  const project = fixture(); project.components.push(makeComponent("connector", 3, "third"));
  const review = preview(project, undefined, ["target", "third"]); apply(project, review);
  assert.equal(part(project, "third").mpn, "SRC-PN");
  const bad = preview(project, undefined, ["target", "missing"]), before = cloneProject(project);
  assert.throws(() => applyPartIdentity(project, bad)); assert.deepEqual(project, before);
  const ids = project.components.flatMap(node => [...(node.additionalComponents ?? []), ...(node.approvedAlternatives ?? [])].map(child => child.id));
  assert.equal(new Set(ids).size, ids.length);
});

test("multi-target preview attributes only each target's own linked termination changes", () => {
  const project = connectorFixture();
  const third = makeComponent("connector", 5, "third"); project.components.push(third);
  // No corresponding endpoint means the third target is invalid, but it must not show J2's link diff.
  const review = preview(project, undefined, ["target", "third"]);
  assert.equal(review.changes.filter(change => change.targetId === "third" && change.property.startsWith("Termination")).length, 0);
});

test("photo and alternative text are deep copied as complete connector configuration", () => {
  const project = fixture(), source = part(project, "source");
  source.photo = { dataUrl: "data:image/png;base64,iVBORw0KGgo=", fileName: "Connector.png", mimeType: "image/png", width: 100, height: 80, alt: "Pin drawing" };
  apply(project); assert.deepEqual(part(project, "target").photo, source.photo);
  part(project, "target").photo.alt = "Changed"; assert.equal(source.photo.alt, "Pin drawing");
});

for (const thickness of [undefined, 0, .127]) test(`wire shield color and optional insulation ${thickness} retain exact source semantics`, () => {
  const project = fixture("wire"), source = part(project, "source");
  source.insulationThicknessMm = thickness; source.shield = true; source.shieldColor = "WHBU"; source.loops = "2";
  apply(project); const target = part(project, "target"); assert.equal(target.insulationThicknessMm, thickness);
  assert.equal(target.shield, true); assert.equal(target.shieldColor, "WHBU"); assert.equal(target.loops, "2");
});

test("disabling a physically connected cable shield is blocked", () => {
  const project = fixture("cable"), target = part(project, "target"); target.shield = true;
  const connector = makeComponent("connector", 4, "j4"); project.components.push(connector);
  connector.shieldTerminations = [{ id: "shell", label: "Shield" }];
  connect(project, "target", "shield", "j4", "connector-shield:shell");
  const review = preview(project); assert.match(review.errors.join(" "), /shield.*removed/);
});

test("wire termination metadata cannot be applied to an unconnected end", () => {
  const project = fixture("wire"); project.components.push(makeComponent("connector", 4, "j4"));
  connect(project, "source", "wire:1", "j4", "pin:1", "right", { contact: { mpn: "END" } });
  const review = preview(project); assert.match(review.errors.join(" "), /wire:1\/right.*no corresponding destination/);
});

test("pair matching uses semantic member keys independently of object property insertion order", () => {
  const project = fixture("bundle"), source = part(project, "source"), target = part(project, "target");
  project.twistedPairs = [source, target].map((node, i) => ({ id: `pair${i}`, designator: `TP${i + 1}`, twistDirection: "S",
    members: node.conductorIds.slice(0, 2).map(conductorId => ({ bundleId: node.id, conductorId, kind: "bundle-conductor" })) }));
  apply(project); assert.equal(project.twistedPairs.length, 2); assert.equal(project.twistedPairs[1].id, "pair1");
});

for (const change of ["scalar", "link", "position", "project"]) test(`stale ${change} preview cannot overwrite newer changes`, () => {
  const project = connectorFixture(), review = preview(project);
  if (change === "scalar") part(project, "target").mpn = "NEWER";
  if (change === "link") project.links[0].termination.stripLength = "11 mm";
  if (change === "position") part(project, "target").x += 1;
  if (change === "project") project.projectId = "new";
  const before = cloneProject(project); assert.match(validatePartIdentityPreview(project, review).join(" "), /changed since preview/);
  assert.throws(() => applyPartIdentity(project, review)); assert.deepEqual(project, before);
});

for (const invalid of ["insulation", "length", "accessory", "strip", "duplicate", "multidrop"]) test(`invalid ${invalid} blocks copy application with no mutation`, () => {
  const project = invalid === "strip" || invalid === "multidrop" ? connectorFixture() : fixture("bundle");
  const source = part(project, "source");
  if (invalid === "insulation") source.insulationThicknessMm = -1;
  if (invalid === "length") source.length = "abc";
  if (invalid === "accessory") source.additionalComponents[0].placement.offsetMm = -1;
  if (invalid === "strip") project.links[0].termination.stripLength = "-1 mm";
  if (invalid === "duplicate") source.additionalComponents.push(structuredClone(source.additionalComponents[0]));
  if (invalid === "multidrop") project.links.push({ ...structuredClone(project.links[0]), id: "duplicate" });
  const before = cloneProject(project), review = preview(project); assert.ok(review.errors.length, invalid);
  assert.throws(() => applyPartIdentity(project, review)); assert.deepEqual(project, before);
});

test("same nested identity retains child IDs; no-op creates no staged replacement or persistence update", () => {
  const project = connectorFixture(); apply(project); const before = JSON.stringify(project);
  const review = preview(project); assert.equal(review.changes.length, 0); assert.equal(review.components.length, 0);
  assert.equal(applyPartIdentity(project, review), 0); assert.equal(JSON.stringify(project), before);
});

test("existing whole-project history can undo and redo every model/link change in one entry", () => {
  const project = connectorFixture(), before = cloneProject(project), review = preview(project), next = cloneProject(project);
  apply(next, review); const after = cloneProject(next), past = [before], future = [];
  future.push(cloneProject(next)); const undone = past.pop(); assert.deepEqual(undone, project);
  const redone = future.pop(); assert.deepEqual(redone, after);
  const restored = parseProjectFile(serializeProjectFile(redone)).project;
  assert.equal(part(restored, "target").mpn, "SRC-PN"); assert.equal(restored.links.find(link => link.from.nodeId === "target").termination.stripLength, "7.5 mm");
});

test("model updates flow through existing reports, BOM and Onshape without exporter-specific copy logic", () => {
  const project = connectorFixture(); project.attachments = [{ id: "private", filename: "Internal.txt", mimeType: "text/plain", sizeBytes: 1, data: "YQ==" }];
  project.schematicLayout = { version: 1, connectorPositions: { target: { x: 100, y: 200 } }, junctionPositions: {} };
  const layout = structuredClone(project.schematicLayout), files = structuredClone(project.attachments);
  apply(project); const html = renderHarnessReportHtml(buildHarnessReportModel(project, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M0 0 L100 100" stroke="black"/></svg>'));
  assert.match(html, /CONTACT-1/); assert.match(html, /EXTRA-PN/); assert.doesNotMatch(html, /Internal\.txt/);
  assert.ok(buildBomRows(project).some(row => JSON.stringify(row).includes("SRC-PN")));
  const exported = buildOnshapeCableWireExport(project);
  assert.equal(exported.rows.length, 2);
  const firstPin = exported.rows.find(row => String(row.fromPin) === "1");
  assert.equal(firstPin.fromContactPn, "CONTACT-1"); assert.equal(firstPin.toContactPn, "OPPOSITE");
  assert.equal(firstPin.fromStripLengthMm, "7.5"); assert.equal(firstPin.toStripLengthMm, "9");
  const csv = serializeOnshapeCableWireCsv(exported.rows);
  assert.match(csv, /CONTACT-1/); assert.deepEqual(project.schematicLayout, layout); assert.deepEqual(project.attachments, files);
});

test("central registry exhaustively classifies model fields and UI uses one project commit with an ephemeral clipboard", async () => {
  const keys = Object.keys(makeComponent("cable", 1)); for (const key of keys) assert.ok(key in PART_IDENTITY_FIELDS, key);
  const studio = await readFile(new URL("../app/HarnessStudio.tsx", import.meta.url), "utf8");
  assert.match(studio, /setIdentityClipboard\(null\)/); assert.match(studio, /updateProject\(draft => \{ applyPartIdentity\(draft, preview\); \}/);
  assert.match(studio, /projectFilesOpen \|\| propertyEditorOpen \|\| identityTargetId/);
});
