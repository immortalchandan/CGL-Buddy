import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Download, Flag, RefreshCw, X } from 'lucide-react';
import { copyTextSafe, hapticTap } from '@/lib/appRefresh';
import { renderMathText } from '@/lib/mathFormat';
import {
  QUANT_REPORT_REASONS,
  buildGlobalReportsExportJson,
  fetchGlobalOpenReports,
  getGlobalReportById,
  getGlobalReportsSnapshot,
  inferQuantBook,
  submitQuantReportWithSync,
  subscribeGlobalReports,
  type GlobalQuestionReport,
  type ReportableQuantQuestion,
} from '@/lib/questionReports';
import { getIstDateStr, type QuantReportReason } from '@/lib/types';
import { emitToast } from '@/components/ToastHost';

interface ReportQuestionButtonProps {
  question: ReportableQuantQuestion;
  /** Compact icon-only by default; pass `label` to show text beside the flag icon. */
  label?: string;
  className?: string;
  iconClassName?: string;
  ariaLabel?: string;
  title?: string;
  /** Optional callback to skip to the next question without answering after reporting. */
  onSkipNext?: () => void;
  /** Optional custom label for the skip action (defaults to "Next Q"). */
  skipLabel?: string;
}

function useGlobalReports(): GlobalQuestionReport[] {
  const [rows, setRows] = useState<GlobalQuestionReport[]>(() => getGlobalReportsSnapshot());
  useEffect(() => {
    const unsub = subscribeGlobalReports(() => setRows([...getGlobalReportsSnapshot()]));
    void fetchGlobalOpenReports();
    return unsub;
  }, []);
  return rows;
}

/**
 * Clutter-free Flag button + Liquid Glass report modal for any question.
 * Writes directly to the single common global `public.question_reports` table
 * (1 shared row per `question_id` across ALL users; repeat flags increment `report_count`).
 */
export function ReportQuestionButton({
  question,
  label,
  className = '',
  iconClassName = 'h-3.5 w-3.5',
  ariaLabel,
  title,
  onSkipNext,
  skipLabel = 'Next Q',
}: ReportQuestionButtonProps) {
  const [existing, setExisting] = useState<GlobalQuestionReport | undefined>(() =>
    getGlobalReportById(question.id)
  );
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<QuantReportReason>('Visual / math glitch');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const sync = () => setExisting(getGlobalReportById(question.id));
    sync();
    const unsub = subscribeGlobalReports(sync);
    void fetchGlobalOpenReports();
    return unsub;
  }, [question.id]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  const submitReport = async (andSkip: boolean) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await submitQuantReportWithSync(question, reason, note);
      hapticTap(12);
      setNote('');
      setOpen(false);
      if (andSkip && onSkipNext) {
        emitToast(existing ? 'Report added · skipped to next' : 'Question reported · skipped to next', 'success');
        onSkipNext();
      } else {
        emitToast(
          existing ? 'Report added to shared queue' : 'Question reported to shared queue',
          'success',
          onSkipNext ? { action: { label: `${skipLabel} →`, onClick: onSkipNext }, durationMs: 4800 } : undefined
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitReport(false);
  };

  const bookLabel = (() => {
    const b = inferQuantBook(question.id, question.book);
    if (question.subject && question.subject !== 'Quant') return question.subject;
    if (b === 'pyq2526') return '25–26 PYQ';
    if (b === 'pinnacle') return 'Pinnacle';
    if (b === 'aditya') return 'CGL PYQ';
    return 'Mock';
  })();

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          hapticTap(8);
          setOpen(true);
        }}
        aria-label={
          ariaLabel ??
          (existing
            ? `Flagged by ${existing.report_count} — tap to report too`
            : 'Report improper question')
        }
        title={
          title ??
          (existing
            ? `Flagged (${existing.report_count}) · ${existing.top_reason}`
            : 'Report issue')
        }
        className={`relative inline-flex items-center justify-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${className}`}
        style={
          existing
            ? {
                borderColor: 'var(--warning-border, var(--warning))',
                backgroundColor: 'var(--warning-bg)',
                color: 'var(--warning)',
              }
            : { color: 'var(--text-muted)' }
        }
      >
        <Flag className={iconClassName} fill={existing ? 'currentColor' : 'none'} aria-hidden="true" />
        {existing && existing.report_count > 1 && (
          <span className="tabular-nums text-[10px] font-semibold leading-none">{existing.report_count}</span>
        )}
        {label && <span>{existing ? `Flagged (${existing.report_count})` : label}</span>}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Report question issue"
            className="modal-backdrop fixed inset-0 z-[120] flex items-end justify-center bg-black/50 p-0 backdrop-blur-[6px] sm:items-center sm:p-4"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
          >
            <form
              onSubmit={(e) => void handleSubmit(e)}
              onClick={(e) => e.stopPropagation()}
              className="sheet-panel studio-card liquid-glass max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto overscroll-contain rounded-t-2xl border p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:pb-5"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border-strong, var(--border))',
                color: 'var(--text)',
              }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Flag className="h-4 w-4 shrink-0" style={{ color: 'var(--warning)' }} aria-hidden="true" />
                    <span>Report Question</span>
                    {existing && (
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                        style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                      >
                        {existing.report_count} {existing.report_count === 1 ? 'flag' : 'flags'}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {bookLabel} · {question.topic}
                    {question.year ? ` · ${question.year}` : ''} · {question.id}
                  </p>
                </div>
                <button
                  ref={closeRef}
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close report dialog"
                  className="btn-ghost inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div
                className="line-clamp-2 rounded-xl border px-3 py-2 text-xs leading-relaxed"
                style={{
                  borderColor: 'var(--border)',
                  backgroundColor: 'var(--surface-2)',
                  color: 'var(--text-secondary)',
                }}
              >
                {renderMathText(question.q)}
              </div>

              <div className="space-y-2">
                <div className="text-[11.5px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  What is wrong?
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUANT_REPORT_REASONS.map((r) => {
                    const active = reason === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setReason(r)}
                        aria-pressed={active}
                        className="min-h-[34px] rounded-full border px-3 py-1 text-[11.5px] font-medium transition-colors"
                        style={{
                          borderColor: active ? 'var(--accent)' : 'var(--border)',
                          backgroundColor: active ? 'var(--accent-bg)' : 'var(--surface-2)',
                          color: active ? 'var(--accent)' : 'var(--text-secondary)',
                        }}
                      >
                        {r}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="q-report-note"
                  className="block text-[11.5px] font-semibold"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Details (optional)
                </label>
                <textarea
                  id="q-report-note"
                  rows={2}
                  maxLength={300}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Option B looks wrong, missing diagram, or typo…"
                  className="input-studio w-full resize-none px-3 py-2 text-base sm:text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="btn-subtle min-h-[38px] rounded-xl px-3.5 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`${onSkipNext ? 'btn-subtle' : 'btn-cta'} min-h-[38px] rounded-xl px-3.5 text-xs font-semibold disabled:opacity-60`}
                >
                  {submitting ? 'Saving…' : existing ? 'Flag Too' : 'Submit Report'}
                </button>
                {onSkipNext && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitReport(true)}
                    className="btn-cta min-h-[38px] rounded-xl px-4 text-xs font-semibold disabled:opacity-60"
                  >
                    {submitting ? 'Saving…' : `Report & ${skipLabel} →`}
                  </button>
                )}
              </div>
            </form>
          </div>,
          document.body
        )}
    </>
  );
}

/**
 * Compact pill showing the COMMON GLOBAL open reported questions across all users
 * (hidden when count === 0). Opens a viewer with Copy JSON / Download JSON / Refresh.
 */
export function ReportedQuestionsPill({ className = '' }: { className?: string }) {
  const reports = useGlobalReports();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  if (reports.length === 0) return null;

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await fetchGlobalOpenReports(true);
    } finally {
      setRefreshing(false);
    }
  };

  const handleCopyJson = async () => {
    const ok = await copyTextSafe(buildGlobalReportsExportJson(reports));
    if (ok) {
      setCopied(true);
      emitToast(`Copied ${reports.length} reported question${reports.length === 1 ? '' : 's'} as JSON`, 'success');
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([buildGlobalReportsExportJson(reports)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cgl-buddy-reports-${getIstDateStr()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    emitToast('Downloaded global reports JSON', 'success');
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          void fetchGlobalOpenReports(true);
        }}
        className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-semibold tabular-nums transition-colors ${className}`}
        style={{
          borderColor: 'var(--warning-border, var(--warning))',
          backgroundColor: 'var(--warning-bg)',
          color: 'var(--warning)',
        }}
        title="View shared global reported questions"
      >
        <Flag className="h-3 w-3" fill="currentColor" aria-hidden="true" />
        <span>{reports.length} reported</span>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Global reported questions"
            className="modal-backdrop fixed inset-0 z-[120] flex items-end justify-center bg-black/50 p-0 backdrop-blur-[6px] sm:items-center sm:p-4"
            onClick={() => setOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="sheet-panel studio-card liquid-glass flex max-h-[82dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border shadow-2xl sm:rounded-2xl"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border-strong, var(--border))',
                color: 'var(--text)',
              }}
            >
              <div
                className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3.5"
                style={{ borderColor: 'var(--border)' }}
              >
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Flag className="h-4 w-4" style={{ color: 'var(--warning)' }} aria-hidden="true" />
                  <span>Global Reported Questions ({reports.length})</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleRefresh()}
                    disabled={refreshing}
                    aria-label="Refresh global reports"
                    title="Refresh"
                    className="btn-ghost inline-flex h-8 w-8 items-center justify-center rounded-lg"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyJson()}
                    className="btn-cta inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-[11.5px] font-semibold"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                    {copied ? 'Copied' : 'Copy JSON'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadJson}
                    className="btn-subtle inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-[11.5px] font-semibold"
                    title="Download JSON file"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Download</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close reported questions"
                    className="btn-ghost inline-flex h-8 w-8 items-center justify-center rounded-lg"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="flex-1 divide-y divide-[var(--border)] overflow-y-auto">
                {reports.map((r) => (
                  <div key={r.question_id} className="space-y-1.5 px-5 py-3.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                          style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                        >
                          {r.top_reason}
                        </span>
                        <span
                          className="rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                          style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                        >
                          {r.report_count} {r.report_count === 1 ? 'flag' : 'flags'}
                        </span>
                        <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {r.question_id} · {r.topic}
                          {r.year ? ` · ${r.year}` : ''}
                        </span>
                      </div>
                    </div>
                    {r.snapshot?.q && (
                      <div className="line-clamp-2 text-[12.5px] leading-relaxed" style={{ color: 'var(--text)' }}>
                        {renderMathText(r.snapshot.q)}
                      </div>
                    )}
                    {r.notes_list && r.notes_list.length > 0 && (
                      <div
                        className="rounded-lg px-2.5 py-1.5 text-[11.5px]"
                        style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                      >
                        Note: {r.notes_list[r.notes_list.length - 1]?.note}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div
                className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-[11.5px] sm:pb-3"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
              >
                <span>Shared queue across all users — fixed questions clear automatically once resolved.</span>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
