import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Check, FileDown, Layers, Printer, Star, Trash2 } from 'lucide-react';
import { loadPinnacleBank } from '@/lib/banks';
import { exportMistakesRevisionPdf } from '@/lib/exportMistakesPdf';
import type { MockQuestion } from '@/lib/mockBuilder';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@/lib/supabase';
import { renderMathText } from '@/lib/mathFormat';
import { SimilarPracticeModal } from '@/components/SimilarPracticeModal';
import { SolutionCard } from '@/components/SolutionCard';
import { type MistakeTag, type StarredSnapshot } from '@/lib/types';
import { useAppStore } from '@/store/useAppStore';
import { SegmentedTabs } from '@/components/SegmentedTabs';
import { emitToast } from '@/components/ToastHost';

const MISTAKE_TAGS: MistakeTag[] = ['Silly', 'Formula', 'Concept', 'Time'];

async function fetchMissingStarred(ids: string[]): Promise<StarredSnapshot[]> {
  const numeric = ids.filter((id) => /^\d+$/.test(id)).slice(0, 60);
  if (!numeric.length) return [];
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 12_000);
  let res: Response;
  try {
    res = await fetch(
      `${SUPABASE_URL}/rest/v1/questions?select=id,subject,topic,year,q,opts,ans,sol,shortcut&id=in.(${numeric.join(',')})`,
      {
        signal: ctrl.signal,
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      }
    );
  } finally {
    window.clearTimeout(timer);
  }
  if (!res.ok) return [];
  const rows = (await res.json()) as Array<StarredSnapshot & { id: string | number }>;
  return (Array.isArray(rows) ? rows : []).map((r) => ({ ...r, id: String(r.id) }));
}

export function MistakesPage() {
  const navigate = useNavigate();
  const {
    shadows,
    starredIds = [],
    starredMap = {},
    questionNotes = {},
    hunterName,
    reviewShadow,
    tagMistake,
    setQuestionNote,
    removeShadow,
    toggleStarId,
  } = useAppStore();
  const [exportingPdf, setExportingPdf] = useState(false);
  const [tab, setTab] = useState<'mistakes' | 'starred'>('mistakes');
  const [subjFilter, setSubjFilter] = useState('');
  const [tagFilter, setTagFilter] = useState<string>('');
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryPick, setRetryPick] = useState<number | null>(null);
  const [openStarSol, setOpenStarSol] = useState<Record<string, boolean>>({});
  const [similarSource, setSimilarSource] = useState<MockQuestion | null>(null);
  const retryStartRef = useRef<number>(0);

  const { data: pinnacle } = useQuery({
    queryKey: ['bank-pinnacle'],
    queryFn: loadPinnacleBank,
    enabled: tab === 'starred' && starredIds.length > 0,
    staleTime: Infinity,
  });

  const dueCount = useMemo(
    () => shadows.filter((s) => s.level < 4 && Date.now() >= (s.nextReviewTs ?? 0)).length,
    [shadows]
  );

  const filtered = useMemo(() => {
    return shadows.filter((s) => {
      if (subjFilter && (s.subject ?? '').toLowerCase() !== subjFilter.toLowerCase()) return false;
      if (tagFilter && (s.mistakeTag ?? '') !== tagFilter) return false;
      return true;
    });
  }, [shadows, subjFilter, tagFilter]);

  const missingRemoteIds = useMemo(
    () => starredIds.filter((id) => !id.startsWith('pin_') && !starredMap[id]),
    [starredIds, starredMap]
  );

  const { data: fetchedStars = [] } = useQuery({
    queryKey: ['starred-remote', missingRemoteIds.join(',')],
    queryFn: () => fetchMissingStarred(missingRemoteIds),
    enabled: tab === 'starred' && missingRemoteIds.length > 0,
    staleTime: 10 * 60_000,
  });

  const starredItems = useMemo(() => {
    const byId = new Map<string, StarredSnapshot>();
    // 1. Snapshots stored on star click (instant offline support for ALL banks!)
    for (const [id, snap] of Object.entries(starredMap)) {
      if (snap?.q) byId.set(id, snap);
    }
    // 2. Pinnacle local JSON fallback
    if (pinnacle) {
      for (const q of pinnacle.questions) {
        if (!byId.has(q.id)) {
          byId.set(q.id, {
            id: q.id,
            subject: 'Quant',
            topic: q.topic,
            year: q.year,
            q: q.q,
            opts: q.opts,
            ans: q.ans,
            sol: q.sol,
            shortcut: q.shortcut,
          });
        }
      }
    }
    // 3. Supabase fetch fallback for legacy numeric starred IDs
    for (const r of fetchedStars) {
      if (!byId.has(r.id)) byId.set(r.id, r);
    }
    return starredIds.map((id) => byId.get(id)).filter((x): x is StarredSnapshot => Boolean(x));
  }, [starredIds, starredMap, pinnacle, fetchedStars]);

  return (
    <div className="page-enter space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Mistake Vault</h1>
          <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            Solve each missed question right twice in a row to clear it permanently.
          </p>
        </div>

        <SegmentedTabs
          ariaLabel="Mistake Vault sections"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'mistakes', label: `Mistakes (${dueCount} due · ${shadows.length})` },
            { value: 'starred', label: `Starred (${starredIds.length})` },
          ]}
        />
      </div>

      {tab === 'mistakes' && (
        <section className="tab-panel-enter studio-card overflow-hidden">
          {shadows.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <div
                className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl border"
                style={{ backgroundColor: 'var(--success-bg)', borderColor: 'var(--success-border)', color: 'var(--success)' }}
                aria-hidden="true"
              >
                <Check className="icon-draw h-6 w-6" />
              </div>
              <h2 className="text-base font-bold">Zero debt today</h2>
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
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3.5 sm:px-6">
                <div className="flex flex-wrap items-center gap-2">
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
                  <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter mistakes by cause">
                    {(['', ...MISTAKE_TAGS] as const).map((t) => {
                      const cnt = t === ''
                        ? shadows.filter((s) => !subjFilter || s.subject === subjFilter).length
                        : shadows.filter((s) => (!subjFilter || s.subject === subjFilter) && s.mistakeTag === t).length;
                      const active = tagFilter === t;
                      return (
                        <button
                          key={t || 'all'}
                          type="button"
                          onClick={() => setTagFilter(t)}
                          className="tabular-nums rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors"
                          style={{
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                            backgroundColor: active ? 'var(--accent-bg)' : 'var(--surface-2)',
                            color: active ? 'var(--accent)' : 'var(--text-secondary)',
                          }}
                        >
                          {t || 'All'} ({cnt})
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums text-xs" style={{ color: 'var(--text-muted)' }}>
                    {filtered.length} saved
                  </span>
                  <button
                    type="button"
                    disabled={exportingPdf || shadows.length === 0}
                    onClick={async () => {
                      setExportingPdf(true);
                      try {
                        await exportMistakesRevisionPdf(filtered, questionNotes, hunterName);
                      } finally {
                        setExportingPdf(false);
                      }
                    }}
                    className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold disabled:opacity-50"
                  >
                    <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                    {exportingPdf ? 'Building…' : 'Export Revision PDF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="btn-subtle hidden items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold sm:inline-flex"
                    aria-label="Print mistake revision sheet"
                    title="Print clean A4 revision sheet"
                  >
                    <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                    Print
                  </button>
                </div>
              </div>

              <div className="grid-stagger divide-y divide-[var(--border)]">
                {filtered.length === 0 ? (
                  <div className="px-4 py-10 text-center">
                    <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                      No mistakes match these filters.
                    </p>
                    <button
                      type="button"
                      onClick={() => { setSubjFilter(''); setTagFilter(''); }}
                      className="btn-subtle mt-3 rounded-lg px-3 py-1.5 text-xs font-semibold"
                    >
                      Reset filters
                    </button>
                  </div>
                ) : filtered.map((s) => {
                  const open = retryingId === s.id;
                  const streak = s.fixStreak ?? 0;
                  return (
                    <div
                      key={s.id}
                      className={`space-y-2.5 px-5 py-4 text-xs transition-colors sm:px-6 ${open ? '' : 'hover:bg-[var(--surface-hover)]'}`}
                      style={open ? { backgroundColor: 'var(--bg)' } : undefined}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span
                            className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                            style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                          >
                            {s.subject || 'Quant'} · {s.pattern || 'Practice'}
                          </span>
                          <span
                            className="tabular-nums rounded-full border px-2 py-0.5 text-[10.5px] font-semibold"
                            style={{
                              borderColor: streak >= 1 ? 'var(--success)' : 'var(--border)',
                              color: streak >= 1 ? 'var(--success)' : 'var(--text-muted)',
                            }}
                          >
                            {streak}/2 cleared
                          </span>
                          {s.mistakeTag && (
                            <span
                              className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                              style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                            >
                              {s.mistakeTag}
                            </span>
                          )}
                          {s.lastSec !== undefined && (
                            <span
                              className="tabular-nums rounded-full border px-2 py-0.5 text-[10.5px] font-semibold"
                              style={{
                                borderColor: 'var(--border)',
                                color:
                                  s.prevSec !== undefined && s.lastSec < s.prevSec
                                    ? 'var(--success)'
                                    : 'var(--text-muted)',
                              }}
                            >
                              {s.prevSec !== undefined
                                ? `${s.prevSec.toFixed(0)}s → ${s.lastSec.toFixed(0)}s`
                                : `Prev ${s.lastSec.toFixed(0)}s`}
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setSimilarSource({
                                id: s.id,
                                subject: s.subject || 'Quant',
                                topic: s.pattern || 'Practice',
                                subTopic: s.subTopic,
                                timeSec: s.targetSec,
                                passTag: s.passTag,
                                q: s.q || '',
                                opts: Array.isArray(s.opts) ? s.opts : [],
                                ans: s.ans ?? 0,
                                sol: s.sol || '',
                                shortcut: s.shortcut,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-opacity hover:opacity-85"
                            style={{
                              borderColor: 'var(--border-strong)',
                              backgroundColor: 'var(--accent-bg)',
                              color: 'var(--accent)',
                            }}
                          >
                            <Layers className="h-3 w-3" aria-hidden="true" />
                            Similar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRetryingId(open ? null : s.id);
                              setRetryPick(null);
                              if (!open) retryStartRef.current = Date.now();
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
                      <p className="text-[13.5px] font-medium leading-relaxed">{renderMathText(s.q)}</p>

                      {open && (
                        <div className="space-y-2.5 pt-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span style={{ color: 'var(--text-muted)' }}>Cause:</span>
                            {MISTAKE_TAGS.map((tag) => {
                              const on = s.mistakeTag === tag;
                              return (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={() => tagMistake(s.id, tag)}
                                  className="rounded-full border px-2 py-0.5 font-semibold"
                                  style={{
                                    borderColor: on ? 'var(--accent)' : 'var(--border)',
                                    backgroundColor: on ? 'var(--accent-bg)' : 'var(--surface)',
                                    color: on ? 'var(--accent)' : 'var(--text-secondary)',
                                  }}
                                >
                                  {tag}
                                </button>
                              );
                            })}
                          </div>

                          <div>
                            <input
                              type="text"
                              maxLength={240}
                              aria-label="Personal note for this question"
                              placeholder="My note / shortcut trick…"
                              value={questionNotes[s.id] ?? ''}
                              onChange={(e) => setQuestionNote(s.id, e.target.value)}
                              className="input-studio w-full px-2.5 py-1.5 text-[11.5px]"
                            />
                          </div>

                          {Array.isArray(s.opts) &&
                            s.opts.map((opt, oi) => {
                              const right = oi === s.ans;
                              let border = 'var(--border)';
                              let bg = 'var(--surface)';
                              if (retryPick !== null) {
                                if (right) {
                                  border = 'var(--success)';
                                  bg = 'var(--success-bg)';
                                } else if (retryPick === oi) {
                                  border = 'var(--danger)';
                                  bg = 'var(--danger-bg)';
                                }
                              }
                              return (
                                <button
                                  key={oi}
                                  type="button"
                                  disabled={retryPick !== null}
                                  onClick={() => {
                                    setRetryPick(oi);
                                    const dt = retryStartRef.current > 0 ? (Date.now() - retryStartRef.current) / 1000 : undefined;
                                    const res = reviewShadow(s.id, right, dt);
                                    const timeNote = dt ? ` (${dt.toFixed(1)}s)` : '';
                                    if (res.cleared) {
                                      emitToast(`Mastered! 2× right${timeNote} — cleared from Vault`, 'success');
                                      setRetryingId(null);
                                    } else if (right) {
                                      emitToast(`1/2 right${timeNote} — solve once more tomorrow`, 'success');
                                    } else {
                                      emitToast(`Streak reset to 0/2${timeNote} — check solution`, 'warning');
                                    }
                                  }}
                                  className="w-full rounded-lg border px-3 py-2 text-left text-xs"
                                  style={{ borderColor: border, backgroundColor: bg }}
                                >
                                  {renderMathText(opt)}
                                </button>
                              );
                            })}
                          {retryPick !== null && (
                            <div className="space-y-2 pt-1">
                              {(s.sol || s.shortcut) && (
                                <SolutionCard sol={s.sol} shortcut={s.shortcut} />
                              )}
                              {retryPick === s.ans && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    removeShadow(s.id);
                                    setRetryingId(null);
                                  }}
                                  className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11.5px] font-semibold"
                                  style={{ color: 'var(--success)' }}
                                >
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                  Clear Immediately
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
        <section className="tab-panel-enter studio-card overflow-hidden">
          {starredIds.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <div
                className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl border"
                style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)', color: 'var(--warning)' }}
                aria-hidden="true"
              >
                <Star className="h-5 w-5" />
              </div>
              <h2 className="text-base font-bold">No Starred PYQs Yet</h2>
              <p className="mx-auto mt-1 max-w-sm text-sm" style={{ color: 'var(--text-secondary)' }}>
                Tap the Star button on any tricky question during Practice to save it here.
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
            <div className="grid-stagger divide-y divide-[var(--border)]">
              {starredItems.map((q) => (
                <div
                  key={q.id}
                  className="space-y-1.5 px-5 py-4 text-xs transition-colors hover:bg-[var(--surface-hover)] sm:px-6"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold" style={{ color: 'var(--accent)' }}>
                      {q.subject} · {q.topic}
                      {q.year ? ` · ${q.year}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleStarId(q.id)}
                      className="btn-subtle rounded-lg px-2 py-1 text-[11px]"
                    >
                      Unstar
                    </button>
                  </div>
                  <p className="text-[13.5px] font-medium leading-relaxed">{renderMathText(q.q)}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div style={{ color: 'var(--success)' }}>
                      <strong>Ans:</strong> {renderMathText(q.opts[q.ans])}
                    </div>
                    {(q.sol || q.shortcut) && (
                      <button
                        type="button"
                        onClick={() => setOpenStarSol((prev) => ({ ...prev, [q.id]: !prev[q.id] }))}
                        className="btn-subtle rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                      >
                        {openStarSol[q.id] ? 'Hide Solution' : 'Show Solution'}
                      </button>
                    )}
                  </div>
                  {openStarSol[q.id] && (q.sol || q.shortcut) && (
                    <SolutionCard sol={q.sol} shortcut={q.shortcut} />
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      {similarSource && (
        <SimilarPracticeModal source={similarSource} onClose={() => setSimilarSource(null)} />
      )}
    </div>
  );
}
