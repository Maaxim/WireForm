import { useEffect, useId, useState } from "react";
import { Field } from "./EditorField";
import { NumberValueEditor } from "./PropertyValueEditors";
import { formatTwistPitch, parseTwistPitchInput, type TwistPitchSpecification } from "./twist-pitch";

export function TwistPitchInput({ value, onChange, autoFocus }: {
  value: string; onChange: (value: string) => void; autoFocus?: boolean;
}) {
  const errorId = useId();
  const { error } = parseTwistPitchInput(value);
  return <div className="property-number-input">
    <input aria-label="Twist pitch (mm)" placeholder="25 or 25–30" autoFocus={autoFocus}
      value={value} onChange={event => onChange(event.target.value)}
      aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} />
    {error && <small id={errorId} className="property-edit-error" role="alert">{error}</small>}
  </div>;
}

type PitchMode = TwistPitchSpecification["mode"] | "unspecified";
function pitchDraft(mode: PitchMode, text = "") {
  const [first, second = ""] = text.split("–");
  return { mode, first, second };
}
const validateBound = (value: string) => parseTwistPitchInput(value).error;

export function TwistPitchEditor({ value, onChange }: {
  value: TwistPitchSpecification | undefined; onChange: (value: TwistPitchSpecification | undefined) => void;
}) {
  const savedMode = value?.mode ?? "unspecified";
  const savedText = formatTwistPitch(value);
  const [draft, setDraft] = useState(() => pitchDraft(savedMode, savedText));
  useEffect(() => setDraft(pitchDraft(savedMode, savedText)), [savedMode, savedText]);
  const update = (patch: Partial<typeof draft>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    const input = next.mode === "range" ? `${next.first}–${next.second}` : next.first;
    const { specification } = parseTwistPitchInput(input);
    if (specification && formatTwistPitch(specification) !== savedText) onChange(specification);
  };
  const boundError = draft.mode === "range" && (
    !draft.first || !draft.second ? "Enter both twist pitch bounds."
      : !validateBound(draft.first) && !validateBound(draft.second) ? parseTwistPitchInput(`${draft.first}–${draft.second}`).error : undefined
  );
  return <div className="twist-pitch-editor">
    <Field label="Twist pitch specification">
      <select value={draft.mode} onChange={event => {
        const mode = event.target.value as PitchMode;
        setDraft(mode === savedMode ? pitchDraft(mode, savedText) : pitchDraft(mode));
        if (mode === "unspecified" && value) onChange(undefined);
      }}>
        <option value="unspecified">Not specified</option>
        <option value="nominal">Nominal</option>
        <option value="range">Range</option>
      </select>
    </Field>
    {draft.mode === "nominal" && <Field label="Twist pitch (mm)">
      <NumberValueEditor label="Twist pitch (mm)" value={draft.first}
        validate={value => !value ? "Enter a nominal pitch or select Not specified." : validateBound(value)}
        onChange={first => update({ first })} />
    </Field>}
    {draft.mode === "range" && <>
      <div className="field-row">
        <Field label="Minimum (mm)"><NumberValueEditor label="Minimum (mm)" value={draft.first} validate={validateBound}
          onChange={first => update({ first })} /></Field>
        <Field label="Maximum (mm)"><NumberValueEditor label="Maximum (mm)" value={draft.second} validate={validateBound}
          onChange={second => update({ second })} /></Field>
      </div>
      {boundError && <p className="property-edit-error" role="alert">{boundError}</p>}
    </>}
  </div>;
}
