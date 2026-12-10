import { compactColumn, contentColumn, flexColumn } from "./report-table-layout.ts";
import { isCurrentRevision, type RevisionHistoryFields, type RevisionHistoryState } from "./revision-history.ts";

export interface ReportRevisionHistoryEntry extends RevisionHistoryFields {
  current: boolean;
}

export function buildReportRevisionHistory(project: RevisionHistoryState): ReportRevisionHistoryEntry[] {
  return project.revisionHistory.map(entry => ({
    revision: entry.revision,
    date: entry.date,
    description: entry.description,
    author: entry.author,
    approvedBy: entry.approvedBy,
    current: isCurrentRevision(entry, project.revision),
  }));
}

export const REVISION_HISTORY_COLUMNS = [
  { heading: "Rev.", value: (row: ReportRevisionHistoryEntry) => row.revision, bold: (row: ReportRevisionHistoryEntry) => row.current,
    layout: compactColumn({ maxWidth: 100 }) },
  { heading: "Date", value: (row: ReportRevisionHistoryEntry) => row.date, layout: compactColumn({ minWidth: 44 }) },
  { heading: "Description", value: (row: ReportRevisionHistoryEntry) => row.description, layout: flexColumn() },
  { heading: "Author", value: (row: ReportRevisionHistoryEntry) => row.author ?? "",
    layout: contentColumn({ maxWidth: 76, preferNoWrap: false }), optional: true },
  { heading: "Approved by", value: (row: ReportRevisionHistoryEntry) => row.approvedBy ?? "",
    layout: contentColumn({ maxWidth: 76, preferNoWrap: false }), optional: true },
];
