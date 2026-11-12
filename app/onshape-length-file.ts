import { parseLengthMillimeters } from "./length.ts";
import { parseWireColor, WIRE_COLOR_OPTIONS } from "./wire-colors.ts";

export const MAX_ONSHAPE_LENGTH_FILE_BYTES = 5 * 1024 * 1024;
export interface OnshapeLengthRecord {
  key: string; rowNumber: number; kind: "parent" | "conductor"; identifier: string; parentKey?: string;
  from: string; to: string; length: string; lengthMm?: string; color: string; diameter: string; bendRadius: string;
  original: Readonly<Record<string, string>>; errors: string[];
}
export interface OnshapeLengthFile {
  records: OnshapeLengthRecord[]; harnessRows: number[]; headers: string[]; delimiter: string;
}
export const cleanOnshapeText = (value: string) => value.replace(/\p{Cf}/gu, "").trim();

/** Quoted CSV/TSV, including embedded newlines and escaped quotes. Retains physical source line numbers. */
function delimitedRows(text: string, delimiter: string) {
  const rows: Array<{ cells: string[]; line: number }> = [];
  let cells: string[] = [], cell = "", quoted = false, closed = false, line = 1, start = 1;
  const finishCell = () => { cells.push(cell); cell = ""; closed = false; };
  const finishRow = () => { finishCell(); if (cells.some(value => value.trim())) rows.push({ cells, line: start }); cells = []; start = line + 1; };
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"') { if (text[index + 1] === '"') { cell += '"'; index++; } else { quoted = false; closed = true; } }
      else { cell += char; if (char === "\n" || char === "\r" && text[index + 1] !== "\n") line++; }
    } else if (char === '"' && !cell.trim() && !closed) { cell = ""; quoted = true; }
    else if (char === delimiter) finishCell();
    else if (char === "\r" || char === "\n") {
      if (char === "\r" && text[index + 1] === "\n") index++;
      finishRow(); line++; start = line;
    } else if (closed && char.trim()) throw new Error(`Row ${line}: unexpected text after a quoted field.`);
    else if (!closed) cell += char;
  }
  if (quoted) throw new Error(`Row ${start}: unterminated quoted field.`);
  if (cell || cells.length) finishRow();
  if (rows.length > 10001) throw new Error("Onshape length files may contain at most 10,000 data rows.");
  return rows;
}

export function parseOnshapeLengthFile(source: string): OnshapeLengthFile {
  if (new TextEncoder().encode(source).length > MAX_ONSHAPE_LENGTH_FILE_BYTES) throw new Error("Onshape length files must be 5 MB or smaller.");
  const text = source.replace(/^\uFEFF/, ""), firstLine = text.split(/\r\n|\r|\n/).find(line => line.trim()) ?? "";
  const delimiter = firstLine.includes("\t") ? "\t" : ",", rows = delimitedRows(text, delimiter);
  if (!rows.length) throw new Error("The Onshape length file is empty.");
  const headers = rows[0].cells.map(cleanOnshapeText), normalized = headers.map(header => header.toLowerCase());
  for (const required of ["id", "from", "to", "length"]) {
    if (normalized.filter(header => header === required).length !== 1) throw new Error(`The file must contain exactly one ${required} column.`);
  }
  if (new Set(normalized).size !== normalized.length) throw new Error("The file contains duplicate column headings.");
  const records: OnshapeLengthRecord[] = [], harnessRows: number[] = [];
  let parentKey: string | undefined;
  for (const row of rows.slice(1)) {
    const original = Object.fromEntries(headers.map((header, index) => [header, row.cells[index] ?? ""]));
    const get = (name: string) => cleanOnshapeText(row.cells[normalized.indexOf(name)] ?? "");
    const id = get("id").replace(/^[\s↳→└├─│]+/u, "");
    if (/^harness\s*:/i.test(id)) { parentKey = undefined; harnessRows.push(row.line); continue; }
    const kind = /^cable\s*:/i.test(id) ? "parent" : "conductor", key = `row:${row.line}`;
    const record: OnshapeLengthRecord = { key, rowNumber: row.line, kind, identifier: id.replace(/^(?:cable|wire)\s*:\s*/i, ""),
      ...(kind === "conductor" && parentKey ? { parentKey } : {}), from: get("from"), to: get("to"), length: get("length"),
      lengthMm: parseLengthMillimeters(get("length")), color: get("color"), diameter: get("diameter"), bendRadius: get("bend radius"), original, errors: [] };
    if (row.cells.length !== headers.length) record.errors.push(`Row has ${row.cells.length} fields; expected ${headers.length}.`);
    records.push(record); if (kind === "parent") parentKey = key;
  }
  if (!records.length) throw new Error("The file contains no cable or conductor records.");
  return { records, harnessRows, headers, delimiter };
}

export function positiveDecimal(value: string): string | undefined {
  if (!/^\d+(?:\.\d+)?$/.test(value.trim()) || !Number.isFinite(Number(value)) || Number(value) <= 0) return undefined;
  const [whole, fraction = ""] = value.trim().split(".");
  const integer = whole.replace(/^0+(?=\d)/, ""), decimal = fraction.replace(/0+$/, "");
  return decimal ? `${integer}.${decimal}` : integer;
}
/** Integer decimal arithmetic: ceiling never rounds a value down or accumulates binary drift. */
export function roundLengthUpMm(length: string, increment: string): string {
  const value = positiveDecimal(length), step = positiveDecimal(increment);
  if (!value || !step) throw new Error("Length and rounding increment must be positive finite decimal values in mm.");
  const places = Math.max(value.split(".")[1]?.length ?? 0, step.split(".")[1]?.length ?? 0);
  const scaled = (number: string) => { const [whole, fraction = ""] = number.split("."); return BigInt(whole + fraction.padEnd(places, "0")); };
  const divisor = scaled(step), integer = ((scaled(value) + divisor - BigInt(1)) / divisor * divisor).toString().padStart(places + 1, "0");
  return positiveDecimal(places ? `${integer.slice(0, -places)}.${integer.slice(-places)}` : integer)!;
}

export const LENGTH_ALLOWANCE_PERCENTAGES = [0, 5, 10, 15, 20] as const;
export type LengthAllowancePercent = typeof LENGTH_ALLOWANCE_PERCENTAGES[number];
export const isLengthAllowancePercent = (value: unknown): value is LengthAllowancePercent => LENGTH_ALLOWANCE_PERCENTAGES.some(percent => percent === value);

/** Exact decimal multiplication, followed by the same ceiling used by the importer. */
export function applyLengthAllowanceMm(base: string, percent: LengthAllowancePercent, increment: string) {
  const value = positiveDecimal(base);
  if (!value || !isLengthAllowancePercent(percent)) throw new Error("Use a valid length and an allowance of 0, 5, 10, 15 or 20 percent.");
  const [whole, fraction = ""] = value.split("."), places = fraction.length + 2;
  const product = (BigInt(whole + fraction) * BigInt(100 + percent)).toString().padStart(places + 1, "0");
  const adjustedMm = positiveDecimal(`${product.slice(0, -places)}.${product.slice(-places)}`);
  if (!adjustedMm) throw new Error("The allowance-adjusted length must be finite.");
  return { adjustedMm, finalMm: roundLengthUpMm(adjustedMm, increment) };
}

export function compareLengthDecimals(left: string, right: string) {
  const [leftWhole, leftFraction = ""] = positiveDecimal(left)!.split(".");
  const [rightWhole, rightFraction = ""] = positiveDecimal(right)!.split(".");
  const places = Math.max(leftFraction.length, rightFraction.length);
  const a = BigInt(leftWhole + leftFraction.padEnd(places, "0")), b = BigInt(rightWhole + rightFraction.padEnd(places, "0"));
  return a < b ? -1 : a > b ? 1 : 0;
}

const namedColors = new Map(WIRE_COLOR_OPTIONS.flatMap(color => [[color.name.toLowerCase(), color.code], [color.code.toLowerCase(), color.code]]));
namedColors.set("grey", "GY"); namedColors.set("purple", "VT"); namedColors.set("vi", "VT"); namedColors.set("bl", "BU");
const abbreviations = [...namedColors].filter(([alias]) => alias.length === 2);
const concatenatedColors = new Map(abbreviations.flatMap(([primary, primaryCode]) => abbreviations.map(([secondary, secondaryCode]) => [primary + secondary, primaryCode + secondaryCode] as const)));
export function onshapeColorCode(value: string): string | undefined {
  const raw = cleanOnshapeText(value), parsed = parseWireColor(raw);
  if (parsed.supported) return parsed.code;
  const named = namedColors.get(raw.toLowerCase()); if (named) return named;
  const concatenated = concatenatedColors.get(raw.toLowerCase());
  if (concatenated && parseWireColor(concatenated).supported) return concatenated;
  const parts = raw.toLowerCase().split(/\s*[/+_-]\s*/);
  if (parts.length === 2) {
    const codes = parts.map(part => namedColors.get(part));
    if (codes.every(Boolean)) { const combined = codes.join(""); if (parseWireColor(combined).supported) return combined; }
  }
  return undefined;
}
