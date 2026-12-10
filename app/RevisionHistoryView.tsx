import { Fragment, useState, type FormEvent } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Check, Pencil, Plus, Trash2 } from "lucide-react";
import {
  isCurrentRevision, localRevisionDate, suggestNextRevision,
  REVISION_DESCRIPTION_LENGTH, REVISION_LENGTH, REVISION_PERSON_LENGTH,
  type RevisionHistoryChange, type RevisionHistoryEntry, type RevisionHistoryFields, type RevisionHistoryState,
} from "./revision-history";

interface RevisionDraft {
  id?: string;
  fields: RevisionHistoryFields;
  makeCurrent: boolean;
}

interface Props extends RevisionHistoryState {
  onChange: (change: RevisionHistoryChange) => void;
  onBack: () => void;
}

export function RevisionHistoryView({ revision, revisionHistory, onChange, onBack }: Props) {
  const [draft, setDraft] = useState<RevisionDraft | null>(null);
  const [error, setError] = useState("");
  const current = revisionHistory.find(entry => isCurrentRevision(entry, revision));

  const startAdd = () => {
    setError("");
    setDraft({
      fields: { revision: suggestNextRevision({ revision, revisionHistory }), date: localRevisionDate(), description: "" },
      makeCurrent: true,
    });
  };
  const startEdit = ({ id, ...fields }: RevisionHistoryEntry) => {
    setError("");
    setDraft({ id, fields, makeCurrent: false });
  };
  const updateField = (field: keyof RevisionHistoryFields, value: string) => {
    setDraft(previous => previous && ({ ...previous, fields: { ...previous.fields, [field]: value } }));
  };
  const apply = (change: RevisionHistoryChange) => {
    try {
      onChange(change);
      setError("");
      setDraft(null);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The revision history could not be updated.");
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    apply(draft.id ? { type: "edit", id: draft.id, fields: draft.fields } :
      { type: "add", fields: draft.fields, makeCurrent: draft.makeCurrent });
  };
  const cancel = () => {
    setDraft(null);
    setError("");
  };
  const renderDraft = (entry: RevisionDraft) => <Fragment key={entry.id ?? "new"}>
    <tr data-current={entry.id !== undefined && entry.id === current?.id || undefined}>
      <td><input aria-label="Revision" value={entry.fields.revision} maxLength={REVISION_LENGTH} required autoFocus
        onChange={event => updateField("revision", event.target.value)} /></td>
      <td><input aria-label="Date" type="date" value={entry.fields.date} required
        onChange={event => updateField("date", event.target.value)} /></td>
      <td><textarea aria-label="Description" value={entry.fields.description} rows={3}
        maxLength={REVISION_DESCRIPTION_LENGTH} required onChange={event => updateField("description", event.target.value)} /></td>
      <td><input aria-label="Author" value={entry.fields.author ?? ""} maxLength={REVISION_PERSON_LENGTH}
        onChange={event => updateField("author", event.target.value)} /></td>
      <td><input aria-label="Approved by" value={entry.fields.approvedBy ?? ""} maxLength={REVISION_PERSON_LENGTH}
        onChange={event => updateField("approvedBy", event.target.value)} /></td>
      <td><div className="revision-history-actions">
        <button type="submit" className="primary-button">Save</button>
        <button type="button" className="secondary-button" onClick={cancel}>Cancel</button>
      </div></td>
    </tr>
    {!entry.id && <tr><td colSpan={6}><label className="revision-history-current-option">
      <input type="checkbox" checked={entry.makeCurrent} onChange={(event) => {
        const makeCurrent = event.target.checked;
        setDraft(previous => previous && ({ ...previous, makeCurrent }));
      }} />
      Set as current harness revision
    </label></td></tr>}
  </Fragment>;

  return <section className="revision-history-view" aria-labelledby="revision-history-title">
    <header className="revision-history-toolbar">
      <button type="button" className="secondary-button" onClick={onBack} autoFocus><ArrowLeft size={14} /> Harness Topology</button>
      <h2 id="revision-history-title">Revision History</h2>
      <button type="button" className="primary-button" disabled={Boolean(draft)} onClick={startAdd}><Plus size={16} /> Add revision</button>
    </header>
    <form className="revision-history-content" onSubmit={submit}>
      <p className="revision-history-status" role="status">{revision.trim()
        ? <>Current harness revision <strong>{revision}</strong>{!current && " has no corresponding history entry."}</>
        : "No current harness revision is set."}</p>
      {error && <p className="revision-history-error" role="alert">{error}</p>}
      <table className="revision-history-grid">
        <colgroup><col /><col /><col /><col /><col /><col /></colgroup>
        <thead><tr>{["Revision", "Date", "Description", "Author", "Approved by", "Actions"].map(heading =>
          <th key={heading} scope="col">{heading}</th>)}</tr></thead>
        <tbody>
          {draft && (!draft.id || !revisionHistory.some(entry => entry.id === draft.id)) && renderDraft(draft)}
          {revisionHistory.map((entry, index) => draft?.id === entry.id ? renderDraft(draft) :
            <tr key={entry.id} data-current={entry.id === current?.id || undefined}>
              <td><strong>{entry.revision}</strong>{entry.id === current?.id && <span className="revision-history-current">Current</span>}</td>
              <td><time dateTime={entry.date}>{entry.date}</time></td>
              <td>{entry.description}</td>
              <td>{entry.author}</td>
              <td>{entry.approvedBy}</td>
              <td><div className="revision-history-actions">
                <button type="button" className="icon-button light" title="Edit" aria-label={`Edit revision ${entry.revision}`}
                  disabled={Boolean(draft)} onClick={() => startEdit(entry)}><Pencil size={14} /></button>
                <button type="button" className="icon-button light" title="Set as current" aria-label={`Set revision ${entry.revision} as current`}
                  disabled={Boolean(draft) || entry.id === current?.id} onClick={() => apply({ type: "set-current", id: entry.id })}><Check size={14} /></button>
                <button type="button" className="icon-button light" title="Move up" aria-label={`Move revision ${entry.revision} up`}
                  disabled={Boolean(draft) || index === 0} onClick={() => apply({ type: "move", id: entry.id, direction: -1 })}><ArrowUp size={14} /></button>
                <button type="button" className="icon-button light" title="Move down" aria-label={`Move revision ${entry.revision} down`}
                  disabled={Boolean(draft) || index === revisionHistory.length - 1} onClick={() => apply({ type: "move", id: entry.id, direction: 1 })}><ArrowDown size={14} /></button>
                <button type="button" className="icon-button light" title="Delete" aria-label={`Delete revision ${entry.revision}`}
                  disabled={Boolean(draft)} onClick={() => apply({ type: "delete", id: entry.id })}><Trash2 size={14} /></button>
              </div></td>
            </tr>)}
          {!draft && !revisionHistory.length && <tr><td colSpan={6}>No revision entries yet.</td></tr>}
        </tbody>
      </table>
    </form>
  </section>;
}
