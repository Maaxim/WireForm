import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createEmptyProject, makeComponent, cloneProject, isUuidV4, parseProjectFile, serializeProjectFile } from "../app/model.ts";
import { applyPartIdentity, extractPartIdentity, partIdentityPreviewIsStale, previewPartIdentity, summarizePartIdentityPreview, validatePartIdentityPreview } from "../app/part-identity.ts";
import { propertyIdentityComponent, propertyIdentityScope } from "../app/property-identity.ts";
import { buildPropertyRows, propertyColumns, queryPropertyRows } from "../app/property-editor.ts";
import { selectFilteredPropertyRows, reconcilePropertySelection } from "../app/property-transactions.ts";

function fixture(kind = "connector", count = 5) {
  const project = createEmptyProject("Batch identity");
  for (let index = 1; index <= count; index++) {
    const component = makeComponent(kind, index, `part-${index}`);
    component.designator = `${{ connector: "J", cable: "C", bundle: "B", wire: "W" }[kind]}${index}`;
    component.manufacturer = index === 1 ? "Source maker" : "Old maker"; component.mpn = index === 1 ? "SOURCE" : `OLD-${index}`;
    component.additionalComponents = [{ id: `extra-${index}`, type: index === 1 ? "TPA" : "Ferrite", mpn: `EXTRA-${index}`, qty: index,
      placement: { scope: "cable", offsetMm: 10, pieceLengthMm: 20 } }];
    component.approvedAlternatives = [{ id: `alt-${index}`, mpn: `ALT-${index}`, note: "Approved" }];
    if (kind !== "connector") { component.insulationThicknessMm = index === 1 ? .127 : .5; component.length = index === 1 ? "650 mm" : "300 mm"; }
    if (kind === "bundle" && index === 1) component.conductorLengthOverrides = { [component.conductorIds[1]]: "750.127 mm" };
    project.components.push(component);
  }
  project.attachments = [{ id: "private", filename: "Reference.bin", mimeType: "application/octet-stream", sizeBytes: 1, data: "AA==" }];
  return project;
}
const node = (project, id) => project.components.find(component => component.id === id);
const categoryFor = kind => kind === "connector" ? "connectors" : kind === "wire" ? "conductors" : `${kind}s`;
function scope(project, category = "connectors", selected, visible, source = extractPartIdentity(project, "part-1")) {
  const refs = buildPropertyRows(project, category).map(row => row.ref);
  return propertyIdentityScope(project, category, selected ?? refs, visible ?? refs, source);
}
function review(project, selectedScope = scope(project, categoryFor(project.components[0].kind)), source = extractPartIdentity(project, "part-1")) {
  return previewPartIdentity(project, source, selectedScope.targetIds);
}
function apply(project, preview = review(project)) { assert.deepEqual(preview.errors, []); applyPartIdentity(project, preview); return preview; }
function link(project, connectorId, pin, cableId, conductor, side = "left", termination) {
  const entry = { id: `link-${project.links.length}`, from: { nodeId: connectorId, portId: pin, side: "right" }, to: { nodeId: cableId, portId: conductor, side }, ...(termination ? { termination } : {}) };
  project.links.push(entry); return entry;
}

for (const kind of ["connector", "wire", "cable", "bundle"]) test(`${kind} rows resolve whole-part identities and exclude the selected source`, () => {
  const project = fixture(kind), category = categoryFor(kind), rows = buildPropertyRows(project, category);
  assert.ok(rows.every(row => propertyIdentityComponent(row)?.kind === kind));
  const selected = scope(project, category); assert.equal(selected.canApply, true); assert.equal(selected.sourceExcluded, true);
  assert.deepEqual(selected.targetIds, ["part-2", "part-3", "part-4", "part-5"]);
  const sourceOnly = scope(project, category, [rows[0].ref]); assert.equal(sourceOnly.canApply, false); assert.match(sourceOnly.reason, /source is excluded/i);
});

test("no clipboard, other project and wrong table explain the disabled action without discarding the snapshot", () => {
  const project = fixture(); const source = extractPartIdentity(project, "part-1");
  assert.match(scope(project, "connectors", undefined, undefined, null).reason, /Copy a connector identity/);
  const other = { ...source, projectId: "other" };
  assert.equal(scope(project, "connectors", undefined, undefined, other).canApply, false);
  const saved = JSON.stringify(source); assert.match(scope(project, "cables", [], [], source).reason, /retained/); assert.equal(JSON.stringify(source), saved);
  assert.equal(scope(project, "connectors", []).canApply, false);
});

test("conductors and unsupported connector kinds cannot receive whole-part identities", () => {
  const project = fixture("wire"), bundle = makeComponent("bundle", 6, "bundle"), cable = makeComponent("cable", 7, "cable");
  project.components.push(bundle, cable, makeComponent("splice", 1, "splice"), makeComponent("junction", 1, "junction"));
  const rows = buildPropertyRows(project, "conductors");
  assert.ok(rows.filter(row => row.component.id === "bundle" || row.component.id === "cable").every(row => propertyIdentityComponent(row) === undefined));
  const selected = scope(project, "conductors"); assert.equal(selected.canApply, false); assert.match(selected.reason, /Cable\/bundle conductor rows/);
  assert.ok(buildPropertyRows(project, "connectors").every(row => !propertyIdentityComponent(row)));
  const connectorSource = extractPartIdentity(fixture(), "part-1"); connectorSource.projectId = project.projectId;
  const bad = scope(project, "connectors", undefined, undefined, connectorSource); assert.equal(bad.canApply, false);
});

test("sorting/filtering preserves explicit stable selection, including hidden destinations, without widening it", () => {
  const project = fixture(), rows = buildPropertyRows(project, "connectors"), columns = propertyColumns("connectors");
  const selectedKeys = selectFilteredPropertyRows(new Set(), rows.slice(0, 4), true);
  const sorted = queryPropertyRows(rows, columns, { sortColumn: "mpn", descending: true });
  const filtered = queryPropertyRows(sorted, columns, { search: "SOURCE" });
  const selection = rows.filter(row => reconcilePropertySelection(selectedKeys, rows).has(row.key));
  const frozen = scope(project, "connectors", selection.map(row => row.ref), filtered.map(row => row.ref));
  assert.equal(frozen.selectedCount, 4); assert.equal(frozen.visibleCount, 1); assert.equal(frozen.hiddenCount, 3);
  assert.equal(frozen.sourceExcluded, true); assert.deepEqual(frozen.targetIds, ["part-2", "part-3", "part-4"]);
  selectedKeys.clear(); filtered.length = 0;
  assert.equal(frozen.targetIds.length, 3, "open preview owns a stable scope snapshot");
  apply(project, review(project, frozen)); assert.equal(node(project, "part-5").mpn, "OLD-5");
});

test("select-all uses all filtered rows, not a virtualized viewport slice", () => {
  const project = fixture("connector", 130), rows = buildPropertyRows(project, "connectors");
  const filtered = rows.filter(row => row.component.id !== "part-1" && row.component.id !== "part-130");
  const selection = selectFilteredPropertyRows(new Set(), filtered, true);
  const selectedScope = scope(project, "connectors", rows.filter(row => selection.has(row.key)).map(row => row.ref), filtered.map(row => row.ref));
  assert.equal(selectedScope.targetIds.length, 128); assert.equal(selectedScope.targetIds.includes("part-130"), false);
});

test("malformed/cross-category/missing selected refs disable rather than silently skip rows", () => {
  const project = fixture(), ref = buildPropertyRows(project, "connectors")[1].ref;
  for (const invalid of [{ category: "cables", componentId: ref.componentId }, { category: "connectors", componentId: "missing" }]) {
    assert.equal(scope(project, "connectors", [ref, invalid]).canApply, false);
  }
});

for (const kind of ["connector", "wire", "cable", "bundle"]) test(`${kind}: batch copies nested configuration, protects IDs/positions/UUIDs and is one atomic change`, () => {
  const project = fixture(kind), before = cloneProject(project), snapshot = extractPartIdentity(project, "part-1"), frozen = JSON.stringify(snapshot);
  const selectedScope = scope(project, categoryFor(kind)), preview = review(project, selectedScope, snapshot);
  assert.deepEqual(project, before); assert.equal(summarizePartIdentityPreview(preview).changed, 4);
  apply(project, preview);
  for (const id of selectedScope.targetIds) {
    const result = node(project, id), original = node(before, id);
    for (const field of ["id", "designator", "x", "y", "conductorIds", "conductorUuids"]) assert.deepEqual(result[field], original[field], `${id} ${field}`);
    assert.equal(result.mpn, "SOURCE"); assert.equal(result.additionalComponents[0].mpn, "EXTRA-1");
    assert.equal(result.approvedAlternatives[0].mpn, "ALT-1");
    if (kind !== "connector") assert.equal(result.insulationThicknessMm, .127);
    if (kind === "bundle") assert.deepEqual(result.conductorLengthOverrides, { [original.conductorIds[1]]: "750.127 mm" });
  }
  const allChildren = project.components.flatMap(component => [...component.additionalComponents, ...component.approvedAlternatives].map(child => child.id));
  assert.equal(new Set(allChildren).size, allChildren.length);
  node(project, "part-2").additionalComponents[0].placement.note = "Only target 2";
  assert.equal(node(project, "part-3").additionalComponents[0].placement.note, undefined);
  assert.deepEqual(node(project, "part-1"), node(before, "part-1")); assert.equal(JSON.stringify(snapshot), frozen);
  assert.deepEqual(project.attachments, before.attachments); assert.deepEqual(project.links, before.links);
});

test("mixed matching/changed batch skips no-op records and does not allocate them replacement IDs", () => {
  const project = fixture(); apply(project, previewPartIdentity(project, extractPartIdentity(project, "part-1"), ["part-2", "part-3"]));
  const matched = node(project, "part-2"), matchedIds = matched.additionalComponents.map(child => child.id);
  const preview = review(project); assert.deepEqual(summarizePartIdentityPreview(preview), { destinations: 4, changed: 2, matching: 2, incompatible: 0 });
  assert.deepEqual(preview.components.map(component => component.id), ["part-4", "part-5"]);
  apply(project, preview); assert.equal(node(project, "part-2"), matched); assert.deepEqual(matched.additionalComponents.map(child => child.id), matchedIds);
  const noOp = review(project), before = JSON.stringify(project);
  assert.equal(applyPartIdentity(project, noOp), 0); assert.equal(JSON.stringify(project), before); assert.equal(noOp.components.length, 0);
});

function complexConnectorFixture() {
  const project = fixture("connector", 4), source = node(project, "part-1");
  source.pinCount = 2; source.pinLabels = ["A1", "B2"];
  source.shieldTerminations = [{ id: "source-shell", label: "Shell", mpn: "SHIELD", stripLength: "20 mm" }];
  for (let index = 1; index <= 4; index++) {
    const connector = node(project, `part-${index}`), cable = makeComponent("cable", index, `cable-${index}`), other = makeComponent("connector", index + 10, `other-${index}`);
    cable.shield = true; connector.shieldTerminations ??= [{ id: `shell-${index}`, label: "Shell", mpn: "OLD" }];
    project.components.push(cable, other);
    for (let pin = 1; pin <= 2; pin++) {
      link(project, connector.id, `pin:${pin}`, cable.id, `wire:${pin}`, "left", { contact: { mpn: index === 1 ? `CONTACT-${pin}` : "OLD" }, seal: { mpn: "SEAL" }, stripLength: `${index === 1 ? pin === 1 ? 7.5 : 5 : 6} mm`, tooling: "Tool", notes: "Inspect" });
      link(project, other.id, `pin:${pin}`, cable.id, `wire:${pin}`, "right", { contact: { mpn: "OPPOSITE" }, stripLength: "9 mm" });
    }
    link(project, connector.id, `connector-shield:${connector.shieldTerminations[0].id}`, cable.id, "shield");
  }
  return project;
}

test("complex connector batch maps physical pins, contacts, strip lengths, TPA and shield definitions independently", () => {
  const project = complexConnectorFixture(), before = cloneProject(project), snapshot = extractPartIdentity(project, "part-1");
  const preview = previewPartIdentity(project, snapshot, ["part-4", "part-2", "part-3"]); apply(project, preview);
  assert.equal(preview.targets.length, 3); assert.ok(preview.targets.every(result => !result.errors.length));
  for (let index = 2; index <= 4; index++) {
    const connector = node(project, `part-${index}`); assert.deepEqual(connector.pinLabels, ["A1", "B2"]);
    assert.equal(connector.pinCount, 2); assert.equal(connector.additionalComponents[0].type, "TPA");
    assert.equal(connector.shieldTerminations[0].id, `shell-${index}`); assert.equal(connector.shieldTerminations[0].mpn, "SHIELD");
    for (let pin = 1; pin <= 2; pin++) {
      const termination = project.links.find(entry => entry.from.nodeId === connector.id && entry.from.portId === `pin:${pin}`).termination;
      assert.equal(termination.contact.mpn, `CONTACT-${pin}`); assert.equal(termination.stripLength, `${pin === 1 ? 7.5 : 5} mm`);
    }
  }
  for (const entry of before.links.filter(entry => entry.from.nodeId.startsWith("other-"))) assert.deepEqual(project.links.find(current => current.id === entry.id), entry);
  assert.deepEqual(project.links.map(entry => [entry.id, entry.from, entry.to]), before.links.map(entry => [entry.id, entry.from, entry.to]));
});

for (const problem of ["pin", "termination", "shield", "missing", "type"]) test(`one ${problem} conflict identifies its target and blocks the whole batch`, () => {
  const project = complexConnectorFixture();
  if (problem === "pin") link(project, "part-3", "pin:4", "cable-3", "wire:3");
  if (problem === "termination") project.links = project.links.filter(entry => !(entry.from.nodeId === "part-3" && entry.from.portId === "pin:2"));
  if (problem === "shield") {
    node(project, "part-3").shieldTerminations.push({ id: "extra-shell", label: "Chassis" });
    link(project, "part-3", "connector-shield:extra-shell", "cable-3", "shield", "right");
  }
  if (problem === "missing") project.components = project.components.filter(component => component.id !== "part-3");
  if (problem === "type") node(project, "part-3").kind = "splice";
  const before = cloneProject(project), preview = previewPartIdentity(project, extractPartIdentity(project, "part-1"), ["part-2", "part-3", "part-4"]);
  const summary = summarizePartIdentityPreview(preview); assert.equal(summary.incompatible, 1); assert.equal(summary.changed, 2);
  assert.ok(preview.targets.find(target => target.targetId === "part-3").errors.length);
  assert.throws(() => applyPartIdentity(project, preview), /No changes were made/); assert.deepEqual(project, before);
});

for (const kind of ["cable", "bundle"]) test(`${kind}: batch expansion creates globally unique new UUIDs while preserving existing conductors`, () => {
  const project = fixture(kind); for (const component of project.components.slice(1)) {
    component.wireCount = 2; component.conductorIds = component.conductorIds.slice(0, 2);
    component.conductorUuids = Object.fromEntries(component.conductorIds.map(id => [id, component.conductorUuids[id]]));
  }
  const before = cloneProject(project); apply(project);
  for (const component of project.components.slice(1)) {
    assert.equal(component.wireCount, 4);
    for (const [id, uuid] of Object.entries(node(before, component.id).conductorUuids)) assert.equal(component.conductorUuids[id], uuid);
  }
  const uuids = project.components.flatMap(component => Object.values(component.conductorUuids));
  assert.ok(uuids.every(isUuidV4)); assert.equal(new Set(uuids).size, uuids.length);
});

test("local bundle pairs allocate stable designators independent of selected/rendered order", () => {
  const project = fixture("bundle"), source = node(project, "part-1");
  project.twistedPairs = [{ id: "source-tp", designator: "TP1", members: source.conductorIds.slice(0, 2).map(conductorId => ({ kind: "bundle-conductor", bundleId: source.id, conductorId })), twistDirection: "Z", twistPitch: { mode: "nominal", value: 60 } }];
  const snapshot = extractPartIdentity(project, source.id);
  const forward = previewPartIdentity(project, snapshot, ["part-2", "part-3", "part-4"]), reverse = previewPartIdentity(project, snapshot, ["part-4", "part-3", "part-2"]);
  const signature = preview => preview.addedPairs.map(pair => [pair.designator, pair.members, pair.twistDirection, pair.twistPitch]);
  assert.deepEqual(signature(forward), signature(reverse));
  apply(project, reverse); assert.equal(project.twistedPairs.length, 4); assert.equal(new Set(project.twistedPairs.map(pair => pair.id)).size, 4);
  assert.ok(project.twistedPairs.slice(1).every(pair => pair.members.every(member => member.bundleId !== source.id)));
});

test("empty source lists replace each destination's alternatives and additional components", () => {
  const project = fixture(); delete node(project, "part-1").additionalComponents; node(project, "part-1").approvedAlternatives = [];
  apply(project); assert.ok(project.components.slice(1).every(component => !component.additionalComponents?.length && !component.approvedAlternatives.length));
});

test("snapshot is not live, stale destination changes reject the whole batch, and refresh retains reviewed targets", () => {
  const project = fixture(), snapshot = extractPartIdentity(project, "part-1"), ids = ["part-2", "part-4"];
  node(project, "part-1").mpn = "LATER";
  const preview = previewPartIdentity(project, snapshot, ids); node(project, "part-4").mpn = "NEWER";
  assert.equal(partIdentityPreviewIsStale(project, preview), true); assert.match(validatePartIdentityPreview(project, preview).join(), /changed since preview/);
  const saved = cloneProject(project); assert.throws(() => applyPartIdentity(project, preview)); assert.deepEqual(project, saved);
  apply(project, previewPartIdentity(project, snapshot, preview.targetIds));
  assert.equal(node(project, "part-2").mpn, "SOURCE"); assert.equal(node(project, "part-4").mpn, "SOURCE"); assert.equal(node(project, "part-3").mpn, "OLD-3");
});

test("one existing history snapshot restores a complete complex batch; native save/load includes no clipboard state", () => {
  const project = complexConnectorFixture(), before = cloneProject(project), after = cloneProject(project);
  apply(after, previewPartIdentity(project, extractPartIdentity(project, "part-1"), ["part-2", "part-3", "part-4"]));
  const past = [before], future = [cloneProject(after)]; assert.deepEqual(past.pop(), project); assert.deepEqual(future.pop(), after);
  const serialized = serializeProjectFile(after), restored = parseProjectFile(serialized).project;
  assert.equal(node(restored, "part-4").mpn, "SOURCE"); assert.deepEqual(restored.attachments, project.attachments);
  assert.doesNotMatch(serialized, /identityClipboard|identitySession|targetIds|selectedKeys/);
});

for (const kind of ["connector", "cable", "bundle"]) test(`${kind}: 120 selected destinations stage without decoding attachments or modifying the project`, t => {
  const project = fixture(kind, 121), source = extractPartIdentity(project, "part-1"), before = JSON.stringify(project);
  Object.defineProperty(project.attachments[0], "data", { get() { throw new Error("Preview must not read attachment payloads"); }, configurable: true });
  const started = performance.now(); const preview = review(project, undefined, source); const elapsed = performance.now() - started;
  assert.equal(preview.targets.length, 120); assert.equal(summarizePartIdentityPreview(preview).changed, 120); assert.deepEqual(preview.errors, []);
  t.diagnostic(`120 ${kind} previews in ${elapsed.toFixed(0)} ms`);
  Object.defineProperty(project.attachments[0], "data", { value: "AA==", configurable: true, enumerable: true });
  assert.equal(JSON.stringify(project), before);
});

test("UI shares the app clipboard, engine and single history update rather than adding persistence/export paths", async () => {
  const studio = await readFile(new URL("../app/HarnessStudio.tsx", import.meta.url), "utf8"), editor = await readFile(new URL("../app/PropertyEditorDialog.tsx", import.meta.url), "utf8");
  assert.match(studio, /identityClipboard=\{identityClipboard\} onCopyIdentity=\{copyPartIdentity\}/);
  assert.match(studio, /try \{ copyPartIdentity\(selected.id\); \}/);
  assert.match(editor, /props.onUpdate\(draft => \{ applyPartIdentity\(draft, preview\); \}, message\)/);
  assert.doesNotMatch(editor, /writeLocalDocument|localStorage|serializeProjectFile/);
});
