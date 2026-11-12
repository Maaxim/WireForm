/** Shared report visibility preferences; absent settings omit the optional schematic. */
export interface ReportExportOptions {
  includeHarnessSchematic?: boolean;
}

export const DEFAULT_REPORT_EXPORT_OPTIONS = { includeHarnessSchematic: false } as const;

export function shouldIncludeHarnessSchematic(options: ReportExportOptions = {}) {
  return options.includeHarnessSchematic ?? DEFAULT_REPORT_EXPORT_OPTIONS.includeHarnessSchematic;
}
