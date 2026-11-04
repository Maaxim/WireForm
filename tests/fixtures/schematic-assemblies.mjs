import { createEmptyProject, makeComponent } from "../../app/model.ts";

export function schematicAssemblyFixture(branching = false) {
  const project = createEmptyProject(branching ? "Branched Schematic Assembly" : "Simple Schematic Assembly");
  for (let index = 1; index <= (branching ? 3 : 2); index++) {
    const node = makeComponent("connector", index, `j${index}`); node.designator = `J${index}`; node.pinCount = 16;
    project.components.push(node);
  }
  const cable = makeComponent("cable", 1, "c1"); cable.designator = "C1"; cable.wireCount = 8;
  cable.conductorIds = Array.from({ length: 8 }, (_, index) => `c1-member-${index + 1}`);
  cable.wireLabels = Array.from({ length: 8 }, (_, index) => `W${index + 1}`); cable.colors = ["RD", "BK", "GNYE", "BUWH", "WHBU", "GN", "BN", "WH"];
  cable.gauge = "24 AWG"; cable.length = "1 m"; project.components.push(cable);
  for (let pin = 1; pin <= 8; pin++) for (const side of ["left", "right"]) {
    const connectorId = side === "left" ? "j1" : branching && pin > 4 ? "j3" : "j2";
    project.links.push({ id: `c1-${pin}-${side}`, from: { nodeId: cable.id, portId: `wire:${pin}`, side }, to: { nodeId: connectorId, portId: `pin:${pin}`, side: side === "left" ? "right" : "left" } });
  }
  cable.additionalComponents = [
    { id: "ferrite", type: "Ferrite", pn: "F1", mpn: "FER-001", qty: 1, unit: "pcs", placement: { scope: "cable" } },
    { id: "label", type: "Wire label", pn: "L1", mpn: "LABEL-003", placement: { scope: "wire", wireIds: ["W3"], ...(branching ? { end: "to" } : {}) } },
    { id: "heat", type: "Heat shrink", pn: "HS1", mpn: "HS-001", placement: { scope: "cable" } },
    { id: "sleeve", type: "Braided sleeve", pn: "S1", qty: 1, placement: { scope: "cable" } },
    { id: "tie", type: "Cable tie", pn: "T1" },
    { id: "generic", type: "Custom protective fitting", pn: "G1", mpn: "CUSTOM-01" },
  ];
  project.components[1].additionalComponents = [{ id: "tpa", type: "Secondary Lock / TPA", pn: "TPA-J2", mpn: "TPA-002", qty: 1 }];
  if (branching) cable.additionalComponents.push(
    { id: "end", type: "Heat shrink", pn: "END-J1", placement: { scope: "termination", end: "from" } },
    { id: "both", type: "Wire label", pn: "BOTH", qty: 2, placement: { scope: "cable", end: "both" } },
    { id: "missing", type: "Wire label", pn: "MISSING", placement: { scope: "wire", wireIds: [99] } },
    { id: "ambiguous", type: "Ferrite", pn: "AMBIGUOUS", placement: { scope: "cable", end: "to" } },
  );
  return project;
}
