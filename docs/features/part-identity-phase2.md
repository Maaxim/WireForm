# Copy / Apply Part Identity — Property Editor batches

## Workflow

1. Copy a component identity in its inspector or use **Copy Identity** in a
   Property Editor row. Both use one application-level deep snapshot clipboard.
2. Select destinations with the existing row checkboxes. Sort, search and filter
   as needed. Hidden selected rows remain selected. Select All selects every
   filtered row, including rows outside the virtualized viewport.
3. Choose **Apply Identity** in the selection toolbar. The preview fixes the
   destination IDs and records selected, visible and hidden counts. If selected,
   the source is excluded explicitly; a source-only selection cannot apply.
4. Review destination status and expandable actual Current/Replacement fields.
   Collections are replaced, not merged; removed entries are labeled explicitly.
   Matching destinations are counted and left untouched. Large previews use
   40 destinations per page, with nested diffs mounted only on expansion.
5. Confirm **Apply to N …**. All destinations must validate. Any incompatible
   destination blocks the complete batch; correct it or deselect it and retry.
   One Undo restores the complete batch, including connection terminations.

The Property Editor stays open after application and retains its category,
selection, search, filter, sort and table scroll position where practical. Its
normal Undo/Redo controls also apply to identity operations.

## Categories and scope safety

- **Connectors:** connector parts only; splices/junctions are not converted.
- **Cables / Bundles:** only whole components of the respective kind.
- **Conductors:** single-conductor standalone **wire** rows represent whole wire
  parts. Cable/bundle conductor rows have no Copy Identity action and cannot
  receive a whole-part identity. Mixed selections are disabled with an explanation;
  they are never silently reduced to their eligible subset.

Disabled Apply buttons explain a missing clipboard, incompatible category,
project mismatch, empty selection, source-only selection, or mixed row kinds.
Switching categories retains the clipboard and follows existing category-selection
reset behavior, so a previous category cannot be applied accidentally.

## Shared architecture

`app/property-identity.ts` translates existing stable PropertyRowRef selections
into whole-component IDs. It has no identity transformation or persistence logic.
The application owns the clipboard; `PropertyEditorDialog` receives it and the
same `copyPartIdentity` callback used by inspectors. Opening, selecting, copying,
previewing, cancelling and fully matching operations do not mutate the project.

`app/part-identity.ts` remains the sole identity engine. It composes the entire
batch against a staged project, retaining Phase 1 mapping rules for pins, physical
left/right conductor ends, shield ports, accessories, alternatives, overrides and
twisted pairs. Per-destination results and aggregate counts come from those
actual changes and validators. A stable sorted component-ID processing order
keeps pair-designator allocation independent of rendered or selected row order.

Existing destination component IDs, designators, positions, conductor IDs/UUIDs,
links and endpoint references are preserved. Each newly created child receives
its own ID; new conductors receive fresh UUID v4 values checked against existing
and newly staged conductors. Existing safely matched child IDs are retained.
No-op targets are omitted from the staged component replacements.

`PartIdentityDialog` renders both single-target and paginated batch previews with
shared nested change rendering. It checks staleness without repeatedly generating
new staged children during UI rendering. Confirmation invokes the existing full
batch revalidation and `applyPartIdentity` in one `onUpdate` call. This provides
one normal application history entry and autosave, with no new transaction stack.

The preview fingerprint includes components, links, pairs and project ID. Changes
to any of these require Refresh Preview; reviewed target IDs stay fixed. Refresh
uses the original clipboard snapshot, not later source edits. Attachments are not
decoded, re-encoded or included in fingerprints; native persistence, schema and
manufacturing export formats are unchanged.

## Validation and limitations

All [Phase 1 compatibility restrictions](part-identity-phase1.md) remain. In
particular, a populated source termination needs a corresponding connected
destination endpoint because this model cannot store disconnected pin contacts.
Ambiguous shield/member mapping and removal of connected or paired members block
the batch. There is no partial-apply mode or automatic rewiring.

Cross-project transfer, persistent identity templates, cross-type conversion and
arbitrary conductor-to-conductor copying are outside this feature. Bulk preview
uses pagination rather than simultaneous rendering of every nested difference.

## Verification

`npm run test:part-identity` runs the Phase 1 and Property Editor batch suites.
Coverage includes all four kinds, stable/hidden selection, source exclusion,
unsupported rows, complex contacts/strip lengths/TPA/shields, opposite-end safety,
unique child IDs and UUIDs, inherited lengths, pairs, atomic rejection, staleness,
no-ops, persistence, and attachment isolation. Benchmarks exercise 120 selected
destinations each for connectors, cables and bundles without reading attachment
payloads.

The production Chromium workflow runs through:
`node --experimental-strip-types scripts/browser-property-editor-smoke.mjs --identity-batch`
using the existing local preview/CDP harness. It verifies shared clipboard entry
points, hidden destinations, source exclusion, mixed no-op batches, nested previews,
responsive layout, one autosave/Undo/Redo, invalid batch rejection, all four types,
conductor UUID/pair preservation, and a 125-destination paginated apply.

On 2026-11-12 the complete automated suite passed **480 tests**, including **84**
identity tests. The production TypeScript/Vite build and ESLint passed. The build
retains its existing advisory about large chunks. Production-browser regressions
also passed for the original single-target inspector workflow and existing bulk
editing/Find & Replace, including their autosave, Undo/Redo and stale-preview checks.
