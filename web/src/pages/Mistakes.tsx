import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Check, Trash2 } from 'lucide-react';
import { loadPinnacleBank } from '@/lib/banks';
import { useAppStore } from '@/store/useAppStore';

export function MistakesPage() {
  const navigate = useNavigate();
  const { shadows, starredIds = [], promoteShadow, removeShadow, toggleStarId } = useAppStore();
  const [tab, setTab] = useState<'mistakes' | 'starred'>('mistakes');
  const [subjFilter, setSubjFilter] = useState('');
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryPick, setRetryPick] = useState<number | null>(null);

  const { data: pinnacle } = useQuery({
    queryKey: ['bank-pinnacle'],
    queryFn: loadPinnacleBank,
    enabled: tab === 'starred' && starredIds.length > 0,
    staleTime: Infinity,
  });

  const filtered = useMemo(() => {
    if (!subjFilter) return shadows;
    return shadows.filter((s) => (s.subject ?? '').toLowerCase() === subjFilter.toLowerCase());
  }, [shadows, subjFilter]);

  const starredItems = useMemo(() => {
    if (!pinnacle) return [];
    const set = new Set(starredIds);
    return pinnacle.questions.filter((q) => set.has(q.id));
  }, [pinnacle, starredIds]);

  return (
    <div className="page-enter space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Mistake Vault</h1>
          <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            Revise missed questions and starred PYQs in one calm queue.
          </p>
        </div>

        <div
          className="inline-flex gap-1 rounded-xl border p-1"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          role="tablist"
        >
          {([
            ['mistakes', `Mistakes (${shadows.length})`],
            ['starred', `Starred (${starredIds.length})`],
          ] as const).map(([key, label]) => {
            const on = tab === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setTab(key)}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
                style={{
                  backgroundColor: on ? 'var(--cta-bg)' : 'transparent',
                  color: on ? 'var(--cta-ink)' : 'var(--text-secondary)',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {tab === 'mistakes' && (
        <section className="studio-card space-y-3 p-5 sm:p-6">
          {shadows.length === 0 ? (
            <div className="py-10 text-center">
              <h2 className="text-base font-bold">Zero Debt Today</h2>
              <p className="mx-auto mt-1 max-w-sm text-sm" style={{ color: 'var(--text-secondary)' }}>
                Wrong answers from Topic Practice and Mock Tests land here automatically for quick spaced revision.
              </p>
              <button
                type="button"
                onClick={() => navigate('/practice')}
                className="btn-cta mt-4 rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Start Topic Practice →
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  aria-label="Filter mistakes by subject"
                  value={subjFilter}
                  onChange={(e) => setSubjFilter(e.target.value)}
                  className="input-studio px-3 py-1.5 text-xs"
                >
                  <option value="">All Subjects</option>
                  <option value="Quant">Quant</option>
                  <option value="Reasoning">Reasoning</option>
                  <option value="English">English</option>
                  <option value="GS">GS</option>
                  <option value="Computer">Computer</option>
                </select>
                <span className="tabular-nums text-xs" style={{ color: 'var(--text-muted)' }}>
                  {filtered.length} saved
                </span>
              </div>

              <div className="space-y-2.5">
                {filtered.map((s) => {
                  const open = retryingId === s.id;
                  return (
                    <div
                      key={s.id}
                      className="space-y-2.5 rounded-xl border p-4 text-xs"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                          style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                        >
                          {s.subject || 'Quant'} · {s.pattern || 'Practice'}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setRetryingId(open ? null : s.id);
                              setRetryPick(null);
                            }}
                            className="btn-cta rounded-lg px-2.5 py-1 text-[11.5px] font-semibold"
                          >
                            {open ? 'Hide' : 'Revise'}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeShadow(s.id)}
                            className="btn-subtle inline-flex h-7 w-7 items-center justify-center rounded-lg"
                            aria-label="Remove mistake"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      <p className="text-[13.5px] font-medium leading-relaxed">{s.q}</p>

                      {open && Array.isArray(s.opts) && (
                        <div className="space-y-2 pt-1">
                          {s.opts.map((opt, oi) => {
                            const right = oi === s.ans;
                            let border = 'var(--border)';
                            let bg = 'var(--surface)';
                            if (retryPick !== null) {
                              if (right) { border = 'var(--success)'; bg = 'rgba(16,185,129,0.10)'; }
                              else if (retryPick === oi) { border = 'var(--danger)'; bg = 'rgba(244,63,94,0.10)'; }
                            }
                            return (
                              <button
                                key={oi}
                                type="button"
                                disabled={retryPick !== null}
                                onClick={() => {
                                  setRetryPick(oi);
                                  if (right) promoteShadow(s.id);
                                }}
                                className="w-full rounded-lg border px-3 py-2 text-left text-xs"
                                style={{ borderColor: border, backgroundColor: bg }}
                              >
                                {opt}
                              </button>
                            );
                          })}
                          {retryPick !== null && (
                            <div className="space-y-2 pt-1">
                              {s.sol && <p className="whitespace-pre-line text-xs" style={{ color: 'var(--text-secondary)' }}>{s.sol}</p>}
                              {retryPick === s.ans && (
                                <button
                                  type="button"
                                  onClick={() => { removeShadow(s.id); setRetryingId(null); }}
                                  className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11.5px] font-semibold"
                                  style={{ color: 'var(--success)' }}
                                >
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                  Mark Mastered &amp; Clear
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}

      {tab === 'starred' && (
        <section className="studio-card space-y-3 p-5 sm:p-6">
          {starredIds.length === 0 ? (
            <div className="py-10 text-center">
              <h2 className="text-base font-bold">No Starred PYQs Yet</h2>
              <p className="mx-auto mt-1 max-w-sm text-sm" style={{ color: 'var(--text-secondary)' }}>
                Tap the Star button on any tricky question during Practice to save it here.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {starredItems.map((q) => (
                <div
                  key={q.id}
                  className="space-y-1.5 rounded-xl border p-4 text-xs"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold" style={{ color: 'var(--accent)' }}>
                      {q.topic} · {q.year}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleStarId(q.id)}
                      className="btn-subtle rounded-lg px-2 py-1 text-[11px]"
                    >
                      Unstar
                    </button>
                  </div>
                  <p className="text-[13.5px] font-medium leading-relaxed">{q.q}</p>
                  <div style={{ color: 'var(--success)' }}>
                    <strong>Ans:</strong> {q.opts[q.ans]}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
