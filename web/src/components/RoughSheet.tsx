import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eraser,
  Maximize2,
  Minimize2,
  PenTool,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';

type SheetMode = 'draw' | 'type';
type PaperStyle = 'grid' | 'dots' | 'blank';

interface RoughSheetProps {
  open: boolean;
  onClose: () => void;
  /** Pass true inside the light-themed CBT exam simulator (Eduquity / TCS iON). */
  forceLight?: boolean;
  /** Optional storage key suffix so scratch text stays separate per screen if desired. */
  contextLabel?: string;
}

const PEN_WIDTHS = [2, 4, 7] as const;
const LIGHT_INKS = ['#0f172a', '#1d4ed8', '#dc2626', '#059669'] as const;
const DARK_INKS = ['#f8fafc', '#818cf8', '#fb7185', '#34d399'] as const;

export function RoughSheet({
  open,
  onClose,
  forceLight = false,
  contextLabel = 'Scratchpad',
}: RoughSheetProps) {
  const [mode, setMode] = useState<SheetMode>('draw');
  const [paper, setPaper] = useState<PaperStyle>('grid');
  const [expanded, setExpanded] = useState(false);
  const [peek, setPeek] = useState(false);
  const [eraser, setEraser] = useState(false);
  const [inkIdx, setInkIdx] = useState(0);
  const [penWidth, setPenWidth] = useState<number>(2);
  const [notes, setNotes] = useState('');
  const [undoCount, setUndoCount] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokeRef = useRef<{ drawing: boolean; lastX: number; lastY: number }>({
    drawing: false,
    lastX: 0,
    lastY: 0,
  });
  const historyRef = useRef<ImageData[]>([]);
  const savedDataUrlRef = useRef<string | null>(null);
  const drawVersionRef = useRef(0);

  const isLightTheme =
    forceLight ||
    (typeof document !== 'undefined' &&
      (document.documentElement.getAttribute('data-theme') === 'light' ||
        document.documentElement.getAttribute('data-theme') === 'sepia'));

  const inks = isLightTheme ? LIGHT_INKS : DARK_INKS;
  const activeInk = inks[inkIdx % inks.length];

  // Resize canvas to crisp devicePixelRatio while preserving existing drawing
  const syncCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const prevUrl =
      canvas.width > 0 && canvas.height > 0 ? canvas.toDataURL('image/png') : savedDataUrlRef.current;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const nextW = Math.round(rect.width * dpr);
    const nextH = Math.round(rect.height * dpr);
    if (canvas.width === nextW && canvas.height === nextH) return;

    canvas.width = nextW;
    canvas.height = nextH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const restoreSrc = savedDataUrlRef.current || prevUrl;
    if (restoreSrc) {
      const ver = drawVersionRef.current;
      const img = new Image();
      img.onload = () => {
        if (drawVersionRef.current !== ver) return;
        ctx.drawImage(img, 0, 0, rect.width, rect.height);
      };
      img.src = restoreSrc;
    }
  }, []);

  useEffect(() => {
    if (!open || mode !== 'draw') return;
    const id = window.setTimeout(syncCanvasSize, 20);
    window.addEventListener('resize', syncCanvasSize);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('resize', syncCanvasSize);
    };
  }, [open, mode, expanded, syncCanvasSize]);

  // Persist canvas snapshot when closing or switching Draw <-> Type
  const snapshotCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (canvas && canvas.width > 0 && canvas.height > 0) {
      try {
        savedDataUrlRef.current = canvas.toDataURL('image/png');
      } catch {
        // ignore taint
      }
    }
  }, []);

  // Close cleanly on Escape without triggering parent hotkeys
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        snapshotCanvas();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose, snapshotCanvas]);

  const pushUndo = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || canvas.width === 0 || canvas.height === 0) return;
    try {
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      historyRef.current = [...historyRef.current.slice(-14), imgData];
      setUndoCount(historyRef.current.length);
    } catch {
      // ignore
    }
  };

  const handleUndo = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || historyRef.current.length === 0) return;
    const last = historyRef.current.pop();
    setUndoCount(historyRef.current.length);
    if (last) {
      ctx.putImageData(last, 0, 0);
      snapshotCanvas();
    }
  };

  const handleClear = () => {
    if (mode === 'type') {
      setNotes('');
      return;
    }
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    pushUndo();
    drawVersionRef.current += 1;
    savedDataUrlRef.current = null;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  };

  const getLocalPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = getLocalPos(e);
    pushUndo();
    strokeRef.current = { drawing: true, lastX: x, lastY: y };
    const ctx = e.currentTarget.getContext('2d');
    if (!ctx) return;
    const pressureScale = e.pointerType === 'pen' && e.pressure > 0 ? 0.65 + e.pressure * 0.9 : 1;
    ctx.globalCompositeOperation = eraser ? 'destination-out' : 'source-over';
    ctx.fillStyle = activeInk;
    ctx.beginPath();
    ctx.arc(x, y, ((eraser ? penWidth * 3.8 : penWidth) * pressureScale) / 2, 0, Math.PI * 2);
    ctx.fill();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!strokeRef.current.drawing) return;
    e.preventDefault();
    const { x, y } = getLocalPos(e);
    const ctx = e.currentTarget.getContext('2d');
    if (!ctx) return;
    const pressureScale = e.pointerType === 'pen' && e.pressure > 0 ? 0.65 + e.pressure * 0.9 : 1;
    ctx.globalCompositeOperation = eraser ? 'destination-out' : 'source-over';
    ctx.strokeStyle = activeInk;
    ctx.lineWidth = (eraser ? penWidth * 3.8 : penWidth) * pressureScale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(strokeRef.current.lastX, strokeRef.current.lastY);
    ctx.lineTo(x, y);
    ctx.stroke();
    strokeRef.current.lastX = x;
    strokeRef.current.lastY = y;
  };

  const handlePointerUp = () => {
    if (!strokeRef.current.drawing) return;
    strokeRef.current.drawing = false;
    snapshotCanvas();
  };

  if (!open) return null;

  const surfaceBg = forceLight
    ? peek
      ? 'rgba(255, 255, 255, 0.86)'
      : '#ffffff'
    : peek
      ? 'color-mix(in srgb, var(--surface) 84%, transparent)'
      : 'var(--surface)';

  const borderCol = forceLight ? '#cbd5e1' : 'var(--border-strong)';
  const textCol = forceLight ? '#0f172a' : 'var(--text)';
  const mutedCol = forceLight ? '#475569' : 'var(--text-muted)';
  const chipBg = forceLight ? '#f1f5f9' : 'var(--surface-2)';
  const activeBg = forceLight ? '#1d4ed8' : 'var(--accent)';
  const dotCol = isLightTheme ? 'rgba(15,23,42,0.14)' : 'rgba(248,250,252,0.14)';
  const gridCol = isLightTheme ? 'rgba(15,23,42,0.08)' : 'rgba(248,250,252,0.08)';

  const paperBgImage =
    paper === 'grid'
      ? `linear-gradient(to right, ${gridCol} 1px, transparent 1px), linear-gradient(to bottom, ${gridCol} 1px, transparent 1px)`
      : paper === 'dots'
        ? `radial-gradient(${dotCol} 1.25px, transparent 1.25px)`
        : 'none';

  const paperBgSize = paper === 'grid' ? '22px 22px' : paper === 'dots' ? '18px 18px' : undefined;

  return (
    <aside
      role="dialog"
      aria-label="Rough Sheet scratchpad"
      onKeyDown={(e) => e.stopPropagation()}
      className={`fixed z-[70] flex flex-col overflow-hidden border shadow-2xl transition-[width,height] duration-200 ${
        expanded
          ? 'inset-3 sm:inset-6 rounded-2xl'
          : 'inset-x-0 bottom-0 h-[52vh] rounded-t-2xl md:inset-x-auto md:bottom-4 md:right-4 md:h-[470px] md:w-[440px] md:rounded-2xl'
      }`}
      style={{
        backgroundColor: surfaceBg,
        borderColor: borderCol,
        color: textCol,
        backdropFilter: peek ? 'blur(4px)' : undefined,
      }}
    >
      {/* Header Bar */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2"
        style={{ borderColor: borderCol }}
      >
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold">
            <PenTool className="h-3.5 w-3.5" style={{ color: activeBg }} aria-hidden="true" />
            Rough Sheet
          </span>
          <span className="hidden text-[10.5px] sm:inline" style={{ color: mutedCol }}>
            {contextLabel}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {/* Draw / Type Switch */}
          <div className="inline-flex rounded-lg border p-0.5" style={{ borderColor: borderCol, backgroundColor: chipBg }}>
            <button
              type="button"
              onClick={() => {
                setMode('draw');
              }}
              aria-pressed={mode === 'draw'}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: mode === 'draw' ? activeBg : 'transparent',
                color: mode === 'draw' ? '#fff' : mutedCol,
              }}
            >
              <PenTool className="h-3 w-3" aria-hidden="true" />
              Draw
            </button>
            <button
              type="button"
              onClick={() => {
                snapshotCanvas();
                setMode('type');
              }}
              aria-pressed={mode === 'type'}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: mode === 'type' ? activeBg : 'transparent',
                color: mode === 'type' ? '#fff' : mutedCol,
              }}
            >
              <Type className="h-3 w-3" aria-hidden="true" />
              Type
            </button>
          </div>

          <button
            type="button"
            onClick={() => setPeek((v) => !v)}
            aria-pressed={peek}
            title="Toggle translucent Peek mode"
            className="rounded-md border px-2 py-1 text-[10.5px] font-semibold"
            style={{
              borderColor: peek ? activeBg : borderCol,
              backgroundColor: peek ? (forceLight ? '#dbeafe' : 'var(--accent-bg)') : chipBg,
              color: peek ? activeBg : mutedCol,
            }}
          >
            Peek
          </button>

          <button
            type="button"
            onClick={() => {
              snapshotCanvas();
              setExpanded((v) => !v);
            }}
            aria-label={expanded ? 'Dock rough sheet' : 'Expand rough sheet'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border"
            style={{ borderColor: borderCol, backgroundColor: chipBg, color: mutedCol }}
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" /> : <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={() => {
              snapshotCanvas();
              onClose();
            }}
            aria-label="Close rough sheet"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border"
            style={{ borderColor: borderCol, backgroundColor: chipBg, color: mutedCol }}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Tool Strip */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5"
        style={{ borderColor: borderCol, backgroundColor: chipBg }}
      >
        {mode === 'draw' ? (
          <>
            <div className="flex items-center gap-1.5">
              {inks.map((c, idx) => {
                const selected = !eraser && inkIdx === idx;
                return (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Ink color ${idx + 1}`}
                    onClick={() => {
                      setEraser(false);
                      setInkIdx(idx);
                    }}
                    className="h-5 w-5 rounded-full border-2 transition-transform"
                    style={{
                      backgroundColor: c,
                      borderColor: selected ? activeBg : borderCol,
                      transform: selected ? 'scale(1.15)' : undefined,
                    }}
                  />
                );
              })}
              <span className="mx-0.5 h-4 w-[1px]" style={{ backgroundColor: borderCol }} aria-hidden="true" />
              {PEN_WIDTHS.map((w) => {
                const on = !eraser && penWidth === w;
                return (
                  <button
                    key={w}
                    type="button"
                    aria-label={`Pen size ${w}`}
                    onClick={() => {
                      setEraser(false);
                      setPenWidth(w);
                    }}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md border"
                    style={{
                      borderColor: on ? activeBg : 'transparent',
                      backgroundColor: on ? (forceLight ? '#dbeafe' : 'var(--accent-bg)') : 'transparent',
                    }}
                  >
                    <span
                      className="rounded-full"
                      style={{ width: w + 3, height: w + 3, backgroundColor: activeInk }}
                    />
                  </button>
                );
              })}
              <button
                type="button"
                aria-label="Eraser"
                aria-pressed={eraser}
                onClick={() => setEraser((v) => !v)}
                className="inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10.5px] font-semibold"
                style={{
                  borderColor: eraser ? activeBg : borderCol,
                  backgroundColor: eraser ? activeBg : 'transparent',
                  color: eraser ? '#fff' : mutedCol,
                }}
              >
                <Eraser className="h-3 w-3" aria-hidden="true" />
                Erase
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPaper((p) => (p === 'grid' ? 'dots' : p === 'dots' ? 'blank' : 'grid'))}
                className="rounded-md border px-2 py-0.5 text-[10.5px] font-semibold capitalize"
                style={{ borderColor: borderCol, color: mutedCol }}
                title="Cycle paper background"
              >
                {paper}
              </button>
              <button
                type="button"
                disabled={undoCount === 0}
                onClick={handleUndo}
                aria-label="Undo stroke"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md border disabled:opacity-35"
                style={{ borderColor: borderCol, color: textCol }}
              >
                <Undo2 className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleClear}
                aria-label="Clear sheet"
                className="inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10.5px] font-semibold"
                style={{ borderColor: borderCol, color: forceLight ? '#dc2626' : 'var(--danger)' }}
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                Clear
              </button>
            </div>
          </>
        ) : (
          <div className="flex w-full items-center justify-between text-[11px]" style={{ color: mutedCol }}>
            <span>Quick rough work — ratios, algebra, multiplication</span>
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold"
              style={{ borderColor: borderCol, color: forceLight ? '#dc2626' : 'var(--danger)' }}
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Surface Area */}
      <div
        className="relative min-h-0 flex-1 overflow-hidden"
        style={{
          backgroundImage: mode === 'draw' ? paperBgImage : 'none',
          backgroundSize: mode === 'draw' ? paperBgSize : undefined,
        }}
      >
        {mode === 'draw' ? (
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={handlePointerUp}
            className="h-full w-full cursor-crosshair touch-none select-none"
            aria-label="Drawing canvas for rough work"
          />
        ) : (
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={'Example:\nD = S × T\n(150 + 350) / 40 = 12.5 m/s\n12.5 × 18/5 = 45 km/h'}
            aria-label="Typed rough work"
            autoFocus
            className="h-full w-full resize-none bg-transparent p-3.5 font-mono text-[13px] leading-relaxed outline-none"
            style={{ color: textCol }}
          />
        )}
      </div>
    </aside>
  );
}
