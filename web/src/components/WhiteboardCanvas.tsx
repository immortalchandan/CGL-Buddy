import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Trash2, X } from 'lucide-react';
import {
  MATH_QUICK_SYMBOLS,
  WORLD_LIMIT,
  drawBoardElement,
  drawInfinitePaperBackground,
  drawShape,
  drawStroke,
  getElementsBounds,
  hitTestElement,
  makeElementId,
  type BoardElement,
  type BoardPaper,
  type BoardPoint,
  type BoardShapeEl,
  type BoardStrokeEl,
  type BoardTextEl,
  type BoardTheme,
  type BoardTool,
  type LiveStrokeDraft,
  type PeerCursor,
  type VanishStroke,
} from '@/lib/whiteboardSync';

interface LaserPoint {
  x: number;
  y: number;
  color: string;
  ts: number;
}

interface TextEditorState {
  id?: string;
  x: number;
  y: number;
  text: string;
  color: string;
  size: number;
}

export interface WhiteboardCanvasProps {
  pageIdx: number;
  paper: BoardPaper;
  theme: BoardTheme;
  elements: BoardElement[];
  remoteDrafts: Record<string, LiveStrokeDraft>;
  remoteVanish?: Record<string, VanishStroke>;
  peerCursors: Record<string, PeerCursor>;
  tool: BoardTool;
  color: string;
  strokeWidth: number;
  textSize: number;
  vanishTtlMs?: number;
  authorId: string;
  palmReject: boolean;
  /** Silently enables palm rejection only after a real active stylus (`pointerType === 'pen'`) touches the canvas, so iPhone/finger writing always works without a toggle pill. */
  autoPalmLock?: boolean;
  readOnly?: boolean;
  compact?: boolean;
  defaultZoom?: number;
  /**
   * Automatically eases camera ONLY when:
   * - a REMOTE peer's stroke/laser lands outside the visible frame,
   * - the container resizes (rotation / RoughSheet expand ↔ collapse) and ink would clip,
   * - pageIdx changes, or user taps Fit.
   * NEVER zooms in or shifts the paper underneath your own local handwriting!
   */
  autoFit?: boolean;
  /** Re-frames existing strokes smoothly only on container resize (expand/collapse/rotate) for solo Draw sheets. */
  fitOnResize?: boolean;
  /** Extra bottom clearance (px) so auto-fit never parks strokes behind a floating bottom tool dock. */
  fitInsetBottom?: number;
  onStylusDetected?: () => void;
  onStrokeStart?: (draft: LiveStrokeDraft) => void;
  onStrokeChunk?: (id: string, pts: BoardPoint[]) => void;
  onStrokeAbort?: (id: string) => void;
  onVanishStart?: (stroke: VanishStroke) => void;
  onVanishChunk?: (id: string, pts: BoardPoint[]) => void;
  onVanishEnd?: (id: string) => void;
  onVanishAbort?: (id: string) => void;
  onCommitElement?: (el: BoardElement, prev?: BoardElement | null) => void;
  onDeleteElements?: (ids: string[]) => void;
  onCursor?: (x: number, y: number, laser: boolean) => void;
  onZoomChange?: (zoom: number) => void;
  onCameraChange?: (cam: { x: number; y: number; zoom: number }) => void;
  resetViewSignal?: number;
  fitContentSignal?: number;
  zoomStepSignal?: { n: number; factor: number };
}

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 4.0;

/**
 * Infinite collaborative 2D canvas:
 * World coordinate `(x, y)` is shared across phone, tablet, and laptop so strokes always align.
 * `cam = { x, y }` holds the world point currently at the viewport center.
 */
export function WhiteboardCanvas({
  pageIdx,
  paper,
  theme,
  elements,
  remoteDrafts,
  remoteVanish = {},
  peerCursors,
  tool,
  color,
  strokeWidth,
  textSize,
  vanishTtlMs = 2500,
  authorId,
  palmReject,
  autoPalmLock = false,
  readOnly = false,
  compact = false,
  defaultZoom,
  autoFit = false,
  fitOnResize = false,
  fitInsetBottom = 0,
  onStylusDetected,
  onStrokeStart,
  onStrokeChunk,
  onStrokeAbort,
  onVanishStart,
  onVanishChunk,
  onVanishEnd,
  onVanishAbort,
  onCommitElement,
  onDeleteElements,
  onCursor,
  onZoomChange,
  onCameraChange,
  resetViewSignal = 0,
  fitContentSignal = 0,
  zoomStepSignal,
}: WhiteboardCanvasProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 800, h: 500 });

  const initZoom = defaultZoom ?? (compact ? 0.52 : 1);
  // World camera: center coordinate (x, y) + zoom scale
  const [cam, setCam] = useState<{ x: number; y: number; zoom: number }>({
    x: 0,
    y: 0,
    zoom: initZoom,
  });
  // Single source of truth for camera during 60fps animations, pinches, pans, and streaming remote chunks.
  // NEVER mirror React `cam` state back into `camRef` during render — that snaps the watcher's camera back
  // to the stale pre-animation position on every incoming stroke/cursor chunk!
  const camRef = useRef(cam);

  // Text editor overlay
  const [textEditor, setTextEditor] = useState<TextEditorState | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);

  // Spacebar temporary pan on laptops
  const spaceDownRef = useRef(false);
  // Silently tracks whether a real active stylus (Apple Pencil / S-Pen) is used on this device
  const activePenDetectedRef = useRef(false);
  const lastTouchDownAtRef = useRef(0);
  // Locks out ALL drawing from the moment >=2 fingers touch until EVERY finger lifts (size === 0)
  const multiTouchLockRef = useRef(false);

  // Active interaction refs (each strictly owns a single pointerId so extra fingers NEVER corrupt a stroke!)
  const activeStrokeRef = useRef<LiveStrokeDraft | null>(null);
  const activeStrokePointerIdRef = useRef<number>(-1);
  const pendingChunkRef = useRef<BoardPoint[]>([]);
  const lastChunkAtRef = useRef(0);
  // Apple-style disappearing red explainer ink strokes (grouped hold timer: resets on every lift!)
  const localVanishRef = useRef<VanishStroke[]>([]);
  const localVanishHoldStartRef = useRef<number | null>(null);
  const localVanishFadeStartRef = useRef<number | null>(null);
  const localVanishGroupTtlRef = useRef<number>(vanishTtlMs);
  localVanishGroupTtlRef.current = vanishTtlMs;
  const activeVanishRef = useRef<VanishStroke | null>(null);
  const activeVanishPointerIdRef = useRef<number>(-1);
  const pendingVanishChunkRef = useRef<BoardPoint[]>([]);
  const lastVanishChunkAtRef = useRef(0);
  const activeShapeRef = useRef<{ shape: BoardShapeEl['shape']; x1: number; y1: number; x2: number; y2: number } | null>(null);
  const activeShapePointerIdRef = useRef<number>(-1);
  const erasingRef = useRef<{ active: boolean; pointerId: number; erased: Set<string> }>({
    active: false,
    pointerId: -1,
    erased: new Set(),
  });
  const panDragRef = useRef<{
    active: boolean;
    pointerId: number;
    sx: number;
    sy: number;
    camX: number;
    camY: number;
  }>({ active: false, pointerId: -1, sx: 0, sy: 0, camX: 0, camY: 0 });
  const touchPtsRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{
    dist: number;
    wx: number;
    wy: number;
    zoom: number;
  } | null>(null);
  const draggingTextRef = useRef<{ el: BoardTextEl; ox: number; oy: number; pointerId: number; moved: boolean } | null>(null);
  const laserTrailRef = useRef<LaserPoint[]>([]);
  const rafLaserRef = useRef(0);
  const rafDrawRef = useRef(0);
  const rafFitRef = useRef(0);
  const camSyncTimerRef = useRef<number | null>(null);
  const manualGraceUntilRef = useRef<number>(0);
  const autoFitPendingRef = useRef<boolean>(false);
  const autoFitTimerRef = useRef<number | null>(null);
  const prevBoxRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const prevPageIdxRef = useRef<number>(pageIdx);
  const lastRemoteSigRef = useRef<string>('');
  const lastRemoteElSigRef = useRef<string>('');
  const fitTargetRef = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const remoteFitTimerRef = useRef<number | null>(null);

  const elementsRef = useRef(elements);
  elementsRef.current = elements;
  const remoteDraftsRef = useRef(remoteDrafts);
  remoteDraftsRef.current = remoteDrafts;
  const remoteVanishRef = useRef(remoteVanish);
  remoteVanishRef.current = remoteVanish;
  const peerCursorsRef = useRef(peerCursors);
  peerCursorsRef.current = peerCursors;
  const pageIdxRef = useRef(pageIdx);
  pageIdxRef.current = pageIdx;

  const renderRef = useRef<() => void>(() => {});

  const cancelAutoFitAnim = useCallback(() => {
    if (rafFitRef.current) {
      cancelAnimationFrame(rafFitRef.current);
      rafFitRef.current = 0;
    }
    fitTargetRef.current = null;
  }, []);

  const commitCamSync = useCallback(
    (clamped: { x: number; y: number; zoom: number }) => {
      setCam(clamped);
      onZoomChange?.(clamped.zoom);
      onCameraChange?.(clamped);
    },
    [onZoomChange, onCameraChange]
  );

  // Low-latency camera update: writes ref + schedules single rAF paint without React re-render churn on pinch/wheel.
  const updateCam = useCallback(
    (next: { x: number; y: number; zoom: number }, immediateState = false) => {
      const clamped = {
        x: Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, next.x)),
        y: Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, next.y)),
        zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next.zoom)),
      };
      camRef.current = clamped;
      if (immediateState) {
        if (camSyncTimerRef.current !== null) {
          window.clearTimeout(camSyncTimerRef.current);
          camSyncTimerRef.current = null;
        }
        commitCamSync(clamped);
      } else {
        if (!rafDrawRef.current) {
          rafDrawRef.current = requestAnimationFrame(() => {
            rafDrawRef.current = 0;
            renderRef.current();
          });
        }
        if (camSyncTimerRef.current !== null) window.clearTimeout(camSyncTimerRef.current);
        camSyncTimerRef.current = window.setTimeout(() => {
          camSyncTimerRef.current = null;
          commitCamSync(camRef.current);
        }, 90);
      }
    },
    [commitCamSync]
  );

  const animateCamTo = useCallback(
    (target: { x: number; y: number; zoom: number }) => {
      const clampedTarget = {
        x: Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, target.x)),
        y: Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, target.y)),
        zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, target.zoom)),
      };
      // Update target in place if an animation is already running — NEVER cancel & restart rAF mid-flight!
      fitTargetRef.current = clampedTarget;
      if (rafFitRef.current) return;

      let lastTs = performance.now();
      const step = (now: number) => {
        const goal = fitTargetRef.current;
        if (!goal) {
          rafFitRef.current = 0;
          return;
        }
        const dt = Math.min(0.05, Math.max(0.008, (now - lastTs) / 1000));
        lastTs = now;
        const cur = camRef.current;
        const k = 1 - Math.exp(-dt * 9.5);
        const nx = cur.x + (goal.x - cur.x) * k;
        const ny = cur.y + (goal.y - cur.y) * k;
        const nz = cur.zoom + (goal.zoom - cur.zoom) * k;
        const close =
          Math.abs(nx - goal.x) < 0.8 &&
          Math.abs(ny - goal.y) < 0.8 &&
          Math.abs(nz - goal.zoom) < 0.004;
        if (close) {
          rafFitRef.current = 0;
          fitTargetRef.current = null;
          camRef.current = goal;
          renderRef.current();
          commitCamSync(goal);
          return;
        }
        camRef.current = { x: nx, y: ny, zoom: nz };
        renderRef.current();
        rafFitRef.current = requestAnimationFrame(step);
      };
      rafFitRef.current = requestAnimationFrame(step);
    },
    [commitCamSync]
  );

  const computeCombinedBounds = useCallback(
    (includeLocalActive = false): { minX: number; minY: number; maxX: number; maxY: number } | null => {
      const pIdx = pageIdxRef.current;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let found = false;
      const expandPt = (x: number, y: number, pad: number) => {
        found = true;
        if (x - pad < minX) minX = x - pad;
        if (y - pad < minY) minY = y - pad;
        if (x + pad > maxX) maxX = x + pad;
        if (y + pad > maxY) maxY = y + pad;
      };

      const committed = getElementsBounds(elementsRef.current, pIdx);
      if (committed) {
        found = true;
        minX = Math.min(minX, committed.minX);
        minY = Math.min(minY, committed.minY);
        maxX = Math.max(maxX, committed.maxX);
        maxY = Math.max(maxY, committed.maxY);
      }
      for (const draft of Object.values(remoteDraftsRef.current)) {
        if (draft.pageIdx !== pIdx) continue;
        for (const pt of draft.pts) expandPt(pt[0], pt[1], draft.width + 6);
      }
      for (const rv of Object.values(remoteVanishRef.current)) {
        if (rv.pageIdx !== pIdx) continue;
        for (const pt of rv.pts) expandPt(pt[0], pt[1], rv.width + 10);
      }
      if (includeLocalActive) {
        const ld = activeStrokeRef.current;
        if (ld && ld.pageIdx === pIdx) {
          for (const pt of ld.pts) expandPt(pt[0], pt[1], ld.width + 6);
        }
        const lv = activeVanishRef.current;
        if (lv && lv.pageIdx === pIdx) {
          for (const pt of lv.pts) expandPt(pt[0], pt[1], lv.width + 10);
        }
      }
      return found ? { minX, minY, maxX, maxY } : null;
    },
    []
  );

  const runAutoFit = useCallback(
    (force = false, instant = false) => {
      if (!force && !autoFit) return;
      const isBusy =
        Boolean(activeStrokeRef.current) ||
        Boolean(activeVanishRef.current) ||
        Boolean(activeShapeRef.current) ||
        panDragRef.current.active ||
        Boolean(pinchRef.current) ||
        erasingRef.current.active ||
        Boolean(draggingTextRef.current) ||
        Boolean(textEditor);
      if (!force && isBusy) {
        autoFitPendingRef.current = true;
        return;
      }
      if (!force && Date.now() < manualGraceUntilRef.current) {
        // Re-check automatically right after user's manual zoom/pan grace window expires
        if (autoFitTimerRef.current !== null) window.clearTimeout(autoFitTimerRef.current);
        const waitMs = Math.max(120, manualGraceUntilRef.current - Date.now() + 40);
        autoFitTimerRef.current = window.setTimeout(() => {
          autoFitTimerRef.current = null;
          runAutoFit(false, false);
        }, waitMs);
        return;
      }
      autoFitPendingRef.current = false;

      const b = computeCombinedBounds(force);
      if (!b) {
        if (force) {
          const target = { x: 0, y: 0, zoom: initZoom };
          if (instant) updateCam(target, true);
          else animateCamTo(target);
        }
        return;
      }

      const maxAutoZoom = compact ? 1.25 : 1.12;
      const screenPad = compact ? 22 : 36;
      const topPad = screenPad;
      const bottomPad = screenPad + Math.max(0, fitInsetBottom);
      const cur = camRef.current;
      // Check clipping against the in-flight animation goal (if any) so incoming chunks don't re-trigger mid-flight
      const refCam = !force && fitTargetRef.current ? fitTargetRef.current : cur;
      const visW = Math.max(100, boxSize.w - screenPad * 2);
      const visH = Math.max(80, boxSize.h - topPad - bottomPad);
      const visCenterOffsetY = (bottomPad - topPad) / 2;
      const curLeft = refCam.x - visW / 2 / refCam.zoom;
      const curRight = refCam.x + visW / 2 / refCam.zoom;
      const curTop = refCam.y - (boxSize.h / 2 - topPad) / refCam.zoom;
      const curBottom = refCam.y + (boxSize.h / 2 - bottomPad) / refCam.zoom;

      const edgeHyst = force ? 0 : 10 / Math.max(0.2, refCam.zoom);
      const outside =
        b.minX < curLeft - edgeHyst ||
        b.maxX > curRight + edgeHyst ||
        b.minY < curTop - edgeHyst ||
        b.maxY > curBottom + edgeHyst;

      // Only move camera when content is actually clipped outside safe bounds (+10px hysteresis against jitter).
      // NEVER auto-zoom IN on tiny strokes!
      if (!force && !outside) return;

      const bwRaw = Math.max(1, b.maxX - b.minX);
      const bhRaw = Math.max(1, b.maxY - b.minY);
      // Pre-pad zoom-out by 18% breathing room on non-forced fits so watcher smoothly zooms out ONCE
      // instead of micro-stepping 40 times while the writer finishes writing!
      const marginMul = force ? 1 : 1.18;
      const bw = Math.max(260, (bwRaw + (compact ? 40 : 72)) * marginMul);
      const bh = Math.max(170, (bhRaw + (compact ? 32 : 56)) * marginMul);
      const zoomCap = force ? 2.0 : Math.min(refCam.zoom, maxAutoZoom);
      const targetZ = Math.max(MIN_ZOOM, Math.min(zoomCap, Math.min(visW / bw, visH / bh)));
      const target = {
        x: (b.minX + b.maxX) / 2,
        y: (b.minY + b.maxY) / 2 + visCenterOffsetY / targetZ,
        zoom: targetZ,
      };
      // Skip tiny camera nudges that read as visual wobble
      if (
        !force &&
        Math.abs(target.x - refCam.x) < 12 &&
        Math.abs(target.y - refCam.y) < 12 &&
        Math.abs(target.zoom - refCam.zoom) < 0.03
      ) {
        return;
      }
      if (instant) updateCam(target, true);
      else animateCamTo(target);
    },
    [autoFit, boxSize.w, boxSize.h, compact, fitInsetBottom, initZoom, textEditor, computeCombinedBounds, animateCamTo, updateCam]
  );

  // Clean up timers/rAF on unmount
  useEffect(() => {
    return () => {
      cancelAutoFitAnim();
      if (camSyncTimerRef.current !== null) window.clearTimeout(camSyncTimerRef.current);
      if (autoFitTimerRef.current !== null) window.clearTimeout(autoFitTimerRef.current);
      if (remoteFitTimerRef.current !== null) window.clearTimeout(remoteFitTimerRef.current);
    };
  }, [cancelAutoFitAnim]);

  // Measure container cleanly
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 10 && r.height > 10) setBoxSize({ w: r.width, h: r.height });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Spacebar temporary pan tool for laptop users
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      if (e.code === 'Space' && !e.repeat) spaceDownRef.current = true;
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDownRef.current = false;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  // Reset camera to origin (0,0) at default zoom
  useEffect(() => {
    if (resetViewSignal === 0) return;
    manualGraceUntilRef.current = 0;
    animateCamTo({ x: 0, y: 0, zoom: initZoom });
  }, [resetViewSignal, initZoom, animateCamTo]);

  // Manual Fit button immediately cancels grace window and frames ALL content (local + remote + laser)
  useEffect(() => {
    if (fitContentSignal === 0) return;
    manualGraceUntilRef.current = 0;
    runAutoFit(true, false);
  }, [fitContentSignal, runAutoFit]);

  // Smart collaborative auto-fit: ONLY triggers when REMOTE peers add/draw off-screen or page switches.
  // Committed remote strokes fit smoothly right away; streaming 60fps remote drafts are debounced 180ms
  // so the watcher's camera NEVER jitters or restarts rAF on every stroke chunk!
  useEffect(() => {
    if (!autoFit) return;
    const switchedPage = prevPageIdxRef.current !== pageIdx;
    prevPageIdxRef.current = pageIdx;
    if (switchedPage) {
      manualGraceUntilRef.current = 0;
      if (remoteFitTimerRef.current !== null) {
        window.clearTimeout(remoteFitTimerRef.current);
        remoteFitTimerRef.current = null;
      }
      const b = computeCombinedBounds(false);
      if (!b) animateCamTo({ x: 0, y: 0, zoom: initZoom });
      else runAutoFit(true, false);
      return;
    }
    const remoteEls = elements.filter((el) => el.pageIdx === pageIdx && el.authorId !== authorId);
    const remoteElSig = `${remoteEls.length}:${remoteEls[remoteEls.length - 1]?.id ?? ''}`;
    const remoteDraftList = Object.values(remoteDrafts).filter((d) => d.pageIdx === pageIdx);
    const remoteVanishList = Object.values(remoteVanish).filter((v) => v.pageIdx === pageIdx);
    const sig =
      remoteElSig +
      '|' +
      remoteDraftList.map((d) => `${d.id}:${d.pts.length}`).join(',') +
      '|' +
      remoteVanishList.map((v) => `${v.id}:${v.pts.length}`).join(',');
    if (sig === lastRemoteSigRef.current) return;
    lastRemoteSigRef.current = sig;

    const committedChanged = remoteElSig !== lastRemoteElSigRef.current;
    lastRemoteElSigRef.current = remoteElSig;

    if (remoteEls.length === 0 && remoteDraftList.length === 0 && remoteVanishList.length === 0) return;

    if (committedChanged) {
      if (remoteFitTimerRef.current !== null) {
        window.clearTimeout(remoteFitTimerRef.current);
        remoteFitTimerRef.current = null;
      }
      runAutoFit(false, false);
    } else if (remoteFitTimerRef.current === null) {
      remoteFitTimerRef.current = window.setTimeout(() => {
        remoteFitTimerRef.current = null;
        runAutoFit(false, false);
      }, 180);
    }
  }, [autoFit, elements, remoteDrafts, remoteVanish, pageIdx, authorId, initZoom, computeCombinedBounds, animateCamTo, runAutoFit]);

  // Re-fit smoothly on container resize (phone rotation, iOS keyboard, RoughSheet expand <-> collapse)
  useEffect(() => {
    const prev = prevBoxRef.current;
    const changed = Math.abs(boxSize.w - prev.w) > 12 || Math.abs(boxSize.h - prev.h) > 12;
    prevBoxRef.current = boxSize;
    if (!changed || prev.w === 0) return;
    if ((autoFit || fitOnResize) && computeCombinedBounds(false)) {
      manualGraceUntilRef.current = 0;
      runAutoFit(false, false);
    }
  }, [autoFit, fitOnResize, boxSize, computeCombinedBounds, runAutoFit]);

  // Toolbar zoom +/- button step
  useEffect(() => {
    if (!zoomStepSignal || zoomStepSignal.n === 0) return;
    const c = camRef.current;
    updateCam({ x: c.x, y: c.y, zoom: c.zoom * zoomStepSignal.factor });
  }, [zoomStepSignal, updateCam]);

  const clientToBoard = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } => {
      const el = wrapRef.current;
      if (!el) return { x: 0, y: 0 };
      const r = el.getBoundingClientRect();
      const sx = clientX - r.left;
      const sy = clientY - r.top;
      const c = camRef.current;
      return {
        x: c.x + (sx - boxSize.w / 2) / c.zoom,
        y: c.y + (sy - boxSize.h / 2) / c.zoom,
      };
    },
    [boxSize.w, boxSize.h]
  );

  const boardToScreen = useCallback(
    (bx: number, by: number): { x: number; y: number } => ({
      x: (bx - cam.x) * cam.zoom + boxSize.w / 2,
      y: (by - cam.y) * cam.zoom + boxSize.h / 2,
    }),
    [boxSize.w, boxSize.h, cam]
  );

  useEffect(() => {
    if (textEditor) window.setTimeout(() => textInputRef.current?.focus(), 20);
  }, [textEditor?.id, textEditor?.x, textEditor?.y]);

  useEffect(() => {
    const now = Date.now();
    for (const c of Object.values(peerCursors)) {
      if (c.laser && c.pageIdx === pageIdx && now - c.updatedAt < 250) {
        laserTrailRef.current.push({ x: c.x, y: c.y, color: c.color, ts: now });
      }
    }
  }, [peerCursors, pageIdx]);

  // Prevent iOS Safari page-level pinch-zoom (gesturestart/gesturechange) so pinch always zooms infinite canvas
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const stopGesture = (e: Event) => e.preventDefault();
    el.addEventListener('gesturestart', stopGesture, { passive: false });
    el.addEventListener('gesturechange', stopGesture, { passive: false });
    return () => {
      el.removeEventListener('gesturestart', stopGesture);
      el.removeEventListener('gesturechange', stopGesture);
    };
  }, []);

  // Infinite Canvas 2D Render
  const render = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Use native 3x sharpness on iPhone 16 / 16 Pro Max & high-DPI phones; cap 2x on large desktop monitors
    const rawDpr = window.devicePixelRatio || 1;
    const maxDpr = boxSize.w < 640 ? 3 : 2;
    const dpr = Math.min(rawDpr, maxDpr);
    const targetW = Math.max(1, Math.round(boxSize.w * dpr));
    const targetH = Math.max(1, Math.round(boxSize.h * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const c = camRef.current;
    const left = c.x - boxSize.w / 2 / c.zoom;
    const top = c.y - boxSize.h / 2 / c.zoom;
    const right = c.x + boxSize.w / 2 / c.zoom;
    const bottom = c.y + boxSize.h / 2 / c.zoom;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    ctx.translate(boxSize.w / 2, boxSize.h / 2);
    ctx.scale(c.zoom, c.zoom);
    ctx.translate(-c.x, -c.y);

    // Seamless infinite paper pattern
    drawInfinitePaperBackground(ctx, paper, theme, left, top, right, bottom, c.zoom);

    // Subtle origin crosshair (0,0) on non-axes papers when visible so users feel anchored
    if (paper !== 'axes' && left <= 20 && right >= -20 && top <= 20 && bottom >= -20) {
      ctx.save();
      ctx.strokeStyle = theme === 'dark' ? 'rgba(148,163,184,0.35)' : 'rgba(15,23,42,0.22)';
      ctx.lineWidth = Math.max(1, 1.5 / c.zoom);
      const r = 10 / c.zoom;
      ctx.beginPath();
      ctx.moveTo(-r, 0);
      ctx.lineTo(r, 0);
      ctx.moveTo(0, -r);
      ctx.lineTo(0, r);
      ctx.stroke();
      ctx.restore();
    }

    // Committed elements: highlighters pass FIRST so pen ink & text stay crisp on top (Apple Notes / Freeform style!)
    const pIdx = pageIdxRef.current;
    const els = elementsRef.current;
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      if (el.pageIdx === pIdx && el.kind === 'stroke' && el.tool === 'highlighter') {
        drawBoardElement(ctx, el, theme);
      }
    }
    // Live remote & local highlighters in progress
    for (const draft of Object.values(remoteDraftsRef.current)) {
      if (draft.pageIdx === pIdx && draft.tool === 'highlighter') {
        drawStroke(ctx, draft.pts, draft.color, draft.width, 'highlighter', theme);
      }
    }
    const localDraft = activeStrokeRef.current;
    if (localDraft && localDraft.pageIdx === pIdx && localDraft.tool === 'highlighter') {
      drawStroke(ctx, localDraft.pts, localDraft.color, localDraft.width, 'highlighter', theme);
    }
    // Pen, shapes & text pass on top
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      if (el.pageIdx === pIdx && !(el.kind === 'stroke' && el.tool === 'highlighter')) {
        drawBoardElement(ctx, el, theme);
      }
    }
    // Live remote & local pen strokes in progress
    for (const draft of Object.values(remoteDraftsRef.current)) {
      if (draft.pageIdx === pIdx && draft.tool !== 'highlighter') {
        drawStroke(ctx, draft.pts, draft.color, draft.width, draft.tool, theme);
      }
    }
    if (localDraft && localDraft.pageIdx === pIdx && localDraft.tool !== 'highlighter') {
      drawStroke(ctx, localDraft.pts, localDraft.color, localDraft.width, localDraft.tool, theme);
    }

    // Local active shape preview
    const sh = activeShapeRef.current;
    if (sh) {
      drawShape(ctx, {
        shape: sh.shape,
        color,
        width: strokeWidth / Math.max(0.5, Math.min(1.5, c.zoom)),
        x1: sh.x1,
        y1: sh.y1,
        x2: sh.x2,
        y2: sh.y2,
      });
    }

    // Fading laser dot trails
    const now = Date.now();
    const trail = laserTrailRef.current;
    let aliveCount = 0;
    for (let i = 0; i < trail.length; i++) {
      const pt = trail[i];
      const age = now - pt.ts;
      if (age < 720) {
        trail[aliveCount++] = pt;
        const alpha = 1 - age / 720;
        ctx.save();
        ctx.globalAlpha = alpha * 0.85;
        ctx.fillStyle = pt.color;
        ctx.shadowColor = pt.color;
        ctx.shadowBlur = 14 / c.zoom;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, (4 + alpha * 6) / Math.max(0.5, c.zoom), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    trail.length = aliveCount;

    // Apple-style disappearing red laser ink strokes (smoothly dissolve from FIRST point toward LAST)
    let hasActiveVanish = false;
    const strokeSmoothPts = (target: BoardPoint[]) => {
      ctx.beginPath();
      if (target.length === 1) {
        ctx.arc(target[0][0], target[0][1], 1.2, 0, Math.PI * 2);
        return;
      }
      ctx.moveTo(target[0][0], target[0][1]);
      for (let i = 1; i < target.length - 1; i++) {
        const mx = (target[i][0] + target[i + 1][0]) / 2;
        const my = (target[i][1] + target[i + 1][1]) / 2;
        ctx.quadraticCurveTo(target[i][0], target[i][1], mx, my);
      }
      const last = target[target.length - 1];
      ctx.lineTo(last[0], last[1]);
    };

    const sampleSubPath = (pts: BoardPoint[], cum: number[], dStart: number, dEnd: number): BoardPoint[] => {
      if (dEnd <= dStart || pts.length < 2) return [];
      const interp = (d: number): BoardPoint => {
        for (let i = 1; i < cum.length; i++) {
          if (cum[i] >= d) {
            const span = cum[i] - cum[i - 1];
            const t = span > 0.0001 ? (d - cum[i - 1]) / span : 0;
            return [
              pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t,
              pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t,
            ];
          }
        }
        return pts[pts.length - 1];
      };
      const out: BoardPoint[] = [interp(dStart)];
      for (let i = 1; i < cum.length - 1; i++) {
        if (cum[i] > dStart && cum[i] < dEnd) out.push(pts[i]);
      }
      out.push(interp(dEnd));
      return out;
    };

    const drawNeonLayers = (
      pts: BoardPoint[],
      width: number,
      alpha: number,
      isDark: boolean,
      useGlow: boolean
    ) => {
      if (pts.length === 0 || alpha <= 0.01) return;
      if (!useGlow) {
        strokeSmoothPts(pts);
        ctx.strokeStyle = '#ff1900';
        ctx.globalAlpha = alpha * 0.92;
        ctx.lineWidth = width * 1.65;
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = alpha;
        ctx.lineWidth = Math.max(1.2, width * 0.6);
        ctx.stroke();
        return;
      }
      strokeSmoothPts(pts);
      // Pass 1: Soft outer neon-red bloom
      ctx.strokeStyle = '#ff0a00';
      ctx.shadowColor = '#ff0000';
      ctx.shadowBlur = isDark ? 24 : 14;
      ctx.globalAlpha = alpha * (isDark ? 0.48 : 0.36);
      ctx.lineWidth = width * (isDark ? 2.2 : 2.3);
      ctx.stroke();

      // Pass 2: Intense electric red neon tube
      ctx.strokeStyle = '#ff1900';
      ctx.shadowColor = '#ff1700';
      ctx.shadowBlur = isDark ? 12 : 6;
      ctx.globalAlpha = alpha * 0.98;
      ctx.lineWidth = width * 1.48;
      ctx.stroke();

      // Pass 3: Pure white-hot solid core
      ctx.strokeStyle = '#ffffff';
      ctx.shadowColor = '#ff3b30';
      ctx.shadowBlur = isDark ? 3 : 0;
      ctx.globalAlpha = alpha * (isDark ? 1 : 0.94);
      ctx.lineWidth = Math.max(1.4, width * 0.62);
      ctx.stroke();
    };

    const renderVanish = (s: VanishStroke, useGlow: boolean, groupProgress: number) => {
      if (s.pageIdx !== pIdx || s.pts.length === 0) return false;
      const isDark = theme === 'dark';

      // Progress from 0 (fresh full stroke held brightly) -> 1 (dissolved forward from start to end)
      const progress = Math.max(0, Math.min(1, groupProgress));
      if (progress >= 1) return false;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (s.pts.length === 1) {
        const a = Math.max(0, 1 - progress);
        ctx.beginPath();
        ctx.arc(s.pts[0][0], s.pts[0][1], Math.max(1.5, s.width * 0.45 * (0.55 + 0.45 * a)), 0, Math.PI * 2);
        ctx.fillStyle = '#ff1900';
        ctx.globalAlpha = a * 0.9;
        if (useGlow) {
          ctx.shadowColor = '#ff0000';
          ctx.shadowBlur = isDark ? 18 : 10;
        }
        ctx.fill();
        ctx.beginPath();
        ctx.arc(s.pts[0][0], s.pts[0][1], Math.max(0.9, s.width * 0.2 * a), 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = a;
        ctx.fill();
        ctx.restore();
        return true;
      }

      if (progress <= 0.001) {
        drawNeonLayers(s.pts, s.width, 1, isDark, useGlow);
        ctx.restore();
        return true;
      }

      // Compute cumulative arc lengths so retraction speed is uniform along curves
      const cum = new Array<number>(s.pts.length);
      cum[0] = 0;
      for (let i = 1; i < s.pts.length; i++) {
        cum[i] = cum[i - 1] + Math.hypot(s.pts[i][0] - s.pts[i - 1][0], s.pts[i][1] - s.pts[i - 1][1]);
      }
      const totalLen = cum[cum.length - 1];
      if (totalLen < 1) {
        drawNeonLayers(s.pts, s.width, Math.max(0, 1 - progress), isDark, useGlow);
        ctx.restore();
        return true;
      }

      // Dissolve smoothly from FIRST point (0) toward LAST point (totalLen) with feathered trailing fade
      const featherLen = Math.min(totalLen * 0.34, Math.max(48, s.width * 18));
      const headStart = (totalLen + featherLen) * progress - featherLen;
      const solidStart = Math.max(0, headStart + featherLen);
      const tipAlpha = Math.min(1, Math.max(0, (totalLen - headStart) / Math.max(12, featherLen * 0.45)));

      // Tapered disappearing tail drawn layer-by-layer (bloom -> neon -> white core) with generous overlap
      // so curved loops and straight lines both dissolve with a silky bead-free comet tail (first -> last).
      const tailStart = Math.max(0, headStart);
      const tailEnd = Math.min(totalLen, solidStart);
      const bodyPts = solidStart < totalLen - 0.5 ? sampleSubPath(s.pts, cum, solidStart, totalLen) : [];
      const hasTail = tailEnd - tailStart > 0.5;
      const segs = 16;
      const span = Math.max(0, tailEnd - tailStart);
      const tailSegs: Array<{ pts: BoardPoint[]; mid: number; fade: number }> = [];
      if (hasTail) {
        const overlap = Math.min(span * 0.25, Math.max(2.5, (span / segs) * 0.9));
        for (let i = 0; i < segs; i++) {
          const t0 = i / segs;
          const t1 = (i + 1) / segs;
          const d0 = Math.max(0, tailStart + span * t0 - (i === 0 ? 0 : overlap));
          const d1 = Math.min(totalLen, tailStart + span * t1 + overlap);
          const ptsSeg = sampleSubPath(s.pts, cum, d0, d1);
          if (ptsSeg.length < 2) continue;
          const mid = (t0 + t1) / 2;
          tailSegs.push({ pts: ptsSeg, mid, fade: Math.max(0, Math.pow(mid, 1.45)) });
        }
      }

      const drawPass = (
        strokeColor: string,
        shadowColor: string,
        shadowBlur: number,
        widthMul: number,
        minWidth: number,
        alphaMul: number,
        glowOnTail: boolean
      ) => {
        ctx.strokeStyle = strokeColor;
        ctx.shadowColor = shadowColor;
        for (let i = 0; i < tailSegs.length; i++) {
          const seg = tailSegs[i];
          const a = tipAlpha * seg.fade * alphaMul;
          if (a <= 0.01) continue;
          ctx.shadowBlur = glowOnTail && i >= tailSegs.length - 6 ? shadowBlur : 0;
          ctx.globalAlpha = a;
          ctx.lineWidth = Math.max(minWidth * 0.55, s.width * (0.45 + 0.55 * seg.mid) * widthMul);
          strokeSmoothPts(seg.pts);
          ctx.stroke();
        }
        if (bodyPts.length >= 2 && tipAlpha > 0.01) {
          ctx.shadowBlur = useGlow ? shadowBlur : 0;
          ctx.globalAlpha = tipAlpha * alphaMul;
          ctx.lineWidth = Math.max(minWidth, s.width * widthMul);
          strokeSmoothPts(bodyPts);
          ctx.stroke();
        }
      };

      if (useGlow) {
        drawPass('#ff0a00', '#ff0000', isDark ? 24 : 14, isDark ? 2.2 : 2.3, 1.8, isDark ? 0.48 : 0.36, true);
        drawPass('#ff1900', '#ff1700', isDark ? 12 : 6, 1.48, 1.4, 0.98, true);
        drawPass('#ffffff', '#ff3b30', isDark ? 3 : 0, 0.62, 1.4, isDark ? 1 : 0.94, false);
      } else {
        drawPass('#ff1900', '#ff0000', 0, 1.65, 1.4, 0.92, false);
        drawPass('#ffffff', '#ff3b30', 0, 0.6, 1.2, 1, false);
      }

      ctx.restore();
      return true;
    };

    const locals = localVanishRef.current;
    const remotes = Object.values(remoteVanishRef.current).filter((rv) => rv.pageIdx === pIdx && rv.pts.length > 0);
    const heavyGlow = locals.length + remotes.length <= 8;
    const FADE_MS = 900;

    // --- LOCAL EXPLAINER GROUP: hold ALL strokes bright until ttlMs passes AFTER the LAST pen lift! ---
    let localProgress = 0;
    let countdownRatio: number | null = null; // 1 -> 0 visual hairline bar while holding
    const localOnPage = locals.some((s) => s.pageIdx === pIdx && s.pts.length > 0);
    if (localOnPage) {
      if (activeVanishRef.current !== null) {
        // Actively drawing a stroke -> freeze & keep full group glowing
        localVanishHoldStartRef.current = null;
        localVanishFadeStartRef.current = null;
        localProgress = 0;
        countdownRatio = 1;
      } else if (localVanishFadeStartRef.current !== null) {
        // Hold expired -> fade entire group smoothly together from last -> first
        const lin = Math.min(1, (now - localVanishFadeStartRef.current) / FADE_MS);
        localProgress = lin < 0.5 ? 4 * lin * lin * lin : 1 - Math.pow(-2 * lin + 2, 3) / 2;
        countdownRatio = 0;
      } else if (localVanishHoldStartRef.current !== null) {
        const heldMs = now - localVanishHoldStartRef.current;
        const holdTotal = Math.max(500, localVanishGroupTtlRef.current);
        if (heldMs >= holdTotal) {
          localVanishFadeStartRef.current = now;
          localProgress = 0.001;
          countdownRatio = 0;
        } else {
          countdownRatio = Math.max(0, 1 - heldMs / holdTotal);
          localProgress = 0;
        }
      }
    } else {
      localVanishHoldStartRef.current = null;
      localVanishFadeStartRef.current = null;
    }

    let aliveLocal = 0;
    for (let i = 0; i < locals.length; i++) {
      const s = locals[i];
      if (s.pageIdx !== pIdx) {
        // Preserve off-page strokes until user returns to that page
        locals[aliveLocal++] = s;
        continue;
      }
      if (renderVanish(s, heavyGlow, localProgress)) {
        locals[aliveLocal++] = s;
        hasActiveVanish = true;
      }
    }
    locals.length = aliveLocal;
    if (aliveLocal === 0) {
      localVanishHoldStartRef.current = null;
      localVanishFadeStartRef.current = null;
    }

    // --- REMOTE EXPLAINER GROUP: sync peer hold timer so their whole explanation vanishes together ---
    let remoteProgress = 0;
    if (remotes.length > 0) {
      const peerDrawing = remotes.some((rv) => rv.endedAt === undefined);
      if (peerDrawing) {
        remoteProgress = 0;
      } else {
        const latestLift = Math.max(...remotes.map((rv) => rv.endedAt ?? 0));
        const groupTtl = Math.max(...remotes.map((rv) => rv.ttlMs || 2500));
        const elapsed = now - latestLift;
        if (elapsed > groupTtl) {
          const lin = Math.min(1, (elapsed - groupTtl) / FADE_MS);
          remoteProgress = lin < 0.5 ? 4 * lin * lin * lin : 1 - Math.pow(-2 * lin + 2, 3) / 2;
        }
        if (countdownRatio === null && elapsed <= groupTtl) {
          countdownRatio = Math.max(0, 1 - elapsed / Math.max(500, groupTtl));
        }
      }
      for (const rv of remotes) {
        if (renderVanish(rv, heavyGlow, remoteProgress)) hasActiveVanish = true;
      }
    }

    // Peer cursors (screen-constant size)
    for (const cur of Object.values(peerCursorsRef.current)) {
      if (cur.pageIdx !== pIdx || now - cur.updatedAt > 4500) continue;
      const invZ = 1 / Math.max(0.35, c.zoom);
      ctx.save();
      ctx.fillStyle = cur.color;
      ctx.beginPath();
      ctx.arc(cur.x, cur.y, (cur.laser ? 9 : 6) * invZ, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * invZ;
      ctx.stroke();

      if (!compact) {
        ctx.font = `700 ${Math.round(13 * invZ)}px Inter, system-ui, sans-serif`;
        const label = cur.name.slice(0, 14);
        const tw = ctx.measureText(label).width;
        const pillW = tw + 14 * invZ;
        const pillH = 22 * invZ;
        let bx = cur.x + 10 * invZ;
        if (bx + pillW > right - 8 * invZ) bx = cur.x - 10 * invZ - pillW;
        bx = Math.max(left + 8 * invZ, Math.min(right - pillW - 8 * invZ, bx));
        const by = Math.max(top + 8 * invZ, Math.min(bottom - pillH - 8 * invZ, cur.y - 26 * invZ));
        ctx.fillStyle = cur.color;
        ctx.beginPath();
        ctx.roundRect(bx, by, pillW, pillH, 7 * invZ);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, bx + 7 * invZ, by + 11 * invZ);
      }
      ctx.restore();
    }

    ctx.restore();

    // Subtle glowing red hairline countdown bar across the top edge while explainer ink holds
    if (countdownRatio !== null && countdownRatio > 0) {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const barH = 2.5;
      ctx.fillStyle = 'rgba(255, 59, 48, 0.22)';
      ctx.fillRect(0, 0, boxSize.w, barH);
      ctx.fillStyle = '#ff3b30';
      ctx.shadowColor = '#ff1900';
      ctx.shadowBlur = 8;
      ctx.fillRect(0, 0, boxSize.w * countdownRatio, barH);
      ctx.restore();
    }

    if (trail.length > 0 || hasActiveVanish) {
      cancelAnimationFrame(rafLaserRef.current);
      rafLaserRef.current = requestAnimationFrame(render);
    }
  }, [boxSize, theme, paper, color, strokeWidth, compact]);

  renderRef.current = render;

  // Coalesce high-frequency 120–240Hz stylus events into one crisp animation frame
  const scheduleRender = useCallback(() => {
    if (rafDrawRef.current) return;
    rafDrawRef.current = requestAnimationFrame(() => {
      rafDrawRef.current = 0;
      renderRef.current();
    });
  }, []);

  useEffect(() => {
    render();
    return () => {
      cancelAnimationFrame(rafLaserRef.current);
      cancelAnimationFrame(rafDrawRef.current);
      rafDrawRef.current = 0;
    };
  }, [render, elements, remoteDrafts, remoteVanish, peerCursors, cam, pageIdx]);

  // Smooth wheel pan + Ctrl/Pinch zoom centered on cursor (Excalidraw style!)
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cancelAutoFitAnim();
      manualGraceUntilRef.current = Date.now() + 2600;
      const c = camRef.current;
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const wx = c.x + (sx - boxSize.w / 2) / c.zoom;
        const wy = c.y + (sy - boxSize.h / 2) / c.zoom;
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        const nextZ = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, c.zoom * factor));
        updateCam({
          x: wx - (sx - boxSize.w / 2) / nextZ,
          y: wy - (sy - boxSize.h / 2) / nextZ,
          zoom: nextZ,
        });
      } else {
        // Pan freely in any direction with trackpad / wheel
        updateCam({
          x: c.x + (e.shiftKey ? e.deltaY : e.deltaX) / c.zoom,
          y: c.y + (e.shiftKey ? 0 : e.deltaY) / c.zoom,
          zoom: c.zoom,
        });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [boxSize.w, boxSize.h, updateCam]);

  const flushStrokeChunk = (force = false) => {
    const draft = activeStrokeRef.current;
    if (!draft || pendingChunkRef.current.length === 0) return;
    const now = Date.now();
    if (!force && now - lastChunkAtRef.current < 16 && pendingChunkRef.current.length < 2) return;
    lastChunkAtRef.current = now;
    const chunk = pendingChunkRef.current;
    pendingChunkRef.current = [];
    onStrokeChunk?.(draft.id, chunk);
  };

  const flushVanishChunk = (force = false) => {
    const v = activeVanishRef.current;
    if (!v || pendingVanishChunkRef.current.length === 0) return;
    const now = Date.now();
    if (!force && now - lastVanishChunkAtRef.current < 16 && pendingVanishChunkRef.current.length < 2) return;
    lastVanishChunkAtRef.current = now;
    const chunk = pendingVanishChunkRef.current;
    pendingVanishChunkRef.current = [];
    onVanishChunk?.(v.id, chunk);
  };

  const commitTextEditor = () => {
    if (!textEditor) return;
    const trimmed = textEditor.text.trim();
    if (trimmed) {
      const existing = textEditor.id
        ? elements.find((e) => e.id === textEditor.id && e.kind === 'text') ?? null
        : null;
      const el: BoardTextEl = {
        kind: 'text',
        id: textEditor.id ?? makeElementId(),
        pageIdx,
        authorId,
        createdAt: Date.now(),
        x: textEditor.x,
        y: textEditor.y,
        text: trimmed,
        color: textEditor.color,
        size: textEditor.size,
      };
      onCommitElement?.(el, existing);
    } else if (textEditor.id) {
      onDeleteElements?.([textEditor.id]);
    }
    setTextEditor(null);
  };

  const safeSetCapture = (el: HTMLCanvasElement, pointerId: number) => {
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // Ignore NotFoundError on interrupted iOS gestures / synthetic pointers
    }
  };

  const abortActiveDrawing = useCallback(() => {
    let changed = false;
    if (activeStrokeRef.current) {
      const abortedId = activeStrokeRef.current.id;
      activeStrokeRef.current = null;
      activeStrokePointerIdRef.current = -1;
      pendingChunkRef.current = [];
      onStrokeAbort?.(abortedId);
      changed = true;
    }
    if (activeVanishRef.current) {
      const abortedId = activeVanishRef.current.id;
      activeVanishRef.current = null;
      activeVanishPointerIdRef.current = -1;
      pendingVanishChunkRef.current = [];
      localVanishRef.current = localVanishRef.current.filter((v) => v.id !== abortedId);
      onVanishAbort?.(abortedId);
      changed = true;
    }
    if (activeShapeRef.current) {
      activeShapeRef.current = null;
      activeShapePointerIdRef.current = -1;
      changed = true;
    }
    if (erasingRef.current.active) {
      erasingRef.current.active = false;
      erasingRef.current.pointerId = -1;
    }
    if (draggingTextRef.current) {
      draggingTextRef.current = null;
    }
    if (changed) renderRef.current();
  }, [onStrokeAbort, onVanishAbort]);

  const seedPinchFromTouches = useCallback(() => {
    const pts = Array.from(touchPtsRef.current.values());
    if (pts.length < 2) {
      pinchRef.current = null;
      return;
    }
    const cx = (pts[0].x + pts[1].x) / 2;
    const cy = (pts[0].y + pts[1].y) / 2;
    const worldMid = clientToBoard(cx, cy);
    pinchRef.current = {
      dist: Math.max(24, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)),
      wx: worldMid.x,
      wy: worldMid.y,
      zoom: camRef.current.zoom,
    };
  }, [clientToBoard]);

  // Clear ghost touches/pans if iOS app-switcher, call, or tab switch interrupts pointers
  useEffect(() => {
    const resetStuckTouches = () => {
      touchPtsRef.current.clear();
      pinchRef.current = null;
      multiTouchLockRef.current = false;
      panDragRef.current.active = false;
      abortActiveDrawing();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') resetStuckTouches();
    };
    window.addEventListener('blur', resetStuckTouches);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', resetStuckTouches);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [abortActiveDrawing]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    cancelAutoFitAnim();
    if (e.pointerType === 'pen') {
      activePenDetectedRef.current = true;
      // Cancel any stray palm dot or pan that started just before the active stylus tip touched down
      if (Date.now() - lastTouchDownAtRef.current < 260) {
        if (panDragRef.current.active) panDragRef.current.active = false;
        abortActiveDrawing();
      }
      onStylusDetected?.();
    }

    if (e.pointerType === 'touch') {
      touchPtsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      // ANY >=2 finger gesture (2-finger drag, pinch, 3-finger palm rest) strictly pans/zooms and NEVER draws!
      if (touchPtsRef.current.size >= 2) {
        multiTouchLockRef.current = true;
        panDragRef.current.active = false;
        abortActiveDrawing();
        seedPinchFromTouches();
        return;
      }
      // Stay locked out from drawing until ALL fingers lift cleanly (prevents weird trailing strokes after pinch!)
      if (multiTouchLockRef.current) return;

      lastTouchDownAtRef.current = Date.now();
      // Palm rejection: active when explicitly forced OR silently auto-locked after detecting a real active stylus.
      // iPhone/finger/capacitive stylus all report `pointerType === 'touch'`, so they keep writing smoothly!
      const effectivePalmLock = palmReject || (autoPalmLock && activePenDetectedRef.current);
      if (effectivePalmLock && tool !== 'pan' && tool !== 'text' && !readOnly) {
        safeSetCapture(e.currentTarget, e.pointerId);
        panDragRef.current = {
          active: true,
          pointerId: e.pointerId,
          sx: e.clientX,
          sy: e.clientY,
          camX: camRef.current.x,
          camY: camRef.current.y,
        };
        return;
      }
    }

    if (textEditor) {
      commitTextEditor();
      return;
    }

    // Pan tool, read-only, Space+drag, or middle-button drags canvas infinitely
    if (readOnly || tool === 'pan' || spaceDownRef.current || e.button === 1) {
      safeSetCapture(e.currentTarget, e.pointerId);
      panDragRef.current = {
        active: true,
        pointerId: e.pointerId,
        sx: e.clientX,
        sy: e.clientY,
        camX: camRef.current.x,
        camY: camRef.current.y,
      };
      return;
    }

    const pt = clientToBoard(e.clientX, e.clientY);

    // Stylus eraser tail or barrel button (button 5 / buttons bit 32) erases instantly
    const isStylusEraser = e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32) !== 0);
    if (isStylusEraser && !readOnly) {
      safeSetCapture(e.currentTarget, e.pointerId);
      erasingRef.current = { active: true, pointerId: e.pointerId, erased: new Set() };
      const tol = 28 / Math.max(0.35, camRef.current.zoom);
      const hits = elementsRef.current
        .filter((el) => el.pageIdx === pageIdx && hitTestElement(el, pt.x, pt.y, tol))
        .map((el) => el.id);
      if (hits.length > 0) {
        const lastId = hits[hits.length - 1];
        erasingRef.current.erased.add(lastId);
        onDeleteElements?.([lastId]);
      }
      return;
    }

    if (tool === 'laser') {
      // Apple-style disappearing red explainer pen (crisp pen feel, fades smoothly after ttlMs)
      safeSetCapture(e.currentTarget, e.pointerId);
      const firstPt: BoardPoint = [Math.round(pt.x * 10) / 10, Math.round(pt.y * 10) / 10];
      const worldWidth = Math.max(3, strokeWidth * 1.05) / Math.max(0.5, Math.min(1.6, camRef.current.zoom));
      const v: VanishStroke = {
        id: makeElementId(),
        pageIdx,
        color: '#ff3b30',
        width: Math.round(worldWidth * 10) / 10,
        ttlMs: vanishTtlMs,
        pts: [firstPt],
      };
      // Pen down resets the grouped hold timer so ALL explainer strokes stay bright while writing!
      localVanishHoldStartRef.current = null;
      localVanishFadeStartRef.current = null;
      activeVanishRef.current = v;
      activeVanishPointerIdRef.current = e.pointerId;
      localVanishRef.current.push(v);
      pendingVanishChunkRef.current = [];
      lastVanishChunkAtRef.current = Date.now();
      onVanishStart?.({ ...v, pts: [firstPt] });
      onCursor?.(pt.x, pt.y, true);
      render();
      return;
    }

    if (tool === 'text') {
      const hitText = [...elementsRef.current]
        .reverse()
        .find((el): el is BoardTextEl => el.kind === 'text' && el.pageIdx === pageIdx && hitTestElement(el, pt.x, pt.y, 16 / Math.max(0.4, camRef.current.zoom)));
      if (hitText) {
        safeSetCapture(e.currentTarget, e.pointerId);
        draggingTextRef.current = {
          el: hitText,
          ox: pt.x - hitText.x,
          oy: pt.y - hitText.y,
          pointerId: e.pointerId,
          moved: false,
        };
        return;
      }
      setTextEditor({
        x: pt.x,
        y: pt.y,
        text: '',
        color,
        size: textSize,
      });
      return;
    }

    if (tool === 'eraser') {
      safeSetCapture(e.currentTarget, e.pointerId);
      erasingRef.current = { active: true, pointerId: e.pointerId, erased: new Set() };
      const tol = 26 / Math.max(0.35, camRef.current.zoom);
      const hits = elementsRef.current
        .filter((el) => el.pageIdx === pageIdx && hitTestElement(el, pt.x, pt.y, tol))
        .map((el) => el.id);
      if (hits.length > 0) {
        const lastId = hits[hits.length - 1];
        erasingRef.current.erased.add(lastId);
        onDeleteElements?.([lastId]);
      }
      return;
    }

    if (tool === 'pen' || tool === 'highlighter') {
      safeSetCapture(e.currentTarget, e.pointerId);
      const pVal = e.pointerType === 'pen' && e.pressure > 0 ? Math.round(Math.max(0.08, Math.min(1, e.pressure)) * 100) : undefined;
      const firstPt: BoardPoint = pVal !== undefined
        ? [Math.round(pt.x * 10) / 10, Math.round(pt.y * 10) / 10, pVal]
        : [Math.round(pt.x * 10) / 10, Math.round(pt.y * 10) / 10];
      const worldWidth = (tool === 'highlighter' ? Math.max(7, strokeWidth * 2.2) : strokeWidth) / Math.max(0.5, Math.min(1.6, camRef.current.zoom));
      const draft: LiveStrokeDraft = {
        id: makeElementId(),
        pageIdx,
        authorId,
        tool,
        color,
        width: Math.round(worldWidth * 10) / 10,
        pts: [firstPt],
      };
      activeStrokeRef.current = draft;
      activeStrokePointerIdRef.current = e.pointerId;
      pendingChunkRef.current = [];
      lastChunkAtRef.current = Date.now();
      onStrokeStart?.(draft);
      render();
      return;
    }

    // Geometric shape tool
    safeSetCapture(e.currentTarget, e.pointerId);
    activeShapeRef.current = { shape: tool, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
    activeShapePointerIdRef.current = e.pointerId;
    render();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch' && touchPtsRef.current.has(e.pointerId)) {
      touchPtsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPtsRef.current.size >= 2 && wrapRef.current) {
        if (!pinchRef.current) seedPinchFromTouches();
        if (!pinchRef.current) return;
        const pts = Array.from(touchPtsRef.current.values());
        const dist = Math.max(24, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const cx = (pts[0].x + pts[1].x) / 2;
        const cy = (pts[0].y + pts[1].y) / 2;
        const rect = wrapRef.current.getBoundingClientRect();
        const sx = cx - rect.left;
        const sy = cy - rect.top;
        const nextZ = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pinchRef.current.zoom * (dist / pinchRef.current.dist)));
        manualGraceUntilRef.current = Date.now() + 2600;
        updateCam({
          x: pinchRef.current.wx - (sx - boxSize.w / 2) / nextZ,
          y: pinchRef.current.wy - (sy - boxSize.h / 2) / nextZ,
          zoom: nextZ,
        });
        return;
      }
      // Last remaining finger lifting off after a multi-touch drag/pinch must NEVER draw
      if (multiTouchLockRef.current) return;
    }

    if (panDragRef.current.active && panDragRef.current.pointerId === e.pointerId) {
      const z = camRef.current.zoom;
      manualGraceUntilRef.current = Date.now() + 2600;
      updateCam({
        x: panDragRef.current.camX - (e.clientX - panDragRef.current.sx) / z,
        y: panDragRef.current.camY - (e.clientY - panDragRef.current.sy) / z,
        zoom: z,
      });
      return;
    }

    const pt = clientToBoard(e.clientX, e.clientY);

    if (draggingTextRef.current && draggingTextRef.current.pointerId === e.pointerId) {
      const d = draggingTextRef.current;
      const nx = pt.x - d.ox;
      const ny = pt.y - d.oy;
      if (Math.hypot(nx - d.el.x, ny - d.el.y) > 4 / Math.max(0.4, camRef.current.zoom)) d.moved = true;
      if (d.moved) {
        onCommitElement?.({ ...d.el, x: nx, y: ny }, d.el);
      }
      return;
    }

    if (activeVanishRef.current && activeVanishPointerIdRef.current === e.pointerId && tool === 'laser' && !readOnly) {
      const v = activeVanishRef.current;
      const rawCoalesced = typeof e.nativeEvent.getCoalescedEvents === 'function' ? e.nativeEvent.getCoalescedEvents() : [];
      const samples = rawCoalesced.length > 0 ? rawCoalesced : [e.nativeEvent];
      const minDist = 0.9 / Math.max(0.5, camRef.current.zoom);
      for (const ev of samples) {
        const sp = clientToBoard(ev.clientX, ev.clientY);
        const last = v.pts[v.pts.length - 1];
        if (!last || Math.hypot(sp.x - last[0], sp.y - last[1]) >= minDist) {
          if (v.pts.length >= 880) break;
          // Light micro-EMA smoothing on finger/mouse removes jagged stair-steps while keeping stylus raw
          const smoothX = last && e.pointerType !== 'pen' ? last[0] * 0.25 + sp.x * 0.75 : sp.x;
          const smoothY = last && e.pointerType !== 'pen' ? last[1] * 0.25 + sp.y * 0.75 : sp.y;
          const nextPt: BoardPoint = [Math.round(smoothX * 10) / 10, Math.round(smoothY * 10) / 10];
          v.pts.push(nextPt);
          pendingVanishChunkRef.current.push(nextPt);
        }
      }
      flushVanishChunk(false);
      onCursor?.(pt.x, pt.y, true);
      scheduleRender();
      return;
    }

    if (!readOnly && !multiTouchLockRef.current) onCursor?.(pt.x, pt.y, false);

    if (erasingRef.current.active && erasingRef.current.pointerId === e.pointerId) {
      const tol = 28 / Math.max(0.35, camRef.current.zoom);
      const hits = elementsRef.current
        .filter((el) => el.pageIdx === pageIdx && !erasingRef.current.erased.has(el.id) && hitTestElement(el, pt.x, pt.y, tol))
        .map((el) => el.id);
      if (hits.length > 0) {
        hits.forEach((id) => erasingRef.current.erased.add(id));
        onDeleteElements?.(hits);
      }
      return;
    }

    if (activeVanishRef.current && activeVanishPointerIdRef.current === e.pointerId) {
      flushVanishChunk(true);
      const v = activeVanishRef.current;
      const liftedAt = Date.now();
      v.endedAt = liftedAt;
      activeVanishRef.current = null;
      activeVanishPointerIdRef.current = -1;
      // Start fresh countdown from THIS pen lift so the whole explanation stays until pause finishes
      localVanishHoldStartRef.current = liftedAt;
      localVanishFadeStartRef.current = null;
      onVanishEnd?.(v.id);
      render();
      return;
    }

    if (activeStrokeRef.current && activeStrokePointerIdRef.current === e.pointerId) {
      const draft = activeStrokeRef.current;
      // Read coalesced sub-frame stylus samples (OnePlus Pad 144Hz, iPad Pro 120Hz, S-Pen) for silky curves
      const rawCoalesced = typeof e.nativeEvent.getCoalescedEvents === 'function' ? e.nativeEvent.getCoalescedEvents() : [];
      const samples = rawCoalesced.length > 0 ? rawCoalesced : [e.nativeEvent];
      const minDist = 0.9 / Math.max(0.5, camRef.current.zoom);
      for (const ev of samples) {
        const sp = clientToBoard(ev.clientX, ev.clientY);
        const last = draft.pts[draft.pts.length - 1];
        if (last && Math.hypot(sp.x - last[0], sp.y - last[1]) < minDist) continue;
        if (draft.pts.length >= 880) break;
        const pVal = e.pointerType === 'pen' && ev.pressure > 0 ? Math.round(Math.max(0.08, Math.min(1, ev.pressure)) * 100) : undefined;
        // Subtle 25/75 EMA filter smooths finger-touch jitter on mobile without lagging hardware stylus
        const smoothX = last && e.pointerType !== 'pen' ? last[0] * 0.25 + sp.x * 0.75 : sp.x;
        const smoothY = last && e.pointerType !== 'pen' ? last[1] * 0.25 + sp.y * 0.75 : sp.y;
        const nextPt: BoardPoint = pVal !== undefined
          ? [Math.round(smoothX * 10) / 10, Math.round(smoothY * 10) / 10, pVal]
          : [Math.round(smoothX * 10) / 10, Math.round(smoothY * 10) / 10];
        draft.pts.push(nextPt);
        pendingChunkRef.current.push(nextPt);
      }
      flushStrokeChunk(false);
      scheduleRender();
      return;
    }

    if (activeShapeRef.current && activeShapePointerIdRef.current === e.pointerId) {
      activeShapeRef.current.x2 = pt.x;
      activeShapeRef.current.y2 = pt.y;
      scheduleRender();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch') {
      touchPtsRef.current.delete(e.pointerId);
      if (touchPtsRef.current.size >= 2) {
        seedPinchFromTouches();
      } else if (touchPtsRef.current.size === 1) {
        // Still holding 1 finger after a multi-touch gesture: clear pinch without unlocking drawing yet
        pinchRef.current = null;
      } else {
        pinchRef.current = null;
        multiTouchLockRef.current = false;
      }
    }

    if (panDragRef.current.active && panDragRef.current.pointerId === e.pointerId) {
      panDragRef.current.active = false;
      return;
    }

    if (draggingTextRef.current && draggingTextRef.current.pointerId === e.pointerId) {
      const d = draggingTextRef.current;
      draggingTextRef.current = null;
      if (!d.moved) {
        setTextEditor({
          id: d.el.id,
          x: d.el.x,
          y: d.el.y,
          text: d.el.text,
          color: d.el.color,
          size: d.el.size,
        });
      }
      return;
    }

    if (erasingRef.current.active && erasingRef.current.pointerId === e.pointerId) {
      erasingRef.current.active = false;
      return;
    }

    if (activeVanishRef.current && activeVanishPointerIdRef.current === e.pointerId) {
      flushVanishChunk(true);
      const v = activeVanishRef.current;
      const liftedAt = Date.now();
      v.endedAt = liftedAt;
      activeVanishRef.current = null;
      activeVanishPointerIdRef.current = -1;
      // Start fresh countdown from THIS pen lift so the whole explanation stays until pause finishes
      localVanishHoldStartRef.current = liftedAt;
      localVanishFadeStartRef.current = null;
      onVanishEnd?.(v.id);
      render();
      if (autoFitPendingRef.current) runAutoFit(false, false);
      return;
    }

    if (activeStrokeRef.current && activeStrokePointerIdRef.current === e.pointerId) {
      flushStrokeChunk(true);
      const draft = activeStrokeRef.current;
      activeStrokeRef.current = null;
      activeStrokePointerIdRef.current = -1;
      const el: BoardStrokeEl = {
        kind: 'stroke',
        id: draft.id,
        pageIdx: draft.pageIdx,
        authorId: draft.authorId,
        createdAt: Date.now(),
        tool: draft.tool,
        color: draft.color,
        width: draft.width,
        pts: draft.pts,
      };
      onCommitElement?.(el, null);
      render();
      if (autoFitPendingRef.current) window.setTimeout(() => runAutoFit(false, false), 0);
      return;
    }

    if (activeShapeRef.current && activeShapePointerIdRef.current === e.pointerId) {
      const s = activeShapeRef.current;
      activeShapeRef.current = null;
      activeShapePointerIdRef.current = -1;
      if (Math.hypot(s.x2 - s.x1, s.y2 - s.y1) > 4 / Math.max(0.4, camRef.current.zoom)) {
        const el: BoardShapeEl = {
          kind: 'shape',
          id: makeElementId(),
          pageIdx,
          authorId,
          createdAt: Date.now(),
          shape: s.shape,
          color,
          width: Math.round((strokeWidth / Math.max(0.5, Math.min(1.6, camRef.current.zoom))) * 10) / 10,
          x1: s.x1,
          y1: s.y1,
          x2: s.x2,
          y2: s.y2,
        };
        onCommitElement?.(el, null);
      }
      render();
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch') {
      touchPtsRef.current.delete(e.pointerId);
      if (touchPtsRef.current.size < 2) pinchRef.current = null;
      if (touchPtsRef.current.size === 0) multiTouchLockRef.current = false;
    }
    if (panDragRef.current.active && panDragRef.current.pointerId === e.pointerId) {
      panDragRef.current.active = false;
    }
    if (erasingRef.current.active && erasingRef.current.pointerId === e.pointerId) {
      erasingRef.current.active = false;
    }
    if (
      (activeStrokeRef.current && activeStrokePointerIdRef.current === e.pointerId) ||
      (activeVanishRef.current && activeVanishPointerIdRef.current === e.pointerId) ||
      (activeShapeRef.current && activeShapePointerIdRef.current === e.pointerId)
    ) {
      abortActiveDrawing();
    }
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Only finish uncaptured mouse drags on leave; captured touch/pen strokes complete cleanly via pointerup/cancel!
    if (e.pointerType === 'mouse' && !e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      handlePointerUp(e);
    }
  };

  const editorScreenPos = textEditor ? boardToScreen(textEditor.x, textEditor.y) : null;
  const cursorClass =
    readOnly || tool === 'pan'
      ? 'cursor-grab active:cursor-grabbing'
      : tool === 'text'
        ? 'cursor-text'
        : tool === 'eraser'
          ? 'cursor-cell'
          : 'cursor-crosshair';

  return (
    <div
      ref={wrapRef}
      className="relative h-full w-full overflow-hidden overscroll-none select-none"
      style={{ touchAction: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
    >
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={handlePointerLeave}
        className={`block h-full w-full touch-none select-none ${cursorClass}`}
        aria-label="Infinite collaborative whiteboard canvas"
      />

      {/* Inline Floating Text Editor with Math Quick-Insert */}
      {textEditor && editorScreenPos && (
        <div
          className="absolute z-30 w-[min(320px,90vw)] rounded-xl border p-2.5 shadow-2xl"
          style={{
            left: Math.max(8, Math.min(boxSize.w - Math.min(320, boxSize.w - 16) - 8, editorScreenPos.x)),
            top: Math.max(8, Math.min(boxSize.h - 170, editorScreenPos.y)),
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text)',
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <textarea
            ref={textInputRef}
            value={textEditor.text}
            onChange={(e) => setTextEditor({ ...textEditor, text: e.target.value })}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') setTextEditor(null);
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) commitTextEditor();
            }}
            rows={3}
            placeholder="Type formula, note or step…"
            className="w-full resize-none rounded-lg border px-2.5 py-1.5 text-base font-semibold outline-none sm:text-sm"
            style={{
              backgroundColor: theme === 'dark' ? '#000000' : '#ffffff',
              borderColor: 'var(--border)',
              color: textEditor.color,
            }}
          />
          <div className="mt-1.5 flex flex-wrap gap-1">
            {MATH_QUICK_SYMBOLS.map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => {
                  setTextEditor((cur) => (cur ? { ...cur, text: cur.text + sym } : cur));
                  textInputRef.current?.focus();
                }}
                className="inline-flex h-6 min-w-[24px] items-center justify-center rounded border px-1 text-xs font-bold hover:opacity-80"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
              >
                {sym}
              </button>
            ))}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {textEditor.id && (
                <button
                  type="button"
                  onClick={() => {
                    if (textEditor.id) onDeleteElements?.([textEditor.id]);
                    setTextEditor(null);
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold"
                  style={{ borderColor: 'var(--border)', color: 'var(--danger)' }}
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  Delete
                </button>
              )}
              <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                Ctrl+↵ save
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setTextEditor(null)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border"
                style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                aria-label="Cancel text"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={commitTextEditor}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-bold text-white"
                style={{ backgroundColor: '#2563eb' }}
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Place
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
