import { createEmptyProject, makeComponent } from "../../app/model.ts";
import { buildHarnessReportModel } from "../../app/html-report.ts";

export function tablePaginationFixture() {
  const project = createEmptyProject("Report table pagination");
  const connector = makeComponent("connector", 1, "j1"), bundle = makeComponent("bundle", 1, "b1");
  connector.name = "Connector"; bundle.colors = ["GNYE", "OGWH", "BUWH", "BNWH"];
  bundle.gauge = "12 AWG"; bundle.length = "50 cm";
  bundle.additionalComponents = [{ id: "label", type: "Wire label", mpn: "LABEL-001", qty: 2, unit: "pcs", placement: { scope: "cable", note: "60 mm from J1 end; wrap around label with PN" } }];
  project.components = [connector, bundle];
  project.links = [{ id: "l1", from: { nodeId: connector.id, portId: "pin:1", side: "right" }, to: { nodeId: bundle.id, portId: "wire:1", side: "left" }, termination: { contact: { mpn: "09 33 000 6102" }, stripLength: "7.5 mm" } }];
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 20"><path d="M0 10L100 10" stroke="black"/></svg>';
  const report = buildHarnessReportModel(project, svg), template = report.bomRows[0];
  report.bomRows = Array.from({ length: 65 }, (_, index) => ({ ...template,
    category: "Connector", manufacturer: "Molex", mpn: index === 19 ? "Z".repeat(1200) : "10142708-040021LF",
    description: index === 35 ? Array.from({ length: 180 }, (_, line) => `TALL-LINE-${String(line).padStart(4, "0")} technical reference`).join("\n")
      : `START_${index} Mega-Fit 5.7 technical connector description END_${index}`,
    designators: [`J${index + 1}`], quantity: 4, unit: "pcs", notes: "",
    approvedAlternatives: [{ manufacturer: "Amphenol", mpn: "10158453-04LF", note: "Use alternative crimp contacts respectively.\nVerify correct cavity assignment." }],
  }));
  return { project, report };
}
