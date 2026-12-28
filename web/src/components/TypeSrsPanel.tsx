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

  return (
    <section className="studio-card overflow-hidden">
      <div className="space-y-3 p-5 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Brain className="h-4 w-4" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              <h2 className="text-base font-bold">Type Memory SRS (5-Box · 36s Gate)</h2>
            </div>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Wrong/skipped → Box 1 (1d) · Correct &gt;{SLOW_GATE_SEC}s → held (2–3d) · Correct ≤36s → promoted (1d → 3d → 7d → 14d → 30d).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={launching}
              onClick={() => onStartDue(15)}
              className="btn-cta inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Due Types · 15 Qs (9m)
            </button>
            <button
              type="button"
              disabled={launching}
              onClick={() => onStartDue(25)}
              className="btn-subtle inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              25 Qs (15m)
            </button>
          </div>
        </div>

        {/* Live KPI chips */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {([
            ['Due Today', summary.due.length, summary.due.length > 0 ? 'var(--warning)' : 'var(--success)'],
            ['Slow (>45s)', summary.slow.length, summary.slow.length > 0 ? 'var(--danger)' : 'var(--text-muted)'],
            ['Box 4–5 Fast', summary.mastered.length, 'var(--success)'],
            ['Types Tracked', summary.total, 'var(--accent)'],
          ] as const).map(([label, val, color]) => (
            <div
              key={label}
              className="rounded-xl border px-3 py-2"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
            >
              <div className="text-[10.5px] font-medium" style={{ color: 'var(--text-muted)' }}>
                {label}
              </div>
              <div className="font-mono text-lg font-bold tabular-nums" style={{ color }}>
                {val}
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold transition-colors hover:opacity-80"
          style={{ color: 'var(--accent)' }}
        >
          {expanded ? <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />}
          {expanded ? 'Hide Type queue' : `Inspect ${summary.total} tracked Types`}
        </button>
      </div>

      {expanded && (
        <div className="border-t border-[var(--border)] bg-[var(--bg)]/40 p-4 sm:px-6">
          <div className="mb-3 flex flex-wrap gap-1.5">
            {([
              ['due', `Due (${summary.due.length})`],
              ['slow', `Slow >45s (${summary.slow.length})`],
              ['weak', `Box 1–2 (${summary.weakBox.length})`],
              ['mastered', `Box 4–5 (${summary.mastered.length})`],
            ] as const).map(([id, lbl]) => {
              const on = filter === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilterPersisted(id)}
                  className="rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors"
                  style={{
                    borderColor: on ? 'var(--accent)' : 'var(--border)',
                    backgroundColor: on ? 'var(--accent-bg)' : 'var(--surface)',
                    color: on ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  {lbl}
                </button>
              );
            })}
          </div>

          {rows.length === 0 ? (
            <p className="py-5 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {summary.total === 0
                ? 'Solve any timed mock or Topic Practice session to seed book Types into your 5-box memory queue.'
                : 'No Types in this bucket right now.'}
            </p>
          ) : (
            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {rows.slice(0, 60).map((e) => {
                const bx = BOX_COLORS[e.box] ?? BOX_COLORS[1];
                const isDue = e.dueDate <= today;
                return (
                  <div
                    key={e.key}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold"
                          style={{ backgroundColor: bx.bg, color: bx.color }}
                        >
                          Box {e.box}
                        </span>
                        <span className="truncate text-xs font-semibold" style={{ color: 'var(--text)' }}>
                          {e.chapter}
                        </span>
                        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          · {e.pattern}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {e.avgSec > 0 ? `${e.avgSec}s avg` : 'Untimed seed'}
                        </span>
                        <span>·</span>
                        <span style={{ color: isDue ? 'var(--warning)' : 'var(--text-muted)' }}>
                          {isDue ? 'Due now' : `Due ${e.dueDate}`}
                        </span>
                        {e.lastResult === 'slow' && (
                          <span className="font-semibold" style={{ color: 'var(--warning)' }}>
                            · Slow (&gt;45s)
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onReviseType(e.subject, e.chapter, e.pattern)}
                      className="btn-subtle inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                    >
                      Revise
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
