import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { instance } from "@viz-js/viz";
import { loadPyodide } from "pyodide";
import vendorManifest from "../vendor/manifest.json" with { type: "json" };
import { WIREVIZ_DIAGRAM_TYPOGRAPHY } from "../app/wireviz-diagram-typography.ts";
import { formatDiagramAdditionalComponentEntry } from "../app/report-additional-components.ts";

const {
  getTwistedPairAnnotationGeometry,
  prepareHarnessDiagramDot,
} = await import("../app/diagram-annotations.ts");
const { prepareHarnessDiagramSvg } = await import("../app/html-report.ts");
const model = await import("../app/model.ts");
const twistedPair = await import("../app/twisted-pair.ts");

function graphvizNodeBounds(svg, title) {
  const group = [...svg.matchAll(/<g\b[^>]*class="node"[^>]*>([\s\S]*?)<\/g>/g)].find(
    (match) => match[1].includes(`<title>${title}</title>`),
  );
  const points = group?.[1].match(/<polygon\b[^>]*points="([^"]+)"/)?.[1];
  assert.ok(points, `Missing Graphviz node polygon for ${title}`);
  const values = [...points.matchAll(/-?(?:\d+(?:\.\d*)?|\.\d+)/g)].map((match) =>
    Number(match[0]),
  );
  const xs = values.filter((_value, index) => index % 2 === 0);
  const ys = values.filter((_value, index) => index % 2 === 1);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

function svgViewBox(svg) {
  const values = svg
    .match(/viewBox="([^"]+)"/)?.[1]
    .trim()
    .split(/\s+/)
    .map(Number);
  assert.equal(values?.length, 4);
  return values;
}

function graphvizUnidentifiedEdgeBounds(svg, from, to) {
  const group = [...svg.matchAll(/<g\b[^>]*id="([^"]+)"[^>]*class="edge"[^>]*>([\s\S]*?)<\/g>/g)].find(
    (match) =>
      !match[1].startsWith("wireform") &&
      match[2].includes(`<title>${from}:e&#45;&#45;${to}:w</title>`),
  );
  const path = group?.[2].match(/<path\b[^>]*d="([^"]+)"/)?.[1];
  assert.ok(path, `Missing local ${from}--${to} edge`);
  const values = [...path.matchAll(/-?(?:\d+(?:\.\d*)?|\.\d+)/g)].map(
    (match) => Number(match[0]),
  );
  const xs = values.filter((_value, index) => index % 2 === 0);
  return { minX: Math.min(...xs), maxX: Math.max(...xs) };
}

test(
  "vendored WireViz produces DOT that GraphViz WASM renders",
  { timeout: 60_000 },
  async () => {
    const pyodideRoot = new URL("../node_modules/pyodide/", import.meta.url);
    const pyodide = await loadPyodide({ indexURL: fileURLToPath(pyodideRoot) });
    const wheels = vendorManifest.components
      .filter((component) => component.artifact?.endsWith(".whl"))
      .map((component) => `../${component.artifact}`);

    for (const wheel of wheels) {
      pyodide.unpackArchive(
        new Uint8Array(await readFile(new URL(wheel, import.meta.url))),
        "wheel",
      );
    }

    pyodide.runPython(`
import sys
import types
yaml_module = types.ModuleType("yaml")
yaml_module.safe_load = lambda _value: None
sys.modules["yaml"] = yaml_module
from wireviz.wireviz import parse as wireviz_parse
`);

    const imagePath = "/wireform-images/test.png";
    const imageDataUrl =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAA";
    pyodide.FS.mkdirTree("/wireform-images");
    pyodide.FS.writeFile(
      imagePath,
      new Uint8Array(Buffer.from(imageDataUrl.split(",")[1], "base64")),
    );

    const document = {
      metadata: { title: "Runtime smoke test", revision: "A" },
      options: { mini_bom_mode: false },
      connectors: {
        J1: {
          type: "Additional components",
          pincount: 3,
          pinlabels: ["PWR", "GND", "SHIELD"],
          additional_components: [
            {
              type: "Crimp contact",
              manufacturer: "HARTING",
              mpn: "09 15 200 6224",
              qty: 2,
            },
          ],
          image: {
            src: imagePath,
            width: 80,
            height: 60,
            scale: "both",
            fixedsize: false,
          },
        },
        J2: { type: "Load", pincount: 3, pinlabels: ["PWR", "GND", "SHIELD"] },
      },
      cables: {
        W1: {
          wirecount: 2,
          colors: ["BUWH", "WHBU"],
          wirelabels: ["POWER", "RETURN"],
          shield: true,
          gauge: "22 AWG",
          length: "1 m",
          additional_components: [
            {
              type: "Wire label",
              manufacturer: "Brady",
              mpn: "B-342",
              qty: 1,
              unit: "pcs",
              qty_multiplier: "terminations",
            },
            {
              type: "Ferrite",
              manufacturer: "TDK",
              mpn: "ZCAT2035-0930",
              qty: 1,
            },
            { type: "Heat shrink", qty: 25, unit: "mm" },
            { type: "Braided sleeve", qty: 0.25, unit: "m" },
          ],
        },
      },
      connections: [
        [{ J1: 1 }, { W1: 1 }, { J2: 1 }],
        [{ J1: 2 }, { W1: 2 }, { J2: 2 }],
        [{ J1: 3 }, { W1: "s" }],
      ],
    };

    const pythonDocument = pyodide.toPy(document);
    pyodide.globals.set("WIREFORM_DOCUMENT", pythonDocument);
    const baselineDot = pyodide.runPython(`
harness = wireviz_parse(WIREFORM_DOCUMENT, return_types="harness")
harness.graph.source
`);
    pyodide.globals.set("wireform_format_accessory", formatDiagramAdditionalComponentEntry);
    pyodide.runPython(WIREVIZ_DIAGRAM_TYPOGRAPHY);
    const dot = pyodide.runPython("harness.create_graph().source");

    // Apart from the two intended label rows, the original DOT is unchanged.
    assert.deepEqual([...dot.matchAll(/<b>(.*?)<\/b>/g)].map((match) => match[1]),
      ["J1", "Additional components", "J2", "W1", "Additional components"]);
    assert.equal(dot.replace(/<\/?b>/g, ""), baselineDot);

    const miniBomDot = pyodide.runPython(`
harness.options.mini_bom_mode = True
harness.create_graph().source
`);
    assert.match(miniBomDot, /Wire label, Item #[1-9]\d*, 3 pcs<\/td>/);
    assert.match(miniBomDot, /Crimp contact, Item #[1-9]\d*, 2 pcs<\/td>/);
    assert.match(miniBomDot, /Ferrite, Item #[1-9]\d*, 1 pcs<\/td>/);
    assert.match(miniBomDot, /Heat shrink, Item #[1-9]\d*, 25 mm<\/td>/);
    assert.match(miniBomDot, /Braided sleeve, Item #[1-9]\d*, 0\.25 m<\/td>/);
    const reportDot = pyodide.runPython(`
wireform_report_accessory_items = {
    "J1": [{"itemNumber": 7, "unit": "pcs"}],
    "W1": [{"itemNumber": 5, "unit": "pcs"}, None, None, {"itemNumber": 9, "unit": "m"}],
}
harness.create_graph().source
`);
    assert.match(reportDot, /Wire label, Item #5, 3 pcs<\/td>/);
    assert.match(reportDot, /Crimp contact, Item #7, 2 pcs<\/td>/);
    assert.match(reportDot, /Ferrite, 1 pcs<\/td>/);
    assert.match(reportDot, /Heat shrink, 25 mm<\/td>/);
    assert.match(reportDot, /Braided sleeve, Item #9, 0\.25 m<\/td>/);
    assert.doesNotMatch(reportDot, / x #|Item #undefined/);
    pyodide.runPython("harness.options.mini_bom_mode = False");

    assert.match(dot, /J1/);
    assert.match(dot, /W1/);
    assert.match(dot, /J2/);
    assert.match(dot, /POWER/);
    assert.match(dot, /#0066ff:#ffffff:#0066ff/);
    assert.match(dot, /#ffffff:#0066ff:#ffffff/);

    const viz = await instance();
    assert.match(dot, /rankdir=LR/);
    assert.match(dot, /ranksep=2/);
    assert.match(dot, /nodesep=0\.33/);
    assert.match(dot, /J1:p3r:e -- W1:ws:w/);
    const diagramDot = prepareHarnessDiagramDot(
      dot,
      [],
      [{ cableDesignator: "W1", colorCode: "GNYE" }],
    );
    const nativeShieldDot = prepareHarnessDiagramDot(dot, [{
      cableDesignator: "W1",
      cableSide: "right",
      connectorDesignator: "J2",
      shieldTerminationId: "shell-a",
      shieldLabel: "Chassis",
    }], [{ cableDesignator: "W1", colorCode: "GNYE" }]);
    assert.match(diagramDot, /ranksep=6/);
    assert.match(diagramDot, /nodesep=0\.33/);
    assert.match(diagramDot, /id="wireform-member-57_31-1-1"/);
    assert.match(diagramDot, /id="wireform-member-57_31-2-1"/);
    assert.match(diagramDot, /port="shield_l">J1:3:SHIELD<\/td>/);
    assert.match(diagramDot, /port="shield_r"><!-- s_out --><\/td>/);
    assert.match(diagramDot, /J1:p3r:e -- W1:shield_l:w/);
    assert.doesNotMatch(diagramDot, /-- W1:ws:w/);
    const renderOptions = {
      engine: "dot",
      format: "svg",
      images: [{ name: imagePath, width: 80, height: 60 }],
    };
    const baselineSvg = viz.renderString(baselineDot, renderOptions);
    let svg = viz.renderString(diagramDot, renderOptions);
    const nativeShieldSvg = viz.renderString(nativeShieldDot, renderOptions);
    assert.match(nativeShieldDot, /port="connector_shield_73_68_65_6c_6c_2d_61"/);
    assert.match(nativeShieldDot, /"W1":shield_r:e -- "J2":connector_shield_/);
    assert.match(nativeShieldSvg, />Chassis</);
    assert.match(svg, /stroke="#3c9669"/);
    assert.match(svg, /stroke="#e4b72d"/);
    assert.match(svg, /stroke-width="0\.22"/);
    const bothEndSvg = viz.renderString(
      diagramDot.replace(/\n}\s*$/, "\n\tW1:shield_r:e -- J2:p3l:w\n}"),
      renderOptions,
    );
    const baselineJ1 = graphvizNodeBounds(baselineSvg, "J1");
    const baselineW1 = graphvizNodeBounds(baselineSvg, "W1");
    const spacedJ1 = graphvizNodeBounds(svg, "J1");
    const spacedW1 = graphvizNodeBounds(svg, "W1");
    const shieldEdge = graphvizUnidentifiedEdgeBounds(svg, "J1", "W1");
    const bothEndW1 = graphvizNodeBounds(bothEndSvg, "W1");
    const bothEndJ2 = graphvizNodeBounds(bothEndSvg, "J2");
    const rightShieldEdge = graphvizUnidentifiedEdgeBounds(
      bothEndSvg,
      "W1",
      "J2",
    );
    const baselineGap = baselineW1.minX - baselineJ1.maxX;
    const spacedGap = spacedW1.minX - spacedJ1.maxX;
    assert.ok(Math.abs(spacedGap / baselineGap - 3) < 0.05);
    assert.deepEqual(
      [spacedJ1.minY, spacedJ1.maxY, spacedW1.minY, spacedW1.maxY],
      [baselineJ1.minY, baselineJ1.maxY, baselineW1.minY, baselineW1.maxY],
    );
    assert.ok(svgViewBox(svg)[2] > svgViewBox(baselineSvg)[2]);
    assert.equal(svgViewBox(svg)[3], svgViewBox(baselineSvg)[3]);
    assert.ok(shieldEdge.minX >= spacedJ1.maxX - 0.01);
    assert.ok(shieldEdge.maxX <= spacedW1.minX + 0.01);
    assert.ok(rightShieldEdge.minX >= bothEndW1.maxX - 0.01);
    assert.ok(rightShieldEdge.maxX <= bothEndJ2.minX + 0.01);
    svg = svg.split(imagePath).join(imageDataUrl);
    assert.match(svg, /<svg\b/);
    const boldLabels = [...svg.matchAll(/<text\b[^>]*font-weight="bold"[^>]*>([^<]*)<\/text>/g)]
      .map((match) => match[1]);
    assert.deepEqual(boldLabels.sort(), ["Additional components", "Additional components", "J1", "J2", "W1"]);
    const reportSvg = prepareHarnessDiagramSvg(model.createEmptyProject(), svg);
    assert.match(reportSvg, /<text\b[^>]*font-weight="bold"[^>]*>W1<\/text>/);
    assert.match(svg, /data:image\/png;base64/);
    assert.match(svg, /#0066ff/);
    assert.match(svg, /#ffffff/);
    assert.match(svg, /id="wireform&#45;member&#45;57_31&#45;1&#45;1"/);
    assert.match(svg, /id="wireform&#45;member&#45;57_31&#45;2&#45;1"/);

    const project = model.createEmptyProject("Runtime annotation test");
    const bundle = model.makeComponent("bundle", 2, "runtime-bundle");
    bundle.designator = "W1";
    bundle.colors = ["BUWH", "WHBU"];
    project.components.push(bundle);
    project.twistedPairs.push({
      id: "runtime-pair",
      designator: "TP1",
      members: [
        twistedPair.bundleConductorMember(bundle.id, bundle.conductorIds[0]),
        twistedPair.bundleConductorMember(bundle.id, bundle.conductorIds[1]),
      ],
      twistDirection: "unspecified",
    });
    const markerGeometry = getTwistedPairAnnotationGeometry(
      project.twistedPairs[0],
      svg,
      project,
    );
    assert.equal(markerGeometry.markers.length, 2);
    assert.ok(markerGeometry.markers.every((marker) => marker.source === "conductor"));
    assert.equal(
      new Set(markerGeometry.markers.map((marker) => `${marker.point.x},${marker.point.y}`)).size,
      2,
    );
    const annotatedSvg = prepareHarnessDiagramSvg(project, svg);
    assert.equal(
      (annotatedSvg.match(/class="wireform-twisted-pair-marker"/g) ?? []).length,
      2,
    );
    assert.equal((annotatedSvg.match(/>TP1<\/text>/g) ?? []).length, 2);
    assert.match(annotatedSvg, /stroke="#0066ff"/);
    assert.match(annotatedSvg, /stroke="#ffffff"/);

    pythonDocument.destroy?.();
  },
);
