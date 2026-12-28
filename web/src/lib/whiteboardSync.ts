import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

/** Virtual world reference size & soft safety bounds for infinite canvas sanitization. */
export const BOARD_W = 1600;
export const BOARD_H = 1000;
export const WORLD_LIMIT = 50000;

export type BoardPaper = 'grid' | 'dots' | 'ruled' | 'blank' | 'axes';
export type BoardTheme = 'paper' | 'dark';
export type BoardTool =
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'text'
  | 'laser'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'circle'
  | 'triangle'
  | 'axes'
  | 'pan';

export interface BoardQuestion {
  id?: string;
  pid?: string;
  label?: string;
  subject?: string;
  topic?: string;
  prompt: string;
  opts?: string[];
  /** Correct option index (0-based). Strictly OMITTED in live CBT exams! */
  ans?: number;
  sol?: string;
  shortcut?: string;
  questionNo?: number | string;
  /** True when host's Practice queue allows collective Prev/Next navigation. */
  canNavigate?: boolean;
  navIdx?: number;
  navTotal?: number;
}

export interface PeerQuestionAnswer {
  qKey: string;
  peerId: string;
  name: string;
  color: string;
  choice: number;
  ok?: boolean;
  updatedAt: number;
}

/** Tuple: [x, y, pressure0to100?] */
export type BoardPoint = [number, number] | [number, number, number];

export interface BoardStrokeEl {
  kind: 'stroke';
  id: string;
  pageIdx: number;
  authorId: string;
  createdAt: number;
  tool: 'pen' | 'highlighter';
  color: string;
  width: number;
  pts: BoardPoint[];
}

export interface BoardShapeEl {
  kind: 'shape';
  id: string;
  pageIdx: number;
  authorId: string;
  createdAt: number;
  shape: 'line' | 'arrow' | 'rect' | 'circle' | 'triangle' | 'axes';
  color: string;
  width: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface BoardTextEl {
  kind: 'text';
  id: string;
  pageIdx: number;
  authorId: string;
  createdAt: number;
  x: number;
  y: number;
  text: string;
  color: string;
  size: number;
}

export type BoardElement = BoardStrokeEl | BoardShapeEl | BoardTextEl;

export interface BoardPage {
  id: string;
  label: string;
  paper: BoardPaper;
  question?: BoardQuestion | null;
}

export interface BoardStateSnapshot {
  roomId: string;
  theme: BoardTheme;
  activePage: number;
  lockedForGuests: boolean;
  hostPeerId: string | null;
  pages: BoardPage[];
  elements: BoardElement[];
  updatedAt: number;
  /** Last-write-wins tombstones (elementId -> epoch ms) so deleted strokes NEVER resurrect on sync/reconnect. */
  deletedAt?: Record<string, number>;
  /** Per-page clear watermark (String(pageIdx) -> epoch ms) so stale strokes on cleared pages stay gone. */
  pageClearedAt?: Record<string, number>;
}

const MAX_DELETED_TOMBSTONES = 400;

function trimDeletedAt(map: Record<string, number>): Record<string, number> {
  const entries = Object.entries(map).filter(([, ts]) => Number.isFinite(ts) && ts > 0);
  if (entries.length <= MAX_DELETED_TOMBSTONES) return Object.fromEntries(entries);
  entries.sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(entries.slice(0, MAX_DELETED_TOMBSTONES));
}

function sanitizeDeletedAt(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const ts = Number(v);
    if (k && k.length <= 64 && Number.isFinite(ts) && ts > 0) out[k] = ts;
  }
  return Object.keys(out).length > 0 ? trimDeletedAt(out) : undefined;
}

function sanitizePageClearedAt(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const idx = Number(k);
    const ts = Number(v);
    if (Number.isInteger(idx) && idx >= 0 && idx < 30 && Number.isFinite(ts) && ts > 0) {
      out[String(idx)] = ts;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** True iff element has not been deleted or cleared at a timestamp >= its createdAt. */
export function isElementAlive(el: BoardElement, snap: Pick<BoardStateSnapshot, 'deletedAt' | 'pageClearedAt'>): boolean {
  const delTs = snap.deletedAt?.[el.id] ?? 0;
  const clrTs = snap.pageClearedAt?.[String(el.pageIdx)] ?? 0;
  return el.createdAt > delTs && el.createdAt > clrTs;
}

/** Record element deletions with clock-skew-safe LWW timestamps and drop them from `elements`. */
export function recordElementsDeleted(
  snap: BoardStateSnapshot,
  ids: string[],
  at = Date.now()
): BoardStateSnapshot {
  if (ids.length === 0) return snap;
  const idSet = new Set(ids);
  const nextDeleted: Record<string, number> = { ...(snap.deletedAt ?? {}) };
  for (const id of idSet) {
    nextDeleted[id] = Math.max(nextDeleted[id] ?? 0, at);
  }
  for (const el of snap.elements) {
    if (idSet.has(el.id)) {
      nextDeleted[el.id] = Math.max(nextDeleted[el.id] ?? 0, at, el.createdAt);
    }
  }
  return {
    ...snap,
    elements: snap.elements.filter((e) => !idSet.has(e.id)),
    deletedAt: trimDeletedAt(nextDeleted),
    updatedAt: Math.max(snap.updatedAt, at),
  };
}

/** Record a full page clear (watermark + explicit IDs for zero clock-skew resurrection). */
export function recordPageCleared(
  snap: BoardStateSnapshot,
  pageIdx: number,
  at = Date.now(),
  extraIds: string[] = []
): BoardStateSnapshot {
  const key = String(pageIdx);
  const nextCleared: Record<string, number> = {
    ...(snap.pageClearedAt ?? {}),
    [key]: Math.max(snap.pageClearedAt?.[key] ?? 0, at),
  };
  const nextDeleted: Record<string, number> = { ...(snap.deletedAt ?? {}) };
  for (const id of extraIds) {
    nextDeleted[id] = Math.max(nextDeleted[id] ?? 0, at);
  }
  const extraSet = new Set(extraIds);
  const remaining: BoardElement[] = [];
  for (const el of snap.elements) {
    if (el.pageIdx === pageIdx || extraSet.has(el.id)) {
      nextDeleted[el.id] = Math.max(nextDeleted[el.id] ?? 0, at, el.createdAt);
    } else {
      remaining.push(el);
    }
  }
  return {
    ...snap,
    elements: remaining,
    deletedAt: trimDeletedAt(nextDeleted),
    pageClearedAt: nextCleared,
    updatedAt: Math.max(snap.updatedAt, at),
  };
}

/** Timestamp guaranteed to win over any prior tombstone when undoing a delete/clear. */
export function restoreElementForUndo(el: BoardElement, snap: Pick<BoardStateSnapshot, 'deletedAt' | 'pageClearedAt'>): BoardElement {
  const floor = Math.max(Date.now(), (snap.deletedAt?.[el.id] ?? 0) + 1, (snap.pageClearedAt?.[String(el.pageIdx)] ?? 0) + 1);
  return { ...el, createdAt: floor };
}

/** Merge an incoming full-state snapshot using LWW element & tombstone semantics so deleted items NEVER resurrect. */
export function mergeBoardSyncState(
  prev: BoardStateSnapshot | null,
  incoming: BoardStateSnapshot
): BoardStateSnapshot {
  const deletedAt: Record<string, number> = { ...(prev?.deletedAt ?? {}) };
  if (incoming.deletedAt) {
    for (const [id, ts] of Object.entries(incoming.deletedAt)) {
      deletedAt[id] = Math.max(deletedAt[id] ?? 0, ts);
    }
  }
  const pageClearedAt: Record<string, number> = { ...(prev?.pageClearedAt ?? {}) };
  if (incoming.pageClearedAt) {
    for (const [k, ts] of Object.entries(incoming.pageClearedAt)) {
      pageClearedAt[k] = Math.max(pageClearedAt[k] ?? 0, ts);
    }
  }
  const tombstones = {
    deletedAt: Object.keys(deletedAt).length > 0 ? trimDeletedAt(deletedAt) : undefined,
    pageClearedAt: Object.keys(pageClearedAt).length > 0 ? pageClearedAt : undefined,
  };
  const byId = new Map<string, BoardElement>();
  for (const el of incoming.elements) {
    const existing = byId.get(el.id);
    if (!existing || el.createdAt > existing.createdAt) byId.set(el.id, el);
  }
  if (prev) {
    for (const el of prev.elements) {
      const existing = byId.get(el.id);
      if (!existing || el.createdAt > existing.createdAt) byId.set(el.id, el);
    }
  }
  const mergedEls = Array.from(byId.values())
    .filter((el) => isElementAlive(el, tombstones))
    .sort((a, b) => a.createdAt - b.createdAt);

  if (!prev) {
    return {
      ...incoming,
      elements: mergedEls,
      ...tombstones,
    };
  }
  return {
    ...incoming,
    pages: incoming.pages.length >= prev.pages.length ? incoming.pages : prev.pages,
    elements: mergedEls,
    activePage: Math.min(incoming.activePage, Math.max(incoming.pages.length, prev.pages.length) - 1),
    updatedAt: Math.max(prev.updatedAt, incoming.updatedAt),
    ...tombstones,
  };
}

export interface BoardPeer {
  peerId: string;
  userId?: string;
  name: string;
  color: string;
  device: 'phone' | 'tablet' | 'desktop';
  joinedAt: number;
}

export interface PeerCursor {
  peerId: string;
  name: string;
  color: string;
  x: number;
  y: number;
  pageIdx: number;
  laser?: boolean;
  updatedAt: number;
}

export interface LiveStrokeDraft {
  id: string;
  pageIdx: number;
  authorId: string;
  tool: 'pen' | 'highlighter';
  color: string;
  width: number;
  pts: BoardPoint[];
}

export interface VanishStroke {
  id: string;
  pageIdx: number;
  color: string;
  width: number;
  ttlMs: number;
  pts: BoardPoint[];
  endedAt?: number;
}

export const BOARD_PALETTE_LIGHT = [
  '#0f172a', // ink black
  '#1d4ed8', // royal blue
  '#dc2626', // crimson
  '#059669', // emerald
  '#7c3aed', // violet
  '#d97706', // amber
] as const;

export const BOARD_PALETTE_DARK = [
  '#f8fafc', // chalk white
  '#60a5fa', // sky blue
  '#fb7185', // rose
  '#34d399', // mint
  '#c084fc', // lavender
  '#fbbf24', // gold
] as const;

/** Apple Freeform / Markup vibrant highlighter marker colors (Apple Red first!). */
export const HIGHLIGHTER_PALETTE = [
  '#ff3b30', // Apple Red
  '#ffd60a', // Apple Yellow
  '#30d158', // Apple Green
  '#0a84ff', // Apple Blue
  '#ff375f', // Apple Pink
  '#ff9f0a', // Apple Orange
] as const;

export const PEER_COLORS = [
  '#2563eb',
  '#db2777',
  '#059669',
  '#d97706',
  '#7c3aed',
  '#0891b2',
] as const;

export const MATH_QUICK_SYMBOLS = [
  'π',
  'θ',
  '√',
  '÷',
  '×',
  '±',
  '≤',
  '≥',
  '≠',
  '≈',
  '²',
  '³',
  '½',
  '¼',
  '∠',
  '△',
  '°',
  '→',
  '⇒',
  '∞',
] as const;

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_DRAFT_PREFIX = 'cgl_wb_room_';
const RECENT_ROOMS_KEY = 'cgl_wb_recent_v1';
const PEER_ID_KEY = 'cgl_wb_peer_id';
const PEER_NAME_KEY = 'cgl_wb_peer_name';
const MAX_ELEMENTS = 1500;
const MAX_POINTS_PER_STROKE = 900;
const MAX_TEXT_LEN = 1200;

export function generateRoomCode(len = 6): string {
  const arr = new Uint8Array(len);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < len; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < len; i++) {
    out += ROOM_ALPHABET[arr[i] % ROOM_ALPHABET.length];
  }
  return out;
}

export function sanitizeRoomCode(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

export function makeElementId(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function getOrCreatePeerId(): string {
  try {
    const existing = sessionStorage.getItem(PEER_ID_KEY);
    if (existing && existing.length >= 6) return existing;
    const id = `p_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
    sessionStorage.setItem(PEER_ID_KEY, id);
    return id;
  } catch {
    return `p_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function getSavedPeerName(accountName?: string): string {
  // Always prefer the signed-in account name by default for cursor labels
  const acct = (accountName ?? '').trim();
  if (acct && acct.toLowerCase() !== 'aspirant') {
    return acct.slice(0, 24);
  }
  try {
    const saved = localStorage.getItem(PEER_NAME_KEY);
    if (saved && saved.trim() && !/^Guest-\d+$/i.test(saved.trim())) return saved.trim().slice(0, 24);
  } catch {
    // ignore
  }
  return `Guest-${Math.floor(100 + Math.random() * 900)}`;
}

export function savePeerName(name: string): void {
  try {
    localStorage.setItem(PEER_NAME_KEY, name.trim().slice(0, 24));
  } catch {
    // ignore
  }
}

export function detectDeviceKind(): 'phone' | 'tablet' | 'desktop' {
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth;
  if (w < 640) return 'phone';
  if (w < 1024) return 'tablet';
  return 'desktop';
}

export function pickPeerColor(peerId: string): string {
  let h = 0;
  for (let i = 0; i < peerId.length; i++) h = (h * 31 + peerId.charCodeAt(i)) | 0;
  return PEER_COLORS[Math.abs(h) % PEER_COLORS.length];
}

export function buildBoardUrl(roomId: string): string {
  const clean = sanitizeRoomCode(roomId);
  if (typeof window === 'undefined') return `#/board?room=${clean}`;
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#/board?room=${encodeURIComponent(clean)}`;
}

export function createInitialBoardState(roomId: string): BoardStateSnapshot {
  return {
    roomId: sanitizeRoomCode(roomId) || generateRoomCode(),
    theme: 'paper',
    activePage: 0,
    lockedForGuests: false,
    hostPeerId: null,
    pages: [{ id: 'pg_1', label: 'Page 1', paper: 'grid', question: null }],
    elements: [],
    updatedAt: Date.now(),
  };
}

export function loadLocalBoardDraft(roomId: string): BoardStateSnapshot | null {
  try {
    const raw = localStorage.getItem(ROOM_DRAFT_PREFIX + sanitizeRoomCode(roomId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BoardStateSnapshot>;
    if (!Array.isArray(parsed.pages) || parsed.pages.length === 0) return null;
    if (!Array.isArray(parsed.elements)) return null;
    return {
      roomId: sanitizeRoomCode(roomId),
      theme: parsed.theme === 'dark' ? 'dark' : 'paper',
      activePage: clampNum(parsed.activePage ?? 0, 0, parsed.pages.length - 1),
      lockedForGuests: Boolean(parsed.lockedForGuests),
      hostPeerId: typeof parsed.hostPeerId === 'string' ? parsed.hostPeerId : null,
      pages: parsed.pages.slice(0, 30),
      elements: parsed.elements.slice(-MAX_ELEMENTS),
      updatedAt: Number(parsed.updatedAt) || Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveLocalBoardDraft(state: BoardStateSnapshot): void {
  try {
    const safe: BoardStateSnapshot = {
      ...state,
      elements: state.elements.slice(-MAX_ELEMENTS),
      updatedAt: Date.now(),
    };
    localStorage.setItem(ROOM_DRAFT_PREFIX + safe.roomId, JSON.stringify(safe));
    recordRecentRoom(safe.roomId, safe.pages[0]?.question?.topic || safe.pages[0]?.label || 'Whiteboard');
  } catch {
    // Quota exceeded or disabled storage — ignore gracefully
  }
}

export interface RecentBoardEntry {
  roomId: string;
  label: string;
  ts: number;
}

export function getRecentRooms(): RecentBoardEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_ROOMS_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as RecentBoardEntry[];
    return Array.isArray(list) ? list.filter((x) => x && x.roomId).slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function recordRecentRoom(roomId: string, label: string): void {
  const clean = sanitizeRoomCode(roomId);
  if (!clean) return;
  try {
    const prev = getRecentRooms().filter((x) => x.roomId !== clean);
    const next: RecentBoardEntry[] = [
      { roomId: clean, label: label.slice(0, 48), ts: Date.now() },
      ...prev,
    ].slice(0, 8);
    localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

function clampNum(v: unknown, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function sanitizeColor(c: unknown, fallback = '#0f172a'): string {
  if (typeof c !== 'string') return fallback;
  return /^#[0-9a-fA-F]{3,8}$/.test(c.trim()) ? c.trim() : fallback;
}

function sanitizePoints(pts: unknown): BoardPoint[] {
  if (!Array.isArray(pts)) return [];
  const out: BoardPoint[] = [];
  const lim = Math.min(pts.length, MAX_POINTS_PER_STROKE);
  for (let i = 0; i < lim; i++) {
    const p = pts[i];
    if (!Array.isArray(p) || p.length < 2) continue;
    const x = Math.round(clampNum(p[0], -WORLD_LIMIT, WORLD_LIMIT) * 10) / 10;
    const y = Math.round(clampNum(p[1], -WORLD_LIMIT, WORLD_LIMIT) * 10) / 10;
    if (p.length >= 3 && Number.isFinite(Number(p[2]))) {
      out.push([x, y, Math.round(clampNum(p[2], 5, 100))]);
    } else {
      out.push([x, y]);
    }
  }
  return out;
}

export function sanitizeElement(raw: unknown): BoardElement | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' && r.id.length <= 48 ? r.id : '';
  const authorId = typeof r.authorId === 'string' ? r.authorId.slice(0, 48) : 'peer';
  if (!id) return null;
  const pageIdx = Math.floor(clampNum(r.pageIdx, 0, 29));
  const createdAt = Number.isFinite(Number(r.createdAt)) ? Number(r.createdAt) : Date.now();

  if (r.kind === 'stroke') {
    const pts = sanitizePoints(r.pts);
    if (pts.length === 0) return null;
    return {
      kind: 'stroke',
      id,
      pageIdx,
      authorId,
      createdAt,
      tool: r.tool === 'highlighter' ? 'highlighter' : 'pen',
      color: sanitizeColor(r.color),
      width: clampNum(r.width, 1, 48),
      pts,
    };
  }
  if (r.kind === 'shape') {
    const allowedShapes = ['line', 'arrow', 'rect', 'circle', 'triangle', 'axes'] as const;
    const shape = allowedShapes.includes(r.shape as (typeof allowedShapes)[number])
      ? (r.shape as BoardShapeEl['shape'])
      : 'line';
    return {
      kind: 'shape',
      id,
      pageIdx,
      authorId,
      createdAt,
      shape,
      color: sanitizeColor(r.color),
      width: clampNum(r.width, 1, 24),
      x1: clampNum(r.x1, -WORLD_LIMIT, WORLD_LIMIT),
      y1: clampNum(r.y1, -WORLD_LIMIT, WORLD_LIMIT),
      x2: clampNum(r.x2, -WORLD_LIMIT, WORLD_LIMIT),
      y2: clampNum(r.y2, -WORLD_LIMIT, WORLD_LIMIT),
    };
  }
  if (r.kind === 'text') {
    const text = typeof r.text === 'string' ? r.text.slice(0, MAX_TEXT_LEN) : '';
    if (!text.trim()) return null;
    return {
      kind: 'text',
      id,
      pageIdx,
      authorId,
      createdAt,
      x: clampNum(r.x, -WORLD_LIMIT, WORLD_LIMIT),
      y: clampNum(r.y, -WORLD_LIMIT, WORLD_LIMIT),
      text,
      color: sanitizeColor(r.color),
      size: clampNum(r.size, 14, 96),
    };
  }
  return null;
}

export function sanitizeQuestion(raw: unknown): BoardQuestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const prompt = typeof r.prompt === 'string' ? r.prompt.slice(0, 2400).trim() : '';
  if (!prompt) return null;
  const ansVal = typeof r.ans === 'number' && Number.isInteger(r.ans) && r.ans >= 0 && r.ans <= 4 ? r.ans : undefined;
  return {
    id: typeof r.id === 'string' || typeof r.id === 'number' ? String(r.id).slice(0, 80) : undefined,
    pid: typeof r.pid === 'string' || typeof r.pid === 'number' ? String(r.pid).slice(0, 80) : undefined,
    label: typeof r.label === 'string' ? r.label.slice(0, 80) : undefined,
    subject: typeof r.subject === 'string' ? r.subject.slice(0, 40) : undefined,
    topic: typeof r.topic === 'string' ? r.topic.slice(0, 80) : undefined,
    questionNo: typeof r.questionNo === 'string' || typeof r.questionNo === 'number' ? r.questionNo : undefined,
    prompt,
    opts: Array.isArray(r.opts)
      ? r.opts.slice(0, 5).map((o) => String(o ?? '').slice(0, 400))
      : undefined,
    ans: ansVal,
    sol: typeof r.sol === 'string' ? r.sol.slice(0, 2400) : undefined,
    shortcut: typeof r.shortcut === 'string' ? r.shortcut.slice(0, 600) : undefined,
    canNavigate: typeof r.canNavigate === 'boolean' ? r.canNavigate : undefined,
    navIdx: typeof r.navIdx === 'number' && Number.isFinite(r.navIdx) ? Math.max(0, Math.floor(r.navIdx)) : undefined,
    navTotal: typeof r.navTotal === 'number' && Number.isFinite(r.navTotal) ? Math.max(0, Math.floor(r.navTotal)) : undefined,
  };
}

// -----------------------------------------------------------------------------
// Canvas 2D Rendering Helpers (shared between interactive board, preview & PNG)
// -----------------------------------------------------------------------------

/** Draw seamless infinite paper background across any visible world viewport rect. */
export function drawInfinitePaperBackground(
  ctx: CanvasRenderingContext2D,
  paper: BoardPaper,
  theme: BoardTheme,
  left: number,
  top: number,
  right: number,
  bottom: number,
  zoom: number
): void {
  const isDark = theme === 'dark';
  ctx.save();
  ctx.fillStyle = isDark ? '#000000' : '#ffffff';
  ctx.fillRect(left, top, right - left, bottom - top);

  const lineCol = isDark ? 'rgba(255,255,255,0.11)' : 'rgba(15,23,42,0.08)';
  const dotCol = isDark ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.20)';
  const invZ = 1 / Math.max(0.2, zoom);

  if (paper === 'grid' || paper === 'axes') {
    // Adaptive grid step when zoomed way out so lines never turn into mud
    let step = 40;
    if (zoom < 0.45) step = 160;
    else if (zoom < 0.8) step = 80;

    const startX = Math.floor(left / step) * step;
    const startY = Math.floor(top / step) * step;
    ctx.beginPath();
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = Math.max(0.75, invZ);
    for (let x = startX; x <= right; x += step) {
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
    }
    for (let y = startY; y <= bottom; y += step) {
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
    }
    ctx.stroke();

    if (paper === 'axes') {
      ctx.beginPath();
      ctx.strokeStyle = isDark ? 'rgba(248,250,252,0.55)' : 'rgba(15,23,42,0.55)';
      ctx.lineWidth = Math.max(1.5, 2.2 * invZ);
      if (top <= 0 && bottom >= 0) {
        ctx.moveTo(left, 0);
        ctx.lineTo(right, 0);
      }
      if (left <= 0 && right >= 0) {
        ctx.moveTo(0, top);
        ctx.lineTo(0, bottom);
      }
      ctx.stroke();
      ctx.fillStyle = isDark ? 'rgba(248,250,252,0.65)' : 'rgba(15,23,42,0.65)';
      ctx.font = `600 ${Math.round(16 * invZ)}px Inter, sans-serif`;
      if (left <= 0 && right >= 0 && top <= 0 && bottom >= 0) {
        ctx.fillText('O', -20 * invZ, 20 * invZ);
      }
    }
  } else if (paper === 'ruled') {
    const step = 48;
    const startY = Math.floor(top / step) * step;
    ctx.beginPath();
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = Math.max(0.75, 1.2 * invZ);
    for (let y = startY; y <= bottom; y += step) {
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
    }
    ctx.stroke();
    // Subtle vertical margin guide at world x = -600
    if (left <= -600 && right >= -600) {
      ctx.beginPath();
      ctx.strokeStyle = isDark ? 'rgba(251,113,133,0.26)' : 'rgba(220,38,38,0.22)';
      ctx.lineWidth = Math.max(1, 2 * invZ);
      ctx.moveTo(-600, top);
      ctx.lineTo(-600, bottom);
      ctx.stroke();
    }
  } else if (paper === 'dots') {
    let step = 36;
    if (zoom < 0.45) step = 144;
    else if (zoom < 0.8) step = 72;
    const startX = Math.floor(left / step) * step;
    const startY = Math.floor(top / step) * step;
    const r = Math.max(1.2, 1.7 * invZ);
    ctx.fillStyle = dotCol;
    for (let x = startX; x <= right; x += step) {
      for (let y = startY; y <= bottom; y += step) {
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }
  }

  ctx.restore();
}

export function getElementsBounds(
  elements: BoardElement[],
  pageIdx: number
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;
  for (const el of elements) {
    if (el.pageIdx !== pageIdx) continue;
    found = true;
    if (el.kind === 'stroke') {
      const pad = el.width;
      for (const p of el.pts) {
        if (p[0] - pad < minX) minX = p[0] - pad;
        if (p[1] - pad < minY) minY = p[1] - pad;
        if (p[0] + pad > maxX) maxX = p[0] + pad;
        if (p[1] + pad > maxY) maxY = p[1] + pad;
      }
    } else if (el.kind === 'shape') {
      const pad = el.width;
      minX = Math.min(minX, el.x1 - pad, el.x2 - pad);
      minY = Math.min(minY, el.y1 - pad, el.y2 - pad);
      maxX = Math.max(maxX, el.x1 + pad, el.x2 + pad);
      maxY = Math.max(maxY, el.y1 + pad, el.y2 + pad);
    } else if (el.kind === 'text') {
      const lines = el.text.split('\n');
      const maxLen = Math.max(2, ...lines.map((l) => l.length));
      minX = Math.min(minX, el.x);
      minY = Math.min(minY, el.y);
      maxX = Math.max(maxX, el.x + maxLen * el.size * 0.62);
      maxY = Math.max(maxY, el.y + lines.length * el.size * 1.32);
    }
  }
  return found ? { minX, minY, maxX, maxY } : null;
}

export function drawPaperBackground(
  ctx: CanvasRenderingContext2D,
  paper: BoardPaper,
  theme: BoardTheme,
  w = BOARD_W,
  h = BOARD_H
): void {
  const isDark = theme === 'dark';
  ctx.save();
  ctx.fillStyle = isDark ? '#000000' : '#ffffff';
  ctx.fillRect(0, 0, w, h);

  const lineCol = isDark ? 'rgba(255,255,255,0.11)' : 'rgba(15,23,42,0.08)';
  const strongCol = isDark ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.16)';
  const dotCol = isDark ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.18)';

  if (paper === 'grid' || paper === 'axes') {
    const step = 40;
    ctx.beginPath();
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 1;
    for (let x = step; x < w; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = step; y < h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    if (paper === 'axes') {
      const cx = w / 2;
      const cy = h / 2;
      ctx.beginPath();
      ctx.strokeStyle = isDark ? 'rgba(248,250,252,0.55)' : 'rgba(15,23,42,0.55)';
      ctx.lineWidth = 2.5;
      ctx.moveTo(60, cy);
      ctx.lineTo(w - 60, cy);
      ctx.moveTo(cx, 60);
      ctx.lineTo(cx, h - 60);
      ctx.stroke();
      // Arrowheads
      ctx.beginPath();
      ctx.moveTo(w - 72, cy - 8);
      ctx.lineTo(w - 58, cy);
      ctx.lineTo(w - 72, cy + 8);
      ctx.moveTo(cx - 8, 72);
      ctx.lineTo(cx, 58);
      ctx.lineTo(cx + 8, 72);
      ctx.stroke();
      ctx.fillStyle = isDark ? 'rgba(248,250,252,0.7)' : 'rgba(15,23,42,0.7)';
      ctx.font = '600 20px Inter, sans-serif';
      ctx.fillText('x', w - 48, cy + 7);
      ctx.fillText('y', cx + 10, 66);
      ctx.fillText('O', cx - 24, cy + 24);
    }
  } else if (paper === 'ruled') {
    const step = 48;
    ctx.beginPath();
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 1.25;
    for (let y = step * 2; y < h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.strokeStyle = isDark ? 'rgba(251,113,133,0.28)' : 'rgba(220,38,38,0.22)';
    ctx.lineWidth = 2;
    ctx.moveTo(110, 0);
    ctx.lineTo(110, h);
    ctx.stroke();
    // Top rule accent
    ctx.beginPath();
    ctx.strokeStyle = strongCol;
    ctx.lineWidth = 1.5;
    ctx.moveTo(0, step * 1.5);
    ctx.lineTo(w, step * 1.5);
    ctx.stroke();
  } else if (paper === 'dots') {
    const step = 36;
    ctx.fillStyle = dotCol;
    for (let x = step; x < w; x += step) {
      for (let y = step; y < h; y += step) {
        ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
      }
    }
  }

  ctx.restore();
}

export function drawBoardElement(ctx: CanvasRenderingContext2D, el: BoardElement, theme: BoardTheme = 'paper'): void {
  if (el.kind === 'stroke') {
    drawStroke(ctx, el.pts, el.color, el.width, el.tool, theme);
    return;
  }
  if (el.kind === 'shape') {
    drawShape(ctx, el);
    return;
  }
  if (el.kind === 'text') {
    ctx.save();
    ctx.fillStyle = el.color;
    ctx.font = `600 ${el.size}px "Plus Jakarta Sans", Inter, system-ui, sans-serif`;
    ctx.textBaseline = 'top';
    const lines = el.text.split('\n');
    const lh = el.size * 1.32;
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], el.x, el.y + i * lh);
    }
    ctx.restore();
  }
}

export function drawStroke(
  ctx: CanvasRenderingContext2D,
  pts: BoardPoint[],
  color: string,
  width: number,
  tool: 'pen' | 'highlighter',
  theme: BoardTheme = 'paper'
): void {
  if (pts.length === 0) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;

  if (tool === 'highlighter') {
    // Sleek Apple-style translucent highlighter pen (multiply blend keeps black handwriting crisp underneath)
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (theme === 'paper') {
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = 0.48;
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.45;
    }
    const hw = Math.max(5, width);
    if (pts.length === 1) {
      const p = pts[0];
      ctx.beginPath();
      ctx.arc(p[0], p[1], hw / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    ctx.lineWidth = hw;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      const my = (pts[i][1] + pts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0], last[1]);
    ctx.stroke();
    ctx.restore();
    return;
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (pts.length === 1) {
    const p = pts[0];
    const scale = p.length >= 3 && p[2] ? 0.5 + (p[2] / 100) * 0.95 : 1;
    ctx.beginPath();
    ctx.arc(p[0], p[1], Math.max(1.2, (width * scale) / 2), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const hasPressure = tool === 'pen' && pts.some((p) => p.length >= 3 && p[2] !== undefined);
  if (!hasPressure) {
    // Fast smooth quadratic Bezier single path
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      const my = (pts[i][1] + pts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0], last[1]);
    ctx.stroke();
  } else {
    // Variable-width stylus rendering using midpoint quadratic segments
    let prevX = pts[0][0];
    let prevY = pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      const cur = pts[i];
      const next = pts[i + 1];
      const pVal = cur.length >= 3 && cur[2] ? cur[2] / 100 : 0.55;
      ctx.lineWidth = Math.max(1, width * (0.48 + pVal * 0.95));
      ctx.beginPath();
      ctx.moveTo(prevX, prevY);
      if (next) {
        const mx = (cur[0] + next[0]) / 2;
        const my = (cur[1] + next[1]) / 2;
        ctx.quadraticCurveTo(cur[0], cur[1], mx, my);
        prevX = mx;
        prevY = my;
      } else {
        ctx.lineTo(cur[0], cur[1]);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawShape(ctx: CanvasRenderingContext2D, s: Omit<BoardShapeEl, 'id' | 'pageIdx' | 'authorId' | 'createdAt' | 'kind'>): void {
  const { shape, color, width, x1, y1, x2, y2 } = s;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();

  if (shape === 'line') {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  } else if (shape === 'arrow') {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const head = Math.max(12, width * 4);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
  } else if (shape === 'rect') {
    ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
  } else if (shape === 'circle') {
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const rx = Math.abs(x2 - x1) / 2;
    const ry = Math.abs(y2 - y1) / 2;
    ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (shape === 'triangle') {
    const midX = (x1 + x2) / 2;
    ctx.moveTo(midX, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x1, y2);
    ctx.closePath();
    ctx.stroke();
  } else if (shape === 'axes') {
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    const head = Math.max(10, width * 3.2);
    // X axis
    ctx.moveTo(minX, cy);
    ctx.lineTo(maxX, cy);
    ctx.moveTo(maxX - head, cy - head * 0.55);
    ctx.lineTo(maxX, cy);
    ctx.lineTo(maxX - head, cy + head * 0.55);
    // Y axis
    ctx.moveTo(cx, maxY);
    ctx.lineTo(cx, minY);
    ctx.moveTo(cx - head * 0.55, minY + head);
    ctx.lineTo(cx, minY);
    ctx.lineTo(cx + head * 0.55, minY + head);
    ctx.stroke();
  }
  ctx.restore();
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function hitTestElement(el: BoardElement, x: number, y: number, tol = 22): boolean {
  if (el.kind === 'stroke') {
    const r = tol + el.width * 0.6;
    if (el.pts.length === 1) {
      return Math.hypot(x - el.pts[0][0], y - el.pts[0][1]) <= r;
    }
    for (let i = 1; i < el.pts.length; i++) {
      if (distToSegment(x, y, el.pts[i - 1][0], el.pts[i - 1][1], el.pts[i][0], el.pts[i][1]) <= r) {
        return true;
      }
    }
    return false;
  }
  if (el.kind === 'shape') {
    const r = tol + el.width * 0.6;
    const { shape, x1, y1, x2, y2 } = el;
    if (shape === 'line' || shape === 'arrow') {
      return distToSegment(x, y, x1, y1, x2, y2) <= r;
    }
    if (shape === 'rect') {
      const minX = Math.min(x1, x2) - r;
      const maxX = Math.max(x1, x2) + r;
      const minY = Math.min(y1, y2) - r;
      const maxY = Math.max(y1, y2) + r;
      if (x < minX || x > maxX || y < minY || y > maxY) return false;
      return (
        Math.abs(x - x1) <= r ||
        Math.abs(x - x2) <= r ||
        Math.abs(y - y1) <= r ||
        Math.abs(y - y2) <= r
      );
    }
    if (shape === 'circle') {
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const rx = Math.max(8, Math.abs(x2 - x1) / 2);
      const ry = Math.max(8, Math.abs(y2 - y1) / 2);
      const norm = Math.hypot((x - cx) / rx, (y - cy) / ry);
      return Math.abs(norm - 1) <= r / Math.min(rx, ry);
    }
    if (shape === 'triangle') {
      const mx = (x1 + x2) / 2;
      return (
        distToSegment(x, y, mx, y1, x2, y2) <= r ||
        distToSegment(x, y, x2, y2, x1, y2) <= r ||
        distToSegment(x, y, x1, y2, mx, y1) <= r
      );
    }
    if (shape === 'axes') {
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      return (
        distToSegment(x, y, x1, cy, x2, cy) <= r ||
        distToSegment(x, y, cx, y1, cx, y2) <= r
      );
    }
  }
  if (el.kind === 'text') {
    const lines = el.text.split('\n');
    const maxLen = Math.max(2, ...lines.map((l) => l.length));
    const estW = maxLen * el.size * 0.62;
    const estH = lines.length * el.size * 1.32;
    return x >= el.x - 10 && x <= el.x + estW + 10 && y >= el.y - 10 && y <= el.y + estH + 10;
  }
  return false;
}

/** Export a single page (tight auto-fit bounding box over infinite canvas + optional pinned question header) as a PNG Blob. */
export async function exportBoardPagePng(
  state: BoardStateSnapshot,
  pageIdx: number
): Promise<Blob | null> {
  const page = state.pages[pageIdx];
  if (!page) return null;
  const q = page.question;
  const bounds = getElementsBounds(state.elements, pageIdx);
  const pad = 80;
  const originX = bounds ? Math.floor(bounds.minX - pad) : -BOARD_W / 2;
  const originY = bounds ? Math.floor(bounds.minY - pad) : -BOARD_H / 2;
  const rawW = bounds ? Math.ceil(bounds.maxX - bounds.minX + pad * 2) : BOARD_W;
  const rawH = bounds ? Math.ceil(bounds.maxY - bounds.minY + pad * 2) : BOARD_H;
  const contentW = Math.max(600, Math.min(4096, rawW));
  const contentH = Math.max(400, Math.min(4096, rawH));

  const headerH = q?.prompt ? Math.min(260, 88 + Math.ceil(q.prompt.length / 86) * 28 + (q.opts?.length ? 46 : 0)) : 0;
  const canvas = document.createElement('canvas');
  canvas.width = contentW;
  canvas.height = contentH + headerH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const isDark = state.theme === 'dark';
  if (headerH > 0 && q) {
    ctx.fillStyle = isDark ? '#0a0a0a' : '#f1f5f9';
    ctx.fillRect(0, 0, contentW, headerH);
    ctx.fillStyle = isDark ? '#93c5fd' : '#1d4ed8';
    ctx.font = '700 20px Inter, sans-serif';
    const meta = [q.subject, q.topic, q.questionNo ? `Q${q.questionNo}` : ''].filter(Boolean).join(' · ') || 'Question';
    ctx.fillText(meta, 32, 34);
    ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
    ctx.font = '600 22px Inter, sans-serif';
    const words = q.prompt.replace(/\s+/g, ' ').split(' ');
    let line = '';
    let y = 68;
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > contentW - 64 && line) {
        ctx.fillText(line, 32, y);
        line = w;
        y += 28;
        if (y > headerH - (q.opts?.length ? 52 : 16)) break;
      } else {
        line = test;
      }
    }
    if (line && y <= headerH - (q.opts?.length ? 50 : 12)) ctx.fillText(line, 32, y);
    if (q.opts?.length) {
      ctx.fillStyle = isDark ? '#cbd5e1' : '#334155';
      ctx.font = '500 18px Inter, sans-serif';
      const optLine = q.opts.map((o, i) => `(${String.fromCharCode(65 + i)}) ${o}`).join('    ');
      ctx.fillText(optLine.slice(0, 140), 32, headerH - 22);
    }
    ctx.fillStyle = isDark ? 'rgba(148,163,184,0.3)' : 'rgba(15,23,42,0.18)';
    ctx.fillRect(0, headerH - 2, contentW, 2);
  }

  ctx.save();
  ctx.translate(0, headerH);
  const scaleX = rawW > contentW ? contentW / rawW : 1;
  const scaleY = rawH > contentH ? contentH / rawH : 1;
  const sc = Math.min(scaleX, scaleY);
  ctx.scale(sc, sc);
  ctx.translate(-originX, -originY);
  drawInfinitePaperBackground(ctx, page.paper, state.theme, originX, originY, originX + contentW / sc, originY + contentH / sc, sc);
  // Render highlighters underneath pens/shapes/text so black ink stays crisp
  for (const el of state.elements) {
    if (el.pageIdx === pageIdx && el.kind === 'stroke' && el.tool === 'highlighter') {
      drawBoardElement(ctx, el, state.theme);
    }
  }
  for (const el of state.elements) {
    if (el.pageIdx === pageIdx && !(el.kind === 'stroke' && el.tool === 'highlighter')) {
      drawBoardElement(ctx, el, state.theme);
    }
  }
  ctx.restore();

  // Subtle watermark bottom right
  ctx.save();
  ctx.fillStyle = isDark ? 'rgba(248,250,252,0.35)' : 'rgba(15,23,42,0.35)';
  ctx.font = '600 16px Inter, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`CGL-Buddy Live Board · ${state.roomId} · ${page.label}`, contentW - 24, contentH + headerH - 18);
  ctx.restore();

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
}

// -----------------------------------------------------------------------------
// Realtime Room Session (Supabase Broadcast + Presence — Zero DB Tables Needed)
// -----------------------------------------------------------------------------

export type BoardConnectionStatus = 'connecting' | 'live' | 'offline';

export interface WhiteboardHandlers {
  onStatus?: (status: BoardConnectionStatus) => void;
  onPeers?: (peers: BoardPeer[]) => void;
  onPeerLeave?: (peerId: string) => void;
  onSyncRequest?: (fromPeerId: string) => void;
  onSyncState?: (snap: BoardStateSnapshot) => void;
  onStrokeStart?: (draft: LiveStrokeDraft) => void;
  onStrokeChunk?: (id: string, pts: BoardPoint[]) => void;
  onStrokeEnd?: (el: BoardStrokeEl) => void;
  onVanishStart?: (stroke: VanishStroke) => void;
  onVanishChunk?: (id: string, pts: BoardPoint[]) => void;
  onVanishEnd?: (id: string) => void;
  onUpsertElement?: (el: BoardElement) => void;
  onDeleteElements?: (ids: string[], at: number) => void;
  onClearPage?: (pageIdx: number, at: number, ids: string[]) => void;
  onMeta?: (patch: Partial<Pick<BoardStateSnapshot, 'theme' | 'activePage' | 'lockedForGuests' | 'hostPeerId' | 'pages'>>) => void;
  onCursor?: (cursor: PeerCursor) => void;
  onQuestionAnswer?: (ans: PeerQuestionAnswer) => void;
  onQuestionNav?: (delta: -1 | 1, fromPeerId: string) => void;
  onQuestionSync?: (payload: { pageIdx: number; pageLabel: string; question: BoardQuestion; paper?: BoardPaper; switchPage: boolean }) => void;
}

export class WhiteboardRoomClient {
  readonly roomId: string;
  readonly peer: BoardPeer;
  private sb: SupabaseClient;
  private channel: RealtimeChannel;
  private handlers: WhiteboardHandlers;
  private closed = false;
  private lastCursorAt = 0;
  private receivedSync = false;
  private syncRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private syncChunks = new Map<string, { total: number; parts: string[] }>();
  private evictedPeers = new Map<string, number>();
  private cleanupListeners: (() => void) | null = null;

  constructor(roomId: string, peer: BoardPeer, handlers: WhiteboardHandlers, sbClient: SupabaseClient = supabase) {
    this.roomId = sanitizeRoomCode(roomId);
    this.peer = peer;
    this.handlers = handlers;
    this.sb = sbClient;

    const channelName = `cglbuddy:wb:${this.roomId}`;
    // Guard against React StrictMode rapid remounts where async removeChannel() hasn't torn down yet
    const stale = this.sb.getChannels().find((c) => c.topic === `realtime:${channelName}`);
    if (stale) {
      void stale.unsubscribe();
      (stale as unknown as { teardown?: () => void }).teardown?.();
    }
    this.channel = this.sb.channel(channelName, {
      config: {
        broadcast: { self: false, ack: false },
        presence: { key: peer.peerId },
      },
    });

    const emitPeers = () => {
      const now = Date.now();
      for (const [eid, ts] of this.evictedPeers.entries()) {
        if (now - ts > 15000) this.evictedPeers.delete(eid);
      }
      const state = this.channel.presenceState<BoardPeer>();
      const list: BoardPeer[] = [];
      for (const key of Object.keys(state)) {
        const arr = state[key];
        if (arr && arr.length > 0) {
          const p = arr[arr.length - 1];
          const pid = p.peerId || key;
          if (pid !== this.peer.peerId && this.evictedPeers.has(pid)) continue;
          list.push({
            peerId: pid,
            userId: typeof p.userId === 'string' && p.userId.length > 0 ? p.userId.slice(0, 80) : undefined,
            name: String(p.name || 'Peer').slice(0, 24),
            color: sanitizeColor(p.color, '#2563eb'),
            device: p.device === 'phone' || p.device === 'tablet' ? p.device : 'desktop',
            joinedAt: Number(p.joinedAt) || Date.now(),
          });
        }
      }
      list.sort((a, b) => a.joinedAt - b.joinedAt);
      this.handlers.onPeers?.(list);
    };

    this.channel.on('presence', { event: 'sync' }, emitPeers);
    this.channel.on('presence', { event: 'join' }, ({ key, newPresences }) => {
      if (key) this.evictedPeers.delete(key);
      if (Array.isArray(newPresences)) {
        for (const p of newPresences as Array<Partial<BoardPeer>>) {
          if (p?.peerId) this.evictedPeers.delete(p.peerId);
        }
      }
      emitPeers();
    });
    this.channel.on('presence', { event: 'leave' }, ({ key, leftPresences }) => {
      const leftIds = new Set<string>();
      if (key) leftIds.add(String(key));
      if (Array.isArray(leftPresences)) {
        for (const p of leftPresences as Array<Partial<BoardPeer>>) {
          if (p?.peerId) leftIds.add(String(p.peerId));
        }
      }
      leftIds.delete(this.peer.peerId);
      for (const id of leftIds) {
        this.handlers.onPeerLeave?.(id);
      }
      emitPeers();
    });

    this.channel
      .on('broadcast', { event: 'sync_req' }, ({ payload }) => {
        if (payload?.from && payload.from !== this.peer.peerId) {
          this.handlers.onSyncRequest?.(String(payload.from));
        }
      })
      .on('broadcast', { event: 'sync_chunk' }, ({ payload }) => {
        const sid = String(payload?.sid ?? '');
        const idx = Number(payload?.idx);
        const total = Number(payload?.total);
        const data = typeof payload?.data === 'string' ? payload.data : '';
        if (!sid || !Number.isInteger(idx) || !Number.isInteger(total) || total < 1 || total > 60) return;
        let entry = this.syncChunks.get(sid);
        if (!entry) {
          entry = { total, parts: new Array<string>(total).fill('') };
          this.syncChunks.set(sid, entry);
          if (this.syncChunks.size > 6) {
            const firstKey = this.syncChunks.keys().next().value;
            if (firstKey) this.syncChunks.delete(firstKey);
          }
        }
        entry.parts[idx] = data;
        if (entry.parts.every((p) => p.length > 0)) {
          this.syncChunks.delete(sid);
          this.receivedSync = true;
          if (this.syncRetryTimer) {
            clearTimeout(this.syncRetryTimer);
            this.syncRetryTimer = null;
          }
          try {
            const parsed = JSON.parse(entry.parts.join('')) as BoardStateSnapshot;
            if (parsed && Array.isArray(parsed.pages) && Array.isArray(parsed.elements)) {
              this.handlers.onSyncState?.({
                ...parsed,
                roomId: this.roomId,
                elements: parsed.elements
                  .map((e) => sanitizeElement(e))
                  .filter((e): e is BoardElement => e !== null),
                deletedAt: sanitizeDeletedAt(parsed.deletedAt),
                pageClearedAt: sanitizePageClearedAt(parsed.pageClearedAt),
              });
            }
          } catch {
            // ignore corrupted sync payload
          }
        }
      })
      .on('broadcast', { event: 's_start' }, ({ payload }) => {
        if (!payload?.id) return;
        this.handlers.onStrokeStart?.({
          id: String(payload.id),
          pageIdx: Math.floor(clampNum(payload.pageIdx, 0, 29)),
          authorId: String(payload.authorId ?? 'peer'),
          tool: payload.tool === 'highlighter' ? 'highlighter' : 'pen',
          color: sanitizeColor(payload.color),
          width: clampNum(payload.width, 1, 48),
          pts: sanitizePoints(payload.pts),
        });
      })
      .on('broadcast', { event: 's_chunk' }, ({ payload }) => {
        if (!payload?.id) return;
        this.handlers.onStrokeChunk?.(String(payload.id), sanitizePoints(payload.pts));
      })
      .on('broadcast', { event: 's_end' }, ({ payload }) => {
        const el = sanitizeElement(payload);
        if (el && el.kind === 'stroke') this.handlers.onStrokeEnd?.(el);
      })
      .on('broadcast', { event: 'v_start' }, ({ payload }) => {
        if (!payload?.id) return;
        this.handlers.onVanishStart?.({
          id: String(payload.id).slice(0, 48),
          pageIdx: Math.floor(clampNum(payload.pageIdx, 0, 29)),
          color: sanitizeColor(payload.color, '#ff3b30'),
          width: clampNum(payload.width, 2, 32),
          ttlMs: clampNum(payload.ttlMs, 800, 12000),
          pts: sanitizePoints(payload.pts),
        });
      })
      .on('broadcast', { event: 'v_chunk' }, ({ payload }) => {
        if (!payload?.id) return;
        this.handlers.onVanishChunk?.(String(payload.id).slice(0, 48), sanitizePoints(payload.pts));
      })
      .on('broadcast', { event: 'v_end' }, ({ payload }) => {
        if (!payload?.id) return;
        this.handlers.onVanishEnd?.(String(payload.id).slice(0, 48));
      })
      .on('broadcast', { event: 'el_upsert' }, ({ payload }) => {
        const el = sanitizeElement(payload);
        if (el) this.handlers.onUpsertElement?.(el);
      })
      .on('broadcast', { event: 'el_del' }, ({ payload }) => {
        if (Array.isArray(payload?.ids)) {
          const at = Number.isFinite(Number(payload?.at)) && Number(payload.at) > 0 ? Number(payload.at) : Date.now();
          this.handlers.onDeleteElements?.(payload.ids.map(String).slice(0, 200), at);
        }
      })
      .on('broadcast', { event: 'pg_clear' }, ({ payload }) => {
        const at = Number.isFinite(Number(payload?.at)) && Number(payload.at) > 0 ? Number(payload.at) : Date.now();
        const ids = Array.isArray(payload?.ids) ? payload.ids.map(String).slice(0, 400) : [];
        this.handlers.onClearPage?.(Math.floor(clampNum(payload?.pageIdx, 0, 29)), at, ids);
      })
      .on('broadcast', { event: 'meta' }, ({ payload }) => {
        if (!payload || typeof payload !== 'object') return;
        const p = payload as Record<string, unknown>;
        const patch: Partial<Pick<BoardStateSnapshot, 'theme' | 'activePage' | 'lockedForGuests' | 'hostPeerId' | 'pages'>> = {};
        if (p.theme === 'paper' || p.theme === 'dark') patch.theme = p.theme;
        if (typeof p.activePage === 'number') patch.activePage = Math.floor(clampNum(p.activePage, 0, 29));
        if (typeof p.lockedForGuests === 'boolean') patch.lockedForGuests = p.lockedForGuests;
        if (typeof p.hostPeerId === 'string' || p.hostPeerId === null) patch.hostPeerId = p.hostPeerId;
        if (Array.isArray(p.pages)) {
          patch.pages = p.pages.slice(0, 30).map((pg: unknown, i: number) => {
            const g = (pg ?? {}) as Record<string, unknown>;
            const allowedPaper: BoardPaper[] = ['grid', 'dots', 'ruled', 'blank', 'axes'];
            const paper = allowedPaper.includes(g.paper as BoardPaper) ? (g.paper as BoardPaper) : 'grid';
            return {
              id: typeof g.id === 'string' ? g.id.slice(0, 32) : `pg_${i + 1}`,
              label: typeof g.label === 'string' ? g.label.slice(0, 32) : `Page ${i + 1}`,
              paper,
              question: sanitizeQuestion(g.question),
            };
          });
        }
        this.handlers.onMeta?.(patch);
      })
      .on('broadcast', { event: 'cursor' }, ({ payload }) => {
        if (!payload?.peerId) return;
        this.handlers.onCursor?.({
          peerId: String(payload.peerId),
          name: String(payload.name ?? 'Peer').slice(0, 24),
          color: sanitizeColor(payload.color, '#2563eb'),
          x: clampNum(payload.x, -WORLD_LIMIT, WORLD_LIMIT),
          y: clampNum(payload.y, -WORLD_LIMIT, WORLD_LIMIT),
          pageIdx: Math.floor(clampNum(payload.pageIdx, 0, 29)),
          laser: Boolean(payload.laser),
          updatedAt: Date.now(),
        });
      })
      .on('broadcast', { event: 'q_ans' }, ({ payload }) => {
        if (!payload?.qKey || !payload?.peerId) return;
        const ch = Number(payload.choice);
        if (!Number.isInteger(ch) || ch < 0 || ch > 4) return;
        this.handlers.onQuestionAnswer?.({
          qKey: String(payload.qKey).slice(0, 80),
          peerId: String(payload.peerId).slice(0, 48),
          name: String(payload.name ?? 'Peer').slice(0, 24),
          color: sanitizeColor(payload.color, '#2563eb'),
          choice: ch,
          ok: typeof payload.ok === 'boolean' ? payload.ok : undefined,
          updatedAt: Date.now(),
        });
      })
      .on('broadcast', { event: 'q_nav' }, ({ payload }) => {
        const delta = payload?.delta === -1 ? -1 : payload?.delta === 1 ? 1 : 0;
        if (delta === 0) return;
        this.handlers.onQuestionNav?.(delta, String(payload?.fromPeerId ?? 'peer'));
      })
      .on('broadcast', { event: 'peer_leave' }, ({ payload }) => {
        const pid = typeof payload?.peerId === 'string' ? payload.peerId.slice(0, 48) : '';
        if (!pid || pid === this.peer.peerId) return;
        this.evictedPeers.set(pid, Date.now());
        this.handlers.onPeerLeave?.(pid);
        emitPeers();
      })
      .on('broadcast', { event: 'q_sync' }, ({ payload }) => {
        if (!payload || typeof payload !== 'object') return;
        const p = payload as Record<string, unknown>;
        const q = sanitizeQuestion(p.question);
        if (!q) return;
        const allowedPaper: BoardPaper[] = ['grid', 'dots', 'ruled', 'blank', 'axes'];
        const paper = allowedPaper.includes(p.paper as BoardPaper) ? (p.paper as BoardPaper) : undefined;
        this.handlers.onQuestionSync?.({
          pageIdx: Math.floor(clampNum(p.pageIdx, 0, 29)),
          pageLabel: typeof p.pageLabel === 'string' ? p.pageLabel.slice(0, 32) : `Page ${Math.floor(clampNum(p.pageIdx, 0, 29)) + 1}`,
          question: q,
          paper,
          switchPage: p.switchPage !== false,
        });
      });

    this.handlers.onStatus?.('connecting');
    this.channel.subscribe((status) => {
      if (this.closed) return;
      if (status === 'SUBSCRIBED') {
        this.handlers.onStatus?.('live');
        void this.channel.track(this.peer);
        this.send('sync_req', { from: this.peer.peerId });
        if (this.syncRetryTimer) clearTimeout(this.syncRetryTimer);
        this.syncRetryTimer = setTimeout(() => {
          if (!this.closed && !this.receivedSync) {
            this.send('sync_req', { from: this.peer.peerId });
          }
        }, 650);
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        this.handlers.onStatus?.('offline');
      }
    });

    // Auto-resync missed strokes when phone wakes from sleep or switches Wi-Fi <-> 5G,
    // and broadcast immediate peer_leave when closing/navigating away (especially iOS Safari).
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const requestResync = () => {
        if (this.closed) return;
        void this.channel.track(this.peer);
        this.send('sync_req', { from: this.peer.peerId });
      };
      const onVisibility = () => {
        if (document.visibilityState === 'visible') requestResync();
      };
      const announceLeave = () => {
        if (this.closed) return;
        this.send('peer_leave', { peerId: this.peer.peerId });
        void this.channel.untrack();
      };
      window.addEventListener('online', requestResync);
      window.addEventListener('pagehide', announceLeave);
      window.addEventListener('beforeunload', announceLeave);
      document.addEventListener('visibilitychange', onVisibility);
      this.cleanupListeners = () => {
        window.removeEventListener('online', requestResync);
        window.removeEventListener('pagehide', announceLeave);
        window.removeEventListener('beforeunload', announceLeave);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    }
  }

  private send(event: string, payload: unknown): void {
    if (this.closed) return;
    void this.channel.send({ type: 'broadcast', event, payload });
  }

  updatePeerMeta(name: string): void {
    this.peer.name = name.trim().slice(0, 24) || this.peer.name;
    if (!this.closed) void this.channel.track(this.peer);
  }

  sendSyncState(snap: BoardStateSnapshot): void {
    const json = JSON.stringify({
      ...snap,
      elements: snap.elements.slice(-MAX_ELEMENTS),
    });
    const CHUNK = 48000;
    const total = Math.max(1, Math.ceil(json.length / CHUNK));
    const sid = `${this.peer.peerId}_${Date.now().toString(36)}`;
    for (let i = 0; i < total; i++) {
      this.send('sync_chunk', {
        sid,
        idx: i,
        total,
        data: json.slice(i * CHUNK, (i + 1) * CHUNK),
      });
    }
  }

  sendStrokeStart(draft: LiveStrokeDraft): void {
    this.send('s_start', draft);
  }

  sendStrokeChunk(id: string, pts: BoardPoint[]): void {
    if (pts.length === 0) return;
    this.send('s_chunk', { id, pts });
  }

  sendStrokeEnd(el: BoardStrokeEl): void {
    this.send('s_end', el);
  }

  sendVanishStart(stroke: VanishStroke): void {
    this.send('v_start', stroke);
  }

  sendVanishChunk(id: string, pts: BoardPoint[]): void {
    if (pts.length === 0) return;
    this.send('v_chunk', { id, pts });
  }

  sendVanishEnd(id: string): void {
    this.send('v_end', { id });
  }

  sendUpsertElement(el: BoardElement): void {
    this.send('el_upsert', el);
  }

  sendDeleteElements(ids: string[], at = Date.now()): void {
    if (ids.length === 0) return;
    this.send('el_del', { ids, at });
  }

  sendClearPage(pageIdx: number, at = Date.now(), ids: string[] = []): void {
    this.send('pg_clear', { pageIdx, at, ids: ids.slice(0, 400) });
  }

  sendMeta(patch: Partial<Pick<BoardStateSnapshot, 'theme' | 'activePage' | 'lockedForGuests' | 'hostPeerId' | 'pages'>>): void {
    this.send('meta', patch);
  }

  sendCursor(x: number, y: number, pageIdx: number, laser = false): void {
    const now = Date.now();
    if (now - this.lastCursorAt < (laser ? 18 : 28)) return;
    this.lastCursorAt = now;
    this.send('cursor', {
      peerId: this.peer.peerId,
      name: this.peer.name,
      color: this.peer.color,
      x: Math.round(x),
      y: Math.round(y),
      pageIdx,
      laser,
    });
  }

  sendQuestionAnswer(ans: Omit<PeerQuestionAnswer, 'updatedAt'>): void {
    this.send('q_ans', ans);
  }

  sendQuestionNav(delta: -1 | 1): void {
    this.send('q_nav', { delta, fromPeerId: this.peer.peerId });
  }

  /** Lightweight dedicated single-question broadcast so room peers ALWAYS receive updated questions instantly. */
  sendQuestionSync(payload: {
    pageIdx: number;
    pageLabel: string;
    question: BoardQuestion;
    paper?: BoardPaper;
    switchPage?: boolean;
  }): void {
    this.send('q_sync', { ...payload, switchPage: payload.switchPage !== false });
  }

  destroy(): void {
    if (!this.closed) {
      this.send('peer_leave', { peerId: this.peer.peerId });
    }
    this.closed = true;
    this.cleanupListeners?.();
    this.cleanupListeners = null;
    if (this.syncRetryTimer) {
      clearTimeout(this.syncRetryTimer);
      this.syncRetryTimer = null;
    }
    void this.channel.untrack();
    void this.sb.removeChannel(this.channel);
    (this.channel as unknown as { teardown?: () => void }).teardown?.();
  }
}
