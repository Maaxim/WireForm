import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { serializeProjectFile } from "../app/model.ts";
import { WIREVIZ_OUTPUT_VISIBILITY_KEY } from "../app/storage.ts";
import { purchasedAssemblyFixture } from "../tests/fixtures/purchased-assemblies.mjs";

export async function runWireVizOutputChecks({ command, evaluate, click, load, saved, readProject, waitFor, setValue, flush, output, exceptions }) {
  const drawer = "#wireviz-output", option = '[aria-label="Tools"] [role="menuitemcheckbox"]';
  const schematic = '[data-testid="harness-schematic"]';
  const dimensions = () => evaluate(`(() => {
    const workspace = document.querySelector('.workspace');
    return { height: workspace.offsetHeight, separator: getComputedStyle(workspace).borderBottomWidth,
      drawerHeight: document.querySelector('${drawer}')?.offsetHeight ?? 0 };
  })()`);
  const toggle = async (enabled) => {
    await click(".tools-menu summary");
    const label = await evaluate(`document.querySelector('${option}').textContent.trim()`);
    assert.equal(label, "Show WireViz Output");
    assert.equal(await evaluate(`document.querySelector('${option}').getAttribute('aria-checked')`), String(!enabled));
    await click(option);
    await click(".tools-menu summary");
    await waitFor(`Boolean(document.querySelector('${drawer}')) === ${enabled}`, `WireViz output visibility ${enabled}`);
  };
  const preference = (clear = false) => evaluate(`new Promise((resolve, reject) => {
    const request = indexedDB.open('wireform-local-data');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('documents', '${clear ? "readwrite" : "readonly"}');
      const result = transaction.objectStore('documents').${clear ? "delete" : "get"}(${JSON.stringify(WIREVIZ_OUTPUT_VISIBILITY_KEY)});
      transaction.oncomplete = () => resolve(result.result);
      transaction.onerror = () => reject(transaction.error);
      database.close();
    };
  })`);
  const reload = async (shown) => {
    await evaluate("window.beforeOutputReload = true");
    await command("Page.reload");
    await waitFor(`!window.beforeOutputReload && document.querySelector('${option}')`, "page reload");
    await saved();
    assert.equal(await evaluate(`Boolean(document.querySelector('${drawer}'))`), shown);
    assert.equal(await evaluate(`document.querySelector('${option}').getAttribute('aria-checked')`), String(shown));
  };
  const waitForPreference = async value => {
    for (let attempt = 0; attempt < 50; attempt++) {
      if (await preference() === value) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(await preference(), value);
  };
  const tab = which => click(`${drawer} .output-tabs button:nth-of-type(${which})`);
  const openSchematic = () => click(".canvas-section:not([hidden]) .harness-view-tabs button:nth-child(2)");
  const assertTopology = async () => assert.ok(await evaluate("Boolean(document.querySelector('.canvas-section:not([hidden])'))"));

  await preference(true);
  await reload(false);
  assert.equal(await preference(), undefined, "missing preference defaults to hidden");
  const fixture = purchasedAssemblyFixture("cable", false);
  fixture.title = "WireViz output fixture";
  const fixturePath = join(output, "wireviz-output.wireform.json");
  await writeFile(fixturePath, serializeProjectFile(fixture));
  await load(fixturePath);
  const full = await dimensions();
  const availableHeight = await evaluate("innerHeight - document.querySelector('.topbar').offsetHeight");
  assert.deepEqual(full, { height: availableHeight, separator: "0px", drawerHeight: 0 });
  const original = await readProject();
  await evaluate(`window.outputAutosaves = 0;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === 'project-autosave') outputAutosaves++;
      return put.apply(this, arguments);
    };`);

  await openSchematic();
  await toggle(true);
  assert.ok(await evaluate(`Boolean(document.querySelector('${schematic}'))`));
  const shown = await dimensions();
  assert.ok(shown.drawerHeight > 0);
  assert.equal(shown.separator, "1px");
  assert.equal(shown.height + shown.drawerHeight, full.height);
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${drawer} h2, ${drawer} nav button')].map(element => element.textContent.trim())`),
    ["Output", "WireViz preview", "Generated YAML"]);
  await waitFor(`document.querySelector('${drawer} .preview-surface img')`, "WireViz preview rendered locally");
  await tab(2);
  const yaml = await evaluate("document.querySelector('.yaml-surface code').textContent");
  assert.match(yaml, /connectors:/);
  await toggle(false);
  await assertTopology();
  assert.deepEqual(await dimensions(), full);

  await openSchematic();
  await toggle(true);
  await tab(1);
  await toggle(false);
  await assertTopology();
  await openSchematic();
  await toggle(true);
  await toggle(false);
  assert.ok(await evaluate(`Boolean(document.querySelector('${schematic}'))`), "hiding an unused drawer preserves the workspace view");
  await saved();
  assert.deepEqual(await readProject(), original);
  assert.equal(await evaluate("outputAutosaves"), 0);

  await toggle(true);
  await waitForPreference(true);
  await reload(true);
  await setValue(".title-input", "Output toggle verification");
  await toggle(false);
  assert.equal(await evaluate("document.querySelector('.title-input').value"), "Output toggle verification");
  assert.ok(await evaluate("!window.dispatchEvent(new Event('beforeunload', { cancelable: true }))"), "project edit is still marked as unsaved");
  await saved();
  await waitForPreference(false);
  await reload(false);
  await assertTopology();
  assert.equal((await readProject()).title, "Output toggle verification");
  assert.equal((await readProject()).showWireVizOutput, undefined);
  for (const label of ["Export BOM CSV", "Export Onshape CSV", "Export HTML report", "Export PDF report"]) {
    assert.ok(await evaluate(`Boolean(document.querySelector('[aria-label="${label}"]:not(:disabled)'))`), label);
  }
  await click(".top-actions .primary-button");
  let downloaded;
  for (let attempt = 0; attempt < 50 && !downloaded; attempt++) {
    downloaded = await readFile(join(output, "output-toggle-verification.yml"), "utf8").catch(() => undefined);
    if (!downloaded) await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(downloaded, "YAML downloaded while the drawer was hidden");
  await toggle(true);
  await tab(2);
  assert.equal(downloaded, await evaluate("document.querySelector('.yaml-surface code').textContent"));
  await toggle(false);
  await waitForPreference(false);
  await command("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await flush();
  assert.ok(await evaluate("document.querySelector('.top-actions .primary-button').getBoundingClientRect().right <= innerWidth"),
    "Download YAML remains visible at typical laptop widths");
  assert.deepEqual(exceptions, []);
  console.log(JSON.stringify({ result: "passed", reclaimedHeight: full.height - shown.height, autosavesFromToggle: 0, output }, null, 2));
}
