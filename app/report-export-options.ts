/** Shared visibility preferences for HTML, PDF, and PDF preview. */
export interface ReportExportOptions {
  includeHarnessSchematic?: boolean;
  includeRevisionHistory?: boolean;
  includeAssemblyOverview?: boolean;
  includeHarnessAssemblyDrawing?: boolean;
}

export const DEFAULT_REPORT_EXPORT_OPTIONS = {
  includeHarnessSchematic: false,
  includeRevisionHistory: true,
  includeAssemblyOverview: true,
  includeHarnessAssemblyDrawing: true,
} as const;

export function shouldIncludeHarnessSchematic(options: ReportExportOptions = {}) {
  return options.includeHarnessSchematic ?? DEFAULT_REPORT_EXPORT_OPTIONS.includeHarnessSchematic;
}

export function shouldIncludeRevisionHistory(options: ReportExportOptions = {}) {
  return options.includeRevisionHistory ?? DEFAULT_REPORT_EXPORT_OPTIONS.includeRevisionHistory;
}

export function shouldIncludeAssemblyOverview(options: ReportExportOptions = {}) {
  return options.includeAssemblyOverview ?? DEFAULT_REPORT_EXPORT_OPTIONS.includeAssemblyOverview;
}

export function shouldIncludeHarnessAssemblyDrawing(options: ReportExportOptions = {}) {
  return options.includeHarnessAssemblyDrawing ?? DEFAULT_REPORT_EXPORT_OPTIONS.includeHarnessAssemblyDrawing;
}
