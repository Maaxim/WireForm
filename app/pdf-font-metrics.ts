import type { TDocumentDefinitions } from "pdfmake/interfaces";
import type { PdfTextMetrics } from "./report-table-layout.ts";

interface PdfFont {
  widthOfString(text: string, size: number): number;
  lineHeight(size: number): number;
}
interface MetricHost {
  createPdf(definition: TDocumentDefinitions): { getStream(): Promise<unknown>; getBuffer(): Promise<unknown> };
}

/** Reuse the actual loaded pdfmake/Roboto fonts, including shaping/kerning and bold headers.
 * No canvas approximation, CDN, font parser, extra dependency or stored project metadata.
 */
export async function createPdfReportFontMetrics(pdfMake: MetricHost): Promise<PdfTextMetrics> {
  const probe = pdfMake.createPdf({ content: [], defaultStyle: { font: "Roboto" } });
  const document = await probe.getStream() as { provideFont(name: string, bold: boolean, italics: boolean): PdfFont };
  const fonts = [document.provideFont("Roboto", false, false), document.provideFont("Roboto", true, false)];
  await probe.getBuffer(); // Finish and drain the small probe stream.
  const cache = new Map<string, number>();
  return {
    width(text, size, bold = false) {
      const key = `${size}/${bold}/${text}`;
      if (cache.has(key)) return cache.get(key)!;
      const width = fonts[bold ? 1 : 0].widthOfString(text, size);
      if (cache.size >= 20000) cache.clear();
      cache.set(key, width); return width;
    },
    lineHeight: (size, bold = false) => fonts[bold ? 1 : 0].lineHeight(size),
  };
}
