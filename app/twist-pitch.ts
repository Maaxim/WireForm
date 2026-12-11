import { DECIMAL_NUMBER_PATTERN, formatNumericProperty } from "./numeric-property.ts";

/** Nominal pitch or the allowed bounds in millimeters. */
export type TwistPitchSpecification =
  | { mode: "nominal"; value: number }
  | { mode: "range"; min: number; max: number };

const NOMINAL = new RegExp(`^${DECIMAL_NUMBER_PATTERN}$`);
const RANGE = new RegExp(String.raw`^(${DECIMAL_NUMBER_PATTERN})\s*[-–]\s*(${DECIMAL_NUMBER_PATTERN})$`);

export function twistPitchIssue(pitch: TwistPitchSpecification | undefined): string | undefined {
  if (!pitch) return undefined;
  const positive = (value: number) => Number.isFinite(value) && value > 0;
  if (pitch.mode === "nominal") return positive(pitch.value) ? undefined : "Enter a finite twist pitch greater than 0 mm.";
  if (!positive(pitch.min) || !positive(pitch.max)) return "Both twist pitch bounds must be finite and greater than 0 mm.";
  if (pitch.max < pitch.min) return "Maximum twist pitch must be at least the minimum.";
}

export function parseTwistPitchInput(value: string): { specification?: TwistPitchSpecification; error?: string } {
  const text = value.trim();
  if (!text) return {};
  const range = RANGE.exec(text);
  const specification: TwistPitchSpecification | undefined = range
    ? { mode: "range", min: Number(range[1]), max: Number(range[2]) }
    : NOMINAL.test(text) ? { mode: "nominal", value: Number(text) } : undefined;
  if (!specification) return { error: "Enter a twist pitch greater than 0 mm or a complete range such as 25–30." };
  const error = twistPitchIssue(specification);
  return error ? { error } : { specification };
}

export function formatTwistPitch(pitch: TwistPitchSpecification | undefined): string {
  if (!pitch) return "";
  const format = (value: number) => Number.isFinite(value) && value >= 0 ? formatNumericProperty(value) : String(value);
  return pitch.mode === "nominal" ? format(pitch.value) : `${format(pitch.min)}–${format(pitch.max)}`;
}

export function formatTwistPitchMm(pitch: TwistPitchSpecification | undefined): string {
  return pitch ? `${formatTwistPitch(pitch)} mm` : "";
}

export function normalizeTwistPitch(value: unknown, legacyMm: unknown): TwistPitchSpecification | undefined {
  if (value === undefined) {
    if (legacyMm === undefined || legacyMm === "") return undefined;
    // Keep malformed legacy values invalid and editable through a native save/load cycle.
    const nominal = Number(legacyMm);
    return { mode: "nominal", value: Number.isFinite(nominal) ? nominal : 0 };
  }
  if (value && typeof value === "object" && "mode" in value) {
    if (value.mode === "nominal" && "value" in value && typeof value.value === "number") {
      return { mode: "nominal", value: value.value };
    }
    if (value.mode === "range" && "min" in value && "max" in value &&
      typeof value.min === "number" && typeof value.max === "number") {
      return { mode: "range", min: value.min, max: value.max };
    }
  }
  throw new Error("Invalid twist pitch specification. Use a numeric nominal value or two numeric range bounds.");
}
