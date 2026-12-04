import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { GlobalWorkerOptions, getDocument, PasswordResponses, type PDFDocumentProxy, type PDFPageProxy, type RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useViewerSize, ViewerZoomToolbar, type ViewerChildProps } from "./ProjectFileViewer";
import { clampZoom, fitViewerScale, pdfRenderResolution, type ViewerSize } from "./project-file-viewport";

GlobalWorkerOptions.workerSrc = workerUrl;
const assetBase = new URL(`${import.meta.env.BASE_URL}vendor/pdfjs/`, document.baseURI).href;
type FitMode = "page" | "width" | null;
const PDF_PAGE_PADDING = 16;
const THUMBNAIL_SIZE = 110;

function PdfPage({ pdf, number, zoom, size, root, pixelRatio = 1, thumbnail = false }: {
  pdf: PDFDocumentProxy; number: number; zoom: number; size: ViewerSize;
  root: React.RefObject<HTMLDivElement | null>; pixelRatio?: number; thumbnail?: boolean;
}) {
  const element = useRef<HTMLDivElement>(null);
  const canvasHost = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [error, setError] = useState("");
  const [rendering, setRendering] = useState(false);
  useEffect(() => {
    if (!element.current) return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
      root: root.current, rootMargin: thumbnail ? "20% 0px" : "50% 0px",
    });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [root, thumbnail]);
  useEffect(() => {
    const host = canvasHost.current;
    if (!near || !host) return;
    let stopped = false;
    let task: RenderTask | undefined;
    let page: PDFPageProxy | undefined;
    // Each render owns a fresh canvas. Cancelled work can never paint a newer one.
    const canvas = document.createElement("canvas");
    if (!thumbnail) canvas.setAttribute("aria-label", `PDF page ${number}`);
    host.replaceChildren(canvas);
    setError("");
    setRendering(true);
    void pdf.getPage(number).then(async (loaded) => {
      page = loaded;
      if (stopped) { page.cleanup(); return; }
      const viewport = page.getViewport({ scale: zoom });
      const resolution = pdfRenderResolution(viewport, pixelRatio);
      canvas.width = resolution.width; canvas.height = resolution.height;
      task = page.render({ canvas, viewport,
        transform: [resolution.ratio, 0, 0, resolution.ratio, 0, 0], background: "white" });
      await task.promise;
      if (!stopped) canvas.dataset.rendered = "true";
    }).catch((problem: unknown) => {
      if (!stopped && !(problem instanceof Error && problem.name === "RenderingCancelledException")) {
        setError(thumbnail ? "Thumbnail unavailable" : "Unable to render this page. Download the PDF to inspect it.");
      }
    }).finally(() => {
      if (!stopped) setRendering(false);
    });
    return () => {
      stopped = true; task?.cancel(); canvas.remove();
      // Do not release a backing store until its render has actually stopped.
      void (task?.promise.catch(() => undefined) ?? Promise.resolve()).then(() => {
        canvas.width = 0; canvas.height = 0; page?.cleanup();
      });
    };
  }, [pdf, number, zoom, near, pixelRatio, thumbnail]);
  return <div ref={element} className={thumbnail ? "project-viewer-pdf-thumb-page" : "project-viewer-pdf-page"}
    data-page={thumbnail ? undefined : number} aria-hidden={thumbnail || undefined}
    style={thumbnail
      ? { width: size.width * zoom, aspectRatio: size.width / size.height }
      : { width: size.width * zoom, height: size.height * zoom }}>
    <div ref={canvasHost} />
    {near && error && <p role={thumbnail ? undefined : "alert"}>{error}</p>}
    {!thumbnail && near && rendering && <p role="status">Rendering page {number}…</p>}
  </div>;
}

interface PageAnchor { page: number; x: number; y: number; screenX: number; screenY: number }

export default function ProjectFilePdfViewer({ source, controls, initialFit, downloadLabel }: ViewerChildProps & {
  source: Blob | Uint8Array<ArrayBuffer>;
  initialFit?: "page" | "width";
  downloadLabel: string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const sidebar = useRef<HTMLDivElement>(null);
  const size = useViewerSize(viewport);
  const [pixelRatio, setPixelRatio] = useState(() => window.devicePixelRatio || 1);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState("");
  const [password, setPassword] = useState("");
  const [passwordRequest, setPasswordRequest] = useState<{ submit: (password: string) => void; incorrect: boolean } | null>(null);
  const [dimensions, setDimensions] = useState<Record<number, ViewerSize>>({});
  const [customZoom, setCustomZoom] = useState(1);
  const [fitMode, setFitMode] = useState<FitMode>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [dragging, setDragging] = useState(false);
  const [thumbnails, setThumbnails] = useState(() => window.innerWidth >= 700);
  const drag = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null);
  const pendingAnchor = useRef<PageAnchor | null>(null);
  const scrollAnchor = useRef<PageAnchor | null>(null);
  const first = dimensions[1];
  const loaded = Boolean(pdf && first);

  useEffect(() => {
    const query = window.matchMedia(`(resolution: ${pixelRatio}dppx)`);
    const update = () => setPixelRatio(window.devicePixelRatio || 1);
    query.addEventListener("change", update);
    update();
    return () => query.removeEventListener("change", update);
  }, [pixelRatio]);

  useEffect(() => {
    let stopped = false;
    let task: ReturnType<typeof getDocument> | undefined;
    setPdf(null);
    setError("");
    setPasswordRequest(null);
    setDimensions({});
    setCurrentPage(1);
    pendingAnchor.current = null;
    scrollAnchor.current = null;
    const open = async () => {
      // The worker can transfer this buffer. An attachment or the retained report Blob remains intact.
      const data = source instanceof Blob ? new Uint8Array(await source.arrayBuffer()) : source.slice();
      if (stopped) return;
      task = getDocument({
        data, cMapUrl: `${assetBase}cmaps/`, cMapPacked: true,
        standardFontDataUrl: `${assetBase}standard_fonts/`, wasmUrl: `${assetBase}wasm/`,
        enableXfa: false, disableFontFace: true, useSystemFonts: false,
        maxImageSize: 32_000_000, canvasMaxAreaInBytes: 48_000_000,
      });
      task.onPassword = (submit: (password: string) => void, reason: number) => {
        if (!stopped) setPasswordRequest({ submit, incorrect: reason === PasswordResponses.INCORRECT_PASSWORD });
      };
      const document = await task.promise;
      const page = await document.getPage(1);
      const natural = page.getViewport({ scale: 1 });
      if (stopped) return;
      setDimensions({ 1: { width: natural.width, height: natural.height } });
      setFitMode(initialFit ?? (document.numPages === 1 ? "page" : "width"));
      setPdf(document); setPasswordRequest(null);
    };
    void open().catch((problem: unknown) => {
      if (!stopped) setError(`Unable to preview this PDF. ${problem instanceof Error ? problem.message : "The document could not be loaded."} Use ${downloadLabel} to open the file.`);
    });
    return () => { stopped = true; void task?.destroy().catch(() => undefined); };
  }, [source, initialFit, downloadLabel]);

  useEffect(() => {
    if (!pdf) return;
    let stopped = false;
    // Measure boxes without painting pages. Batch requests to leave room for active renders.
    const measurePages = async () => {
      const batchSize = 8;
      for (let start = 2; start <= pdf.numPages && !stopped; start += batchSize) {
        const batch = await Promise.all(Array.from({ length: Math.min(batchSize, pdf.numPages - start + 1) }, async (_, index) => {
          const number = start + index;
          try {
            const { width, height } = (await pdf.getPage(number)).getViewport({ scale: 1 });
            return [[number, { width, height }]] as const;
          } catch {
            // The page renderer exposes errors for failed pages.
            return [];
          }
        }));
        if (!stopped) setDimensions((previous) => ({ ...previous, ...Object.fromEntries(batch.flat()) }));
      }
    };
    void measurePages();
    return () => { stopped = true; };
  }, [pdf]);

  const pages = useMemo(() => pdf && first ? Array.from({ length: pdf.numPages }, (_, index) => {
    const pageSize = dimensions[index + 1] ?? first;
    // Per-page fit keeps mixed-orientation geometry stable as the active page changes.
    const zoom = fitMode && size.width > 1 ? fitViewerScale(pageSize, size, fitMode === "width") : customZoom;
    return { number: index + 1, size: pageSize, zoom };
  }) : [], [pdf, first, dimensions, fitMode, size, customZoom]);
  const zoom = pages[currentPage - 1]?.zoom ?? customZoom;
  const last = pages.at(-1);
  const reset = () => fit(initialFit ?? (pdf?.numPages === 1 ? "page" : "width"));
  useEffect(() => setPageInput(String(currentPage)), [currentPage]);

  const pointAt = (screenX = size.width / 2, screenY = size.height / 2): PageAnchor | null => {
    const root = viewport.current;
    if (!root) return null;
    const rect = root.getBoundingClientRect();
    const pages = Array.from(root.querySelectorAll<HTMLElement>("[data-page]"));
    const page = pages.find((element) => element.getBoundingClientRect().bottom > rect.top + screenY) ?? pages.at(-1);
    if (!page) return null;
    const bounds = page.getBoundingClientRect();
    return {
      page: Number(page.dataset.page), x: (rect.left + screenX - bounds.left) / bounds.width,
      y: (rect.top + screenY - bounds.top) / bounds.height, screenX, screenY,
    };
  };
  const rememberPoint = (x?: number, y?: number) => { pendingAnchor.current = pointAt(x, y); };
  useLayoutEffect(() => {
    const anchor = pendingAnchor.current ?? scrollAnchor.current, root = viewport.current;
    if (!anchor || !root) return;
    const page = root.querySelector<HTMLElement>(`[data-page="${anchor.page}"]`);
    if (page) {
      const rect = root.getBoundingClientRect(), bounds = page.getBoundingClientRect();
      root.scrollLeft += bounds.left - rect.left + anchor.x * bounds.width - anchor.screenX;
      root.scrollTop += bounds.top - rect.top + anchor.y * bounds.height - anchor.screenY;
    }
    pendingAnchor.current = null;
  }, [pages]);

  const changeZoom = (next: number, x?: number, y?: number) => {
    const clamped = clampZoom(next);
    if (fitMode === null && clamped === zoom) return;
    rememberPoint(x, y); setFitMode(null); setCustomZoom(clamped);
  };
  const fit = (mode: Exclude<FitMode, null>) => {
    if (mode === fitMode) {
      if (mode === "page") navigate(currentPage);
      return;
    }
    if (mode === "page") {
      pendingAnchor.current = {
        page: currentPage, x: 0.5, y: 0, screenX: size.width / 2, screenY: PDF_PAGE_PADDING,
      };
    } else {
      rememberPoint();
    }
    setFitMode(mode);
  };
  const navigate = (page: number) => {
    const next = Math.max(1, Math.min(pdf?.numPages ?? 1, page));
    const root = viewport.current;
    const element = root?.querySelector<HTMLElement>(`[data-page="${next}"]`);
    if (root && element) {
      pendingAnchor.current = null;
      root.scrollTop += element.getBoundingClientRect().top - root.getBoundingClientRect().top - PDF_PAGE_PADDING;
      scrollAnchor.current = pointAt();
    }
    setCurrentPage(next); setPageInput(String(next));
  };
  useImperativeHandle(controls, () => ({ zoomIn: () => changeZoom(zoom * 1.25), zoomOut: () => changeZoom(zoom / 1.25),
    reset, page: (delta) => navigate(currentPage + delta),
    move: (x, y) => viewport.current?.scrollBy(-x, -y) }));

  // Keep the native wheel scroll. Only Ctrl+wheel zooms a PDF.
  useEffect(() => {
    const root = viewport.current;
    if (!root) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault(); event.stopPropagation();
      const rect = root.getBoundingClientRect();
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? root.clientHeight : 1);
      changeZoom(zoom * Math.exp(-pixels * 0.002), event.clientX - rect.left, event.clientY - rect.top);
    };
    root.addEventListener("wheel", wheel, { passive: false });
    return () => root.removeEventListener("wheel", wheel);
  });
  useEffect(() => {
    const root = sidebar.current;
    const item = root?.querySelector<HTMLElement>(`[data-thumbnail="${currentPage}"]`);
    if (!root || !item) return;
    const bounds = item.getBoundingClientRect(), clip = root.getBoundingClientRect();
    if (bounds.top < clip.top) root.scrollTop -= clip.top - bounds.top;
    else if (bounds.bottom > clip.bottom) root.scrollTop += bounds.bottom - clip.bottom;
  }, [currentPage, thumbnails, loaded, dimensions]);

  return <div className="project-viewer-pdf">
    <div className="project-viewer-pdf-body">
      {loaded && thumbnails && <div ref={sidebar} className="project-viewer-pdf-thumbnails" id="pdf-thumbnails" aria-label="PDF page thumbnails">
        {pages.map(page => <button key={page.number} data-thumbnail={page.number}
          aria-label={`Go to PDF page ${page.number}`} aria-current={page.number === currentPage ? "page" : undefined}
          onClick={() => navigate(page.number)}>
          <PdfPage pdf={pdf!} number={page.number} size={page.size}
            zoom={THUMBNAIL_SIZE / Math.max(page.size.width, page.size.height)} root={sidebar} thumbnail />
          <span>{page.number}</span>
        </button>)}
      </div>}
    <div ref={viewport} className={`project-viewer-pdf-viewport${dragging ? " dragging" : ""}`} data-testid="pdf-viewport"
      onScroll={() => {
        const root = viewport.current;
        if (!root) return;
        const top = root.getBoundingClientRect().top + PDF_PAGE_PADDING + 1;
        const pages = Array.from(root.querySelectorAll<HTMLElement>("[data-page]"));
        const page = pages.find((element) => element.getBoundingClientRect().bottom > top);
        if (page) setCurrentPage(Number(page.dataset.page));
        scrollAnchor.current = pointAt();
      }}
      onPointerDown={(event) => {
        if (event.button !== 0 || event.pointerType === "touch" || event.target === event.currentTarget ||
          (event.target as HTMLElement).closest("input,button")) return;
        event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY,
          left: event.currentTarget.scrollLeft, top: event.currentTarget.scrollTop }; setDragging(true);
      }} onPointerMove={(event) => {
        if (!drag.current || drag.current.id !== event.pointerId) return;
        event.currentTarget.scrollLeft = drag.current.left - event.clientX + drag.current.x;
        event.currentTarget.scrollTop = drag.current.top - event.clientY + drag.current.y;
      }} onLostPointerCapture={() => { drag.current = null; setDragging(false); }}
      onPointerUp={(event) => {
        drag.current = null;
        setDragging(false);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerCancel={() => { drag.current = null; setDragging(false); }}>
      {error ? <p className="project-viewer-message" role="alert">{error}</p>
        : passwordRequest ? <form className="project-viewer-password" onSubmit={(event) => {
          event.preventDefault(); passwordRequest.submit(password); setPassword(""); setPasswordRequest(null);
        }}><p>{passwordRequest.incorrect ? "Incorrect password. Try again." : "This PDF requires a password."}</p>
          <input type="password" value={password} autoComplete="off" aria-label="PDF password" onChange={(event) => setPassword(event.target.value)} autoFocus />
          <button type="submit">Open PDF</button></form>
        : !loaded ? <p className="project-viewer-message" role="status">Loading PDF…</p>
        : <div className="project-viewer-pdf-document" style={{
          width: Math.max(size.width, ...pages.map(page => page.size.width * page.zoom + PDF_PAGE_PADDING * 2)),
          paddingBottom: Math.max(PDF_PAGE_PADDING, size.height - (last ? last.size.height * last.zoom : 0) - PDF_PAGE_PADDING * 2),
        }}>
          {pages.map(page => <PdfPage key={page.number} pdf={pdf!} number={page.number} zoom={page.zoom}
            size={page.size} root={viewport} pixelRatio={pixelRatio} />)}
        </div>}
    </div>
    </div>
    {loaded && <ViewerZoomToolbar zoom={zoom} onZoom={(factor) => changeZoom(zoom * factor)} onFit={() => fit("page")}
      onNative={() => changeZoom(1)} onReset={reset}>
      <button type="button" aria-controls={thumbnails ? "pdf-thumbnails" : undefined} aria-expanded={thumbnails}
        onClick={() => { rememberPoint(); setThumbnails(open => !open); }}>
        {thumbnails ? "Hide thumbnails" : "Show thumbnails"}
      </button>
      <div className="project-viewer-page-controls">
        <button onClick={() => navigate(currentPage - 1)} disabled={currentPage <= 1} aria-label="Previous PDF page">Previous</button>
        <form noValidate onSubmit={(event) => {
          event.preventDefault();
          const value = Number(pageInput);
          navigate(pageInput.trim() && Number.isInteger(value) ? value : currentPage);
        }}>
          <label>Page <input type="number" min={1} max={pdf!.numPages} value={pageInput} aria-label="PDF page number" onChange={(event) => setPageInput(event.target.value)} /></label>
          <span> / {pdf!.numPages}</span><button type="submit">Go</button>
        </form>
        <button onClick={() => navigate(currentPage + 1)} disabled={currentPage >= pdf!.numPages} aria-label="Next PDF page">Next</button>
      </div>
      <button onClick={() => fit("width")}>Fit Width</button>
    </ViewerZoomToolbar>}
  </div>;
}
