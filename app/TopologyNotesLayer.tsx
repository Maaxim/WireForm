import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from "react";
import { Copy, GripHorizontal, Pencil, Trash2 } from "lucide-react";
import { createTopologyNoteId } from "./model";
import { createTopologyNote, duplicateTopologyNote, topologyNotePosition, TOPOLOGY_NOTE_COLORS, TOPOLOGY_NOTE_MIN_WIDTH, TOPOLOGY_NOTE_MAX_WIDTH,
  TOPOLOGY_NOTE_MIN_FONT_SIZE, TOPOLOGY_NOTE_MAX_FONT_SIZE, TOPOLOGY_NOTE_MAX_TEXT, TOPOLOGY_NOTE_LIMIT, type TopologyStickyNote } from "./topology-notes";
import { snapWorldPoint, type Point, type LayoutRect, type Bounds } from "./workspace-bounds";

export interface TopologyNotesHandle { add: (point: Point) => void }
interface Props {
  notes: readonly TopologyStickyNote[]; worldBounds: Bounds; gridStep: number; snap: boolean; ref?: Ref<TopologyNotesHandle>;
  screenToWorld: (point: Point) => Point;
  onChange: (notes: TopologyStickyNote[], message: string) => void;
  onSelect: () => void; onBoundsChange: (rects: LayoutRect[]) => void; onDragStateChange: (dragging: boolean) => void;
}
interface Edit { note: TopologyStickyNote; isNew: boolean }
interface NoteDrag { id: string; pointerId: number; element: HTMLElement; start: Point; origin: Point; position: Point }
const equalRect = (a: LayoutRect, b: LayoutRect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

export function TopologyNotesLayer(props: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [preview, setPreview] = useState<{ id: string; position: Point } | null>(null);
  const [sizes, setSizes] = useState<Record<string, { width: number; height: number }>>({});
  const editRef = useRef<Edit | null>(null), drag = useRef<NoteDrag | null>(null);
  const elements = useRef(new Map<string, HTMLElement>()), editor = useRef<HTMLTextAreaElement>(null);
  const latest = useRef(props), lastBounds = useRef<LayoutRect[]>([]);
  useLayoutEffect(() => { latest.current = props; });
  const choose = (id: string | null) => { setSelected(id); if (id) latest.current.onSelect(); };
  const focusNote = (id: string) => requestAnimationFrame(() => elements.current.get(id)?.focus({ preventScroll: true }));
  const setEditing = (value: Edit | null) => { editRef.current = value; setEdit(value); };
  const finishEdit = (focus = false) => {
    const current = editRef.current; if (!current) return;
    setEditing(null);
    const existing = latest.current.notes.find(note => note.id === current.note.id);
    if (current.isNew) {
      if (current.note.text.trim()) latest.current.onChange([...latest.current.notes, current.note], "Topology sticky note created.");
      else choose(null);
    } else if (existing && (existing.text !== current.note.text || existing.fontSize !== current.note.fontSize || existing.color !== current.note.color)) {
      latest.current.onChange(latest.current.notes.map(note => note.id === existing.id ? { ...note, text: current.note.text, fontSize: current.note.fontSize, color: current.note.color } : note), "Topology sticky note edited.");
    }
    if (focus && (!current.isNew || current.note.text.trim())) focusNote(current.note.id);
  };
  const cancelEdit = () => {
    const current = editRef.current; setEditing(null);
    if (current?.isNew) choose(null); else if (current) focusNote(current.note.id);
  };
  const beginEdit = (note: TopologyStickyNote) => { finishEdit(); choose(note.id); setEditing({ note: { ...note }, isNew: false }); };
  useImperativeHandle(props.ref, () => ({ add(point) {
    const pendingCreation = editRef.current?.isNew && editRef.current.note.text.trim() ? 1 : 0;
    const limitReached = latest.current.notes.length + pendingCreation >= TOPOLOGY_NOTE_LIMIT;
    finishEdit();
    if (limitReached) return;
    const anchor = { x: point.x - TOPOLOGY_NOTE_MIN_WIDTH / 2, y: point.y - 26 };
    const note = createTopologyNote(createTopologyNoteId(), latest.current.snap ? snapWorldPoint(anchor, latest.current.gridStep) : anchor);
    choose(note.id); setEditing({ note, isNew: true });
  } }));
  useLayoutEffect(() => {
    if (edit?.note.id) { editor.current?.focus({ preventScroll: true }); editor.current?.setSelectionRange(editor.current.value.length, editor.current.value.length); }
  }, [edit?.note.id]);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const target = event.target as Element | null, article = target?.closest?.("[data-topology-note]");
      if (editRef.current && article?.getAttribute("data-topology-note") !== editRef.current.note.id) finishEdit();
      if (!article) setSelected(null);
    };
    window.addEventListener("pointerdown", outside, true);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      const active = drag.current;
      if (active?.element.hasPointerCapture(active.pointerId)) active.element.releasePointerCapture(active.pointerId);
      if (active) latest.current.onDragStateChange(false);
    };
  }, []);
  const rendered = props.notes.map(note => edit?.note.id === note.id ? edit.note : note);
  if (edit?.isNew) rendered.push(edit.note);
  const positioned = rendered.map(note => preview?.id === note.id ? { ...note, ...preview.position } : note);
  useEffect(() => {
    const ids = new Set([...props.notes.map(note => note.id), ...(edit?.isNew ? [edit.note.id] : [])]);
    setSizes(current => Object.keys(current).some(id => !ids.has(id)) ? Object.fromEntries(Object.entries(current).filter(([id]) => ids.has(id))) : current);
  }, [props.notes, edit?.note.id, edit?.isNew]);
  useLayoutEffect(() => {
    const rects = positioned.flatMap(note => sizes[note.id] ? [{ x: note.x, y: note.y, ...sizes[note.id] }] : []);
    if (rects.length !== lastBounds.current.length || rects.some((rect, index) => !equalRect(rect, lastBounds.current[index]))) {
      lastBounds.current = rects; latest.current.onBoundsChange(rects);
    }
  }, [positioned, sizes]);
  const changeAppearance = (note: TopologyStickyNote, patch: Partial<Pick<TopologyStickyNote, "color" | "fontSize">>) => {
    if (editRef.current?.note.id === note.id) setEditing({ ...editRef.current, note: { ...editRef.current.note, ...patch } });
    else latest.current.onChange(latest.current.notes.map(candidate => candidate.id === note.id ? { ...candidate, ...patch } : candidate), "Topology sticky note appearance updated.");
  };
  const remove = (note: TopologyStickyNote) => {
    if (!window.confirm("Delete this topology sticky note?")) return;
    latest.current.onChange(latest.current.notes.filter(candidate => candidate.id !== note.id), "Topology sticky note deleted."); choose(null);
  };
  const finishDrag = (cancel = false) => {
    const active = drag.current; if (!active) return;
    drag.current = null; if (active.element.hasPointerCapture(active.pointerId)) active.element.releasePointerCapture(active.pointerId);
    if (!cancel && (active.position.x !== active.origin.x || active.position.y !== active.origin.y)) latest.current.onChange(
      latest.current.notes.map(note => note.id === active.id ? { ...note, ...active.position } : note), "Topology sticky note moved.");
    setPreview(null); latest.current.onDragStateChange(false);
  };
  useEffect(() => {
    if (drag.current && !props.notes.some(note => note.id === drag.current!.id)) finishDrag(true);
  }, [props.notes]);
  return <div className="topology-notes-layer" aria-label="Topology sticky notes">
    {positioned.map(note => <NoteSticker key={note.id} note={note} selected={selected === note.id} editing={edit?.note.id === note.id}
      dragging={preview?.id === note.id} register={element => { if (element) elements.current.set(note.id, element); else elements.current.delete(note.id); }}
      onSize={(width, height) => setSizes(current => current[note.id]?.width === width && current[note.id]?.height === height ? current : { ...current, [note.id]: { width, height } })}
      style={{ left: note.x - props.worldBounds.minX, top: note.y - props.worldBounds.minY, fontSize: note.fontSize, backgroundColor: TOPOLOGY_NOTE_COLORS[note.color],
        "--note-min-width": `${TOPOLOGY_NOTE_MIN_WIDTH}px`, "--note-max-width": `${TOPOLOGY_NOTE_MAX_WIDTH}px` } as CSSProperties}
      onSelect={() => choose(note.id)}
      onKeyDown={event => {
        if (editRef.current?.note.id === note.id) { event.stopPropagation(); if (event.key === "Escape") { event.preventDefault(); cancelEdit(); } return; }
        if (event.key === "Escape") { event.stopPropagation(); if (drag.current) finishDrag(true); choose(null); }
        if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); event.stopPropagation(); remove(note); }
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") event.stopPropagation();
      }}
      onDragStart={event => {
        if (event.button !== 0 || editRef.current) return;
        event.preventDefault(); event.stopPropagation(); choose(note.id); elements.current.get(note.id)?.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        const start = latest.current.screenToWorld({ x: event.clientX, y: event.clientY });
        drag.current = { id: note.id, pointerId: event.pointerId, element: event.currentTarget, start, origin: { x: note.x, y: note.y }, position: { x: note.x, y: note.y } };
        latest.current.onDragStateChange(true);
      }}
      onDragMove={event => {
        const active = drag.current; if (!active || event.pointerId !== active.pointerId) return;
        const point = latest.current.screenToWorld({ x: event.clientX, y: event.clientY });
        const raw = { x: active.origin.x + point.x - active.start.x, y: active.origin.y + point.y - active.start.y };
        active.position = topologyNotePosition(latest.current.snap && !event.altKey ? snapWorldPoint(raw, latest.current.gridStep) : raw);
        setPreview({ id: active.id, position: active.position });
      }} onDragEnd={() => finishDrag()} onDragCancel={() => finishDrag(true)}>
      {selected === note.id && <div className="topology-note-tools" role="group" aria-label="Sticky note controls">
        {!edit && <button aria-label="Edit sticky note" onClick={() => beginEdit(note)}><Pencil size={13} /></button>}
        <button aria-label="Decrease note font size" disabled={note.fontSize <= TOPOLOGY_NOTE_MIN_FONT_SIZE} onClick={() => changeAppearance(note, { fontSize: Math.max(TOPOLOGY_NOTE_MIN_FONT_SIZE, note.fontSize - 1) })}>A−</button>
        <span aria-label="Note font size">{note.fontSize} px</span>
        <button aria-label="Increase note font size" disabled={note.fontSize >= TOPOLOGY_NOTE_MAX_FONT_SIZE} onClick={() => changeAppearance(note, { fontSize: Math.min(TOPOLOGY_NOTE_MAX_FONT_SIZE, note.fontSize + 1) })}>A+</button>
        {Object.entries(TOPOLOGY_NOTE_COLORS).map(([color, background]) => <button key={color} className="topology-note-color" aria-label={`Note color ${color}`} aria-pressed={note.color === color}
          style={{ backgroundColor: background }} onClick={() => changeAppearance(note, { color: color as TopologyStickyNote["color"] })} />)}
        {!edit && <><button aria-label="Duplicate sticky note" disabled={props.notes.length >= TOPOLOGY_NOTE_LIMIT} onClick={() => {
          const copy = duplicateTopologyNote(note, createTopologyNoteId()); latest.current.onChange([...latest.current.notes, copy], "Topology sticky note duplicated."); choose(copy.id); focusNote(copy.id);
        }}><Copy size={13} /></button><button aria-label="Delete sticky note" onClick={() => remove(note)}><Trash2 size={13} /></button></>}
      </div>}
      <div className="topology-note-content" onDoubleClick={event => { if (!edit) { event.stopPropagation(); beginEdit(note); } }}>
        <div className="topology-note-text" aria-hidden={edit?.note.id === note.id}>{note.text || <span className="topology-note-placeholder">{edit ? "Type a note…" : "Empty note"}</span>}</div>
        {edit?.note.id === note.id && <textarea ref={editor} className="topology-note-editor" aria-label="Sticky note text" maxLength={TOPOLOGY_NOTE_MAX_TEXT} value={edit.note.text}
          placeholder="Type a note…" onChange={event => setEditing({ ...editRef.current!, note: { ...editRef.current!.note, text: event.target.value } })} />}
      </div>
      {edit?.note.id === note.id && <div className="topology-note-edit-actions"><button onClick={() => finishEdit(true)}>Done</button><button onClick={cancelEdit}>Cancel</button></div>}
    </NoteSticker>)}
  </div>;
}

function NoteSticker({ note, selected, editing, dragging, style, children, register, onSize, onSelect, onKeyDown, onDragStart, onDragMove, onDragEnd, onDragCancel }: {
  note: TopologyStickyNote; selected: boolean; editing: boolean; dragging: boolean; style: CSSProperties; children: React.ReactNode;
  register: (element: HTMLElement | null) => void; onSize: (width: number, height: number) => void; onSelect: () => void;
  onKeyDown: React.KeyboardEventHandler; onDragStart: React.PointerEventHandler<HTMLDivElement>; onDragMove: React.PointerEventHandler<HTMLDivElement>;
  onDragEnd: React.PointerEventHandler<HTMLDivElement>; onDragCancel: React.PointerEventHandler<HTMLDivElement>;
}) {
  const element = useRef<HTMLElement>(null), latest = useRef(onSize);
  useLayoutEffect(() => { latest.current = onSize; });
  useLayoutEffect(() => {
    const article = element.current!; const measure = () => latest.current(article.offsetWidth, article.offsetHeight);
    measure(); const observer = new ResizeObserver(measure); observer.observe(article);
    return () => observer.disconnect();
  }, []);
  return <article ref={value => { element.current = value; register(value); }} data-topology-note={note.id} data-note-world-x={note.x} data-note-world-y={note.y}
    className={`topology-sticky-note${selected ? " selected" : ""}${dragging ? " dragging" : ""}`} style={style} tabIndex={0}
    aria-label="Topology sticky note" onKeyDown={onKeyDown} onPointerDown={event => { event.stopPropagation(); onSelect(); if (!(event.target as Element).closest("textarea,button,input,select")) event.currentTarget.focus({ preventScroll: true }); }}>
    <div className="topology-note-handle" aria-label="Drag sticky note" aria-disabled={editing} onPointerDown={onDragStart} onPointerMove={onDragMove} onPointerUp={onDragEnd} onPointerCancel={onDragCancel}><GripHorizontal size={14} /><span>Note</span></div>
    {children}
  </article>;
}
