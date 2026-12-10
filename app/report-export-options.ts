/** Shared visibility preferences for HTML, PDF, and PDF preview. */
export interface ReportExportOptions {
  includeHarnessSchematic?: boolean;
  includeRevisionHistory?: boolean;
}

export const DEFAULT_REPORT_EXPORT_OPTIONS = {
  includeHarnessSchematic: false,
  includeRevisionHistory: true,
} as const;

export function shouldIncludeHarnessSchematic(options: ReportExportOptions = {}) {
  return options.includeHarnessSchematic ?? DEFAULT_REPORT_EXPORT_OPTIONS.includeHarnessSchematic;
}

export function shouldIncludeRevisionHistory(options: ReportExportOptions = {}) {
  return options.includeRevisionHistory ?? DEFAULT_REPORT_EXPORT_OPTIONS.includeRevisionHistory;
}
