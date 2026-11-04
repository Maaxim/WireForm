/** Shared report visibility preferences; absent settings retain existing output. */
export interface ReportExportOptions {
  includeHarnessSchematic?: boolean;
}

export const DEFAULT_REPORT_EXPORT_OPTIONS = { includeHarnessSchematic: true } as const;

export function shouldIncludeHarnessSchematic(options: ReportExportOptions = {}) {
  return options.includeHarnessSchematic !== false;
}
