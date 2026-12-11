import { connectorShieldPortId, makeComponent, repairProjectConductorUuids } from "../../app/model.ts";
import { purchasedAssemblyFixture } from "./purchased-assemblies.mjs";

// An opaque RGB PNG, embeddable by both SVG renderers without any external resources.
export const CONNECTOR_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";

export function drawingFixture() {
  const project = purchasedAssemblyFixture("bundle");
  project.title = "Harness assembly drawing verification";
  project.twistedPairs[0].twistPitch = { mode: "range", min: 25, max: 30 };
  const [, , j3, j4] = project.components;
  j3.name = "Service connector";
  j3.photo = { dataUrl: CONNECTOR_PNG, fileName: "connector.png", mimeType: "image/png", width: 1, height: 1, alt: "Connector photo" };
  j3.shieldTerminations = [{ id: "shell", label: "Chassis", mpn: "SHELL" }];
  const j5 = makeComponent("connector", 5, "j5");
  const j6 = makeComponent("splice", 6, "j6");
  j6.name = "Spare splice";
  const cable = project.components.find(node => node.id === "c2");
  cable.shield = true;
  project.links.push({ id: "shield", from: { nodeId: cable.id, portId: "shield", side: "left" },
    to: { nodeId: "j3", portId: connectorShieldPortId("shell"), side: "right" } });
  const wire = makeComponent("wire", 8, "wire");
  Object.assign(wire, { name: "Sensor return", colors: ["BUWH"], length: "600 mm", mpn: "WIRE-PN" });
  // The actual From endpoint is J4, regardless of report connector order or Link.from.
  wire.additionalComponents = [
    { id: "shrinks", type: "Heat shrink", mpn: "HSP", qty: 20, unit: "mm", qtyMultiplier: "connectors",
      placement: { end: "both", scope: "cable", pieceLengthMm: 20 } },
    { id: "position-label", type: "Wire label", mpn: "LBL", qty: 1, placement: { end: "center", scope: "cable" } },
    { id: "from-core", type: "Ferrite", mpn: "COR", qty: 1, placement: { end: "from", scope: "cable", offsetMm: 120 } },
    { id: "to-core", type: "Ferrite", mpn: "COR", qty: 1, placement: { end: "to", scope: "cable", offsetMm: 121.5 } },
    { id: "close-tie", type: "Cable tie", mpn: "TIE", qty: 1, placement: { end: "from", scope: "cable", offsetMm: 121 } },
    { id: "unspecified", type: 'Unspecified <reference> & part', mpn: "OTHER", qty: 1 },
  ];
  const bundle = makeComponent("bundle", 9, "bundle");
  Object.assign(bundle, { designator: "B9", name: "Branched signal bundle", length: "250 mm", mpn: "BUNDLE-PN" });
  bundle.conductorLengthOverrides = { [bundle.conductorIds[1]]: "220 mm" };
  bundle.additionalComponents = [{ id: "branch", type: "Braided sleeve", mpn: "BRD", qty: 1, placement: { end: "center", scope: "cable" } }];
  project.twistedPairs.push({ id: "branch-pair", designator: "TP9", twistPitch: { mode: "nominal", value: 18.5 }, twistDirection: "S",
    members: bundle.conductorIds.slice(0, 2).map(conductorId => ({ kind: "bundle-conductor", bundleId: bundle.id, conductorId })) });
  const link = (nodeId, ordinal, side, connector, pin) => project.links.push({
    id: `${nodeId}-${ordinal}-${side}`, from: { nodeId: connector, portId: `pin:${pin}`, side: "right" },
    to: { nodeId, portId: `wire:${ordinal}`, side },
  });
  link("wire", 1, "left", j4.id, 3);
  link("wire", 1, "right", j3.id, 3);
  link("bundle", 1, "left", j3.id, 4);
  link("bundle", 1, "right", j4.id, 4);
  link("bundle", 2, "left", j3.id, 5);
  link("bundle", 2, "right", j5.id, 1);
  project.components.push(wire, bundle, j5, j6);
  repairProjectConductorUuids(project);
  return project;
}
