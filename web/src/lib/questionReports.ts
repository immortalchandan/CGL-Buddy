import { SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from './supabase';
import type { QuantQuestionReport, QuantReportReason } from './types';
import { useAppStore } from '@/store/useAppStore';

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

const DEVICE_KEY_STORAGE = 'cgl_buddy_device_reporter_id_v1';

/** Returns a stable anonymous device ID so guest reports also dedupe per question in DB. */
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

/**
 * Saves the report immediately into cloud-synced user state (`hunter_saves`) and
 * calls the central atomic Postgres RPC `submit_question_report` which maintains
 * EXACTLY ONE row per `question_id` across all users (incrementing `report_count`,
 * aggregating `reason_counts`, and appending capped `notes_list`).
 */
export async function submitQuantReportWithSync(
  question: ReportableQuantQuestion,
  reason: QuantReportReason,
  notes?: string
): Promise<QuantQuestionReport> {
  const book = inferQuantBook(question.id, question.book);
  const cleanNotes = notes?.trim().slice(0, 300) || undefined;
  const saved = useAppStore.getState().submitQuantReport({
    questionId: question.id,
    book,
    subject: question.subject || 'Quant',
    topic: question.topic,
    year: question.year,
    shift: question.shift,
    q: question.q,
    img: question.img,
    opts: question.opts.map(String),
    ans: Number(question.ans) || 0,
    sol: question.sol,
    reason,
    notes: cleanNotes,
    status: 'open',
  });

  // Best-effort atomic upsert into central `public.question_reports` (1 row per question_id).
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token ?? SUPABASE_ANON_KEY;
    const reporterKey = data.session?.user?.id ?? getReporterDeviceKey();
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 8000);
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/rpc/submit_question_report`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          p_question_id: saved.questionId,
          p_book: saved.book ?? null,
          p_subject: saved.subject,
          p_topic: saved.topic,
          p_year: saved.year !== undefined && saved.year !== '' ? String(saved.year) : null,
          p_shift: saved.shift ?? null,
          p_reason: saved.reason,
          p_notes: saved.notes ?? null,
          p_snapshot: {
            q: saved.q,
            img: saved.img ?? null,
            opts: saved.opts,
            ans: saved.ans,
            sol: saved.sol ?? '',
          },
          p_reporter_key: reporterKey,
        }),
      });
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    // Offline or RPC not yet provisioned — user report is still safely saved in hunter_saves.
  }

  return saved;
}

/** Builds clean structured JSON ready to copy/download and hand off for bulk fixing. */
export function buildQuantReportsExportJson(reports: ReadonlyArray<QuantQuestionReport>): string {
  const payload = {
    exportedAt: new Date().toISOString(),
    count: reports.length,
    reports: reports.map((r) => ({
      questionId: r.questionId,
      book: r.book ?? inferQuantBook(r.questionId),
      subject: r.subject,
      topic: r.topic,
      year: r.year ?? null,
      shift: r.shift ?? null,
      reason: r.reason,
      notes: r.notes ?? '',
      status: r.status,
      createdAt: new Date(r.createdAt).toISOString(),
      q: r.q,
      img: r.img ?? null,
      opts: r.opts,
      ans: r.ans,
      sol: r.sol ?? '',
    })),
  };
  return JSON.stringify(payload, null, 2);
}
