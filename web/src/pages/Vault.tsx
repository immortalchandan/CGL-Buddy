import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, Star } from 'lucide-react';
import { loadPinnacleBank } from '@/lib/banks';
import { useAppStore } from '@/store/useAppStore';

type TricksMap = Record<string, Array<[string, string, string]>>;

async function loadTricks(): Promise<TricksMap> {
  const r = await fetch('./data/quant_tricks.json');
  if (!r.ok) throw new Error('Failed to load formulas');
  return (await r.json()) as TricksMap;
}

export function VaultPage() {
  const { starredIds = [], toggleStarId } = useAppStore();
  const [tab, setTab] = useState<'pyq' | 'formulas'>('pyq');
  const [qText, setQText] = useState('');
  const [topicFilter, setTopicFilter] = useState('');
  const [limit, setLimit] = useState(20);
  const [openSol, setOpenSol] = useState<Record<string, boolean>>({});
  const [fQuery, setFQuery] = useState('');

  const { data: pinnacle, isLoading: loadingPin } = useQuery({
    queryKey: ['bank-pinnacle'],
    queryFn: loadPinnacleBank,
    enabled: tab === 'pyq',
    staleTime: Infinity,
  });

  const { data: tricks = {}, isLoading: loadingTricks } = useQuery({
    queryKey: ['bank-tricks'],
    queryFn: loadTricks,
    enabled: tab === 'formulas',
    staleTime: Infinity,
  });

  const filteredPyqs = useMemo(() => {
    const list = pinnacle?.questions ?? [];
    const needle = qText.trim().toLowerCase();
    return list.filter((p) => {
      if (topicFilter && p.topic !== topicFilter) return false;
      if (needle && !p.q.toLowerCase().includes(needle) && !p.topic.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [pinnacle, qText, topicFilter]);

  const formulaEntries = useMemo(() => {
    const needle = fQuery.trim().toLowerCase();
    const out: Array<{ topic: string; typeName: string; formula: string; tip: string }> = [];
    Object.entries(tricks).forEach(([topic, rows]) => {
      rows.forEach(([typeName, formula, tip]) => {
        if (
          !needle ||
          topic.toLowerCase().includes(needle) ||
          typeName.toLowerCase().includes(needle) ||
          formula.toLowerCase().includes(needle)
        ) {
          out.push({ topic, typeName, formula, tip });
        }
      });
    });
    return out;
  }, [tricks, fQuery]);

  return (
    <div className="page-enter space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">PYQs &amp; Formulas</h1>
          <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            Searchable previous-year questions and exam shortcuts.
          </p>
        </div>

        <div
          className="inline-flex gap-1 rounded-xl border p-1"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          role="tablist"
        >
          {([
            ['pyq', 'PYQ Bank'],
            ['formulas', 'Formulas'],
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

      {tab === 'pyq' && (
        <section className="studio-card space-y-3 p-4 sm:p-5">
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search PYQs"
                placeholder="Search keyword or topic…"
                value={qText}
                onChange={(e) => { setQText(e.target.value); setLimit(20); }}
                className="input-studio w-full py-2 pl-9 pr-3 text-xs"
              />
            </div>
            <select
              aria-label="Filter by chapter"
              value={topicFilter}
              onChange={(e) => { setTopicFilter(e.target.value); setLimit(20); }}
              className="input-studio px-3 py-2 text-xs"
            >
              <option value="">All Chapters</option>
              {(pinnacle?.chapters ?? []).map((c) => (
                <option key={c.ch} value={c.topic}>{c.topic}</option>
              ))}
            </select>
          </div>

          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Showing {Math.min(limit, filteredPyqs.length)} of {filteredPyqs.length} PYQs
          </div>

          {loadingPin ? (
            <div className="h-28 animate-pulse rounded-xl" style={{ backgroundColor: 'var(--surface-2)' }} />
          ) : (
            <div className="space-y-2.5">
              {filteredPyqs.slice(0, limit).map((p) => {
                const isOpen = !!openSol[p.id];
                const starred = starredIds.includes(p.id);
                return (
                  <div
                    key={p.id}
                    className="space-y-2 rounded-xl border border-l-[3px] p-4 text-xs"
                    style={{
                      borderColor: 'var(--border)',
                      borderLeftColor: 'var(--accent)',
                      backgroundColor: 'var(--bg)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold" style={{ color: 'var(--text-muted)' }}>
                        {p.topic} · {p.year}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleStarId(p.id)}
                          className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px]"
                        >
                          <Star
                            className="h-3 w-3"
                            fill={starred ? 'currentColor' : 'none'}
                            style={{ color: starred ? 'var(--warning)' : 'inherit' }}
                            aria-hidden="true"
                          />
                          {starred ? 'Starred' : 'Star'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setOpenSol((prev) => ({ ...prev, [p.id]: !prev[p.id] }))}
                          className="btn-subtle rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                        >
                          {isOpen ? 'Hide Answer' : 'Show Answer'}
                        </button>
                      </div>
                    </div>
                    <p className="text-[13.5px] font-medium leading-relaxed">{p.q}</p>
                    {isOpen && (
                      <div className="space-y-1.5 rounded-lg border p-3 text-xs" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
                        <div style={{ color: 'var(--success)' }}>
                          <strong>Answer:</strong> {p.opts[p.ans]}
                        </div>
                        {p.shortcut && <div><strong style={{ color: 'var(--accent)' }}>Shortcut:</strong> {p.shortcut}</div>}
                        {p.sol && <div className="whitespace-pre-line" style={{ color: 'var(--text-secondary)' }}>{p.sol}</div>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {filteredPyqs.length > limit && (
            <button
              type="button"
              onClick={() => setLimit((l) => l + 20)}
              className="btn-subtle rounded-lg px-3.5 py-2 text-xs font-semibold"
            >
              Load 20 More ({filteredPyqs.length - limit} left)
            </button>
          )}
        </section>
      )}

      {tab === 'formulas' && (
        <section className="studio-card space-y-3 p-4 sm:p-5">
          <div className="relative sm:max-w-xs">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
              style={{ color: 'var(--text-muted)' }}
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search formulas"
              placeholder="Search topic or formula…"
              value={fQuery}
              onChange={(e) => setFQuery(e.target.value)}
              className="input-studio w-full py-2 pl-9 pr-3 text-xs"
            />
          </div>

          {loadingTricks ? (
            <div className="h-28 animate-pulse rounded-xl" style={{ backgroundColor: 'var(--surface-2)' }} />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {formulaEntries.map((f, i) => (
                <div
                  key={`${f.topic}-${i}`}
                  className="space-y-1.5 rounded-xl border p-4 text-xs"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold" style={{ color: 'var(--accent)' }}>{f.topic}</span>
                    <span className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{f.typeName}</span>
                  </div>
                  <div className="rounded-lg border px-2.5 py-2 font-mono text-[12px] font-medium" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
                    {f.formula}
                  </div>
                  {f.tip && <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{f.tip}</p>}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
