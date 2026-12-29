import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Minus,
  Moon,
  NotebookPen,
  Plus,
  Sun,
  X,
} from 'lucide-react';
import {
  GS_SUBJECT_BY_ID,
  bookPageToPdfPage,
  pdfPageToBookPage,
  type GsChapterDef,
} from '@/lib/gsPlan';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface FatmanReaderTarget {
  chapter: GsChapterDef;
  pageStart: number; // printed book page
  pageEnd: number;   // printed book page
  slicePartLabel?: string;
  markLabel: string;
  isDone: boolean;
  onMarkDone: () => void;
  onLaunchPyqs: () => void;
  note: string;
  onSaveNote: (text: string) => void;
}

interface FatmanPdfReaderProps {
  pdfBlob: Blob | File;
  target: FatmanReaderTarget;
  onClose: () => void;
}

export function FatmanPdfReader({ pdfBlob, target, onClose }: FatmanPdfReaderProps) {
  const subj = GS_SUBJECT_BY_ID[target.chapter.subjectId];
  const initialPdfPage = bookPageToPdfPage(target.pageStart);
  const startPdfPage = initialPdfPage;
  const endPdfPage = bookPageToPdfPage(target.pageEnd);

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [totalPdfPages, setTotalPdfPages] = useState<number>(538);
  const [pdfPage, setPdfPage] = useState<number>(initialPdfPage);
  const [zoom, setZoom] = useState<number>(1.0);
  const [nightMode, setNightMode] = useState<boolean>(false);
  const [loadingDoc, setLoadingDoc] = useState<boolean>(true);
  const [renderingPage, setRenderingPage] = useState<boolean>(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [noteOpen, setNoteOpen] = useState<boolean>(false);
  const [noteDraft, setNoteDraft] = useState<string>(target.note);
  const [resizeTick, setResizeTick] = useState<number>(0);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const touchXRef = useRef<number | null>(null);
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);
  const lastTapRef = useRef<number>(0);

  useEffect(() => {
    setNoteDraft(target.note);
  }, [target.note, target.chapter.id]);

  // Refit page smoothly on window resize / device orientation change
  useEffect(() => {
    let t: number | undefined;
    const onResize = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => setResizeTick((n) => n + 1), 160);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  // Open Blob lazily via direct in-memory PDFDataRangeTransport (Blob.slice).
  // Zero blob: URLs or fetch() calls — prevents IDM/Edge download prompts & keeps RAM low on 335 MB PDFs!
  useEffect(() => {
    let alive = true;
    setLoadingDoc(true);
    setLoadErr(null);

    class BlobRangeTransport extends pdfjsLib.PDFDataRangeTransport {
      private readonly blob: Blob;
      private aborted = false;

      constructor(blob: Blob) {
        super(blob.size, null, true);
        this.blob = blob;
      }

      override requestDataRange(begin: number, end: number): void {
        if (this.aborted) return;
        const safeBegin = Math.max(0, Math.min(this.blob.size, begin));
        const safeEnd = Math.max(safeBegin, Math.min(this.blob.size, end));
        void this.blob
          .slice(safeBegin, safeEnd)
          .arrayBuffer()
          .then((buf) => {
            if (!this.aborted) this.onDataRange(safeBegin, new Uint8Array(buf));
          })
          .catch(() => {
            // ignore slice errors after unmount/abort
          });
      }

      override abort(): void {
        this.aborted = true;
      }
    }

    const transport = new BlobRangeTransport(pdfBlob);
    const loadingTask = pdfjsLib.getDocument({
      range: transport,
      disableAutoFetch: true,
      disableStream: true,
      rangeChunkSize: 65536 * 4,
    });

    loadingTask.promise
      .then((doc) => {
        if (!alive) {
          void loadingTask.destroy();
          return;
        }
        setPdfDoc(doc);
        setTotalPdfPages(doc.numPages);
        setPdfPage((cur) => Math.max(1, Math.min(doc.numPages, cur)));
        setLoadingDoc(false);
      })
      .catch((err) => {
        if (!alive) return;
        setLoadErr(String(err?.message || 'Could not open PDF file. Try selecting it again.'));
        setLoadingDoc(false);
      });

    return () => {
      alive = false;
      transport.abort();
      void loadingTask.destroy();
    };
  }, [pdfBlob]);

  // Render active page crisply onto canvas
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current || !scrollRef.current) return;
    let alive = true;
    setRenderingPage(true);

    if (renderTaskRef.current) {
      try {
        renderTaskRef.current.cancel();
      } catch {
        // ignore cancel error
      }
      renderTaskRef.current = null;
    }

    pdfDoc
      .getPage(pdfPage)
      .then(async (page) => {
        if (!alive || !canvasRef.current || !scrollRef.current) return;
        const isNarrow = window.innerWidth < 640;
        const wrapW = Math.max(300, scrollRef.current.clientWidth - (isNarrow ? 12 : 40));
        const targetW = isNarrow ? wrapW : Math.min(wrapW, 880);
        const baseVp = page.getViewport({ scale: 1 });
        const fitScale = Math.min(2.2, targetW / baseVp.width);
        const cssScale = fitScale * zoom;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const vp = page.getViewport({ scale: cssScale * dpr });

        const canvas = canvasRef.current;
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        canvas.style.width = `${Math.round(baseVp.width * cssScale)}px`;
        canvas.style.height = `${Math.round(baseVp.height * cssScale)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const task = page.render({ canvas, canvasContext: ctx, viewport: vp });
        renderTaskRef.current = task;
        await task.promise;
        if (!alive) return;
        setRenderingPage(false);
        scrollRef.current?.scrollTo({ top: 0 });
      })
      .catch(() => {
        if (alive) setRenderingPage(false);
      });

    return () => {
      alive = false;
    };
  }, [pdfDoc, pdfPage, zoom, resizeTick]);

  // Keyboard shortcuts: Left/Right turn pages, Esc closes reader
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      if (e.key === 'Escape') {
        if (noteOpen) setNoteOpen(false);
        else onClose();
      } else if (e.key === 'ArrowRight') {
        setPdfPage((p) => Math.min(totalPdfPages, p + 1));
      } else if (e.key === 'ArrowLeft') {
        setPdfPage((p) => Math.max(1, p - 1));
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(2.4, +(z + 0.2).toFixed(2)));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(0.7, +(z - 0.2).toFixed(2)));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [totalPdfPages, noteOpen, onClose]);

  const currentBookPage = pdfPageToBookPage(pdfPage);
  const inChapterRange = pdfPage >= startPdfPage && pdfPage <= endPdfPage;

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex flex-col"
      style={{ backgroundColor: nightMode ? '#09090b' : '#1e2430', color: '#f8fafc' }}
      role="dialog"
      aria-modal="true"
      aria-label={`Fatman 2026 Reader — ${target.chapter.title}`}
    >
      {/* Top Reader Bar */}
      <header
        className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-4"
        style={{ backgroundColor: '#0f141e', borderColor: 'rgba(255,255,255,0.12)' }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reader"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 hover:bg-white/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                style={{ backgroundColor: subj.accent }}
              >
                {subj.name}
              </span>
              {target.slicePartLabel && (
                <span className="truncate text-[10.5px] text-slate-300">{target.slicePartLabel}</span>
              )}
            </div>
            <div className="truncate text-[13px] font-bold text-white">{target.chapter.title}</div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className="hidden rounded-md border border-white/15 bg-white/5 px-2 py-1 font-mono text-[11px] font-semibold tabular-nums sm:inline-flex"
            title="Current printed book page & PDF page"
          >
            {currentBookPage ? `Book p.${currentBookPage}` : `PDF p.${pdfPage}`}
            {inChapterRange ? ` · ${target.pageStart}–${target.pageEnd}` : ''}
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.7, +(z - 0.2).toFixed(2)))}
            aria-label="Zoom out"
            className="hidden h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 sm:inline-flex"
          >
            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.4, +(z + 0.2).toFixed(2)))}
            aria-label="Zoom in"
            className="hidden h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 sm:inline-flex"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setNightMode((v) => !v)}
            aria-label={nightMode ? 'Normal page view' : 'Night dark filter'}
            title={nightMode ? 'Normal paper' : 'Dark reading filter'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 hover:bg-white/10"
          >
            {nightMode ? <Sun className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" /> : <Moon className="h-3.5 w-3.5" aria-hidden="true" />}
          </button>
        </div>
      </header>

      {/* Scrollable Page Canvas */}
      <div
        ref={scrollRef}
        className="relative flex flex-1 flex-col items-center overflow-auto px-1.5 py-3 sm:px-4"
        onTouchStart={(e) => {
          if (e.touches.length === 2) {
            touchXRef.current = null;
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            pinchRef.current = { dist: Math.hypot(dx, dy), zoom };
          } else if (e.touches.length === 1 && zoom <= 1.05) {
            touchXRef.current = e.touches[0].clientX;
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinchRef.current) {
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            const dist = Math.hypot(dx, dy);
            if (pinchRef.current.dist > 20) {
              const next = Math.max(0.7, Math.min(2.6, pinchRef.current.zoom * (dist / pinchRef.current.dist)));
              setZoom(+next.toFixed(2));
            }
          }
        }}
        onTouchEnd={(e) => {
          if (e.touches.length < 2) pinchRef.current = null;
          if (e.touches.length === 0 && e.changedTouches.length === 1) {
            const now = Date.now();
            if (now - lastTapRef.current < 280) {
              setZoom((z) => (z > 1.25 ? 1.0 : 1.75));
              touchXRef.current = null;
              lastTapRef.current = 0;
              return;
            }
            lastTapRef.current = now;
          }
          if (touchXRef.current === null || zoom > 1.05) {
            touchXRef.current = null;
            return;
          }
          const dx = e.changedTouches[0].clientX - touchXRef.current;
          touchXRef.current = null;
          if (dx < -65) setPdfPage((p) => Math.min(totalPdfPages, p + 1));
          else if (dx > 65) setPdfPage((p) => Math.max(1, p - 1));
        }}
      >
        {loadingDoc ? (
          <div className="my-auto text-center text-sm text-slate-300">
            Loading Fatman 2026 page {currentBookPage ?? pdfPage}…
          </div>
        ) : loadErr ? (
          <div className="my-auto max-w-sm rounded-xl border border-rose-500/40 bg-rose-950/50 p-4 text-center text-xs text-rose-200">
            {loadErr}
          </div>
        ) : (
          <div className="relative shadow-2xl">
            <canvas
              ref={canvasRef}
              className="block rounded bg-white transition-opacity duration-150"
              style={{
                opacity: renderingPage ? 0.65 : 1,
                filter: nightMode ? 'invert(0.92) hue-rotate(180deg) contrast(1.06)' : undefined,
              }}
            />
          </div>
        )}
      </div>

      {/* Inline Memory Hook Drawer */}
      {noteOpen && (
        <div
          className="shrink-0 border-t px-3 py-2.5 sm:px-4"
          style={{ backgroundColor: '#131926', borderColor: 'rgba(255,255,255,0.14)' }}
        >
          <div className="mx-auto max-w-2xl space-y-2">
            <textarea
              rows={2}
              maxLength={280}
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="Write 2–3 line memory hook (articles, dates, mnemonics)…"
              className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-1.5 text-xs text-white outline-none focus:border-indigo-400"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setNoteOpen(false)}
                className="rounded-lg border border-white/15 px-3 py-1 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  target.onSaveNote(noteDraft);
                  setNoteOpen(false);
                }}
                className="rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                Save Hook
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Docked Bottom Navigation & Lock-In Bar (single row on iPhone 393px) */}
      <footer
        className="flex shrink-0 flex-nowrap items-center justify-between gap-1.5 border-t px-2.5 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:gap-2 sm:px-4"
        style={{ backgroundColor: '#0f141e', borderColor: 'rgba(255,255,255,0.12)' }}
      >
        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            disabled={pdfPage <= 1}
            onClick={() => setPdfPage((p) => Math.max(1, p - 1))}
            aria-label="Previous page"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="min-w-[46px] text-center font-mono text-[11px] font-bold tabular-nums text-slate-100 sm:min-w-[68px] sm:text-[11.5px]">
            {currentBookPage ? `p.${currentBookPage}` : `PDF ${pdfPage}`}
          </span>
          <button
            type="button"
            disabled={pdfPage >= totalPdfPages}
            onClick={() => setPdfPage((p) => Math.min(totalPdfPages, p + 1))}
            aria-label="Next page"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={() => setNoteOpen((v) => !v)}
            aria-label="Memory hook"
            title="Memory hook"
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 text-xs font-semibold text-slate-100 hover:bg-white/10 sm:px-2.5"
          >
            <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Hook</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              target.onLaunchPyqs();
            }}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 text-[11.5px] font-semibold text-slate-100 hover:bg-white/10 sm:px-2.5 sm:text-xs"
          >
            PYQs
            <ArrowRight className="hidden h-3 w-3 sm:inline" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              target.onMarkDone();
              onClose();
            }}
            className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-600 px-2.5 text-[11.5px] font-bold text-white hover:bg-emerald-500 sm:px-3 sm:text-xs"
          >
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {target.isDone ? 'Read ✓' : target.markLabel}
          </button>
        </div>
      </footer>
    </div>,
    document.body
  );
}
