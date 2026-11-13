import { createEmptyProject, makeComponent, repairProjectConductorUuids } from "../../app/model.ts";

export function purchasedAssemblyFixture(kind = "cable", purchased = true) {
  const project = createEmptyProject("Purchased Cable Assembly verification");
  project.notes = "Existing public Harness Notes";
  for (let index = 1; index <= 4; index++) {
    const connector = makeComponent("connector", index, `j${index}`);
    Object.assign(connector, { designator: `J${index}`, name: index < 3 ? "Factory RJ45" : "Manufactured connector", pinCount: 8,
      manufacturer: "Connector supplier", mpn: index < 3 ? "FACTORY-HOUSING" : "NORMAL-HOUSING", x: index % 2 ? 120 : 950, y: index < 3 ? 120 : 540 });
    connector.additionalComponents = [{ id: `lock-${index}`, type: "Secondary Lock / TPA", mpn: index < 3 ? "FACTORY-LOCK" : "NORMAL-LOCK", qty: 1 }];
    project.components.push(connector);
  }
  for (let index = 1; index <= 2; index++) {
    const cable = makeComponent(index === 1 ? kind : "cable", index, `c${index}`);
    Object.assign(cable, { designator: `C${index}`, name: index === 1 ? "FACTORY-RAW-CABLE" : "Normal cable", manufacturer: "Raw supplier", mpn: index === 1 ? "RAW-CABLE-PN" : "NORMAL-CABLE-PN",
      wireCount: index === 1 ? 8 : 2, length: "1000 mm", gauge: "24 AWG", x: 530, y: index === 1 ? 120 : 540 });
    cable.conductorIds = Array.from({ length: cable.wireCount }, (_, n) => `${cable.id}-conductor-${n + 1}`);
    cable.colors = ["RD", "BK", "GNYE", "BUWH", "WHBU", "OGWH", "GN", "WH"].slice(0, cable.wireCount);
    cable.wireLabels = cable.conductorIds.map((_, n) => `${index === 1 ? "FACTORY-SIGNAL" : "NORMAL-SIGNAL"}-${n + 1}`);
    if (index === 1) {
      cable.additionalComponents = [{ id: "ferrite", type: "Ferrite", manufacturer: "Accessory supplier", mpn: "EXTERNAL-FERRITE", qty: 1, placement: { scope: "cable", end: "center" } },
        { id: "labels", type: "Wire label", mpn: "EXTERNAL-LABEL", qty: 1, qtyMultiplier: "terminations", placement: { scope: "termination" } }];
      if (purchased) { cable.procurementType = "purchasedAssembly"; cable.purchasedAssembly = { manufacturer: "Assembly supplier", mpn: "PATCH-CAT6A-1M", description: "CAT6A patch cable 1 m", includedConnectorIds: ["j1", "j2"],
        approvedAlternatives: [{ id: "alt", manufacturer: "Alternative supplier", mpn: "ALT-PATCH" }] }; }
    }
    project.components.push(cable);
    for (let number = 1; number <= cable.wireCount; number++) for (const side of ["left", "right"]) {
      const connectorId = `j${index === 1 ? side === "left" ? 1 : 2 : side === "left" ? 3 : 4}`;
      project.links.push({ id: `${cable.id}-${number}-${side}`, from: { nodeId: cable.id, portId: `wire:${number}`, side }, to: { nodeId: connectorId, portId: `pin:${number}`, side: side === "left" ? "right" : "left" },
        termination: { contact: { manufacturer: "Contact supplier", mpn: index === 1 ? `FACTORY-CONTACT-${number}` : "NORMAL-CONTACT" }, stripLength: side === "left" ? "5 mm" : "7.5 mm" } });
    }
  }
  project.components[0].additionalComponents.push({ id: "external-connector-label", type: "Wire label", mpn: "EXTERNAL-CONNECTOR-LABEL", qty: 1 });
  if (kind === "bundle") project.twistedPairs.push({ id: "factory-tp", designator: "FACTORY-TP", twistDirection: "S", members: project.components.find(node => node.id === "c1").conductorIds.slice(0, 2).map(conductorId => ({ kind: "bundle-conductor", bundleId: "c1", conductorId })) });
  repairProjectConductorUuids(project);
  return project;
}

export const SAFE_MANUFACTURING_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><text x="10" y="30">Normal cable</text></svg>';
