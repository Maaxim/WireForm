import assert from "node:assert/strict";
import test from "node:test";
import { buildAssemblyOverview, filterAssemblyRows, indexAssemblyRows, visibleAssemblyRows } from "../app/assembly-overview.ts";
import { buildBomRows, serializeBomCsv } from "../app/bom.ts";
import { connectorShieldPortId, createEmptyProject, makeComponent } from "../app/model.ts";
import { purchasedAssemblyFixture } from "./fixtures/purchased-assemblies.mjs";

function fixture() {
  const project = createEmptyProject("Assembly verification");
  const bundle = makeComponent("bundle", 1, "b");
  Object.assign(bundle, { designator: "B1", length: "600 mm", mpn: "WIRE-24", manufacturer: "Harness supplier" });
  bundle.colors = ["GNYE", "RD", "BUWH", "BK"];
  bundle.conductorLengthOverrides = { [bundle.conductorIds[0]]: "750 mm" };
  bundle.additionalComponents = [
    { id: "shrink", type: "Heat shrink", mpn: "SH-40", qty: 20, unit: "mm", qtyMultiplier: "connectors",
      placement: { end: "both", pieceLengthMm: 20, note: "Apply at the shell" }, comments: "Check overlap" },
    { id: "label", type: "Wire label", mpn: "IND-1", placement: { scope: "wire", wireIds: [1], end: "center" } },
    { id: "tie", type: "Cable tie", placement: { scope: "wire", wireIds: [1, 3], end: "center" } },
  ];
  const connectors = [1, 2, 3].map(index => makeComponent("connector", index, `j${index}`));
  connectors[0].manufacturer = "Shell Vendor";
  connectors[0].mpn = "J-HOUSING";
  connectors[0].pinCount = 12;
  connectors[0].additionalComponents = [
    { id: "lock", type: "Secondary lock / TPA", mpn: "LOCK", qty: 1 },
    { id: "plug-a", type: "Cavity plug", mpn: "PLUG", qty: 1 },
    { id: "plug-b", type: "Cavity plug", mpn: "PLUG", qty: 2 },
  ];
  connectors[1].shieldTerminations = [{ id: "shell", label: "Chassis", mpn: "SHELL" }];
  const cable = makeComponent("cable", 4, "c");
  Object.assign(cable, { designator: "C1", shield: true, shieldColor: "BUWH", mpn: "CABLE-PN" });
  cable.additionalComponents = [{ id: "ferrite", type: "Ferrite", mpn: "FER", qty: 2, placement: { end: "center" } }];
  const wires = [5, 6].map(index => makeComponent("wire", index, `w${index}`));
  project.components = [...connectors, bundle, cable, ...wires];
  const connect = (wire, ordinal, connector, port, id, termination, side = "left") => {
    project.links.push({ id, from: { nodeId: wire.id, portId: ordinal, side },
      to: { nodeId: connector.id, portId: port, side: side === "left" ? "right" : "left" }, termination });
  };
  for (let index = 1; index <= 4; index++) connect(bundle, `wire:${index}`, connectors[0], `pin:${index}`, `left-${index}`,
    { contact: { mpn: "CONTACT", comments: "Crimp gently" }, seal: { mpn: "SEAL" }, stripLength: "5 mm" });
  connect(bundle, "wire:1", connectors[1], "pin:1", "branch-1", undefined, "right");
  connect(bundle, "wire:2", connectors[2], "pin:1", "branch-2", undefined, "right");
  connect(cable, "shield", connectors[1], connectorShieldPortId("shell"), "shield");
  connect(wires[0], "wire:1", connectors[0], "pin:5", "wire");
  project.twistedPairs = [
    { id: "b-pair", designator: "TP1", twistDirection: "Z", twistPitch: { mode: "range", min: 22.5, max: 27.5 },
      members: bundle.conductorIds.slice(0, 2).map(conductorId => ({ kind: "bundle-conductor", bundleId: bundle.id, conductorId })) },
    { id: "w-pair", designator: "TP2", twistDirection: "S", twistPitch: { mode: "nominal", value: 18.5 },
      members: wires.map(wire => ({ kind: "wire", wireId: wire.id })) },
  ];
  return { project, bundle, connectors, cable };
}
const all = view => [...indexAssemblyRows(view.root).rows.values()];
const row = (view, id) => all(view).find(row => row.componentId === id);
const part = (view, pn) => all(view).find(row => row.mpn === pn);

test("empty, grouped, and single-wire hierarchy is a read-only projection of the native project", () => {
  const empty = buildAssemblyOverview(createEmptyProject("Empty harness"));
  assert.equal(empty.root.label, "Empty harness");
  assert.deepEqual(empty.root.children, []);
  const { project } = fixture();
  const before = structuredClone(project);
  const csv = serializeBomCsv(buildBomRows(project));
  const view = buildAssemblyOverview(project);
  assert.deepEqual(project, before);
  assert.equal(serializeBomCsv(view.bomRows), csv);
  assert.deepEqual(view.root.children.map(group => group.label), ["Connectors", "Single wires", "Bundles", "Cables"]);
  const j1 = row(view, "j1");
  const contacts = j1.children.filter(child => child.mpn === "CONTACT");
  assert.equal(contacts.length, 1);
  assert.equal(contacts[0].quantity, "4 pcs");
  assert.equal(contacts[0].comments, "Crimp gently");
  assert.deepEqual(contacts[0].children.map(pin => pin.label), ["Pin 1", "Pin 2", "Pin 3", "Pin 4"]);
  assert.equal(j1.children.find(child => child.mpn === "SEAL").quantity, "4 pcs");
  assert.equal(j1.children.find(child => child.mpn === "PLUG").quantity, "3 pcs");
  assert.ok(j1.children.find(child => child.mpn === "LOCK").bomItem);
  assert.ok(row(view, "w5").details.includes("Pitch 18.5 mm"));
  assert.ok(row(view, "w5").related.some(ref => ref.label === "TP2 / W6"));
  assert.ok(row(view, "w5").related.some(ref => ref.label === "J1:5"));
  assert.equal(row(view, "w5").children.length, 0);
  for (const entry of all(view).filter(entry => entry.bomItem && entry.mpn)) assert.equal(view.bomRows[entry.bomItem - 1].mpn, entry.mpn);
});

test("bundle branches, conductor assignments, effective lengths and shields are represented once", () => {
  const { project, cable } = fixture();
  const view = buildAssemblyOverview(project);
  const bundle = row(view, "b");
  assert.deepEqual(bundle.related.map(ref => ref.label), ["J1", "J2", "J3"]);
  const pair = bundle.children.find(child => child.kind === "pair");
  assert.equal(pair.label, "TP1");
  assert.ok(pair.details.includes("Pitch 22.5–27.5 mm"));
  assert.equal(pair.children[0].color, "GNYE");
  assert.ok(pair.children[0].details.includes("750 mm"));
  assert.ok(pair.children[0].related.some(ref => ref.label === "J2:1"));
  assert.ok(pair.children[0].children[0].details.some(detail => detail.startsWith("Centred (375 mm)")));
  const loose = bundle.children.find(child => child.label === "Individual conductors");
  assert.deepEqual(loose.children.map(child => child.label), ["Conductor 3", "Conductor 4"]);
  const shrink = part(view, "SH-40");
  assert.equal(shrink.quantity, "60 mm");
  assert.deepEqual(shrink.details, ["Per connector", "Both ends; 20 mm piece(s)"]);
  assert.deepEqual(shrink.extended, ["Apply at the shell"]);
  assert.equal(view.bomRows[shrink.bomItem - 1].quantity, 60);
  const tie = all(view).filter(entry => entry.label === "Cable tie");
  assert.equal(tie.length, 1);
  assert.deepEqual(tie[0].related.map(ref => ref.label), ["Conductor 1", "Conductor 3"]);
  const cableRow = row(view, "c");
  assert.equal(cableRow.children.find(child => child.label === "Individual conductors").children.length, cable.wireCount);
  const shield = cableRow.children.find(child => child.label === "Shield");
  assert.deepEqual([shield.color, shield.bomItem], ["BUWH", undefined]);
  assert.ok(part(view, "SHELL").bomItem);
  const views = all(view), ids = new Set(views.map(entry => entry.id));
  const flatten = visibleAssemblyRows(view.root, ids);
  assert.equal(flatten.length, ids.size, "tree entries have unique IDs");
  assert.ok(views.every(entry => entry.related?.every(ref => ids.has(ref.id)) ?? true), "relationships point to existing tree entries");
});

test("factory parts are shown under their purchased assembly while external accessories keep BOM references", () => {
  const project = purchasedAssemblyFixture("bundle");
  const view = buildAssemblyOverview(project);
  const assembly = row(view, "c1");
  assert.equal(view.bomRows[assembly.bomItem - 1].mpn, "PATCH-CAT6A-1M");
  const factory = assembly.children.find(child => child.label === "Factory-included connectors");
  assert.deepEqual(factory.children.map(child => child.componentId), ["j1", "j2"]);
  for (const pn of ["FACTORY-HOUSING", "FACTORY-CONTACT-1", "FACTORY-LOCK"]) {
    assert.ok(part(view, pn).included, pn);
    assert.equal(part(view, pn).bomItem, undefined, pn);
  }
  for (const pn of ["EXTERNAL-FERRITE", "EXTERNAL-LABEL", "EXTERNAL-CONNECTOR-LABEL"]) {
    assert.ok(part(view, pn).bomItem, pn);
  }
  assert.equal(all(view).filter(entry => entry.componentId === "j1").length, 1);
  project.components.find(node => node.id === "c1").purchasedAssembly.mpn = "";
  const invalid = buildAssemblyOverview(project);
  assert.deepEqual(invalid.bomRows, []);
  assert.ok(invalid.bomErrors.length);
  assert.equal(row(invalid, "j1").included, true);
});

test("search retains matching paths and stable rows update when components change or are removed", () => {
  const { project, bundle } = fixture();
  const view = buildAssemblyOverview(project);
  for (const query of ["APPLY AT THE SHELL", "SH-40", "Check overlap", "Heat shrink"]) {
    const filtered = filterAssemblyRows(view.root, query, "");
    const rows = [...indexAssemblyRows(filtered).rows.values()];
    assert.deepEqual(rows.map(row => row.label), [view.root.label, "Bundles", "B1", "Additional components", "Heat shrink"]);
  }
  assert.deepEqual(filterAssemblyRows(view.root, "TP1", "connectors").children, []);
  assert.equal(filterAssemblyRows(view.root, "Shell Vendor", "connectors").children[0].children[0].label, "J1");
  bundle.length = "1200 mm";
  bundle.designator = "B23";
  project.components = project.components.filter(node => node.id !== "j3");
  const updated = buildAssemblyOverview(project);
  assert.equal(row(updated, "b").id, row(view, "b").id);
  assert.equal(row(updated, "b").label, "B23");
  assert.ok(row(updated, "b").details.includes("1200 mm"));
  assert.ok(!row(updated, "b").related.some(ref => ref.label === "J3"));
});

test("large projects enumerate every conductor without expanding the default hierarchy", () => {
  const project = createEmptyProject("Large harness");
  for (let index = 1; index <= 300; index++) {
    const cable = makeComponent("cable", index, `c-${index}`);
    cable.wireCount = 50;
    cable.conductorIds = Array.from({ length: 50 }, (_, index) => `physical-${index + 1}`);
    project.components.push(cable);
  }
  const { root } = buildAssemblyOverview(project);
  const full = indexAssemblyRows(root);
  assert.equal([...full.rows.values()].filter(row => row.kind === "conductor").length, 15000);
  assert.equal(visibleAssemblyRows(root, new Set([root.id, root.children[0].id])).length, 302);
});
