import { isUuidV4 } from "./uuid.ts";

export const REVISION_LENGTH = 160;
export const REVISION_DESCRIPTION_LENGTH = 4_000;
export const REVISION_PERSON_LENGTH = 500;

export interface RevisionHistoryFields {
  revision: string;
  date: string;
  description: string;
  author?: string;
  approvedBy?: string;
}

export interface RevisionHistoryEntry extends RevisionHistoryFields {
  id: string;
}

export interface RevisionHistoryState {
  revision: string;
  revisionHistory: RevisionHistoryEntry[];
}

export type RevisionHistoryChange =
  | { type: "add"; fields: RevisionHistoryFields; makeCurrent: boolean }
  | { type: "edit"; id: string; fields: RevisionHistoryFields }
  | { type: "delete"; id: string }
  | { type: "set-current"; id: string }
  | { type: "move"; id: string; direction: -1 | 1 };

function readText(value: unknown, label: string, limit: number, required = false, trim = true) {
  if (value !== undefined && typeof value !== "string") throw new Error(`${label} must be text.`);
  const raw = value ?? "";
  if (required && !raw.trim()) throw new Error(`${label} is required.`);
  const result = trim ? raw.trim() : raw;
  if (result.length > limit) throw new Error(`${label} must be at most ${limit} characters.`);
  return result;
}

function readRevisionFields(source: Record<string, unknown> | RevisionHistoryFields): RevisionHistoryFields {
  const revision = readText(source.revision, "Revision", REVISION_LENGTH, true);
  const date = source.date;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000")) {
    throw new Error("Enter a revision date in YYYY-MM-DD format.");
  }
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error("Enter a valid revision date.");
  }
  const description = readText(source.description, "Description", REVISION_DESCRIPTION_LENGTH, true, false);
  const author = readText(source.author, "Author", REVISION_PERSON_LENGTH);
  const approvedBy = readText(source.approvedBy, "Approved by", REVISION_PERSON_LENGTH);
  return { revision, date, description, ...(author ? { author } : {}), ...(approvedBy ? { approvedBy } : {}) };
}

function duplicateRevision(revision: string) {
  return new Error(`Revision “${revision}” is already in the history.`);
}

export function normalizeRevisionHistory(value: unknown): RevisionHistoryEntry[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("Revision history must be a list of entries.");
  const ids = new Set<string>();
  const revisions = new Set<string>();
  return value.map((entry: unknown, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`Revision history entry ${index + 1} is malformed.`);
    }
    const source = entry as Record<string, unknown>;
    const { id } = source;
    if (!isUuidV4(id) || ids.has(id)) throw new Error("Revision history entries require unique UUIDs.");
    const fields = readRevisionFields(source);
    if (revisions.has(fields.revision)) throw duplicateRevision(fields.revision);
    ids.add(id);
    revisions.add(fields.revision);
    return { id, ...fields };
  });
}

export function localRevisionDate(now = new Date()) {
  const year = String(now.getFullYear()).padStart(4, "0");
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function incrementRevision(revision: string): string {
  if (/^\d+$/.test(revision)) return String(BigInt(revision) + BigInt(1)).padStart(revision.length, "0");
  if (!/^(?:[A-Z]+|[a-z]+)$/.test(revision)) return "";
  const base = revision === revision.toUpperCase() ? 65 : 97;
  const letters = revision.split("");
  for (let index = letters.length - 1; index >= 0; index--) {
    const code = letters[index].charCodeAt(0);
    if (code < base + 25) {
      letters[index] = String.fromCharCode(code + 1);
      return letters.join("");
    }
    letters[index] = String.fromCharCode(base);
  }
  return String.fromCharCode(base) + letters.join("");
}

export function suggestNextRevision({ revision, revisionHistory }: RevisionHistoryState) {
  const basis = revision.trim() || revisionHistory[0]?.revision;
  const existing = new Set(revisionHistory.map(entry => entry.revision));
  let suggestion = basis ? incrementRevision(basis) : "A";
  while (suggestion && existing.has(suggestion)) suggestion = incrementRevision(suggestion);
  return suggestion.length <= REVISION_LENGTH ? suggestion : "";
}

export function isCurrentRevision(entry: RevisionHistoryEntry, revision: string) {
  return entry.revision === revision.trim();
}

/** Compute both history and metadata together so a revision edit is one undoable change. */
export function applyRevisionHistoryChange(state: RevisionHistoryState, change: RevisionHistoryChange): RevisionHistoryState {
  const history = state.revisionHistory;
  const index = change.type === "add" ? -1 : history.findIndex(entry => entry.id === change.id);
  if (change.type !== "add" && index < 0) throw new Error("This revision entry no longer exists.");
  const entry = history[index];
  if (change.type === "set-current") {
    return isCurrentRevision(entry, state.revision) ? state : { revision: entry.revision, revisionHistory: history };
  }
  if (change.type === "move") {
    const destination = index + change.direction;
    if (destination < 0 || destination >= history.length) return state;
    const reordered = [...history];
    [reordered[index], reordered[destination]] = [reordered[destination], reordered[index]];
    return { revision: state.revision, revisionHistory: reordered };
  }
  if (change.type === "delete") {
    return { revision: state.revision, revisionHistory: history.filter(item => item.id !== entry.id) };
  }
  const fields = readRevisionFields(change.fields);
  if (history.some((item, position) => position !== index && item.revision === fields.revision)) {
    throw duplicateRevision(fields.revision);
  }
  if (change.type === "add") {
    const added = { id: crypto.randomUUID(), ...fields };
    const insertAt = history.findIndex(item => item.date <= added.date);
    const reordered = [...history];
    reordered.splice(insertAt < 0 ? history.length : insertAt, 0, added);
    return { revision: change.makeCurrent ? added.revision : state.revision, revisionHistory: reordered };
  }
  const edited = { id: entry.id, ...fields };
  if (fields.revision === entry.revision && fields.date === entry.date &&
    fields.description === entry.description && fields.author === entry.author &&
    fields.approvedBy === entry.approvedBy) return state;
  const rewritesCurrent = fields.revision !== entry.revision && isCurrentRevision(entry, state.revision);
  return {
    revision: rewritesCurrent ? fields.revision : state.revision,
    revisionHistory: history.map((item, position) => position === index ? edited : item),
  };
}
