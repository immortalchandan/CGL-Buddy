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
 * best-effort posts to central `public.question_reports` table in Supabase.
 * Never throws or blocks UX if offline or if the optional SQL table isn't deployed yet.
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

  // Best-effort insert to global cross-user `question_reports` table (silent if not provisioned yet).
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token ?? SUPABASE_ANON_KEY;
    const userId = data.session?.user?.id ?? null;
    const email = data.session?.user?.email ?? null;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 8000);
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/question_reports`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({
          user_id: userId,
          reporter_email: email,
          question_id: saved.questionId,
          book: saved.book ?? null,
          subject: saved.subject,
          topic: saved.topic,
          year: saved.year !== undefined && saved.year !== '' ? String(saved.year) : null,
          shift: saved.shift ?? null,
          reason: saved.reason,
          notes: saved.notes ?? null,
          snapshot: {
            q: saved.q,
            img: saved.img ?? null,
            opts: saved.opts,
            ans: saved.ans,
            sol: saved.sol ?? '',
          },
          status: 'open',
        }),
      });
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    // Offline or central table not yet provisioned — user report is still safely saved in hunter_saves.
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
