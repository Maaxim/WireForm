import assert from "node:assert/strict";
import test from "node:test";
import { createEmptyProject, createTopologyNoteId, makeComponent, cloneProject, normalizeProject, parseProjectFile, serializeProjectFile } from "../app/model.ts";
import { createTopologyNote, duplicateTopologyNote, normalizeTopologyNotes, validateTopologyNotes, topologyNotePosition,
  TOPOLOGY_NOTE_COLORS, TOPOLOGY_NOTE_MIN_WIDTH, TOPOLOGY_NOTE_MAX_WIDTH, TOPOLOGY_NOTE_MAX_TEXT } from "../app/topology-notes.ts";
import { screenToWorld, worldToScreen, getDragWorldDelta, getContentBounds, getWorkspaceBounds, fitBoundsToViewport } from "../app/workspace-bounds.ts";

const note = () => ({ ...createTopologyNote(createTopologyNoteId(), { x: -315.25, y: 1024.5 }), text: "Check J4 pinout\nUnicode: µ Ω 接続\n<script>doNotRun()</script>" });
test("new sticky notes have stable unique identities, world coordinates and default appearance, without stored dimensions", () => {
  const notes = Array.from({ length: 60 }, note); assert.equal(new Set(notes.map(note => note.id)).size, 60);
  for (const current of notes) {
    assert.match(current.id, /^topology-note-/); assert.equal(current.color, "yellow"); assert.equal(current.fontSize, 14);
    assert.equal(current.x, -315.25); assert.equal(current.y, 1024.5);
    assert.deepEqual(Object.keys(current).sort(), ["color", "fontSize", "id", "text", "x", "y"]);
  }
  assert.equal(TOPOLOGY_NOTE_MIN_WIDTH, 100); assert.equal(TOPOLOGY_NOTE_MAX_WIDTH, 400);
});
test("schema-4 and current projects without sticky notes remain unchanged", () => {
  for (const schemaVersion of [4, 5]) {
    const project = normalizeProject({ ...createEmptyProject(), schemaVersion }).project;
    assert.equal(project.topologyNotes, undefined); assert.equal(Object.hasOwn(JSON.parse(serializeProjectFile(project)).project, "topologyNotes"), false);
  }
});
for (const color of Object.keys(TOPOLOGY_NOTE_COLORS)) test(`${color} note text/font/color/world anchor survive native save/reopen and project duplication`, () => {
  const project = createEmptyProject(); project.components = [makeComponent("wire", 1)];
  const original = { ...note(), color, fontSize: 24 }; project.topologyNotes = [original];
  assert.deepEqual(parseProjectFile(serializeProjectFile(project)).project.topologyNotes, [original]);
  const duplicate = cloneProject(project); assert.deepEqual(duplicate.topologyNotes, project.topologyNotes);
  duplicate.topologyNotes[0].text = "Changed"; assert.equal(project.topologyNotes[0].text, original.text);
  assert.equal(duplicate.topologyNotes[0].id, original.id);
});
test("loaded annotation dimensions/HTML are discarded and duplicate or missing IDs are repaired independently of topology", () => {
  const project = createEmptyProject(), original = note(); project.components = [makeComponent("connector", 1)];
  project.topologyNotes = [{ ...original, width: 999, height: 999, html: "unsafe" }, { ...original }, { ...original, id: "" }];
  const loaded = normalizeProject(project).project;
  assert.equal(new Set(loaded.topologyNotes.map(note => note.id)).size, 3);
  assert.equal(loaded.topologyNotes[0].id, original.id); assert.equal(JSON.stringify(loaded.components), JSON.stringify(project.components));
  assert.deepEqual(Object.keys(loaded.topologyNotes[0]).sort(), ["color", "fontSize", "id", "text", "x", "y"]);
  assert.equal(loaded.topologyNotes[0].text, original.text);
});
test("duplication copies content and appearance but makes a fresh ID and small world-space offset", () => {
  const original = { ...note(), fontSize: 32, color: "pink" }, snapshot = structuredClone(original);
  const copy = duplicateTopologyNote(original, createTopologyNoteId());
  assert.notEqual(copy.id, original.id); assert.equal(copy.x, original.x + 25); assert.equal(copy.y, original.y + 25);
  assert.equal(copy.text, original.text); assert.equal(copy.color, original.color); assert.equal(copy.fontSize, 32); assert.deepEqual(original, snapshot);
});
for (const patch of [{ x: NaN }, { y: Infinity }, { x: 1000001 }, { fontSize: 9 }, { fontSize: 33 }, { fontSize: "14" }, { color: "red" }, { text: 10 }, { text: "x".repeat(TOPOLOGY_NOTE_MAX_TEXT + 1) }]) {
  test(`malformed sticky note ${Object.keys(patch)[0]} data is rejected without losing the project`, () => {
    const project = createEmptyProject(); project.topologyNotes = [{ ...note(), ...patch }];
    assert.throws(() => normalizeProject(project), /Topology sticky note/);
    assert.throws(() => serializeProjectFile(project), /Topology sticky note/);
  });
}
test("empty note text is safe, invalid collections are rejected and save requires unique IDs", () => {
  const empty = createTopologyNote(createTopologyNoteId(), { x: 0, y: 0 });
  assert.doesNotThrow(() => validateTopologyNotes([empty])); assert.throws(() => validateTopologyNotes([empty, empty]), /unique stable IDs/);
  assert.throws(() => normalizeTopologyNotes({}, createTopologyNoteId), /array/);
  assert.throws(() => normalizeTopologyNotes([null], createTopologyNoteId), /malformed/);
});
for (const zoom of [.5, 1, 2]) test(`shared world coordinates and dragging are stable at ${zoom * 100}% zoom`, () => {
  const current = note(), transform = { zoom, worldOrigin: { x: -800, y: -400 }, screenOrigin: { x: -100, y: -50 } };
  const screen = worldToScreen(current, transform); assert.deepEqual(screenToWorld(screen, transform), { x: current.x, y: current.y });
  const delta = getDragWorldDelta(current, { x: 100, y: 50 }, zoom, 20, false);
  assert.deepEqual(delta, { x: 100 / zoom, y: 50 / zoom });
  const snapped = getDragWorldDelta(current, { x: 100, y: 50 }, zoom, 20, true);
  assert.equal(Math.abs((current.x + snapped.x) % 20), 0); assert.equal(Math.abs((current.y + snapped.y) % 20), 0);
  assert.equal(current.x, -315.25); assert.equal(current.y, 1024.5);
});
test("actual measured sticker rectangles extend workspace and Fit to View without rewriting anchors", () => {
  const rects = [{ x: -5000, y: -900, width: 240, height: 300 }, { x: 20000, y: 17000, width: 400, height: 800 }];
  const before = structuredClone(rects), bounds = getWorkspaceBounds(rects);
  assert.ok(bounds.minX < -5000); assert.ok(bounds.maxX > 20400); assert.ok(bounds.maxY > 17800);
  const fit = fitBoundsToViewport(getContentBounds(rects), 1200, 800);
  assert.ok(fit.zoom > 0); assert.deepEqual(rects, before);
  assert.deepEqual(topologyNotePosition({ x: 100.0000000002, y: -0 }), { x: 100, y: 0 });
});
