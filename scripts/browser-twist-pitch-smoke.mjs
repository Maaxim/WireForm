import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createEmptyProject, makeComponent, serializeProjectFile } from "../app/model.ts";
import { createTwistedPair, bundleConductorMember, wireMember } from "../app/twisted-pair.ts";

export async function runTwistPitchChecks({
  evaluate, click, load, saved, readProject, waitFor, setValue, openEditor, tab, begin, save, flush, output, exceptions,
}) {
  const project = createEmptyProject(`Twist pitch verification ${Date.now()}`);
  const wires = [1, 2, 3].map(index => makeComponent("wire", index, `wire-${index}`));
  const bundle = makeComponent("bundle", 4, "bundle");
  bundle.designator = "B1";
  project.components = [...wires, bundle];
  const standalone = createTwistedPair(project, wires.slice(0, 2).map(wire => wireMember(wire.id)));
  project.twistedPairs.push({ ...standalone, twistPitchMm: 15 });
  const bundled = createTwistedPair(project, bundle.conductorIds.slice(0, 2).map(id => bundleConductorMember(bundle.id, id)));
  project.twistedPairs.push({ ...bundled, twistPitchMm: 60 });
  const path = join(output, "twist-pitch.wireform.json");
  await writeFile(path, serializeProjectFile(project));
  await load(path);

  const clickText = async (container, label) => {
    assert.ok(await evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(container + " button")})).some(button => {
      if (button.textContent.trim() !== ${JSON.stringify(label)} || button.disabled) return false;
      button.click();
      return true;
    })`), label);
    await flush();
  };
  const pitches = async () => (await readProject()).twistedPairs.map(pair => pair.twistPitchMm);
  const cells = (selector = "") => evaluate(`[...document.querySelectorAll('td[data-property="twistPitchMm"]${selector}')].map(cell => cell.textContent.trim())`);
  await click('[data-testid="node-W1"]');
  await openEditor();
  await tab("Conductors");
  assert.deepEqual(await cells('[data-component-id="wire-2"]'), ["15"]);
  assert.ok(await evaluate(`document.querySelector('td[data-property="twistPitchMm"][data-component-id="wire-3"]').getAttribute('aria-readonly') === 'true'`));
  await begin("wire-1", "twistPitchMm");
  const singleInput = '.property-cell-editor [aria-label="Numeric value"]';
  await setValue(singleInput, "0");
  assert.equal(await evaluate(`document.querySelector('${singleInput}').getAttribute('aria-invalid')`), "true");
  await click('.property-cell-editor button[type="submit"]');
  assert.deepEqual(await pitches(), [15, 60]);
  await setValue(singleInput, "21.875");
  await save();
  await saved();
  assert.deepEqual(await cells('[data-component-id="wire-2"]'), ["21.875"]);
  await click('[aria-label="Close Property Editor"]');
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('.inspector-panel label'))
    .find(label => label.textContent.includes('Twist pitch'))?.querySelector('input').value`), "21.875");

  await openEditor();
  await tab("Conductors");
  await click('.property-editor-table thead input[type="checkbox"]');
  const start = () => clickText(".property-selection-toolbar", "Edit Selected");
  const action = '[aria-label="Action for Twist pitch (mm)"]';
  const apply = async () => {
    await clickText(".property-bulk-modal", "Preview Changes");
    const labels = await evaluate(`[...document.querySelectorAll('.property-preview-table tbody tr')].map(row => row.cells[0].textContent)`);
    assert.deepEqual(labels.sort(), ["TP1", "TP2"]);
    await clickText(".property-bulk-modal", "Apply 2 Changes");
    await saved();
  };
  await start();
  await setValue(action, "set");
  await setValue('[data-bulk-property="twistPitchMm"] [aria-label="Numeric value"]', "42.125");
  await apply();
  assert.deepEqual(await pitches(), [42.125, 42.125]);
  await click('[aria-label="Undo property change"]');
  await saved();
  assert.deepEqual(await pitches(), [21.875, 60]);
  await click('[aria-label="Redo property change"]');
  await saved();
  assert.deepEqual(await pitches(), [42.125, 42.125]);
  await start();
  await setValue(action, "clear");
  await apply();
  assert.deepEqual(await pitches(), [undefined, undefined]);
  await click('[aria-label="Undo property change"]');
  await saved();
  assert.deepEqual(await pitches(), [42.125, 42.125]);
  await click('[aria-label="Close Property Editor"]');
  await click('[aria-label="Report export options"]');
  await clickText(".report-export-settings", "Preview PDF");
  await waitFor(`document.querySelector('[data-testid="pdf-report-preview"] [data-page="1"] canvas')?.dataset.rendered === 'true'`, "PDF preview draws the updated report");
  assert.deepEqual(exceptions, []);
  console.log("Twist pitch cell editing, shared bulk changes, undo/redo, and PDF preview verified.");
}
