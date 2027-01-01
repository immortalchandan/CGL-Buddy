import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Copy, ExternalLink, Printer, Search, Star } from 'lucide-react';
import { emitToast } from '@/components/ToastHost';
import {
  ADITYA_CHAPTERS,
  PYQ_2025_26_TOTAL,
  type PracticeSubject,
  fetchAllBankCounts,
  loadPinnacleBank,
  loadPyq202526Bank,
  searchRemoteQuestions,
} from '@/lib/banks';
import { renderMathText } from '@/lib/mathFormat';
import { SolutionCard } from '@/components/SolutionCard';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { SegmentedTabs } from '@/components/SegmentedTabs';
import { LiquidHeart } from '@/components/LiquidHeart';
import { ReportQuestionButton, ReportedQuestionsPill } from '@/components/ReportQuestionButton';
import { ScrollTopButton } from '@/components/ScrollTopButton';

type TricksMap = Record<string, Array<[string, string, string]>>;

interface GsNewsItem {
  tag: string;
  title: string;
  summary: string;
  url?: string;
  date?: string;
}

const NEWS_CACHE_KEY = 'cgl_v2_gs_news_cache';

async function loadGsNews(): Promise<GsNewsItem[]> {
  // 1-hour cached live Wikipedia On-This-Day / Featured feed with curated fallback
  try {
    const raw = localStorage.getItem(NEWS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { ts: number; items: GsNewsItem[] };
      if (Date.now() - parsed.ts < 3600_000 && Array.isArray(parsed.items) && parsed.items.length > 0) {
        return parsed.items;
      }
    }
  } catch {
    // ignore
  }

  const baseRes = await fetch('./data/gs_news.json');
  const fallback = baseRes.ok ? ((await baseRes.json()) as GsNewsItem[]) : [];

  try {
    const d = new Date();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 3500);
    let liveRes: Response;
    try {
      liveRes = await fetch(
        `https://api.wikimedia.org/feed/v1/wikipedia/en/featured/${d.getFullYear()}/${mm}/${dd}`,
        { signal: ctrl.signal }
      );
    } finally {
      window.clearTimeout(timer);
    }
    if (liveRes.ok) {
      const data = (await liveRes.json()) as {
        news?: Array<{ story?: string; links?: Array<{ titles?: { normalized?: string }; content_urls?: { desktop?: { page?: string } } }> }>;
      };
      const liveItems: GsNewsItem[] = (data.news ?? []).slice(0, 5).map((n) => {
        const firstLink = n.links?.[0];
        const plainStory = String(n.story ?? '').replace(/<[^>]+>/g, '');
        return {
          tag: 'Live Current Affairs',
          title: firstLink?.titles?.normalized || 'World & India Update',
          summary: plainStory.slice(0, 240),
          url: firstLink?.content_urls?.desktop?.page,
          date: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
        };
      }).filter((x) => x.summary.length > 20);
      if (liveItems.length > 0) {
        const combined = [...liveItems, ...fallback].slice(0, 10);
        try {
          localStorage.setItem(NEWS_CACHE_KEY, JSON.stringify({ ts: Date.now(), items: combined }));
        } catch {
          // ignore
        }
        return combined;
      }
    }
  } catch {
    // graceful offline fallback
  }
  return fallback;
}

async function loadTricks(): Promise<TricksMap> {
  const r = await fetch('./data/quant_tricks.json');
  if (!r.ok) throw new Error('Failed to load formulas');
  return (await r.json()) as TricksMap;
}

function shuffleSlice<T>(arr: T[], count: number): T[] {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

export function VaultPage() {
  const navigate = useNavigate();
  const { starredIds = [], toggleStarId, pinnedFormulas = [], togglePinnedFormula } = useAppStore(
    useShallow((s) => ({ starredIds: s.starredIds, toggleStarId: s.toggleStarId, pinnedFormulas: s.pinnedFormulas, togglePinnedFormula: s.togglePinnedFormula })),
  );
  const [tab, setTab] = useState<'pyq' | 'formulas' | 'news'>('pyq');
  const [pyqSource, setPyqSource] = useState<'pinnacle' | 'aditya' | 'pyq2526'>('pyq2526');
  const [pyqSubj, setPyqSubj] = useState<PracticeSubject>(() => {
    try {
      const s = localStorage.getItem('cgl_vault_subj');
      if (s === 'Quant' || s === 'Reasoning' || s === 'English' || s === 'GS' || s === 'Computer') return s;
    } catch {
      // ignore
    }
    return 'Quant';
  });
  useEffect(() => {
    try {
      localStorage.setItem('cgl_vault_subj', pyqSubj);
    } catch {
      // ignore
    }
  }, [pyqSubj]);
  const [qText, setQText] = useState('');
  const [topicFilter, setTopicFilter] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const formulaSearchRef = useRef<HTMLInputElement>(null);
  const [limit, setLimit] = useState(20);
  const [openSol, setOpenSol] = useState<Record<string, boolean>>({});
  const [fQuery, setFQuery] = useState('');
  const [formulaScope, setFormulaScope] = useState<'all' | 'pinned'>('all');
  // 10-card active recall Formula Flash-Quiz
  const [quizActive, setQuizActive] = useState(false);
  const [quizDeck, setQuizDeck] = useState<Array<{ topic: string; typeName: string; formula: string; tip: string }>>([]);
  const [quizIdx, setQuizIdx] = useState(0);
  const [quizReveal, setQuizReveal] = useState(false);
  const [quizGot, setQuizGot] = useState(0);
  const [quizMiss, setQuizMiss] = useState(0);
  const [quizDone, setQuizDone] = useState(false);

  const { data: pinnacle, isLoading: loadingPin } = useQuery({
    queryKey: ['bank-pinnacle'],
    queryFn: loadPinnacleBank,
    enabled: tab === 'pyq' && pyqSource === 'pinnacle',
    staleTime: Infinity,
  });

  const { data: pyq2526, isLoading: loadingPyq2526 } = useQuery({
    queryKey: ['bank-pyq2526'],
    queryFn: loadPyq202526Bank,
    enabled: tab === 'pyq' && pyqSource === 'pyq2526',
    staleTime: Infinity,
  });

  const { data: allCounts } = useQuery({
    queryKey: ['bank-all-counts'],
    queryFn: fetchAllBankCounts,
    enabled: tab === 'pyq' && pyqSource === 'aditya',
    staleTime: 10 * 60_000,
  });

  const { data: remoteSearch = [], isFetching: loadingRemote } = useQuery({
    queryKey: ['vault-search', pyqSubj, topicFilter, qText.trim()],
    queryFn: () =>
      searchRemoteQuestions({
        query: qText.trim(),
        subject: pyqSubj,
        topic: topicFilter || undefined,
        limit: 60,
      }),
    enabled: tab === 'pyq' && pyqSource === 'aditya',
    staleTime: 60_000,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === '/') {
        if (tab === 'pyq' && searchInputRef.current) {
          e.preventDefault();
          searchInputRef.current.focus();
        } else if (tab === 'formulas' && !quizActive && formulaSearchRef.current) {
          e.preventDefault();
          formulaSearchRef.current.focus();
        }
        return;
      }
      if (tab === 'formulas' && quizActive && !quizDone && quizDeck[quizIdx]) {
        if (e.code === 'Space') {
          e.preventDefault();
          setQuizReveal((v) => !v);
        } else if (quizReveal && e.key === '1') {
          e.preventDefault();
          const card = quizDeck[quizIdx];
          setQuizMiss((m) => m + 1);
          const willRequeue = quizDeck.filter((x) => x.formula === card.formula).length < 2;
          if (willRequeue) {
            setQuizDeck((d) => [...d, card]);
          }
          setQuizReveal(false);
          if (!willRequeue && quizIdx + 1 >= quizDeck.length) setQuizDone(true);
          else setQuizIdx((i) => i + 1);
        } else if (quizReveal && e.key === '2') {
          e.preventDefault();
          setQuizGot((g) => g + 1);
          setQuizReveal(false);
          if (quizIdx + 1 >= quizDeck.length) setQuizDone(true);
          else setQuizIdx((i) => i + 1);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, quizActive, quizDone, quizDeck, quizIdx, quizReveal]);

  const { data: tricks = {}, isLoading: loadingTricks } = useQuery({
    queryKey: ['bank-tricks'],
    queryFn: loadTricks,
    enabled: tab === 'formulas',
    staleTime: Infinity,
  });

  const { data: newsItems = [], isLoading: loadingNews } = useQuery({
    queryKey: ['vault-gs-news'],
    queryFn: loadGsNews,
    enabled: tab === 'news',
    staleTime: Infinity,
  });

  const filteredPyqs = useMemo(() => {
    if (pyqSource === 'aditya') return remoteSearch;
    const list = pyqSource === 'pyq2526' ? pyq2526?.questions ?? [] : pinnacle?.questions ?? [];
    const needle = qText.trim().toLowerCase();
    return list.filter((p) => {
      if (topicFilter && p.topic !== topicFilter) return false;
      if (needle && !p.q.toLowerCase().includes(needle) && !p.topic.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [pyqSource, remoteSearch, pinnacle, pyq2526, qText, topicFilter]);

  const copyFormulaText = async (text: string, label = 'Formula copied') => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        emitToast(label, 'success');
        return;
      }
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok) emitToast(label, 'success');
      else emitToast('Copy failed — select text manually', 'warning');
    } catch {
      emitToast('Copy failed — select text manually', 'warning');
    }
  };

  const formulaEntries = useMemo(() => {
    const needle = fQuery.trim().toLowerCase();
    const out: Array<{ key: string; topic: string; typeName: string; formula: string; tip: string }> = [];
    Object.entries(tricks).forEach(([topic, rows]) => {
      rows.forEach(([typeName, formula, tip]) => {
        const key = `${topic}::${typeName}`;
        if (formulaScope === 'pinned' && !pinnedFormulas.includes(key)) return;
        if (
          !needle ||
          topic.toLowerCase().includes(needle) ||
          typeName.toLowerCase().includes(needle) ||
          formula.toLowerCase().includes(needle)
        ) {
          out.push({ key, topic, typeName, formula, tip });
        }
      });
    });
    return out;
  }, [tricks, fQuery, formulaScope, pinnedFormulas]);

  const isLoadingPyq = pyqSource === 'aditya' ? loadingRemote : pyqSource === 'pyq2526' ? loadingPyq2526 : loadingPin;
  const chapterOptions = useMemo(() => {
    if (pyqSource === 'pinnacle') return pinnacle?.chapters ?? [];
    if (pyqSource === 'pyq2526') return pyq2526?.chapters ?? [];
    if (pyqSubj === 'Quant') return ADITYA_CHAPTERS;
    const topics = Object.keys(allCounts?.[pyqSubj] ?? {}).sort();
    return topics.map((t) => ({ topic: t }));
  }, [pyqSource, pyqSubj, pinnacle, pyq2526, allCounts]);

  return (
    <div className="page-enter space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-medium tracking-tight sm:text-[26px]">PYQs &amp; Formulas</h1>
          <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            Search 25-26 PYQ, Pinnacle &amp; <span className="cgl-pyq">CGL PYQ</span>, shortcuts, and GS News.
          </p>
        </div>

        <SegmentedTabs
          ariaLabel="PYQs and Formulas sections"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'pyq', label: 'PYQ Bank' },
            { value: 'formulas', label: 'Formulas' },
            { value: 'news', label: 'GS News' },
          ]}
        />
      </div>

      {tab === 'pyq' && (
        <section className="tab-panel-enter studio-card overflow-hidden">
          <div className="space-y-3 border-b border-[var(--border)] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="grid w-full grid-cols-3 rounded-xl border p-0.5 sm:inline-flex sm:w-auto"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
            >
              {([
                ['pyq2526', '25-26 PYQ', `(${PYQ_2025_26_TOTAL.toLocaleString()})`],
                ['pinnacle', 'Pinnacle', '(1,190)'],
                ['aditya', 'CGL PYQ', pyqSubj === 'Quant' ? '(6,680)' : ''],
              ] as const).map(([src, lbl, cnt]) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => {
                    setPyqSource(src);
                    setTopicFilter('');
                    setLimit(20);
                  }}
                  className="touch-seg flex min-h-[36px] flex-col items-center justify-center rounded-lg px-2 py-1.5 text-[11px] font-semibold leading-tight tabular-nums transition-colors sm:flex-row sm:gap-1 sm:px-3 sm:text-xs lg:min-h-0"
                  style={{
                    backgroundColor: pyqSource === src ? 'var(--surface)' : 'transparent',
                    color: pyqSource === src ? 'var(--text)' : 'var(--text-secondary)',
                  }}
                >
                  <span className={`whitespace-nowrap ${src === 'aditya' ? 'cgl-pyq' : ''}`}>{lbl}</span>
                  {cnt && <span className="text-[11px] opacity-80 sm:text-xs">{cnt}</span>}
                </button>
              ))}
            </div>
            {pyqSource === 'aditya' && (
              <div className="flex flex-wrap gap-1" role="tablist" aria-label="PYQ search subject">
                {(['Quant', 'Reasoning', 'English', 'GS', 'Computer'] as PracticeSubject[]).map((s) => {
                  const on = pyqSubj === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      onClick={() => {
                        setPyqSubj(s);
                        setTopicFilter('');
                        setLimit(20);
                      }}
                      className="min-h-[36px] rounded-lg border px-3 py-1 text-[11px] font-semibold transition-colors lg:min-h-0 lg:px-2.5"
                      style={{
                        borderColor: on ? 'var(--accent)' : 'var(--border)',
                        backgroundColor: on ? 'var(--accent-bg)' : 'var(--bg)',
                        color: on ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                aria-label="Search PYQs"
                placeholder={`Search ${pyqSource === 'aditya' ? pyqSubj : pyqSource === 'pyq2526' ? '25-26 PYQ' : 'Pinnacle'}`}
                value={qText}
                onChange={(e) => { setQText(e.target.value); setLimit(20); }}
                className="input-studio min-h-[38px] w-full py-2 pl-9 pr-3 text-xs lg:min-h-0"
              />
            </div>
            <select
              aria-label="Filter by chapter"
              value={topicFilter}
              onChange={(e) => { setTopicFilter(e.target.value); setLimit(20); }}
              className="input-studio min-h-[38px] px-3 py-2 text-xs lg:min-h-0"
            >
              <option value="">All Chapters</option>
              {chapterOptions.map((c) => (
                <option key={c.topic} value={c.topic}>{c.topic}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="tabular-nums text-xs" style={{ color: 'var(--text-muted)' }}>
              Showing {Math.min(limit, filteredPyqs.length).toLocaleString('en-IN')} of {filteredPyqs.length.toLocaleString('en-IN')} {pyqSource === 'aditya' ? 'matching Supabase PYQs' : 'PYQs'}
            </span>
            <ReportedQuestionsPill />
          </div>
          </div>

          {isLoadingPyq ? (
            <div className="space-y-2.5 p-4 sm:p-5">
              <div className="skeleton h-24" />
              <div className="skeleton h-24" />
            </div>
          ) : filteredPyqs.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <div
                className="mx-auto mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl border"
                style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                aria-hidden="true"
              >
                <Search className="h-5 w-5" />
              </div>
              <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                No PYQs match your search or chapter filter.
              </p>
              {(qText || topicFilter) && (
                <button
                  type="button"
                  onClick={() => { setQText(''); setTopicFilter(''); setLimit(20); }}
                  className="btn-subtle mt-3 rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  Reset filters
                </button>
              )}
            </div>
          ) : (
            <div className="grid-stagger divide-y divide-[var(--border)]">
              {filteredPyqs.slice(0, limit).map((p) => {
                const isOpen = !!openSol[p.id];
                const starred = starredIds.includes(p.id);
                return (
                  <div
                    key={p.id}
                    className={`cv-auto space-y-2 px-4 py-4 text-xs transition-colors sm:px-5 ${isOpen ? '' : 'hover:bg-[var(--surface-hover)]'}`}
                    style={isOpen ? { backgroundColor: 'var(--bg)' } : undefined}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 sm:flex-nowrap">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="font-semibold" style={{ color: 'var(--text-muted)' }}>
                          {pyqSource === 'aditya' ? pyqSubj : 'Quant'} · {p.topic}
                          {p.year ? ` · ${p.year}` : ''}
                        </span>
                        {'pattern' in p && p.pattern && (
                          <span
                            className="max-w-[230px] truncate rounded-full px-2 py-0.5 text-[11px] font-medium"
                            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                            title={String(p.pattern)}
                          >
                            {String(p.pattern)}
                          </span>
                        )}
                      </div>
                      <div className="grid w-full grid-cols-2 overflow-hidden rounded-lg border sm:inline-flex sm:w-auto sm:shrink-0 sm:items-center" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}>
                        <button
                          type="button"
                          onClick={() => {
                            const targetSubj = pyqSource === 'aditya' ? pyqSubj : 'Quant';
                            const params = new URLSearchParams({ subject: targetSubj, topic: p.topic });
                            if ('pattern' in p && p.pattern) params.set('pattern', String(p.pattern));
                            if (pyqSource === 'pinnacle') params.set('book', 'pinnacle');
                            else if (pyqSource === 'pyq2526') params.set('book', 'pyq2526');
                            else if (targetSubj === 'Quant') params.set('book', 'aditya');
                            navigate(`/practice?${params.toString()}`);
                          }}
                          className="btn-ghost inline-flex min-h-[36px] lg:min-h-[30px] items-center gap-1 rounded-none border-r px-2.5 py-1 text-[11px] font-semibold"
                          style={{ borderColor: 'var(--border)', color: 'var(--accent)' }}
                        >
                          Revise
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <LiquidHeart
                          variant="star"
                          active={starred}
                          onToggle={() =>
                            toggleStarId(p.id, {
                              id: p.id,
                              subject: pyqSource === 'aditya' ? pyqSubj : 'Quant',
                              topic: p.topic,
                              year: p.year,
                              q: p.q,
                              img: 'img' in p ? p.img : undefined,
                              opts: p.opts,
                              ans: p.ans,
                              sol: p.sol,
                              shortcut: 'shortcut' in p ? p.shortcut : undefined,
                            })
                          }
                          label={starred ? 'Starred' : 'Star'}
                          iconClassName="h-3 w-3"
                          className="btn-ghost min-h-[36px] lg:min-h-[30px] rounded-none border-r px-2.5 py-1 text-[11px] font-medium"
                          ariaLabel={starred ? 'Remove star' : 'Star question'}
                        />
                        <button
                          type="button"
                          onClick={() => void copyFormulaText(`${p.q}\n${p.opts.map((o, oi) => `${String.fromCharCode(65 + oi)}) ${o}`).join('\n')}`, 'Question copied')}
                          className="btn-ghost inline-flex min-h-[36px] lg:min-h-[30px] items-center gap-1 rounded-none border-r px-2.5 py-1 text-[11px] font-medium"
                          style={{ borderColor: 'var(--border)' }}
                          aria-label="Copy question"
                          title="Copy question & options"
                        >
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          Copy
                        </button>
                        {(pyqSource !== 'aditya' || pyqSubj === 'Quant') && (
                          <ReportQuestionButton
                            question={{
                              id: p.id,
                              book: pyqSource === 'pyq2526' ? 'pyq2526' : pyqSource === 'pinnacle' ? 'pinnacle' : 'aditya',
                              subject: 'Quant',
                              topic: p.topic,
                              year: p.year,
                              shift: 'shift' in p ? String(p.shift ?? '') : undefined,
                              q: p.q,
                              img: 'img' in p && p.img ? String(p.img) : undefined,
                              opts: p.opts,
                              ans: p.ans,
                              sol: p.sol,
                            }}
                            iconClassName="h-3 w-3"
                            className="btn-ghost min-h-[36px] lg:min-h-[30px] rounded-none border-r px-2.5 py-1 text-[11px] font-medium"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => setOpenSol((prev) => ({ ...prev, [p.id]: !prev[p.id] }))}
                          className="btn-ghost col-span-2 min-h-[36px] rounded-none border-t px-2.5 py-1 text-[11px] font-semibold sm:col-span-1 sm:min-h-[30px] sm:border-t-0"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          {isOpen ? 'Hide Answer' : 'Show Answer'}
                        </button>
                      </div>
                    </div>
                    {'img' in p && p.img ? (
                      <div className="q-scan-frame">
                        <img
                          src={String(p.img)}
                          alt={`${p.topic} question`}
                          loading="lazy" decoding="async"
                          className="q-scan-img max-h-[340px]"
                        />
                      </div>
                    ) : (
                      <p className="editorial-measure whitespace-pre-line text-[14px] font-normal leading-relaxed">{renderMathText(p.q)}</p>
                    )}
                    {isOpen && (
                      <div className="space-y-1.5 pt-1 text-xs">
                        <div style={{ color: 'var(--success)' }}>
                          <strong>Answer:</strong> {renderMathText(p.opts[p.ans])}
                        </div>
                        <SolutionCard sol={p.sol} shortcut={'shortcut' in p ? p.shortcut : undefined} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {filteredPyqs.length > limit && (
            <div className="border-t border-[var(--border)] p-4 sm:px-5">
              <button
                type="button"
                onClick={() => setLimit((l) => l + 20)}
                className="btn-subtle min-h-[38px] rounded-lg px-3.5 py-2 text-xs font-semibold lg:min-h-0"
              >
                Load 20 More ({(filteredPyqs.length - limit).toLocaleString('en-IN')} left)
              </button>
            </div>
          )}
        </section>
      )}

      {tab === 'formulas' && (
        <section className="tab-panel-enter studio-card overflow-hidden">
          <div
            className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3 sm:px-5"
            style={{ backgroundColor: 'var(--accent-bg)' }}
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                Complete Maths Revision Guide (16 Chapters · 106 Sub-Topics)
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                Worked examples · Reciprocal &amp; Successive % Calcs · 52 Flashcards · 27-Q Drill
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/maths-revision')}
              className="btn-cta inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
            >
              Open Guide
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] p-4 sm:p-5">
            <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
                aria-hidden="true"
              />
              <input
                ref={formulaSearchRef}
                type="search"
                aria-label="Search formulas"
                placeholder="Search topic or formula (/)"
                value={fQuery}
                onChange={(e) => setFQuery(e.target.value)}
                className="input-studio w-full py-2 pl-9 pr-3 text-base sm:text-xs"
              />
            </div>
            <div
              className="inline-flex rounded-xl border p-0.5"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
              role="group"
              aria-label="Filter formulas"
            >
              {([
                ['all', 'All'],
                ['pinned', `Pinned (${pinnedFormulas.length})`],
              ] as const).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setFormulaScope(val)}
                  className="touch-seg rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors"
                  style={{
                    backgroundColor: formulaScope === val ? 'var(--surface)' : 'transparent',
                    color: formulaScope === val ? 'var(--text)' : 'var(--text-secondary)',
                  }}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="btn-subtle hidden items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold sm:inline-flex"
              aria-label="Print formula sheet"
              title="Print clean A4 formula sheet"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print
            </button>
            <button
              type="button"
              disabled={formulaEntries.length === 0}
              onClick={() => {
                if (quizActive) {
                  setQuizActive(false);
                  return;
                }
                const shuffled = shuffleSlice(formulaEntries, 10);
                setQuizDeck(shuffled);
                setQuizIdx(0);
                setQuizReveal(false);
                setQuizGot(0);
                setQuizMiss(0);
                setQuizDone(false);
                setQuizActive(true);
              }}
              className="btn-cta rounded-xl px-3.5 py-2 text-xs font-semibold disabled:opacity-40"
            >
              {quizActive ? 'Exit Flash Quiz' : 'Start 10-Card Flash Quiz'}
            </button>
          </div>

          {quizActive ? (
            <div className="p-4 sm:p-5">
            {quizDone ? (
              <div className="space-y-3 rounded-xl border p-6 text-center" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
                <div className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                  Formula recall complete
                </div>
                <div className="tabular-nums text-2xl font-semibold">
                  {quizGot} Got It · {quizMiss} Retry
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const shuffled = shuffleSlice(formulaEntries, 10);
                      setQuizDeck(shuffled);
                      setQuizIdx(0);
                      setQuizReveal(false);
                      setQuizGot(0);
                      setQuizMiss(0);
                      setQuizDone(false);
                    }}
                    className="btn-cta rounded-xl px-4 py-2 text-xs font-semibold"
                  >
                    Play Another 10
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuizActive(false)}
                    className="btn-subtle rounded-xl px-4 py-2 text-xs font-semibold"
                  >
                    Back to Sheet
                  </button>
                </div>
              </div>
            ) : (
              (() => {
                const card = quizDeck[quizIdx];
                if (!card) return null;
                return (
                  <div className="mx-auto max-w-xl space-y-4 rounded-xl border p-5 sm:p-6" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
                    <div className="flex items-center justify-between text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      <span>Card {quizIdx + 1} / {quizDeck.length}</span>
                      <span>Got {quizGot} · Retry {quizMiss}</span>
                    </div>
                    <div className="text-center">
                      <span
                        className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                      >
                        {card.topic}
                      </span>
                      <h3 className="mt-2.5 text-lg font-semibold tracking-tight">{card.typeName}</h3>
                      <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                        Recall the exact formula &amp; shortcut before revealing.
                      </p>
                    </div>
                    {quizReveal ? (
                      <div className="space-y-3">
                        <div className="math-formula rounded-lg border px-3.5 py-3 text-center text-[15px] font-medium" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
                          {renderMathText(card.formula)}
                        </div>
                        {card.tip && (
                          <p className="text-center text-xs leading-[1.9]" style={{ color: 'var(--text-secondary)' }}>
                            {renderMathText(card.tip)}
                          </p>
                        )}
                        <div className="grid grid-cols-2 gap-2.5 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setQuizMiss((m) => m + 1);
                              const canRequeue = quizDeck.filter((x) => x.formula === card.formula).length < 2;
                              if (canRequeue) setQuizDeck((d) => [...d, card]);
                              setQuizReveal(false);
                              if (!canRequeue && quizIdx + 1 >= quizDeck.length) setQuizDone(true);
                              else setQuizIdx((i) => i + 1);
                            }}
                            className="btn-subtle rounded-xl border py-2.5 text-xs font-semibold"
                            style={{ color: 'var(--danger)' }}
                          >
                            Retry Later (1)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setQuizGot((g) => g + 1);
                              setQuizReveal(false);
                              if (quizIdx + 1 >= quizDeck.length) setQuizDone(true);
                              else setQuizIdx((i) => i + 1);
                            }}
                            className="btn-cta rounded-xl py-2.5 text-xs font-semibold"
                          >
                            Got It! (2)
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setQuizReveal(true)}
                        className="btn-cta w-full rounded-xl py-2.5 text-xs font-semibold"
                      >
                        Reveal Formula
                      </button>
                    )}
                  </div>
                );
              })()
            )}
            </div>
          ) : loadingTricks ? (
            <div className="space-y-2.5 p-4 sm:p-5">
              <div className="skeleton h-24" />
              <div className="skeleton h-24" />
            </div>
          ) : formulaEntries.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <div
                className="mx-auto mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl border"
                style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                aria-hidden="true"
              >
                <Search className="h-5 w-5" />
              </div>
              <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                {formulaScope === 'pinned' && !fQuery
                  ? 'No pinned formulas yet — tap the star icon on any card.'
                  : `No formulas match “${fQuery}”.`}
              </p>
              <button
                type="button"
                onClick={() => {
                  setFQuery('');
                  setFormulaScope('all');
                }}
                className="btn-subtle mt-3 rounded-lg px-3 py-1.5 text-xs font-semibold"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="grid-stagger -mb-px grid grid-cols-1 md:grid-cols-2">
              {formulaEntries.map((f, i) => {
                const pinned = pinnedFormulas.includes(f.key);
                return (
                <div
                  key={`${f.key}-${i}`}
                  className="flex flex-col justify-between space-y-2 border-b border-[var(--border)] p-4 text-xs transition-colors hover:bg-[var(--surface-hover)] sm:p-5 md:odd:border-r"
                  style={pinned ? { backgroundColor: 'var(--warning-bg)' } : undefined}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold" style={{ color: 'var(--accent)' }}>{f.topic}</span>
                      <span className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{f.typeName}</span>
                    </div>
                    <div className="math-formula rounded-lg border px-3 py-2 text-[13.5px] font-medium" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
                      {renderMathText(f.formula)}
                    </div>
                    {f.tip && <p className="leading-[1.9]" style={{ color: 'var(--text-secondary)' }}>{renderMathText(f.tip)}</p>}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const params = new URLSearchParams({ subject: 'Quant', topic: f.topic, book: 'aditya' });
                        if (/type\s+[ivx\d]+/i.test(f.typeName)) params.set('pattern', f.typeName);
                        navigate(`/practice?${params.toString()}`);
                      }}
                      className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                    >
                      Drill Pattern
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          togglePinnedFormula(f.key);
                          emitToast(pinned ? 'Removed from pinned' : 'Formula pinned', 'success');
                        }}
                        className="btn-ghost inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium"
                        aria-label={pinned ? `Unpin formula for ${f.typeName}` : `Pin formula for ${f.typeName}`}
                        aria-pressed={pinned}
                        title={pinned ? 'Unpin formula' : 'Pin for final-week revision'}
                      >
                        <Star
                          className="h-3 w-3"
                          fill={pinned ? 'currentColor' : 'none'}
                          style={{ color: pinned ? 'var(--warning)' : 'inherit' }}
                          aria-hidden="true"
                        />
                        {pinned ? 'Pinned' : 'Pin'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyFormulaText(`${f.topic} (${f.typeName}): ${f.formula}`)}
                        className="btn-ghost inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium"
                        aria-label={`Copy formula for ${f.typeName}`}
                        title="Copy formula"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        Copy
                      </button>
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {tab === 'news' && (
        <section className="tab-panel-enter studio-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] p-4 sm:p-5">
            <div>
              <h2 className="text-sm font-semibold">Curated GS &amp; Current Affairs Digest</h2>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                High-yield static + current affairs briefs aligned for SSC CGL.
              </p>
            </div>
            {!loadingNews && newsItems.length > 0 && !newsItems.some((it) => it.tag === 'Live Current Affairs') && (
              <span
                className="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                style={{ borderColor: 'var(--warning-border)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
              >
                Showing cached digest
              </span>
            )}
          </div>
          {loadingNews ? (
            <div className="space-y-2.5 p-4 sm:p-5" role="status" aria-live="polite">
              <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                Loading today&apos;s current affairs digest…
              </div>
              {Array.from({ length: 3 }, (_, i) => <div key={i} className="skeleton h-24" />)}
            </div>
          ) : (
            <div className="grid-stagger divide-y divide-[var(--border)]">
              {newsItems.map((it, i) => (
                <article
                  key={`${it.title}-${i}`}
                  className="space-y-1.5 px-4 py-4 text-xs transition-colors hover:bg-[var(--surface-hover)] sm:px-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                      >
                        {it.tag}
                      </span>
                      {it.date && (
                        <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {it.date}
                        </span>
                      )}
                    </div>
                    {it.url && /^https?:\/\//i.test(it.url) && (
                      <a
                        href={it.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold no-underline"
                      >
                        Read Source
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                  <h3 className="text-[14px] font-semibold">{it.title}</h3>
                  <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{it.summary}</p>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
      <ScrollTopButton />
    </div>
  );
}
