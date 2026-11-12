# Copy / Apply Part Identity — Phase 1

In a connector, standalone wire, cable, or bundle inspector, choose **Copy Identity**.
Select a different part of exactly the same type, then **Apply Identity from …**.
Review the expandable Current/Replacement fields and confirm **Apply Identity**.
Empty source properties clear old destination configuration, including accessories,
TPA/secondary locks and approved alternatives. Copy, preview, cancel and no-op
operations do not modify the project or autosave. The clipboard is a deep, in-memory
snapshot, cleared whenever a project is opened/replaced, even with the same project ID.

## Architecture and ownership

`app/part-identity.ts` owns the typed snapshot, ownership registry, structural
adapters, proposed changes, validation and atomic publish. The exhaustive
`PART_IDENTITY_FIELDS` registry requires an ownership decision for every new
`HarnessComponent` field at compile time. It classifies scalar configuration,
child collections, conductor references and instance data. Unknown fields are not
copied. All supported kinds use the existing shared HarnessComponent model.

Configuration includes name/description, manufacturer/MPN, supplier/SPN, notes,
connector photo/alternative text, physical counts, labels, gauge, colors,
insulation thickness, length, loops, shields/color, additional components with
their placement and TPA data, alternatives, and shield definitions. Bundle
length overrides are mapped from source to destination stable member IDs;
unspecified members continue inheriting the copied default length.

The destination component ID, kind, designator, x/y, existing conductor IDs/UUIDs,
link IDs/endpoints, and independent schematic geometry stay unchanged. There is
no schema change, exporter integration, persisted clipboard, or new history stack.
The existing `updateProject` call makes one history/autosave commit for all
component, termination and pair changes. Native save/load and exports consume
the resulting authoritative model normally.

## Mapping rules and restrictions

- **Pins:** current physical ports are numbered `pin:1…N`. Labels are display
  metadata, never pin identity. Expansion is allowed; removing connected pins
  is blocked. This model has no independently numbered/alphanumeric pin scheme.
- **Conductors:** current links use physical `wire:1…N` ports. Match that
  authoritative physical ordinal and retain the destination stable conductor ID
  at that port. Colors/labels do not define correspondence. Missing/duplicate
  destination IDs are rejected. New members get new IDs and secure UUID v4s;
  source UUIDs never enter the snapshot. Connected/TP-referenced removals fail.
- **Terminations:** the complete contact/seal/strip/tooling/notes record lives on
  a physical connector-to-conductor link. Connector copying maps by physical pin
  or matched shield port. Wire/cable/bundle copying maps by physical conductor
  port and **left/right side**, not normalized report From/To order. Only those
  destination links change; opposite wire ends remain intact. Empty source
  metadata clears the matched destination termination. Populated source data
  without a representable destination endpoint blocks the operation: disconnected
  pin contacts cannot be retained in this model. Multiple links per endpoint,
  self-links or unsupported termination ownership are rejected rather than guessed.
- **Shield definitions:** preserve unique matching-label destination IDs; a
  single shield on each side can also be renamed safely while retaining identity.
  New definitions get new IDs. Ambiguous mappings or removal of connected shield
  ports fail. Shield enabled/color belong to the physical cable/wire configuration;
  disabling a connected shield fails. Numbered-pin shield links remain unchanged.
- **Accessories/alternatives:** preserve a destination child ID only for a
  semantic match; otherwise generate a fresh ID. Preserve order and deep-copy all
  fields. Source placement values are copied unchanged and checked by existing
  validators. Saved schematic presentation for removed accessories is handled
  by the existing schematic reconciliation; no measured geometry is recalculated.
- **Twisted pairs:** preserve destination relationships. Recreate local source
  bundle pairs using mapped destination members and fresh pair IDs/designators.
  An identical destination pairing retains its ID/designator/membership and gets
  the source pitch/direction/note. Conflicting memberships are blocked. External
  source relationships are not copied; existing destination external pairs remain.

Previews record a fingerprint of components, links, pairs and project ID (not
large attachment contents). Any change there requires refresh; positions are
included to prevent overwriting a move. Confirmation validates again before
publishing staged records. No-op detection ignores child IDs while comparing
meaningful ordered content, and retains existing model objects on a no-op.

## Verification

`npm run test:part-identity` exercises all four kinds, replacement, deep snapshots,
complex contacts/TPA/shields, structural safety, UUIDs, pairs, inheritance,
multi-target atomic staging, stale previews, no-ops, persistence and report/BOM/
Onshape consumption. The original inspector workflow is single-target; the same
engine also serves the [Phase 2 Property Editor workflow](part-identity-phase2.md).

Production-browser workflow:
`node --experimental-strip-types scripts/browser-property-editor-smoke.mjs --part-identity`
(requires the existing local Chromium CDP/preview harness). It checks real inspector
actions, responsive preview, snapshot behavior, autosave isolation, single-commit
undo/redo, all four types, pin rejection and native reload/clipboard reset.

Multi-target UI and Property Editor integration are documented separately in
Phase 2. Cross-project transfer remains outside both implementations.

Verification on 2026-11-12: all 450 automated tests passed (including 54 identity
tests), ESLint passed, and the production TypeScript/Vite build passed. Local
headless Chrome verified the production inspector workflow for all four types,
including zero autosaves for preview/cancel/no-op/rejection, one apply autosave,
one-step undo/redo, snapshot stability, responsive layout, native reload and
clipboard reset. The build retains its existing large-bundle size advisory.
