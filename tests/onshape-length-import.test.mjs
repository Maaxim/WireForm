import assert from "node:assert/strict";
import test from "node:test";
import { applyLengthAllowanceMm, LENGTH_ALLOWANCE_PERCENTAGES, parseOnshapeLengthFile, roundLengthUpMm, onshapeColorCode } from "../app/onshape-length-file.ts";
import { createLengthImportSession, previewOnshapeLengths, applyOnshapeLengths, lengthImportFingerprint, withGlobalLengthAllowance, withRowLengthAllowance } from "../app/onshape-length-import.ts";
import { cloneProject, makeComponent, serializeProjectFile, parseProjectFile } from "../app/model.ts";
import { getEffectiveBundleConductorLength } from "../app/bundle-conductors.ts";
import { resolveCenterPlacement } from "../app/additional-component-placement.ts";
import { buildOnshapeCableWireExport, serializeOnshapeCableWireCsv } from "../app/onshape-export.ts";
import { onshapeLengthFixture, sampleOnshapeLengths } from "./fixtures/onshape-length-project.mjs";

const owner = (project, number = 1) => project.components.find(component => component.id === `physical-${number}`);
const setup = kind => { const fixture = onshapeLengthFixture(kind); return { ...fixture, session: createLengthImportSession(fixture.project, fixture.file) }; };
const parent = (preview, componentId = "physical-1") => preview.rows.find(row => row.componentId === componentId && row.kind === "parent");
const children = (preview, componentId = "physical-1") => preview.rows.filter(row => row.componentId === componentId && row.kind === "conductor");
const selectOnly = (session, preview, keys) => { session.selected = Object.fromEntries(preview.rows.map(row => [row.key, keys.includes(row.key)])); };

test("actual sample parses 16 cables and 40 conductors with Unicode hierarchy, original fields and source lines", () => {
  const file = parseOnshapeLengthFile(sampleOnshapeLengths);
  assert.equal(file.records.filter(row => row.kind === "parent").length, 16);
  assert.equal(file.records.filter(row => row.kind === "conductor").length, 40);
  assert.equal(file.harnessRows.length, 1);
  const first = file.records[0]; assert.equal(first.rowNumber, 3); assert.equal(first.identifier, "E00-036-01-01 W1");
  assert.equal(file.records[1].parentKey, first.key); assert.equal(file.records[1].lengthMm, "571.091");
  assert.ok(first.original.ID.includes("\u200b")); assert.equal(first.original.Length, "572.543 mm");
  assert.equal(file.records.at(-1).lengthMm, "678.24");
});

test("CSV/TSV quoting, BOM, variable whitespace, embedded lines and unknown columns are preserved", () => {
  const csv = '\uFEFFID,From,To,Length,Color,Extra\r\n"↳ Cable: Named, W1",J1,J2,0.6 m,GRAY,"Quoted ""note""\nnext line"\r\n"\u200b ↳ member",J1/1,J2/1,"57,5 cm",green/yellow,anything\r\n';
  const file = parseOnshapeLengthFile(csv); assert.equal(file.records.length, 2);
  assert.equal(file.records[0].identifier, "Named, W1"); assert.equal(file.records[1].lengthMm, "575");
  assert.equal(file.records[1].rowNumber, 4); assert.equal(file.records[1].parentKey, file.records[0].key);
  assert.equal(file.records[0].original.Extra, 'Quoted "note"\nnext line');
  assert.throws(() => parseOnshapeLengthFile('ID,From,To,Length\n"broken'), /unterminated/);
  assert.throws(() => parseOnshapeLengthFile('ID,ID,From,To,Length\n'), /exactly one/);
  assert.throws(() => parseOnshapeLengthFile(''), /empty/);
  const malformed = parseOnshapeLengthFile('ID,From,To,Length\nwire,J1/1,J2/1'); assert.ok(malformed.records[0].errors.length);
});

for (const [step, expected] of [["1", "573"], ["5", "575"], ["10", "580"], ["25", "575"], ["0.1", "572.6"], ["0.25", "572.75"]]) test(`exact upward rounding to ${step} mm`, () => {
  assert.equal(roundLengthUpMm("572.543", step), expected);
  assert.equal(roundLengthUpMm(expected, step), expected);
  assert.ok(Number(expected) >= 572.543);
});
test("rounding respects exact multiples and decimals without floating-point drift", () => {
  assert.equal(roundLengthUpMm("0.3", "0.1"), "0.3"); assert.equal(roundLengthUpMm("0.300000000000001", "0.1"), "0.4");
  for (const invalid of ["0", "-1", "NaN", "Infinity", "abc", ""]) assert.throws(() => roundLengthUpMm("1", invalid), /positive/);
});

test("persistent UUIDs match case-insensitively, parent designators match suffixes, and source order may change", () => {
  const { project, file, session } = setup();
  file.records.reverse(); const preview = previewOnshapeLengths(project, session);
  assert.equal(preview.rows.filter(row => row.record && row.target).length, 56); assert.deepEqual(preview.errors, []);
  assert.equal(children(preview)[0].method, "Persistent conductor UUID");
  assert.equal(parent(preview).method, "Designator");
});

test("example bundle maxima round correctly; branched W5 does not automatically align conductors", () => {
  const { project, session } = setup(), preview = previewOnshapeLengths(project, session);
  for (const [number, expected] of [[1, "580"], [2, "700"], [5, "650"], [16, "680"]]) assert.equal(parent(preview, `physical-${number}`).proposedMm, expected);
  assert.ok(children(preview).every(row => row.proposedMm === "580"));
  assert.equal(preview.groups.find(group => group.componentId === "physical-5").aligned, false);
  assert.deepEqual(children(preview, "physical-5").map(row => row.proposedMm), ["640", "650"]);
  session.alignment["physical-5"] = true;
  assert.ok(children(previewOnshapeLengths(project, session), "physical-5").every(row => row.proposedMm === "650"));
});

test("branching in the imported endpoints also disables automatic alignment when WireForm routes are uniform", () => {
  const { project, file, session } = setup(); file.records.find(row => row.kind === "conductor").to = "J3/4";
  const preview = previewOnshapeLengths(project, session);
  assert.equal(preview.groups.find(group => group.componentId === "physical-1").aligned, false);
  assert.ok(children(preview)[0].issues.some(issue => issue.property === "From / To"));
  assert.ok(children(preview)[0].issues.some(issue => issue.property === "Routes"));
});

test("aligned bundle application updates the default once and avoids redundant member overrides", () => {
  const { project, session } = setup(); const preview = previewOnshapeLengths(project, session), before = cloneProject(project);
  assert.equal(applyOnshapeLengths(project, preview), 16);
  assert.equal(owner(project).length, "580 mm"); assert.equal(owner(project).conductorLengthOverrides, undefined);
  assert.deepEqual(project.links, before.links); assert.deepEqual(project.twistedPairs, before.twistedPairs);
  const saved = parseProjectFile(serializeProjectFile(project)).project; assert.equal(owner(saved).length, "580 mm");
  const repeat = previewOnshapeLengths(project, createLengthImportSession(project, session.file));
  assert.equal(repeat.changes.length, 0); assert.equal(applyOnshapeLengths(project, repeat), 0);
});

test("manual proposals survive changing increments and resetting restores the calculated value", () => {
  const { project, session } = setup(); let preview = previewOnshapeLengths(project, session);
  const child = children(preview)[0]; session.manualMm[child.key] = "597.125"; session.options.incrementMm = "25";
  preview = previewOnshapeLengths(project, session);
  assert.equal(children(preview)[0].proposedMm, "597.125"); assert.equal(parent(preview).proposedMm, "575");
  delete session.manualMm[child.key]; assert.equal(children(previewOnshapeLengths(project, session))[0].proposedMm, "575");
  session.manualMm[parent(preview).key] = "605";
  assert.ok(children(previewOnshapeLengths(project, session)).every(row => row.proposedMm === "605"));
});

test("deselected bundle children retain their effective length when a selected default changes", () => {
  const { project, session } = setup(); const first = previewOnshapeLengths(project, session);
  selectOnly(session, first, [parent(first).key, children(first)[0].key]);
  const preview = previewOnshapeLengths(project, session); assert.deepEqual(preview.errors, []); applyOnshapeLengths(project, preview);
  assert.equal(owner(project).length, "580 mm");
  assert.equal(getEffectiveBundleConductorLength(owner(project), owner(project).conductorIds[0]), "580 mm");
  assert.ok(owner(project).conductorIds.slice(1).every(id => getEffectiveBundleConductorLength(owner(project), id) === "1000 mm"));
  assert.equal(Object.keys(owner(project).conductorLengthOverrides).length, 3);
  assert.equal(owner(project, 2).length, "1000 mm");
});

test("a selected bundle child can change without updating the deselected default or its siblings", () => {
  const { project, session } = setup(); const first = previewOnshapeLengths(project, session);
  selectOnly(session, first, [children(first)[0].key]); applyOnshapeLengths(project, previewOnshapeLengths(project, session));
  assert.equal(owner(project).length, "1000 mm");
  assert.deepEqual(owner(project).conductorLengthOverrides, { [owner(project).conductorIds[0]]: "580 mm" });
});

test("alignment disabled preserves existing overrides for deselected members", () => {
  const { project, session } = setup(); owner(project).conductorLengthOverrides = { [owner(project).conductorIds[1]]: "888 mm" };
  session.baseline = lengthImportFingerprint(project); session.alignment[owner(project).id] = false;
  const preview = previewOnshapeLengths(project, session); selectOnly(session, preview, [parent(preview).key]);
  applyOnshapeLengths(project, previewOnshapeLengths(project, session));
  assert.equal(getEffectiveBundleConductorLength(owner(project), owner(project).conductorIds[1]), "888 mm");
  assert.equal(getEffectiveBundleConductorLength(owner(project), owner(project).conductorIds[0]), "1000 mm");
});

test("multicore cables use one common length; deselected siblings and conflicting edits block atomic application", () => {
  const { project, session } = setup("cable"); let preview = previewOnshapeLengths(project, session);
  assert.deepEqual(preview.errors, []); session.selected[children(preview)[0].key] = false;
  preview = previewOnshapeLengths(project, session); assert.match(preview.errors.join(" "), /unselected/);
  const before = cloneProject(project); assert.throws(() => applyOnshapeLengths(project, preview), /No changes/); assert.deepEqual(project, before);
  session.selected[children(preview)[0].key] = true; session.manualMm[children(preview)[0].key] = "599";
  preview = previewOnshapeLengths(project, session); assert.match(preview.errors.join(" "), /must agree/);
  delete session.manualMm[children(preview)[0].key]; assert.equal(applyOnshapeLengths(project, previewOnshapeLengths(project, session)), 16);
});

test("standalone UUID-only imports support raw or rounded lengths with no new fields", () => {
  const { project } = setup(); const conductor = owner(project).conductorIds[0], uuid = owner(project).conductorUuids[conductor];
  const standalone = makeComponent("wire", 20, "standalone"); standalone.conductorUuids = { [standalone.conductorIds[0]]: uuid };
  owner(project).conductorUuids[conductor] = "ffffffff-ffff-4fff-8fff-ffffffffffff"; project.components.push(standalone);
  const file = parseOnshapeLengthFile(`ID,From,To,Length,Color\n${uuid},,,123.456 mm,RED`), session = createLengthImportSession(project, file);
  let preview = previewOnshapeLengths(project, session); assert.equal(preview.rows[0].proposedMm, "130");
  session.options.roundStandalone = false; preview = previewOnshapeLengths(project, session); assert.equal(preview.rows[0].proposedMm, "123.456");
  assert.equal(applyOnshapeLengths(project, preview), 1); assert.equal(project.components.at(-1).length, "123.456 mm");
});

test("endpoint fallback accepts reversed From/To and does not confuse multi-destination bundle membership", () => {
  const { project, file, session } = setup(); const source = file.records.find(row => row.kind === "conductor");
  source.identifier = "not-a-persistent-uuid"; [source.from, source.to] = [source.to, source.from];
  const preview = previewOnshapeLengths(project, session), row = preview.rows.find(row => row.key === source.key);
  assert.equal(row.method, "Physical endpoints"); assert.equal(row.target.componentId, "physical-1");
  assert.ok(!row.issues.some(issue => issue.property === "From / To"));
  const branch = children(preview, "physical-5"); assert.ok(branch[0].target.label.includes("J6/1")); assert.ok(branch[1].target.label.includes("J7/1"));
});

test("ambiguous IDs require manual matching and mismatched parent membership cannot be silently applied", () => {
  const { project, file, session } = setup(); const first = file.records.find(row => row.kind === "conductor");
  owner(project, 2).conductorUuids[owner(project, 2).conductorIds[0]] = first.identifier.toLowerCase(); session.baseline = lengthImportFingerprint(project);
  let preview = previewOnshapeLengths(project, session), row = preview.rows.find(row => row.key === first.key);
  assert.equal(row.target, undefined); assert.match(row.issues.map(issue => issue.explanation).join(" "), /Ambiguous/);
  const correct = row.candidates.find(target => target.componentId === "physical-1"); session.assignments[row.key] = correct.key;
  row = previewOnshapeLengths(project, session).rows.find(row => row.key === first.key); assert.equal(row.method, "Manual match");
  first.parentKey = file.records.find(row => row.kind === "parent" && row.identifier.endsWith(" W2")).key;
  preview = previewOnshapeLengths(project, session); row = preview.rows.find(row => row.key === first.key);
  assert.ok(row.issues.some(issue => issue.property === "Membership" && issue.severity === "error"));
});

test("duplicate source IDs, extra/missing rows and orphan conductors remain explicit", () => {
  const { project, file, session } = setup(); const first = file.records.find(row => row.kind === "conductor");
  file.records.push({ ...first, key: "duplicate", rowNumber: 99 });
  let preview = previewOnshapeLengths(project, session); assert.ok(preview.rows.find(row => row.key === first.key).issues.some(issue => /Duplicate source/.test(issue.explanation)));
  file.records = file.records.filter(row => row.key !== first.key && row.key !== "duplicate");
  preview = previewOnshapeLengths(project, session); assert.ok(preview.rows.some(row => row.method === "Not in file"));
  assert.ok(parent(preview).issues.some(issue => issue.property === "Conductor count"));
  const orphan = file.records.find(row => row.kind === "conductor"); delete orphan.parentKey;
  assert.ok(previewOnshapeLengths(project, session).rows.find(row => row.key === orphan.key).issues.some(issue => issue.property === "Hierarchy"));
});

test("color equivalences preserve bicolor ordering; unknown colors and geometry are never silently compared or overwritten", () => {
  assert.equal(onshapeColorCode("GREEN / YELLOW"), "GNYE"); assert.equal(onshapeColorCode("white/blue"), "WHBU");
  assert.equal(onshapeColorCode("blue-white"), "BUWH"); assert.equal(onshapeColorCode("grey"), "GY"); assert.equal(onshapeColorCode("weird"), undefined);
  assert.equal(onshapeColorCode("VIWH"), "VTWH"); assert.equal(onshapeColorCode("GN+yellow"), "GNYE");
  const { project, file, session } = setup(), original = cloneProject(project), source = file.records.find(row => row.kind === "conductor");
  source.color = "green/yellow";
  const preview = previewOnshapeLengths(project, session), row = preview.rows.find(row => row.key === source.key);
  assert.ok(row.issues.some(issue => issue.property === "Conductor color" && issue.severity === "warning"));
  assert.ok(row.issues.some(issue => issue.property === "Diameter" && issue.severity === "info"));
  assert.ok(row.issues.some(issue => issue.property === "Bend radius" && issue.wireform === "Unavailable"));
  assert.ok(parent(preview).issues.some(issue => issue.property === "Jacket color" && issue.severity === "info"));
  applyOnshapeLengths(project, preview); assert.deepEqual(owner(project).colors, owner(original).colors);
});

test("invalid source lengths can be repaired explicitly, while the source value is preserved", () => {
  const { project, file, session } = setup(), record = file.records.find(row => row.kind === "conductor");
  record.length = "not a length"; record.lengthMm = undefined;
  let preview = previewOnshapeLengths(project, session), row = preview.rows.find(row => row.key === record.key);
  assert.equal(row.status, "Error"); assert.equal(row.selected, true, "an invalid edit must not silently deselect an already selected row");
  session.manualMm[row.key] = "575.5"; session.selected[row.key] = true;
  preview = previewOnshapeLengths(project, session); row = preview.rows.find(row => row.key === record.key);
  assert.equal(row.status, "Warning"); assert.equal(row.proposedMm, "575.5"); assert.equal(record.length, "not a length");
  assert.deepEqual(preview.errors, []); applyOnshapeLengths(project, preview);
  assert.equal(getEffectiveBundleConductorLength(owner(project), owner(project).conductorIds[0]), "575.5 mm");
});

test("a cable shared proposal never automatically shortens a longer imported member", () => {
  const { project, file, session } = setup("cable"); const record = file.records.find(row => row.kind === "conductor"); record.lengthMm = "602.001";
  const preview = previewOnshapeLengths(project, session); assert.equal(parent(preview).proposedMm, "610");
  assert.ok(children(preview).every(row => row.proposedMm === "610"));
});

test("selected duplicate targets fail as a whole; deselecting all updates creates no change", () => {
  const { project, file, session } = setup(); const first = file.records.find(row => row.kind === "conductor");
  file.records.push({ ...first, key: "duplicate", identifier: "different-source-id", rowNumber: 99 });
  let preview = previewOnshapeLengths(project, session); const before = cloneProject(project);
  assert.match(preview.errors.join(" "), /same physical target/); assert.throws(() => applyOnshapeLengths(project, preview)); assert.deepEqual(project, before);
  selectOnly(session, preview, []); preview = previewOnshapeLengths(project, session); assert.equal(preview.changes.length, 0); assert.deepEqual(preview.errors, []);
});

test("missing or duplicate internal member identities cannot be repaired by a manual target assignment", () => {
  for (const invalid of ["missing", "duplicate"]) {
    const { project, file } = setup();
    if (invalid === "missing") owner(project).conductorIds[0] = "";
    else owner(project).conductorIds[1] = owner(project).conductorIds[0];
    const session = createLengthImportSession(project, file), first = file.records.find(row => row.kind === "conductor");
    let preview = previewOnshapeLengths(project, session);
    const target = preview.targets.find(target => target.connection?.conductor.conductorNumber === 1 && target.componentId === "physical-1");
    session.assignments[first.key] = target.key; session.selected[first.key] = true;
    preview = previewOnshapeLengths(project, session); const row = preview.rows.find(row => row.key === first.key);
    assert.ok(row.issues.some(issue => issue.property === "Target identity"));
    const before = cloneProject(project); assert.throws(() => applyOnshapeLengths(project, preview)); assert.deepEqual(project, before);
  }
});

test("a parent-only update cannot turn an unselected unspecified bundle member into an invented length", () => {
  const { project, session } = setup(); owner(project).length = ""; session.baseline = lengthImportFingerprint(project);
  let preview = previewOnshapeLengths(project, session); selectOnly(session, preview, [parent(preview).key]);
  preview = previewOnshapeLengths(project, session); assert.match(preview.errors.join(" "), /unspecified length/); assert.throws(() => applyOnshapeLengths(project, preview));
});

test("missing IDs can use unique endpoints; unmatched parent rows can be manually matched", () => {
  const { project, file, session } = setup(), source = file.records[0], conductor = file.records[1];
  source.identifier = "renamed outside WireForm"; conductor.identifier = "";
  let preview = previewOnshapeLengths(project, session); assert.equal(parent(preview), undefined);
  session.assignments[source.key] = preview.targets.find(target => target.componentId === "physical-1" && !target.connection).key;
  preview = previewOnshapeLengths(project, session); const row = preview.rows.find(row => row.key === conductor.key);
  assert.equal(row.method, "Physical endpoints"); assert.equal(row.status, "Warning"); assert.equal(row.target.componentId, "physical-1");
});

test("bundle maximum selection is exact even when decimals exceed floating point precision", () => {
  const { project, file, session } = setup(); const records = file.records.filter(row => row.parentKey === file.records[0].key);
  records.forEach(row => { row.lengthMm = "0.300000000000001"; }); records[1].lengthMm = "0.300000000000002";
  session.options.incrementMm = "0.000000000000001";
  assert.equal(parent(previewOnshapeLengths(project, session)).proposedMm, "0.300000000000002");
});

test("significant-change thresholds and invalid manual input are visible and prevent unsafe updates", () => {
  const { project, session } = setup(); let preview = previewOnshapeLengths(project, session);
  assert.ok(children(preview)[0].issues.some(issue => issue.property === "Length change"));
  session.options.absoluteWarningMm = "10000"; session.options.percentageWarning = "10000";
  preview = previewOnshapeLengths(project, session); assert.ok(!children(preview)[0].issues.some(issue => issue.property === "Length change"));
  session.manualMm[children(preview)[0].key] = "-1"; session.selected[children(preview)[0].key] = true;
  preview = previewOnshapeLengths(project, session); assert.ok(preview.errors.length);
  assert.throws(() => applyOnshapeLengths(project, preview), /positive/);
});

test("stale topology, removed targets and changed lengths invalidate the complete transaction before writes", () => {
  for (const mutate of [project => { owner(project).length = "1200 mm"; }, project => { project.links.pop(); }, project => { project.components = project.components.filter(component => component.id !== "physical-1"); }]) {
    const { project, session } = setup(); const preview = previewOnshapeLengths(project, session); mutate(project);
    const before = cloneProject(project); assert.throws(() => applyOnshapeLengths(project, preview), /project changed/); assert.deepEqual(project, before);
  }
});

test("length re-import preserves Center placement, warns for absolute extents and changes no unrelated/export data", () => {
  const { project, session } = setup(); owner(project).additionalComponents = [
    { id: "ferrite", type: "Ferrite", placement: { scope: "cable", end: "center", pieceLengthMm: 100 } },
    { id: "heat", type: "Heat shrink", placement: { scope: "cable", end: "from", offsetMm: 550, pieceLengthMm: 100 } },
  ]; session.baseline = lengthImportFingerprint(project);
  const before = cloneProject(project), csv = serializeOnshapeCableWireCsv(buildOnshapeCableWireExport(project).rows);
  const preview = previewOnshapeLengths(project, session); assert.match(preview.warnings.join(" "), /absolute placement/);
  applyOnshapeLengths(project, preview);
  assert.equal(resolveCenterPlacement(owner(project), owner(project).additionalComponents[0].placement).targets[0].centerMm, 290);
  assert.deepEqual(owner(project).additionalComponents, owner(before).additionalComponents);
  assert.equal(serializeOnshapeCableWireCsv(buildOnshapeCableWireExport(project).rows), csv);
  const stripped = value => value.components.map(({ length, conductorLengthOverrides, ...component }) => { void length; void conductorLengthOverrides; return component; });
  assert.deepEqual(stripped(project), stripped(before));
});

test("no-op imports create no changes; snapshots restore/reapply a complete atomic length transaction", () => {
  const { project, session } = setup(); const before = cloneProject(project), preview = previewOnshapeLengths(project, session);
  assert.deepEqual(project, before, "preview has no side effects"); applyOnshapeLengths(project, preview); const after = cloneProject(project);
  const undo = cloneProject(before), redo = cloneProject(after); assert.equal(owner(undo).length, "1000 mm"); assert.equal(owner(redo).length, "580 mm");
  const noOp = previewOnshapeLengths(redo, createLengthImportSession(redo, session.file));
  assert.equal(noOp.changes.length, 0); assert.equal(applyOnshapeLengths(redo, noOp), 0);
});

for (const [percent, adjusted, final] of [[0, "580", "580"], [5, "609", "610"], [10, "638", "640"], [15, "667", "670"], [20, "696", "700"]]) test(`${percent}% allowance uses the unadjusted 580 mm baseline and rounds upward`, () => {
  const { project, session } = setup(), configured = withGlobalLengthAllowance(session, percent);
  const before = cloneProject(project), preview = previewOnshapeLengths(project, configured), row = parent(preview);
  assert.equal(row.sourceMm, "572.543"); assert.equal(row.calculatedMm, "580"); assert.equal(row.allowancePercent, percent);
  assert.equal(row.adjustedMm, adjusted); assert.equal(row.automaticMm, final); assert.equal(row.proposedMm, final);
  assert.ok(children(preview).every(child => child.calculatedMm === "580" && child.proposedMm === final && child.allowanceInherited));
  assert.equal(row.deltaMm, Number(final) - 1000); assert.equal(row.deltaPercent, (Number(final) - 1000) / 10);
  assert.deepEqual(project, before);
});

test("allowance arithmetic retains exact decimal precision and rejects unsupported percentages", () => {
  assert.deepEqual(LENGTH_ALLOWANCE_PERCENTAGES, [0, 5, 10, 15, 20]);
  assert.deepEqual(applyLengthAllowanceMm("0.3", 10, "0.01"), { adjustedMm: "0.33", finalMm: "0.33" });
  assert.deepEqual(applyLengthAllowanceMm("0.100000000000001", 5, "0.00000000000000001"), { adjustedMm: "0.10500000000000105", finalMm: "0.10500000000000105" });
  assert.throws(() => applyLengthAllowanceMm("580", 7, "10"), /allowance/);
  const { project, session } = setup(); session.options.allowancePercent = 7;
  const preview = previewOnshapeLengths(project, session); assert.match(preview.errors.join(" "), /allowance/);
  assert.throws(() => applyOnshapeLengths(project, preview), /No changes/);
});

test("percentage switches never compound and global choices replace individual percentage exceptions", () => {
  const { project, session } = setup(); let current = withGlobalLengthAllowance(session, 5);
  assert.equal(parent(previewOnshapeLengths(project, current)).proposedMm, "610");
  current = withGlobalLengthAllowance(current, 10); let preview = previewOnshapeLengths(project, current);
  assert.equal(parent(preview).proposedMm, "640");
  current = withRowLengthAllowance(current, children(preview)[0].key, 20);
  preview = previewOnshapeLengths(project, current); assert.equal(children(preview)[0].proposedMm, "700");
  assert.equal(parent(preview).proposedMm, "640"); assert.equal(children(preview)[1].proposedMm, "640");
  current = withGlobalLengthAllowance(current, 5); preview = previewOnshapeLengths(project, current);
  assert.deepEqual(current.allowances, {}); assert.ok(children(preview).every(row => row.allowancePercent === 5 && row.proposedMm === "610"));
  assert.equal(parent(preview).record.length, "572.543 mm");
});

test("parent allowance follows aligned members once, retaining independent allowance and manual exceptions", () => {
  const { project, session } = setup(); let current = withGlobalLengthAllowance(session, 10), preview = previewOnshapeLengths(project, current);
  current = withRowLengthAllowance(current, children(preview)[0].key, 5); current.manualMm[children(preview)[1].key] = "625";
  current = withRowLengthAllowance(current, parent(preview).key, 20); preview = previewOnshapeLengths(project, current);
  assert.equal(parent(preview).proposedMm, "700");
  assert.deepEqual(children(preview).map(row => row.proposedMm), ["610", "625", "700", "700"]);
  assert.equal(children(preview)[0].allowanceInherited, false); assert.equal(children(preview)[1].manual, true);
  assert.deepEqual(preview.errors, []); applyOnshapeLengths(project, preview);
  assert.equal(owner(project).length, "700 mm");
  assert.deepEqual(owner(project).conductorLengthOverrides, { [owner(project).conductorIds[0]]: "610 mm", [owner(project).conductorIds[1]]: "625 mm" });
});

test("non-aligned and multi-destination conductor allowances remain independent", () => {
  const { project, session } = setup(); session.alignment["physical-1"] = false;
  let current = withGlobalLengthAllowance(session, 10), preview = previewOnshapeLengths(project, current);
  current = withRowLengthAllowance(current, children(preview)[0].key, 20);
  current = withRowLengthAllowance(current, children(preview, "physical-5")[0].key, 20);
  current = withRowLengthAllowance(current, parent(preview).key, 5); preview = previewOnshapeLengths(project, current);
  assert.equal(parent(preview).proposedMm, "610"); assert.equal(children(preview)[0].proposedMm, "700"); assert.equal(children(preview)[1].proposedMm, "640");
  assert.equal(preview.groups.find(group => group.componentId === "physical-5").aligned, false);
  assert.equal(parent(preview, "physical-5").proposedMm, "720");
  assert.deepEqual(children(preview, "physical-5").map(row => row.proposedMm), ["770", "720"]);
  assert.ok(children(preview, "physical-5")[0].issues.some(issue => issue.property === "Routes"));
});

test("manual final values survive global/rounding changes; a row percentage explicitly returns that row to automatic", () => {
  const { project, session } = setup(); let current = withGlobalLengthAllowance(session, 10), preview = previewOnshapeLengths(project, current);
  const key = children(preview)[0].key; current.manualMm[key] = "651.125";
  current = withGlobalLengthAllowance(current, 20); current.options.incrementMm = "25";
  preview = previewOnshapeLengths(project, current); assert.equal(children(preview)[0].proposedMm, "651.125"); assert.equal(children(preview)[0].manual, true);
  current = withRowLengthAllowance(current, key, 10); preview = previewOnshapeLengths(project, current);
  assert.equal(current.manualMm[key], undefined); assert.equal(children(preview)[0].manual, false);
  assert.equal(children(preview)[0].calculatedMm, "575"); assert.equal(children(preview)[0].adjustedMm, "632.5"); assert.equal(children(preview)[0].proposedMm, "650");
});

test("a manual shared-parent final is inherited without another allowance multiplication", () => {
  const { project, session } = setup(); let current = withGlobalLengthAllowance(session, 10);
  const first = previewOnshapeLengths(project, current); current.manualMm[parent(first).key] = "645";
  const preview = previewOnshapeLengths(project, current);
  assert.equal(parent(preview).proposedMm, "645"); assert.ok(children(preview).every(row => row.proposedMm === "645" && row.inheritedManual));
  current = withRowLengthAllowance(current, parent(first).key, 15);
  assert.ok(children(previewOnshapeLengths(project, current)).every(row => row.proposedMm === "670"));
});

test("changing the rounding increment rebuilds the baseline and percentage-adjusted final from source", () => {
  const { project, session } = setup(), current = withGlobalLengthAllowance(session, 10);
  for (const [increment, base, adjusted, final] of [["10", "580", "638", "640"], ["25", "575", "632.5", "650"], ["5", "575", "632.5", "635"], ["10", "580", "638", "640"]]) {
    current.options.incrementMm = increment; const row = parent(previewOnshapeLengths(project, current));
    assert.equal(row.calculatedMm, base); assert.equal(row.adjustedMm, adjusted); assert.equal(row.proposedMm, final);
  }
});

test("unmatched and invalid source records do not receive percentage allowances", () => {
  const { project, file } = setup(), record = file.records.find(row => row.kind === "conductor"); record.lengthMm = undefined; record.length = "invalid";
  const session = withGlobalLengthAllowance(createLengthImportSession(project, file), 20), preview = previewOnshapeLengths(project, session);
  const invalid = preview.rows.find(row => row.key === record.key);
  assert.equal(invalid.allowanceApplicable, false); assert.equal(invalid.allowancePercent, 0); assert.equal(invalid.proposedMm, invalid.calculatedMm);
  const unknown = parseOnshapeLengthFile("ID,From,To,Length\nunknown,missing/1,missing/2,500 mm");
  const unmatched = previewOnshapeLengths(project, withGlobalLengthAllowance(createLengthImportSession(project, unknown), 20)).rows[0];
  assert.equal(unmatched.allowanceApplicable, false); assert.equal(unmatched.proposedMm, undefined); assert.equal(unmatched.allowancePercent, 0);
});

test("shared cable allowances preserve the existing common-length validation", () => {
  const { project, session } = setup("cable"); let current = withGlobalLengthAllowance(session, 10), preview = previewOnshapeLengths(project, current);
  assert.equal(parent(preview).proposedMm, "640"); assert.ok(children(preview).every(row => row.proposedMm === "640")); assert.deepEqual(preview.errors, []);
  current = withRowLengthAllowance(current, children(preview)[0].key, 5); preview = previewOnshapeLengths(project, current);
  assert.match(preview.errors.join(" "), /must agree/); const before = cloneProject(project);
  assert.throws(() => applyOnshapeLengths(project, preview)); assert.deepEqual(project, before);
});

test("allowances commit final values, protect deselected members and re-import identically without increases", () => {
  const { project, session } = setup(); const current = withGlobalLengthAllowance(session, 10), initial = previewOnshapeLengths(project, current);
  selectOnly(current, initial, [parent(initial).key, children(initial)[0].key]);
  const before = cloneProject(project), preview = previewOnshapeLengths(project, current); applyOnshapeLengths(project, preview);
  assert.equal(owner(project).length, "640 mm"); assert.equal(getEffectiveBundleConductorLength(owner(project), owner(project).conductorIds[0]), "640 mm");
  assert.ok(owner(project).conductorIds.slice(1).every(id => getEffectiveBundleConductorLength(owner(project), id) === "1000 mm"));
  assert.deepEqual(owner(project, 2), owner(before, 2));
  const repeatSession = withGlobalLengthAllowance(createLengthImportSession(project, session.file), 10);
  const repeat = previewOnshapeLengths(project, repeatSession); selectOnly(repeatSession, repeat, [parent(repeat).key, children(repeat)[0].key]);
  assert.equal(previewOnshapeLengths(project, repeatSession).changes.length, 0);
});

test("zero allowance keeps the existing unrounded standalone option; nonzero allowances use the configured final rounding", () => {
  const { project } = setup(); const wire = makeComponent("wire", 1, "allowance-wire"); project.components.push(wire);
  const uuid = wire.conductorUuids[wire.conductorIds[0]], file = parseOnshapeLengthFile(`ID,From,To,Length\n${uuid},,,123.456 mm`);
  let session = createLengthImportSession(project, file); session.options.roundStandalone = false;
  assert.equal(previewOnshapeLengths(project, session).rows[0].proposedMm, "123.456");
  session = withGlobalLengthAllowance(session, 5); const row = previewOnshapeLengths(project, session).rows[0];
  assert.equal(row.calculatedMm, "123.456"); assert.equal(row.adjustedMm, "129.6288"); assert.equal(row.proposedMm, "130");
});
