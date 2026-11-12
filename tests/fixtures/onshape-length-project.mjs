import { readFileSync } from "node:fs";
import { createEmptyProject, makeComponent } from "../../app/model.ts";
import { parseOnshapeLengthFile, onshapeColorCode } from "../../app/onshape-length-file.ts";

export const sampleOnshapeLengths = readFileSync(new URL("./onshape-lengths.tsv", import.meta.url), "utf8");
// A representative matching harness, built only as a test fixture. Production never infers project IDs from a file.
export function onshapeLengthFixture(kind = "bundle") {
  const file = parseOnshapeLengthFile(sampleOnshapeLengths), project = createEmptyProject("Length re-import verification");
  const connectors = new Map();
  for (const record of file.records.filter(record => record.kind === "conductor")) for (const endpoint of [record.from, record.to]) {
    const [designator] = endpoint.split("/");
    if (!connectors.has(designator)) { const connector = makeComponent("connector", connectors.size + 1, designator); connector.designator = designator; connector.pinCount = 48; connectors.set(designator, connector); }
  }
  project.components = [...connectors.values()];
  for (const [index, record] of file.records.filter(record => record.kind === "parent").entries()) {
    const owner = makeComponent(kind, index + 1, `physical-${index + 1}`), children = file.records.filter(child => child.parentKey === record.key);
    owner.designator = `W${index + 1}`; owner.length = "1000 mm"; owner.wireCount = children.length;
    owner.conductorIds = children.map((_, conductorIndex) => `${owner.id}-member-${conductorIndex + 1}`);
    owner.conductorUuids = Object.fromEntries(children.map((child, conductorIndex) => [owner.conductorIds[conductorIndex], child.identifier.toLowerCase()]));
    owner.colors = children.map(child => onshapeColorCode(child.color)); owner.wireLabels = children.map((_, i) => `Signal ${i + 1}`);
    project.components.push(owner);
    children.forEach((child, conductorIndex) => [child.from, child.to].forEach((endpoint, side) => {
      const [connectorId, pin] = endpoint.split("/");
      project.links.push({ id: `${owner.id}-${conductorIndex}-${side}`, from: { nodeId: owner.id, portId: `wire:${conductorIndex + 1}`, side: side ? "right" : "left" }, to: { nodeId: connectorId, portId: `pin:${pin}`, side: side ? "left" : "right" } });
    }));
  }
  return { file, project };
}
