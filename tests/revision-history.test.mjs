import assert from "node:assert/strict";
import test from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { buildBomRows, serializeBomCsv } from "../app/bom.ts";
import { buildHarnessReportModel, renderHarnessReportHtml } from "../app/html-report.ts";
import { cloneProject, createEmptyProject, isUuidV4, normalizeProject, parseProjectFile, serializeProjectFile } from "../app/model.ts";
import { buildOnshapeCableWireExport, serializeOnshapeCableWireCsv } from "../app/onshape-export.ts";
import { buildHarnessPdfDocument, generateHarnessPdf, getPdfTableContentWidth } from "../app/pdf-report.ts";
import { shouldIncludeRevisionHistory } from "../app/report-export-options.ts";
import { applyRevisionHistoryChange, localRevisionDate, suggestNextRevision } from "../app/revision-history.ts";
import { purchasedAssemblyFixture } from "./fixtures/purchased-assemblies.mjs";

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 300"><path d="M5 5 L1590 290"/></svg>';
const fields = (revision, overrides = {}) => ({ revision, date: "2026-12-09", description: "Engineering change", ...overrides });
const change = (project, action) => Object.assign(project, applyRevisionHistoryChange(project, action));
const add = (project, revision, overrides, makeCurrent = true) => change(project, {
  type: "add", fields: fields(revision, overrides), makeCurrent,
});
const order = (project) => project.revisionHistory.map(entry => entry.revision);
const reportOf = (project) => buildHarnessReportModel(project, svg);
const htmlSection = (html) => html.match(/<section class="report-section" id="revision-history">[\s\S]+?<\/section>/)?.[0];
const pdfSection = (definition) => {
  const index = definition.content.findIndex(node => node.text === "Revision History");
  return index < 0 ? undefined : definition.content[index + 1].table;
};

test("legacy and new harnesses have an empty history without inferring entries from metadata", () => {
  const legacy = createEmptyProject("Old harness");
  assert.deepEqual(legacy.revisionHistory, []);
  legacy.schemaVersion = 4;
  legacy.revision = "01";
  delete legacy.revisionHistory;
  const restored = parseProjectFile(JSON.stringify(legacy)).project;
  assert.deepEqual(restored.revisionHistory, []);
  assert.equal(restored.revision, "01");
  assert.equal(shouldIncludeRevisionHistory(), true);
  assert.equal(htmlSection(renderHarnessReportHtml(reportOf(restored))), undefined);
  assert.equal(pdfSection(buildHarnessPdfDocument(reportOf(restored))), undefined);
});

test("next-revision suggestions handle alphabetic rollover, zero padding, custom conventions, and collisions", () => {
  const project = createEmptyProject();
  for (const [current, next] of [["A", "B"], ["Z", "AA"], ["AZ", "BA"], ["zz", "aaa"],
    ["01", "02"], ["0099", "0100"], ["9007199254740999", "9007199254741000"], ["REL-12β", ""], ["", "A"]]) {
    project.revision = current;
    assert.equal(suggestNextRevision(project), next);
  }
  project.revision = "01";
  add(project, "02", {}, false);
  assert.equal(suggestNextRevision(project), "03");
  assert.equal(localRevisionDate(new Date(2026, 11, 9, 0, 5)), "2026-12-09");
});

test("entries are validated before editing or saving and duplicates cannot enter via native JSON", () => {
  const project = createEmptyProject();
  add(project, "01");
  const before = cloneProject(project);
  for (const [revision, overrides, message] of [
    [" 01 ", {}, /already in the history/],
    ["", {}, /Revision is required/],
    ["02", { description: " \n " }, /Description is required/],
    ["02", { date: "" }, /revision date/],
    ["02", { date: "2026-02-29" }, /valid revision date/],
    ["02", { date: "2024-02-30" }, /valid revision date/],
    ["02", { date: "2026-2-01" }, /YYYY-MM-DD/],
  ]) assert.throws(() => add(project, revision, overrides), message);
  assert.deepEqual(project, before);
  const invalid = cloneProject(project);
  invalid.revisionHistory.push({ ...invalid.revisionHistory[0], id: crypto.randomUUID() });
  assert.throws(() => normalizeProject(invalid), /already in the history/);
  assert.throws(() => serializeProjectFile(invalid), /already in the history/);
  invalid.revisionHistory[1] = { ...invalid.revisionHistory[1], revision: "02", id: invalid.revisionHistory[0].id };
  assert.throws(() => parseProjectFile(JSON.stringify(invalid)), /unique UUIDs/);
  invalid.revisionHistory[0].id = "unstable-id";
  assert.throws(() => normalizeProject(invalid), /unique UUIDs/);
});

test("edit, selection, deletion, and direct metadata changes use one current revision value", () => {
  const project = createEmptyProject();
  add(project, "01");
  add(project, "prototype 2β", { date: "2024-02-29" }, false);
  assert.equal(project.revision, "01");
  const id = project.revisionHistory[0].id;
  const other = project.revisionHistory[1].id;
  assert.throws(() => change(project, { type: "edit", id, fields: fields("prototype 2β") }), /already in the history/);
  change(project, { type: "edit", id, fields: fields("002") });
  assert.equal(project.revision, "002");
  assert.equal(project.revisionHistory[0].id, id);
  change(project, { type: "set-current", id: other });
  assert.equal(project.revision, "prototype 2β");
  change(project, { type: "delete", id: other });
  assert.equal(project.revision, "prototype 2β");
  assert.equal(reportOf(project).revisionHistory[0].current, false);
  project.revision = "002";
  assert.equal(reportOf(project).revisionHistory[0].current, true);
  project.revision = "Manual metadata only";
  assert.deepEqual(order(project), ["002"]);
  assert.equal(reportOf(project).revisionHistory[0].current, false);
  assert.strictEqual(applyRevisionHistoryChange(project, { type: "edit", id, fields: fields("002") }), project);
});

test("new entries default to descending date and manual ordering and UUIDs survive save, clone, and load", () => {
  const project = createEmptyProject();
  add(project, "009", { description: "Notes <&>\nZürich Ω", author: "François" });
  add(project, "008", { date: "2026-12-01", author: " " }, false);
  add(project, "010", { approvedBy: "Gerätebau" });
  assert.deepEqual(order(project), ["010", "009", "008"]);
  assert.equal(project.revision, "010");
  change(project, { type: "move", id: project.revisionHistory[2].id, direction: -1 });
  assert.deepEqual(order(project), ["010", "008", "009"]);
  const snapshot = cloneProject(project);
  const restored = parseProjectFile(serializeProjectFile(project)).project;
  assert.deepEqual(restored, project);
  assert.deepEqual(snapshot, restored);
  assert.notStrictEqual(snapshot.revisionHistory, project.revisionHistory);
  assert.equal(new Set(restored.revisionHistory.map(row => row.id)).size, 3);
  assert.ok(restored.revisionHistory.every(row => isUuidV4(row.id)));
  assert.equal(restored.revisionHistory[1].author, undefined);
});

test("HTML and PDF share report rows, optional columns, current formatting, ordering and inclusion", () => {
  const project = createEmptyProject("Revision formatting");
  add(project, "01", { description: "<script> & Δ\nSecond line" });
  add(project, "02", { date: "2026-12-10" }, false);
  const model = reportOf(project);
  const html = renderHarnessReportHtml(model);
  const section = htmlSection(html);
  assert.ok(section);
  assert.match(section, /<strong>[^<]*<span class="report-revision-identifier">01<\/span><\/strong>/);
  assert.match(section, /&lt;script&gt; &amp; Δ\nSecond line/);
  assert.doesNotMatch(section, />Author<|>Approved by<|Actions/);
  assert.ok(html.indexOf('id="revision-history"') > html.indexOf("</header>"));
  assert.ok(html.indexOf('id="revision-history"') < html.indexOf('id="diagram"'));
  assert.ok(section.indexOf(">02</span>") < section.indexOf(">01</span>"));
  const pdf = buildHarnessPdfDocument(model);
  const table = pdfSection(pdf);
  assert.deepEqual(table.body[0].map(cell => cell.text), ["Rev.", "Date", "Description"]);
  assert.equal(table.body[1][0].text, "02");
  assert.equal(table.body[1][0].bold, undefined);
  assert.equal(table.body[2][0].bold, true);
  assert.equal(table.body[2][1].noWrap, true);
  assert.equal(table.body[2][2].text, "<script> & Δ\nSecond line");
  assert.equal(table.headerRows, 1);
  assert.ok(table.widths[2] > table.widths[0] + table.widths[1]);
  assert.ok(Math.abs(table.widths.reduce((sum, width) => sum + width, 0) - getPdfTableContentWidth(3)) < 0.02);
  const diagram = pdf.content.find(node => node.text === "Harness Diagram");
  assert.equal(diagram.pageOrientation, "landscape");
  assert.ok(pdf.content.indexOf(pdf.content.find(node => node.text === "Revision History")) < pdf.content.indexOf(diagram));

  for (const [optional, label] of [["author", "Author"], ["approvedBy", "Approved by"]]) {
    project.revisionHistory[0][optional] = "Zürich";
    const updated = reportOf(project);
    assert.match(htmlSection(renderHarnessReportHtml(updated)), new RegExp(`>${label}<`));
    assert.deepEqual(pdfSection(buildHarnessPdfDocument(updated)).body[0].map(cell => cell.text), ["Rev.", "Date", "Description", label]);
    delete project.revisionHistory[0][optional];
  }
  const excluded = { includeRevisionHistory: false, includeHarnessSchematic: true };
  const noHistory = { ...model, revisionHistory: [] };
  assert.equal(renderHarnessReportHtml(model, excluded), renderHarnessReportHtml(noHistory, excluded));
  assert.deepEqual(buildHarnessPdfDocument(model, excluded).content, buildHarnessPdfDocument(noHistory, excluded).content);
  assert.match(renderHarnessReportHtml(model, excluded), /id="harness-schematic"/);
  assert.ok(buildHarnessPdfDocument(model, excluded).content.some(node => node.text === "Harness Schematic"));
});

test("revision history does not affect BOM or Onshape exports", () => {
  const project = purchasedAssemblyFixture("cable", false);
  const before = [
    serializeBomCsv(buildBomRows(project)),
    serializeOnshapeCableWireCsv(buildOnshapeCableWireExport(project).rows),
  ];
  add(project, "01", { description: "NON-EXPORT-HISTORY", author: "Author Only" });
  assert.deepEqual([
    serializeBomCsv(buildBomRows(project)),
    serializeOnshapeCableWireCsv(buildOnshapeCableWireExport(project).rows),
  ], before);
});

test("the generated PDF starts revision history on page one and repeats headers across long histories", async () => {
  const project = createEmptyProject("Revision pagination");
  const longToken = "Q".repeat(900);
  const lines = Array.from({ length: 125 }, (_, index) => `CHANGE-LINE-${String(index + 1).padStart(3, "0")} – geprüft`);
  for (let index = 80; index >= 1; index--) {
    add(project, String(index).padStart(3, "0"), {
      date: index === 1 ? "2026-12-10" : "2026-12-09",
      description: index === 1 ? lines.join("\n") : `RELEASE-RECORD-${String(index).padStart(3, "0")}\n${index === 80 ? longToken : "Installation check"}`,
      author: index === 1 ? "Félix" : "",
      approvedBy: index === 1 ? "Müller" : "",
    });
  }
  const generated = await generateHarnessPdf(reportOf(project));
  const task = getDocument({ data: new Uint8Array(await generated.blob.arrayBuffer()), isEvalSupported: false });
  try {
    const pdf = await task.promise;
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });
      const items = (await page.getTextContent()).items;
      const text = items.map(item => item.str).join(" ").replace(/\s+/g, " ");
      pages.push({ text, width, height });
      if (!/CHANGE-LINE|RELEASE-RECORD|Q{5}/.test(text)) continue;
      assert.match(text, /Rev\. Date Description Author Approved by/);
      assert.ok(height > width);
      for (const item of items.filter(item => /CHANGE-LINE|RELEASE-RECORD|Q{5}/.test(item.str))) {
        assert.ok(item.transform[4] >= 42 && item.transform[4] + item.width <= width - 42);
        assert.ok(item.transform[5] >= 43, "history content clears the page footer");
      }
    }
    assert.match(pages[0].text, /Revision History.*CHANGE-LINE-001/);
    const historyPages = pages.filter(page => /CHANGE-LINE|RELEASE-RECORD|Q{5}/.test(page.text));
    assert.ok(historyPages.length >= 4);
    assert.equal(pages.findIndex(page => page.text.includes("Harness Diagram")), historyPages.length);
    assert.ok(pages[historyPages.length].width > pages[historyPages.length].height);
    const allText = historyPages.map(page => page.text).join(" ");
    for (const line of lines) assert.ok(allText.includes(line), line);
    assert.ok(allText.replace(/\s+/g, "").includes(longToken));
    assert.deepEqual(allText.match(/RELEASE-RECORD-\d{3}/g),
      Array.from({ length: 79 }, (_, index) => `RELEASE-RECORD-${String(index + 2).padStart(3, "0")}`));
  } finally { await task.destroy(); }
});
