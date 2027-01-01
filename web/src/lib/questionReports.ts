import { SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from './supabase';
import type { QuantQuestionReport, QuantReportReason } from './types';

export const QUANT_REPORT_REASONS: ReadonlyArray<QuantReportReason> = [
  'Wrong answer',
  'Visual / math glitch',
  'Missing data / figure',
  'Wrong chapter',
  'Duplicate',
  'Typo / unclear',
];

export interface ReportableQuantQuestion {
  id: string;
  book?: 'pyq2526' | 'pinnacle' | 'aditya' | 'mock';
  subject?: string;
  topic: string;
  year?: number | string;
  shift?: string;
  q: string;
  img?: string;
  opts: string[];
  ans: number;
  sol?: string;
}

export interface GlobalReportNote {
  by: string;
  reason: string;
  note: string;
  at: string;
}

export interface GlobalQuestionReport {
  question_id: string;
  report_count: number;
  top_reason: string;
  reason_counts: Record<string, number>;
  subject: string;
  topic: string;
  book: string | null;
  year: string | null;
  shift: string | null;
  notes_list: GlobalReportNote[];
  snapshot: {
    q?: string;
    img?: string | null;
    opts?: string[];
    ans?: number;
    sol?: string;
  };
  first_reported_at: string;
  last_reported_at: string;
}

const DEVICE_KEY_STORAGE = 'cgl_buddy_device_reporter_id_v1';

/** Returns a stable anonymous device ID so guest flags also dedupe per question in DB. */
function getReporterDeviceKey(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY_STORAGE);
    if (existing) return existing;
    const generated = `dev_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
    localStorage.setItem(DEVICE_KEY_STORAGE, generated);
    return generated;
  } catch {
    return 'anon';
  }
}

/** Infers the source book from question ID prefix or subject when not explicitly passed. */
export function inferQuantBook(
  questionId: string,
  explicit?: 'pyq2526' | 'pinnacle' | 'aditya' | 'mock'
): 'pyq2526' | 'pinnacle' | 'aditya' | 'mock' {
  if (explicit) return explicit;
  if (questionId.startsWith('PYQ2526-')) return 'pyq2526';
  if (questionId.startsWith('pin_')) return 'pinnacle';
  if (questionId.startsWith('ows_')) return 'mock';
  if (/^\d+$/.test(questionId)) return 'aditya';
  return 'mock';
}

// ---------------------------------------------------------------------------
// Shared in-memory cache of common global open reports (single DB source)
// ---------------------------------------------------------------------------
type Listener = () => void;
let globalCache: GlobalQuestionReport[] = [];
let globalById = new Map<string, GlobalQuestionReport>();
let lastFetchedAt = 0;
let inFlight: Promise<GlobalQuestionReport[]> | null = null;
const listeners = new Set<Listener>();

function emitGlobalChange() {
  listeners.forEach((fn) => fn());
}

export function subscribeGlobalReports(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getGlobalReportsSnapshot(): GlobalQuestionReport[] {
  return globalCache;
}

export function getGlobalReportById(questionId: string): GlobalQuestionReport | undefined {
  return globalById.get(questionId);
}

function setGlobalCache(rows: GlobalQuestionReport[]) {
  globalCache = rows;
  globalById = new Map(rows.map((r) => [r.question_id, r]));
  lastFetchedAt = Date.now();
  emitGlobalChange();
}

/**
 * Fetches the single common global list of open reported questions from Supabase
 * (`public.open_question_reports` — non-PII, shared across all users).
 */
export async function fetchGlobalOpenReports(force = false): Promise<GlobalQuestionReport[]> {
  if (!force && lastFetchedAt > 0 && Date.now() - lastFetchedAt < 45_000) {
    return globalCache;
  }
  if (inFlight) return inFlight;

  inFlight = (async () => {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/open_question_reports?select=*`, {
        method: 'GET',
        cache: 'no-store',
        signal: ctrl.signal,
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      });
      if (res.ok) {
        const rows = (await res.json()) as GlobalQuestionReport[];
        if (Array.isArray(rows)) setGlobalCache(rows);
      }
    } catch {
      // Keep last cached list if offline.
    } finally {
      window.clearTimeout(timer);
      inFlight = null;
    }
    return globalCache;
  })();

  return inFlight;
}

/**
 * Submits a report directly to the single common global `public.question_reports`
 * table (1 shared row per `question_id` across ALL users).
 */
export async function submitQuantReportWithSync(
  question: ReportableQuantQuestion,
  reason: QuantReportReason,
  notes?: string
): Promise<GlobalQuestionReport> {
  const book = inferQuantBook(question.id, question.book);
  const cleanNotes = notes?.trim().slice(0, 300) || undefined;
  const nowIso = new Date().toISOString();

  // Optimistic update in shared global cache so UI updates instantly.
  const prev = globalById.get(question.id);
  const optimistic: GlobalQuestionReport = prev
    ? {
        ...prev,
        top_reason: reason,
        last_reported_at: nowIso,
        notes_list: cleanNotes
          ? [...(prev.notes_list ?? []), { by: 'user', reason, note: cleanNotes, at: nowIso }].slice(-15)
          : prev.notes_list ?? [],
      }
    : {
        question_id: question.id,
        report_count: 1,
        top_reason: reason,
        reason_counts: { [reason]: 1 },
        subject: question.subject || 'Quant',
        topic: question.topic,
        book,
        year: question.year !== undefined && question.year !== '' ? String(question.year) : null,
        shift: question.shift ?? null,
        notes_list: cleanNotes ? [{ by: 'user', reason, note: cleanNotes, at: nowIso }] : [],
        snapshot: {
          q: question.q,
          img: question.img ?? null,
          opts: question.opts.map(String),
          ans: Number(question.ans) || 0,
          sol: question.sol ?? '',
        },
        first_reported_at: nowIso,
        last_reported_at: nowIso,
      };
  setGlobalCache([optimistic, ...globalCache.filter((r) => r.question_id !== question.id)]);

  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token ?? SUPABASE_ANON_KEY;
    const reporterKey = data.session?.user?.id ?? getReporterDeviceKey();
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/submit_question_report`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          p_question_id: question.id,
          p_book: book ?? null,
          p_subject: question.subject || 'Quant',
          p_topic: question.topic,
          p_year: question.year !== undefined && question.year !== '' ? String(question.year) : null,
          p_shift: question.shift ?? null,
          p_reason: reason,
          p_notes: cleanNotes ?? null,
          p_snapshot: {
            q: question.q,
            img: question.img ?? null,
            opts: question.opts.map(String),
            ans: Number(question.ans) || 0,
            sol: question.sol ?? '',
          },
          p_reporter_key: reporterKey,
        }),
      });
      if (res.ok) {
        // Refresh shared global list so exact deduped `report_count` & `top_reason` sync across users.
        void fetchGlobalOpenReports(true);
      }
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    // Keep optimistic entry visible while offline.
  }

  return optimistic;
}

/** Builds clean structured JSON of the common global report queue for bulk fixing. */
export function buildGlobalReportsExportJson(reports: ReadonlyArray<GlobalQuestionReport>): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      count: reports.length,
      reports: reports.map((r) => ({
        questionId: r.question_id,
        reportCount: r.report_count,
        topReason: r.top_reason,
        reasonCounts: r.reason_counts,
        book: r.book ?? inferQuantBook(r.question_id),
        subject: r.subject,
        topic: r.topic,
        year: r.year ?? null,
        shift: r.shift ?? null,
        notes: r.notes_list ?? [],
        lastReportedAt: r.last_reported_at,
        snapshot: r.snapshot,
      })),
    },
    null,
    2
  );
}

/** Kept for legacy type compatibility if referenced anywhere. */
export function buildQuantReportsExportJson(reports: ReadonlyArray<QuantQuestionReport>): string {
  return JSON.stringify({ exportedAt: new Date().toISOString(), count: reports.length, reports }, null, 2);
}
