import type { Point } from "./workspace-bounds.ts";

export const TOPOLOGY_NOTE_COLORS = {
  yellow: "#FFF1AA", blue: "#D8EDFF", green: "#DDF3D3", pink: "#FFDEEC",
} as const;
export const TOPOLOGY_NOTE_DEFAULT_FONT_SIZE = 14;
export const TOPOLOGY_NOTE_MIN_FONT_SIZE = 10;
export const TOPOLOGY_NOTE_MAX_FONT_SIZE = 32;
export const TOPOLOGY_NOTE_MIN_WIDTH = 100;
export const TOPOLOGY_NOTE_MAX_WIDTH = 400;
export const TOPOLOGY_NOTE_MAX_TEXT = 10_000;
export const TOPOLOGY_NOTE_LIMIT = 500;
export const TOPOLOGY_NOTE_COORDINATE_LIMIT = 1_000_000;

/** Editor-only world-space annotation. Width/height are always derived by the browser. */
export interface TopologyStickyNote {
  id: string; text: string; x: number; y: number; fontSize: number; color: keyof typeof TOPOLOGY_NOTE_COLORS;
}
export function topologyNotePosition(point: Point): Point {
  const coordinate = (value: number) => Number(Math.max(-TOPOLOGY_NOTE_COORDINATE_LIMIT, Math.min(TOPOLOGY_NOTE_COORDINATE_LIMIT, value)).toFixed(6));
  return { x: coordinate(point.x), y: coordinate(point.y) };
}
export function createTopologyNote(id: string, point: Point): TopologyStickyNote {
  return { id, text: "", ...topologyNotePosition(point), fontSize: TOPOLOGY_NOTE_DEFAULT_FONT_SIZE, color: "yellow" };
}
export function duplicateTopologyNote(note: TopologyStickyNote, id: string): TopologyStickyNote {
  return { ...note, id, ...topologyNotePosition({ x: note.x + 25, y: note.y + 25 }) };
}

/** Reject malformed annotation data rather than silently discarding an engineering reference. */
export function normalizeTopologyNotes(value: unknown, newId: () => string): TopologyStickyNote[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > TOPOLOGY_NOTE_LIMIT) throw new Error(`Topology sticky notes must be an array of at most ${TOPOLOGY_NOTE_LIMIT} notes.`);
  const ids = new Set<string>();
  return value.map((entry, index) => {
    const label = `Topology sticky note ${index + 1}`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error(`${label} is malformed.`);
    const source = entry as Record<string, unknown>;
    if (typeof source.text !== "string" || source.text.length > TOPOLOGY_NOTE_MAX_TEXT) throw new Error(`${label} text must be plain text of at most ${TOPOLOGY_NOTE_MAX_TEXT} characters.`);
    const validCoordinate = (coordinate: unknown): coordinate is number => typeof coordinate === "number" && Number.isFinite(coordinate) && Math.abs(coordinate) <= TOPOLOGY_NOTE_COORDINATE_LIMIT;
    if (!validCoordinate(source.x) || !validCoordinate(source.y)) throw new Error(`${label} needs finite world coordinates within the supported workspace range.`);
    if (typeof source.fontSize !== "number" || !Number.isFinite(source.fontSize) || source.fontSize < TOPOLOGY_NOTE_MIN_FONT_SIZE || source.fontSize > TOPOLOGY_NOTE_MAX_FONT_SIZE) throw new Error(`${label} font size must be between 10 and 32 px.`);
    if (typeof source.color !== "string" || !Object.hasOwn(TOPOLOGY_NOTE_COLORS, source.color)) throw new Error(`${label} has an unsupported color.`);
    let id = typeof source.id === "string" ? source.id.trim().slice(0, 240) : "";
    if (!id || ids.has(id)) id = newId();
    ids.add(id);
    return { id, text: source.text, x: source.x, y: source.y, fontSize: source.fontSize, color: source.color as TopologyStickyNote["color"] };
  });
}
export function validateTopologyNotes(notes: TopologyStickyNote[] | undefined) {
  normalizeTopologyNotes(notes, () => { throw new Error("Topology sticky notes require unique stable IDs."); });
}
