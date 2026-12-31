import { useMemo, useState } from 'react';
import { ArrowRight, Brain, ChevronDown, ChevronUp, Clock, Play } from 'lucide-react';
import { SLOW_GATE_SEC, summarizeTypeSrs } from '@/lib/typeSrs';
import { type TypeSrsEntry, getIstDateStr } from '@/lib/types';

interface TypeSrsPanelProps {
  typeSrs: Record<string, TypeSrsEntry> | undefined;
  launching: boolean;
  onStartDue: (count: 15 | 25) => void;
  onReviseType: (subject: string, chapter: string, pattern: string) => void;
}

type SrsTab = 'due' | 'slow' | 'weak' | 'mastered';

const BOX_COLORS: Record<number, { bg: string; color: string }> = {
  1: { bg: 'var(--danger-bg)', color: 'var(--danger)' },
  2: { bg: 'var(--warning-bg)', color: 'var(--warning)' },
  3: { bg: 'var(--accent-bg)', color: 'var(--accent)' },
  4: { bg: 'var(--success-bg)', color: 'var(--success)' },
  5: { bg: 'var(--success-bg)', color: 'var(--success)' },
};

const MAX_VISIBLE_ROWS = 60;

export function TypeSrsPanel({ typeSrs, launching, onStartDue, onReviseType }: TypeSrsPanelProps) {
  const today = getIstDateStr();
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState<SrsTab>(() => {
    try {
      const s = localStorage.getItem('cgl_srs_tab');
      if (s === 'due' || s === 'slow' || s === 'weak' || s === 'mastered') return s;
    } catch {
      // ignore
    }
    return 'due';
  });
  const setFilterPersisted = (next: SrsTab) => {
    setFilter(next);
    try {
      localStorage.setItem('cgl_srs_tab', next);
    } catch {
      // ignore
    }
  };

  const summary = useMemo(() => summarizeTypeSrs(typeSrs, today), [typeSrs, today]);

  const rows = useMemo(() => {
    if (filter === 'due') return summary.due;
    if (filter === 'slow') return summary.slow;
    if (filter === 'weak') return summary.weakBox;
    return summary.mastered;
  }, [filter, summary]);

  const openFilterTab = (tab: SrsTab) => {
    setFilterPersisted(tab);
    setExpanded(true);
  };

  return (
    <section className="studio-card overflow-hidden">
      <div className="space-y-3.5 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Brain className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              <h2 className="text-[15px] font-semibold tracking-tight">Type Memory SRS</h2>
              <span
                className="rounded-full px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums"
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
              >
                5-Box · {SLOW_GATE_SEC}s gate
              </span>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Missed → Box 1 (1d) · Correct &gt;{SLOW_GATE_SEC}s → held (2–3d) · Correct ≤{SLOW_GATE_SEC}s → promoted (1d → 3d → 7d → 14d → 30d).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={launching || summary.due.length === 0}
              onClick={() => onStartDue(15)}
              className="btn-cta inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold disabled:opacity-45"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {launching ? 'Loading…' : `Revise Due (${Math.min(15, summary.due.length)})`}
            </button>
            {summary.due.length > 15 && (
              <button
                type="button"
                disabled={launching}
                onClick={() => onStartDue(25)}
                className="btn-subtle min-h-[40px] px-3 py-2 text-xs disabled:opacity-45"
              >
                25 Qs
              </button>
            )}
          </div>
        </div>

        {/* Interactive KPI strip — clicking jumps directly to that bucket */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => openFilterTab('due')}
            className="rounded-[10px] border p-3 text-left transition-colors hover:border-[var(--border-strong)]"
            style={{
              borderColor: expanded && filter === 'due' ? 'var(--accent)' : 'var(--border)',
              backgroundColor: 'var(--surface-2)',
            }}
          >
            <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Due today
            </div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums" style={{ color: summary.due.length > 0 ? 'var(--accent)' : 'var(--success)' }}>
              {summary.due.length}
            </div>
          </button>
          <button
            type="button"
            onClick={() => openFilterTab('slow')}
            className="rounded-[10px] border p-3 text-left transition-colors hover:border-[var(--border-strong)]"
            style={{
              borderColor: expanded && filter === 'slow' ? 'var(--warning)' : 'var(--border)',
              backgroundColor: 'var(--surface-2)',
            }}
          >
            <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Slow (&gt;{SLOW_GATE_SEC}s)
            </div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums" style={{ color: summary.slow.length > 0 ? 'var(--warning)' : 'var(--text)' }}>
              {summary.slow.length}
            </div>
          </button>
          <button
            type="button"
            onClick={() => openFilterTab('mastered')}
            className="rounded-[10px] border p-3 text-left transition-colors hover:border-[var(--border-strong)]"
            style={{
              borderColor: expanded && filter === 'mastered' ? 'var(--success)' : 'var(--border)',
              backgroundColor: 'var(--surface-2)',
            }}
          >
            <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Mastered (Box 4–5)
            </div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums" style={{ color: 'var(--success)' }}>
              {summary.mastered.length}
            </div>
          </button>
          <button
            type="button"
            onClick={() => openFilterTab('weak')}
            className="rounded-[10px] border p-3 text-left transition-colors hover:border-[var(--border-strong)]"
            style={{
              borderColor: expanded && filter === 'weak' ? 'var(--danger)' : 'var(--border)',
              backgroundColor: 'var(--surface-2)',
            }}
          >
            <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Tracked types
            </div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums">{summary.total}</div>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-controls="srs-type-drawer"
          className="flex min-h-[40px] w-full items-center justify-between rounded-[10px] border px-3.5 py-2 text-xs font-semibold transition-colors hover:border-[var(--border-strong)]"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
        >
          <span>{expanded ? 'Hide type breakdown' : `Browse ${summary.total} tracked types by box & speed`}</span>
          {expanded ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
        </button>
      </div>

      {expanded && (
        <div
          id="srs-type-drawer"
          className="tab-panel-enter space-y-3 border-t p-4 sm:px-5"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
        >
          <div
            role="tablist"
            aria-label="SRS type filter"
            className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-[10px] border p-1"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--seg-track-bg)' }}
          >
            {(
              [
                ['due', `Due (${summary.due.length})`],
                ['slow', `Slow >${SLOW_GATE_SEC}s (${summary.slow.length})`],
                ['weak', `Box 1–2 (${summary.weakBox.length})`],
                ['mastered', `Box 4–5 (${summary.mastered.length})`],
              ] as const
            ).map(([k, lbl]) => {
              const on = filter === k;
              return (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setFilterPersisted(k)}
                  className="min-h-[36px] whitespace-nowrap rounded-[7px] px-3 py-1.5 text-xs font-medium transition-colors"
                  style={{
                    backgroundColor: on ? 'var(--seg-active-bg)' : 'transparent',
                    color: on ? 'var(--seg-active-ink)' : 'var(--text-secondary)',
                    boxShadow: on ? 'var(--seg-active-shadow)' : 'none',
                  }}
                >
                  {lbl}
                </button>
              );
            })}
          </div>

          {rows.length === 0 ? (
            <div className="rounded-[10px] border px-4 py-6 text-center text-xs" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
              {summary.total === 0
                ? 'Solve any chapter in Topic Practice to start tracking Type Memory SRS automatically.'
                : 'No types in this bucket right now.'}
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                {rows.slice(0, MAX_VISIBLE_ROWS).map((r) => {
                  const bc = BOX_COLORS[r.box] ?? BOX_COLORS[1];
                  const isDue = r.dueDate <= today;
                  return (
                    <div
                      key={r.key}
                      className="flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border px-3 py-2.5 text-xs"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums"
                            style={{ backgroundColor: bc.bg, color: bc.color }}
                          >
                            B{r.box}
                            <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                              {[1, 2, 3, 4, 5].map((pip) => (
                                <span
                                  key={pip}
                                  className="h-1 w-1 rounded-full"
                                  style={{
                                    backgroundColor: pip <= r.box ? bc.color : 'currentColor',
                                    opacity: pip <= r.box ? 1 : 0.22,
                                  }}
                                />
                              ))}
                            </span>
                          </span>
                          <span className="truncate font-semibold" style={{ color: 'var(--text)' }}>
                            {r.chapter}
                          </span>
                          <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                            {r.pattern}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          <span>{r.subject}</span>
                          <span
                            className="inline-flex items-center gap-1"
                            style={{ color: r.avgSec > SLOW_GATE_SEC ? 'var(--warning)' : 'var(--text-muted)' }}
                          >
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {r.avgSec > 0 ? `${r.avgSec}s avg` : 'Untimed seed'}
                          </span>
                          <span style={{ color: isDue ? 'var(--accent)' : 'var(--text-muted)' }}>
                            {isDue ? 'Due now' : `Due ${r.dueDate}`}
                          </span>
                          {r.lastResult === 'slow' && (
                            <span className="font-semibold" style={{ color: 'var(--warning)' }}>
                              Slow (&gt;{SLOW_GATE_SEC}s)
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onReviseType(r.subject, r.chapter, r.pattern)}
                        className="btn-subtle min-h-[36px] shrink-0 px-3 py-1.5 text-xs"
                      >
                        Revise
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
              {rows.length > MAX_VISIBLE_ROWS && (
                <p className="text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Showing first {MAX_VISIBLE_ROWS} of {rows.length} types
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
