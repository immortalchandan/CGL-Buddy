import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Flame,
  Lightbulb,
  PenTool,
  Play,
  RotateCcw,
  Search,
  Star,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  ADITYA_CHAPTERS,
  type PracticeQuestion,
  type PracticeSubject,
  type QuantBook,
  fetchAllBankCounts,
  fetchTopicQuestions,
  getPatternStageIndex,
  loadPinnacleBank,
} from '@/lib/banks';
import { renderMathText } from '@/lib/mathFormat';
import { SolutionCard } from '@/components/SolutionCard';
import { RoughSheet } from '@/components/RoughSheet';
import { type MistakeTag } from '@/lib/types';
import { useAppStore } from '@/store/useAppStore';

const MISTAKE_TAGS: MistakeTag[] = ['Silly', 'Formula', 'Concept', 'Time'];

const SUBJECTS: Array<{ id: PracticeSubject; color: string }> = [
  { id: 'Quant', color: '#6366f1' },
  { id: 'Reasoning', color: '#8b5cf6' },
  { id: 'English', color: '#0ea5e9' },
  { id: 'GS', color: '#10b981' },
  { id: 'Computer', color: '#f59e0b' },
];

const OPTION_KEYS = ['A', 'B', 'C', 'D'];
const QUANT_ADV_RE = /algebra|trig|height|geometry|coord|mensur|number system|lcm|hcf|simplif|stat|probab/i;

const ROMAN_MAP: Record<string, string> = {
  i: 'I', ii: 'II', iii: 'III', iv: 'IV', v: 'V', vi: 'VI', vii: 'VII',
  viii: 'VIII', ix: 'IX', x: 'X', xi: 'XI', xii: 'XII', xiii: 'XIII',
  xiv: 'XIV', xv: 'XV', xvi: 'XVI', xvii: 'XVII', xviii: 'XVIII',
};

const TRUNC_WORDS: Record<string, string> = {
  functi: 'Functions',
  questio: 'Questions',
  equatio: 'Equations',
  proport: 'Proportion',
  percent: 'Percentage',
  simplif: 'Simplification',
  interes: 'Interest',
  probabi: 'Probability',
  trigono: 'Trigonometry',
  geometr: 'Geometry',
  mensura: 'Mensuration',
  calcula: 'Calculation',
  avg: 'Average',
  pct: 'Percentage',
  alg: 'Algebra',
  part: 'Partnership',
};

function slugifyType(raw: string): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Converts legacy raw pid slugs (e.g. 'part_type_i_basic') into clean readable labels. */
function humanizeTypeLabel(topic: string, pid: string): string {
  const raw = String(pid ?? '').trim();
  if (!raw) return topic;
  // Already human-readable (has spaces or colon, no underscores)
  if (raw.includes(' ') && !raw.includes('_')) {
    return `${topic} · ${raw}`;
  }
  const typeMatch = raw.match(/(type_[a-z0-9_]+)/i);
  const core = typeMatch ? typeMatch[1] : raw;
  const parts = core.split('_').filter(Boolean);
  if (parts.length >= 2 && parts[0].toLowerCase() === 'type') {
    const roman = ROMAN_MAP[parts[1].toLowerCase()] ?? parts[1].toUpperCase();
    const rest = parts.slice(2).map((w) => {
      const lw = w.toLowerCase();
      if (TRUNC_WORDS[lw]) return TRUNC_WORDS[lw];
      return lw.charAt(0).toUpperCase() + lw.slice(1);
    });
    return rest.length > 0 ? `${topic} · Type ${roman}: ${rest.join(' ')}` : `${topic} · Type ${roman}`;
  }
  const cleaned = parts
    .map((w) => {
      const lw = w.toLowerCase();
      if (ROMAN_MAP[lw]) return ROMAN_MAP[lw];
      if (TRUNC_WORDS[lw]) return TRUNC_WORDS[lw];
      return lw.charAt(0).toUpperCase() + lw.slice(1);
    })
    .join(' ');
  return topic ? `${topic} · ${cleaned}` : cleaned;
}

interface SessionResult {
  question: PracticeQuestion;
  picked: number;
  correct: boolean;
  sec: number;
}

export function PracticePage() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    solvedById = {},
    starredIds = [],
    questionNotes = {},
    quantBook = 'aditya',
    setQuantBook,
    chapterResume,
    setChapterResume,
    recordAnswer,
    tagMistake,
    setQuestionNote,
    toggleStarId,
  } = useAppStore();

  const [subject, setSubject] = useState<PracticeSubject>('Quant');
  const [chapterQuery, setChapterQuery] = useState('');
  const [showAllChapters, setShowAllChapters] = useState(false);
  const [masteryFilter, setMasteryFilter] = useState<'all' | 'active' | 'mastered' | 'untouched'>('all');
  const [queueMode, setQueueMode] = useState<'unseen' | 'serial' | 'wrong'>('unseen');
  const [loadingTopic, setLoadingTopic] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [activeTag, setActiveTag] = useState<MistakeTag | null>(null);
  const [jumpQInput, setJumpQInput] = useState('');
  const deepLinkHandledRef = useRef<string>('');

  // Active session state
  const [active, setActive] = useState(false);
  const [pendingChapter, setPendingChapter] = useState<{
    subject: PracticeSubject;
    book?: QuantBook;
    topic: string;
    label: string;
    items: PracticeQuestion[];
  } | null>(null);
  const [sessionLabel, setSessionLabel] = useState('');
  const [sessionChapterItems, setSessionChapterItems] = useState<PracticeQuestion[]>([]);
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [queue, setQueue] = useState<PracticeQuestion[]>([]);
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [roughOpen, setRoughOpen] = useState(false);
  const [eliminatedOpts, setEliminatedOpts] = useState<number[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const [results, setResults] = useState<SessionResult[]>([]);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [summaryOpen, setSummaryOpen] = useState(false);

  const qStartRef = useRef<number>(Date.now());

  const isPinnacle = subject === 'Quant' && quantBook === 'pinnacle';
  const isAditya = subject === 'Quant' && quantBook === 'aditya';

  const { data: pinnacle, isLoading: loadingPin } = useQuery({
    queryKey: ['bank-pinnacle'],
    queryFn: loadPinnacleBank,
    enabled: isPinnacle,
    staleTime: Infinity,
  });

  const { data: allCounts, isLoading: loadingCounts, isError: remoteError } = useQuery({
    queryKey: ['bank-all-counts'],
    queryFn: fetchAllBankCounts,
    staleTime: 10 * 60_000,
  });

  const adityaCounts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(allCounts?.Quant ?? {})) {
      out[k.toLowerCase()] = v;
    }
    return out;
  }, [allCounts]);

  // Live per-question timer
  useEffect(() => {
    if (!active || summaryOpen || picked !== null) return;
    qStartRef.current = Date.now();
    setElapsed(0);
    const id = window.setInterval(() => {
      setElapsed((Date.now() - qStartRef.current) / 1000);
    }, 100);
    return () => window.clearInterval(id);
  }, [active, summaryOpen, idx, picked]);

  const currentQ = active && !summaryOpen ? queue[idx] : undefined;

  // Keyboard shortcuts: 1-4 / A-D select, Enter/N next, H hint, S star
  useEffect(() => {
    if (!active || summaryOpen || !currentQ) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      const k = e.key.toLowerCase();
      if (picked === null) {
        const map: Record<string, number> = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
        if (k in map && map[k] < currentQ.opts.length) {
          e.preventDefault();
          handleAnswer(map[k]);
        }
      } else if (k === 'enter' || k === 'n' || k === 'arrowright') {
        e.preventDefault();
        handleNext();
      }
      if (k === 'h' && currentQ.shortcut) {
        e.preventDefault();
        setShowHint((v) => !v);
      }
      if (k === 's') {
        e.preventDefault();
        toggleStarId(currentQ.id, {
          id: currentQ.id,
          subject: currentQ.subject,
          topic: currentQ.topic,
          year: currentQ.year,
          q: currentQ.q,
          opts: currentQ.opts,
          ans: currentQ.ans,
          sol: currentQ.sol,
          shortcut: currentQ.shortcut,
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Pre-count solved entries by subject+topic (compatible with legacy solvedById schema)
  const solvedBySubjectTopic = useMemo(() => {
    const map = new Map<string, number>();
    for (const [id, rec] of Object.entries(solvedById)) {
      if (id.startsWith('pin_')) continue;
      if (rec && rec.subject && rec.topic) {
        const k = `${String(rec.subject).trim().toLowerCase()}::${String(rec.topic).trim().toLowerCase()}`;
        map.set(k, (map.get(k) ?? 0) + 1);
      }
    }
    return map;
  }, [solvedById]);

  const adityaTotalQs = useMemo(() => {
    return ADITYA_CHAPTERS.reduce((sum, c) => {
      const live = adityaCounts[c.topic.toLowerCase()];
      return sum + (typeof live === 'number' && live > 0 ? live : c.count);
    }, 0);
  }, [adityaCounts]);

  // Quant Chapter Speed & Accuracy Matrix (Arithmetic vs Advance Maths) + Weakest 3 Types
  const quantAnalytics = useMemo(() => {
    const chMap = new Map<string, { topic: string; count: number; right: number; secSum: number; secCount: number }>();
    const typeMap = new Map<string, { topic: string; pid: string; count: number; right: number; secSum: number; secCount: number }>();
    let arith = { count: 0, right: 0, secSum: 0, secCount: 0 };
    let adv = { count: 0, right: 0, secSum: 0, secCount: 0 };

    for (const rec of Object.values(solvedById)) {
      if (!rec || String(rec.subject || '').toLowerCase() !== 'quant' || !rec.topic) continue;
      const ok = rec.ok === true || rec.ok === 1;
      const sec = Number(rec.sec) > 0 && Number(rec.sec) <= 300 ? Number(rec.sec) : 0;
      const bucket = QUANT_ADV_RE.test(rec.topic) ? adv : arith;
      bucket.count++;
      if (ok) bucket.right++;
      if (sec) {
        bucket.secSum += sec;
        bucket.secCount++;
      }

      const tk = rec.topic.toLowerCase();
      const ch = chMap.get(tk) ?? { topic: rec.topic, count: 0, right: 0, secSum: 0, secCount: 0 };
      ch.count++;
      if (ok) ch.right++;
      if (sec) {
        ch.secSum += sec;
        ch.secCount++;
      }
      chMap.set(tk, ch);

      if (rec.pid) {
        const pk = `${tk}::${rec.pid.toLowerCase()}`;
        const tp = typeMap.get(pk) ?? { topic: rec.topic, pid: rec.pid, count: 0, right: 0, secSum: 0, secCount: 0 };
        tp.count++;
        if (ok) tp.right++;
        if (sec) {
          tp.secSum += sec;
          tp.secCount++;
        }
        typeMap.set(pk, tp);
      }
    }

    const slowChapters = Array.from(chMap.values())
      .filter((c) => c.count >= 2)
      .map((c) => ({
        topic: c.topic,
        count: c.count,
        acc: Math.round((c.right / c.count) * 100),
        avgSec: c.secCount > 0 ? Math.round(c.secSum / c.secCount) : 0,
      }))
      .sort((a, b) => b.avgSec - a.avgSec || a.acc - b.acc)
      .slice(0, 3);

    const weakTypes = Array.from(typeMap.values())
      .filter((t) => t.count >= 2)
      .map((t) => ({
        topic: t.topic,
        pid: t.pid,
        count: t.count,
        acc: Math.round((t.right / t.count) * 100),
        avgSec: t.secCount > 0 ? Math.round(t.secSum / t.secCount) : 0,
      }))
      .filter((t) => t.acc < 85)
      .sort((a, b) => a.acc - b.acc || b.avgSec - a.avgSec)
      .slice(0, 3);

    return {
      total: arith.count + adv.count,
      arith: {
        count: arith.count,
        acc: arith.count > 0 ? Math.round((arith.right / arith.count) * 100) : 0,
        avgSec: arith.secCount > 0 ? Math.round(arith.secSum / arith.secCount) : 0,
      },
      adv: {
        count: adv.count,
        acc: adv.count > 0 ? Math.round((adv.right / adv.count) * 100) : 0,
        avgSec: adv.secCount > 0 ? Math.round(adv.secSum / adv.secCount) : 0,
      },
      slowChapters,
      weakTypes,
    };
  }, [solvedById]);

  // Available chapters for setup grid
  const chapters = useMemo(() => {
    const q = chapterQuery.trim().toLowerCase();
    if (isAditya) {
      const list = ADITYA_CHAPTERS.map((c) => {
        const keyLower = c.topic.toLowerCase();
        const liveTotal = adityaCounts[keyLower];
        const total = typeof liveTotal === 'number' && liveTotal > 0 ? liveTotal : c.count;
        const solved = Math.min(solvedBySubjectTopic.get(`quant::${keyLower}`) ?? 0, total);
        return {
          key: `adi-${c.ch}`,
          topic: c.topic,
          total,
          solved,
          items: [] as PracticeQuestion[],
          remoteSubject: 'Quant' as PracticeSubject,
        };
      });
      return q ? list.filter((c) => c.topic.toLowerCase().includes(q)) : list;
    }

    if (isPinnacle && pinnacle) {
      const list = pinnacle.chapters.map((c) => {
        const qs = pinnacle.questions.filter((x) => x.ch === c.ch);
        const solved = qs.filter((x) => Boolean(solvedById[x.id])).length;
        return {
          key: `pin-${c.ch}`,
          topic: c.topic,
          total: c.count,
          solved,
          remoteSubject: null as PracticeSubject | null,
          items: qs.map<PracticeQuestion>((x) => ({
            id: x.id,
            subject: 'Quant',
            topic: x.topic,
            ch: x.ch,
            qNum: x.qNum,
            year: x.year,
            shift: x.shift,
            q: x.q,
            opts: x.opts,
            ans: x.ans,
            sol: x.sol,
            shortcut: x.shortcut,
          })),
        };
      });
      return q ? list.filter((c) => c.topic.toLowerCase().includes(q)) : list;
    }

    const subjMap = allCounts?.[subject] ?? {};
    const list = Object.entries(subjMap)
      .map(([topic, total]) => ({
        key: `rem-${subject}-${topic}`,
        topic,
        total,
        solved: Math.min(solvedBySubjectTopic.get(`${subject.toLowerCase()}::${topic.toLowerCase()}`) ?? 0, total),
        remoteSubject: subject as PracticeSubject | null,
        items: [] as PracticeQuestion[],
      }))
      .sort((a, b) => b.total - a.total);
    return q ? list.filter((c) => c.topic.toLowerCase().includes(q)) : list;
  }, [subject, isAditya, isPinnacle, pinnacle, adityaCounts, allCounts, solvedBySubjectTopic, chapterQuery, solvedById]);

  // Filter chapters by mastery status
  const filteredChapters = useMemo(() => {
    if (masteryFilter === 'all') return chapters;
    return chapters.filter((c) => {
      const pct = (c.solved / Math.max(1, c.total)) * 100;
      if (masteryFilter === 'mastered') return pct >= 80;
      if (masteryFilter === 'active') return c.solved > 0 && pct < 80;
      return c.solved === 0;
    });
  }, [chapters, masteryFilter]);

  const visibleChapters = showAllChapters || chapterQuery.trim() || masteryFilter !== 'all' ? filteredChapters : filteredChapters.slice(0, 8);
  const isLoading = isPinnacle ? loadingPin : isAditya ? false : loadingCounts;

  function beginQueue(
    label: string,
    items: PracticeQuestion[],
    poolOverride?: PracticeQuestion[],
    nextType = '',
    resumeMeta?: { subject: PracticeSubject; quantBook?: QuantBook; topic: string },
    fullChapterForAdvance?: PracticeQuestion[],
    keepPatternLocked = false
  ) {
    if (!items.length) return;
    let effectivePool = items;
    let effectiveType = nextType;

    const findFrontierOrder = (list: PracticeQuestion[]) => {
      let lastSolvedIdx = -1;
      for (let i = 0; i < list.length; i++) {
        if (solvedById[String(list[i].id)]) lastSolvedIdx = i;
      }
      const after = list.slice(lastSolvedIdx + 1).filter((x) => !solvedById[String(x.id)]);
      const before = list.slice(0, Math.max(0, lastSolvedIdx + 1)).filter((x) => !solvedById[String(x.id)]);
      return { after, before, lastSolvedIdx };
    };

    // If resuming a specific pattern whose questions are ALL solved, advance into the rest of the chapter
    // (unless explicitly locked via a "Revise this Type" deep-link).
    if (
      !keepPatternLocked &&
      queueMode !== 'wrong' &&
      fullChapterForAdvance &&
      fullChapterForAdvance.length > items.length &&
      items.every((x) => solvedById[String(x.id)])
    ) {
      effectivePool = fullChapterForAdvance;
      effectiveType = '';
    }

    let orderedPool = effectivePool;
    if (keepPatternLocked) {
      orderedPool = effectivePool;
    } else if (queueMode === 'unseen') {
      const { after, before } = findFrontierOrder(effectivePool);
      const unsolved = [...after, ...before];
      orderedPool = unsolved.length > 0 ? unsolved : effectivePool;
    } else if (queueMode === 'serial') {
      const { after, before } = findFrontierOrder(effectivePool);
      orderedPool = after.length > 0 ? [...after, ...before] : before.length > 0 ? before : effectivePool;
    } else if (queueMode === 'wrong') {
      const wrong = effectivePool.filter((x) => {
        const rec = solvedById[String(x.id)];
        return rec && (rec.ok === false || rec.ok === 0 || rec.needFix);
      });
      if (!wrong.length) {
        setLoadErr('No missed questions in this chapter yet — switching to Unseen.');
        const { after, before } = findFrontierOrder(effectivePool);
        const unsolved = [...after, ...before];
        orderedPool = unsolved.length > 0 ? unsolved : effectivePool;
      } else {
        orderedPool = wrong;
      }
    }
    const chosen = orderedPool;
    setSessionLabel(label);
    setSessionChapterItems(fullChapterForAdvance ?? poolOverride ?? effectivePool);
    setTypeFilter(effectiveType);
    setQueue(chosen);
    setIdx(0);
    setPicked(null);
    setActiveTag(null);
    setShowHint(false);
    setEliminatedOpts([]);
    setElapsed(0);
    setResults([]);
    setStreak(0);
    setBestStreak(0);
    setSummaryOpen(false);
    setActive(true);
    if (resumeMeta) {
      setChapterResume({
        subject: resumeMeta.subject,
        quantBook: resumeMeta.quantBook,
        topic: resumeMeta.topic,
        pattern: effectiveType || chosen[0]?.pattern || undefined,
        lastQNum: chosen[0]?.qNum,
        updatedAt: Date.now(),
      });
    }
  }

  function startSession(label: string, items: PracticeQuestion[], resumeTopic?: string) {
    setLoadErr(null);
    beginQueue(
      label,
      items,
      [],
      '',
      resumeTopic ? { subject, quantBook: subject === 'Quant' ? 'pinnacle' : undefined, topic: resumeTopic } : undefined
    );
  }

  async function startRemoteChapter(
    targetSubj: PracticeSubject,
    topic: string,
    book?: QuantBook,
    initialPattern = '',
    showChooser = false,
    keepPatternLocked = false
  ) {
    setLoadErr(null);
    setLoadingTopic(topic);
    try {
      const items = await queryClient.fetchQuery({
        queryKey: ['bank-topic', targetSubj, topic],
        queryFn: () => fetchTopicQuestions(targetSubj, topic),
        staleTime: 10 * 60_000,
      });
      if (!items.length) {
        setLoadErr(`No questions found in Supabase for ${topic}.`);
        return;
      }
      const lbl = targetSubj === 'Quant' ? `CGL PYQ · ${topic}` : `${targetSubj} · ${topic}`;

      // Show clean "Resume Unsolved or Pick a Type" chooser when opening a chapter
      // (either multi-type chapters OR chapters with prior progress so Q# jump / Resume Unsolved is always accessible)
      if (showChooser && !initialPattern) {
        const distinctPats = new Set(items.map((x) => x.pattern).filter(Boolean));
        const hasProgress = items.some((x) => Boolean(solvedById[String(x.id)]));
        if (distinctPats.size >= 2 || hasProgress) {
          setPendingChapter({
            subject: targetSubj,
            book: targetSubj === 'Quant' ? book ?? 'aditya' : undefined,
            topic,
            label: lbl,
            items,
          });
          return;
        }
      }

      setPendingChapter(null);
      const normInit = initialPattern ? slugifyType(initialPattern) : '';
      const filtered = initialPattern
        ? items.filter((qItem) => {
            if (qItem.pattern === initialPattern) return true;
            if (!qItem.pattern) return false;
            const normPat = slugifyType(qItem.pattern);
            return normPat === normInit || normPat.startsWith(normInit) || normInit.endsWith(normPat) || normInit.includes(normPat);
          })
        : items;
      const queueSrc = filtered.length ? filtered : items;
      const matchedPattern = filtered.length ? (filtered[0].pattern || initialPattern) : '';
      beginQueue(
        lbl,
        queueSrc,
        items,
        matchedPattern,
        {
          subject: targetSubj,
          quantBook: targetSubj === 'Quant' ? book ?? 'aditya' : undefined,
          topic,
        },
        items,
        keepPatternLocked && filtered.length > 0
      );
    } catch {
      setLoadErr(`Could not reach Supabase for ${topic}. Try again or switch to Pinnacle (offline-ready).`);
    } finally {
      setLoadingTopic(null);
    }
  }

  // Deep-link launcher: #/practice?subject=Quant&topic=Percentage&book=aditya&pattern=Type%20I...
  useEffect(() => {
    const sParam = searchParams.get('subject') as PracticeSubject | null;
    const tParam = searchParams.get('topic');
    const bParam = searchParams.get('book') as QuantBook | null;
    const pParam = searchParams.get('pattern') || '';
    const key = `${sParam ?? ''}|${tParam ?? ''}|${bParam ?? ''}|${pParam}`;
    if (!tParam || deepLinkHandledRef.current === key) return;
    deepLinkHandledRef.current = key;
    const targetSubj: PracticeSubject =
      sParam && ['Quant', 'Reasoning', 'English', 'GS', 'Computer'].includes(sParam) ? sParam : 'Quant';
    setSubject(targetSubj);
    if (targetSubj === 'Quant' && (bParam === 'pinnacle' || bParam === 'aditya')) {
      setQuantBook(bParam);
    }
    setSearchParams({}, { replace: true });
    if (targetSubj === 'Quant' && bParam === 'pinnacle') {
      void queryClient.fetchQuery({ queryKey: ['bank-pinnacle'], queryFn: loadPinnacleBank, staleTime: Infinity }).then((pin) => {
        const qs = pin.questions
          .filter((x) => x.topic.toLowerCase() === tParam.toLowerCase())
          .map<PracticeQuestion>((x) => ({
            id: x.id,
            subject: 'Quant',
            topic: x.topic,
            ch: x.ch,
            qNum: x.qNum,
            year: x.year,
            shift: x.shift,
            q: x.q,
            opts: x.opts,
            ans: x.ans,
            sol: x.sol,
            shortcut: x.shortcut,
          }));
        if (qs.length) startSession(tParam, qs, tParam);
      });
    } else {
      void startRemoteChapter(targetSubj, tParam, bParam === 'pinnacle' ? 'pinnacle' : 'aditya', pParam, !pParam, Boolean(pParam));
    }
  });

  function handleAnswer(choice: number) {
    if (!currentQ || picked !== null) return;
    const sec = Math.max(0.5, (Date.now() - qStartRef.current) / 1000);
    const correct = choice === currentQ.ans;
    setPicked(choice);
    setElapsed(sec);
    setResults((r) => [...r, { question: currentQ, picked: choice, correct, sec }]);
    if (correct) {
      const next = streak + 1;
      setStreak(next);
      setBestStreak((b) => Math.max(b, next));
    } else {
      setStreak(0);
    }
    recordAnswer({
      id: currentQ.id,
      subject: currentQ.subject,
      topic: currentQ.topic,
      pid: currentQ.pattern,
      q: currentQ.q,
      opts: currentQ.opts,
      ans: currentQ.ans,
      sol: currentQ.sol,
      shortcut: currentQ.shortcut,
      correct,
      sec,
    });
    const nextQ = queue[idx + 1];
    setChapterResume({
      subject: currentQ.subject,
      quantBook: currentQ.subject === 'Quant' ? quantBook : undefined,
      topic: currentQ.topic,
      pattern: (nextQ ?? currentQ).pattern || typeFilter || undefined,
      lastQNum: (nextQ ?? currentQ).qNum,
      updatedAt: Date.now(),
    });
  }

  function handleNext() {
    if (idx + 1 >= queue.length) {
      setSummaryOpen(true);
      return;
    }
    setIdx((i) => i + 1);
    setPicked(null);
    setActiveTag(null);
    setShowHint(false);
    setEliminatedOpts([]);
    setElapsed(0);
  }

  function finishEarly() {
    if (results.length > 0) setSummaryOpen(true);
    else setActive(false);
  }

  // ---------------- SUMMARY VIEW ----------------
  if (active && summaryOpen) {
    const total = results.length;
    const right = results.filter((r) => r.correct).length;
    const wrongItems = results.filter((r) => !r.correct).map((r) => r.question);
    const acc = total > 0 ? Math.round((right / total) * 100) : 0;
    const avgSec = total > 0 ? (results.reduce((s, r) => s + r.sec, 0) / total).toFixed(1) : '0.0';
    const fastest = total > 0 ? Math.min(...results.map((r) => r.sec)).toFixed(1) : '0.0';
    const score = (right * 2 - wrongItems.length * 0.5).toFixed(1);

    // Per-type accuracy breakdown for this session
    const typeBreakdownMap = new Map<string, { pattern: string; total: number; right: number; wrongQs: PracticeQuestion[] }>();
    for (const r of results) {
      const pat = r.question.pattern || r.question.topic || 'General';
      const cur = typeBreakdownMap.get(pat) ?? { pattern: pat, total: 0, right: 0, wrongQs: [] };
      cur.total += 1;
      if (r.correct) cur.right += 1;
      else cur.wrongQs.push(r.question);
      typeBreakdownMap.set(pat, cur);
    }
    const typeBreakdown = Array.from(typeBreakdownMap.values());

    // Suggest next unsolved type in the chapter (if practicing inside a multi-type chapter)
    const practicedPats = new Set(typeBreakdown.map((t) => t.pattern));
    const nextUnsolvedInChapter = sessionChapterItems.find(
      (qItem) => qItem.pattern && !practicedPats.has(qItem.pattern) && !solvedById[String(qItem.id)]
    );
    const nextTypeItems = nextUnsolvedInChapter?.pattern
      ? sessionChapterItems.filter((qItem) => qItem.pattern === nextUnsolvedInChapter.pattern)
      : [];

    return (
      <div className="page-enter mx-auto max-w-xl space-y-4">
        <div className="studio-card space-y-5 p-6 text-center">
          <div>
            <div className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
              Session complete · {sessionLabel}
            </div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight tabular-nums">
              {acc >= 80 ? 'Sharp Work!' : acc >= 50 ? 'Solid Progress!' : 'Great Warm-Up!'}
            </h1>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              You solved {right} of {total} correctly ({acc}% accuracy).
            </p>
          </div>

          <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)] sm:grid-cols-4">
            <div className="border-b border-r border-[var(--border)] p-3.5 sm:border-b-0">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Score</div>
              <div className="font-display tabular-nums mt-0.5 text-lg font-bold">{score}</div>
            </div>
            <div className="border-b border-[var(--border)] p-3.5 sm:border-b-0 sm:border-r">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Avg pace</div>
              <div className="font-display tabular-nums mt-0.5 text-lg font-bold">{avgSec}s</div>
            </div>
            <div className="border-r border-[var(--border)] p-3.5">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Fastest</div>
              <div className="font-display tabular-nums mt-0.5 text-lg font-bold">{fastest}s</div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Best streak</div>
              <div className="font-display tabular-nums mt-0.5 text-lg font-bold">{bestStreak}</div>
            </div>
          </div>

          {total > 0 && (
            <div className="space-y-1.5 text-left">
              <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <span>Time per question (vs 36s target)</span>
                <span className="tabular-nums">{results.filter((r) => r.sec > 36).length} slow</span>
              </div>
              <div className="flex h-10 items-end gap-1 rounded-xl border px-2.5 pb-1.5 pt-2" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
                {(() => {
                  const maxSec = Math.max(40, ...results.map((r) => r.sec));
                  return results.map((r, ri) => (
                    <div
                      key={ri}
                      title={`Q${ri + 1}: ${r.sec.toFixed(1)}s (${r.correct ? 'Right' : 'Wrong'})`}
                      className="bar-grow-y min-w-0 flex-1 rounded-t-sm"
                      style={{
                        height: `${Math.max(18, Math.round((r.sec / maxSec) * 100))}%`,
                        backgroundColor: !r.correct ? 'var(--danger)' : r.sec > 36 ? 'var(--warning)' : 'var(--success)',
                        opacity: 0.88,
                        animationDelay: `${ri * 28}ms`,
                      }}
                    />
                  ));
                })()}
              </div>
            </div>
          )}

          {typeBreakdown.length > 0 && (
            <div className="space-y-1.5 text-left">
              <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                By type
              </div>
              <div className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]">
                {typeBreakdown.map((tb) => {
                  const tAcc = Math.round((tb.right / Math.max(1, tb.total)) * 100);
                  return (
                    <div key={tb.pattern} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                      <span className="min-w-0 truncate font-medium">{tb.pattern}</span>
                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className="tabular-nums font-bold"
                          style={{ color: tAcc >= 80 ? 'var(--success)' : tAcc >= 50 ? 'var(--warning)' : 'var(--danger)' }}
                        >
                          {tb.right}/{tb.total} ({tAcc}%)
                        </span>
                        {tb.wrongQs.length > 0 && (
                          <button
                            type="button"
                            onClick={() => startSession(`${sessionLabel} · Retry`, tb.wrongQs)}
                            className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                          >
                            Retry {tb.wrongQs.length}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {wrongItems.length > 0 && (
              <button
                type="button"
                onClick={() => startSession(`${sessionLabel} · Retry`, wrongItems)}
                className="btn-cta inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Retry {wrongItems.length} Wrong
              </button>
            )}
            {nextUnsolvedInChapter?.pattern && nextTypeItems.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  beginQueue(
                    sessionLabel,
                    nextTypeItems,
                    sessionChapterItems,
                    nextUnsolvedInChapter.pattern,
                    { subject: nextUnsolvedInChapter.subject, quantBook: nextUnsolvedInChapter.subject === 'Quant' ? quantBook : undefined, topic: nextUnsolvedInChapter.topic },
                    sessionChapterItems
                  )
                }
                className={`${wrongItems.length > 0 ? 'btn-subtle' : 'btn-cta'} inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold`}
              >
                Next Type
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setActive(false);
                setSummaryOpen(false);
              }}
              className="btn-subtle rounded-xl px-4 py-2.5 text-sm font-semibold"
            >
              Back to Chapters
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ---------------- ACTIVE QUESTION VIEW (STUDIO ZEN FOCUS MODE) ----------------
  if (active && currentQ) {
    const progressPct = Math.round(((idx + (picked !== null ? 1 : 0)) / Math.max(1, queue.length)) * 100);
    const isStarred = starredIds.includes(currentQ.id);
    const isCorrect = picked === currentQ.ans;
    const isFast = isCorrect && elapsed <= 25;
    const sessionRight = results.filter((r) => r.correct).length;
    const sessionWrong = results.length - sessionRight;
    const sessionScore = sessionRight * 2 - sessionWrong * 0.5;
    const sessionAcc = results.length > 0 ? Math.round((sessionRight / results.length) * 100) : null;
    const recentDots = results.slice(-14);
    const activeTypeItems = currentQ.pattern && sessionChapterItems.length > 0
      ? sessionChapterItems.filter((x) => x.pattern === currentQ.pattern)
      : queue;
    const typeTotalCount = activeTypeItems.length;
    const typeSolvedCount = activeTypeItems.filter((x) => Boolean(solvedById[String(x.id)])).length;
    const typeWrongCount = activeTypeItems.filter((x) => {
      const rec = solvedById[String(x.id)];
      return rec && (rec.ok === false || rec.ok === 0 || rec.needFix);
    }).length;
    const paceColor =
      picked !== null
        ? isCorrect && elapsed <= 25
          ? 'var(--success)'
          : elapsed > 36
            ? 'var(--warning)'
            : 'var(--text-secondary)'
        : elapsed > 36
          ? 'var(--warning)'
          : elapsed > 25
            ? 'var(--text-secondary)'
            : 'var(--success)';
    // Rolling per-Type pace baseline for Smart Speed-Trap Alert
    const typePaceStats = (() => {
      if (!currentQ.pattern) return null;
      let sum = 0;
      let n = 0;
      for (const rec of Object.values(solvedById)) {
        if (!rec || rec.pid !== currentQ.pattern) continue;
        const s = Number(rec.sec);
        if (s > 0 && s <= 300) {
          sum += s;
          n += 1;
        }
      }
      return n >= 2 ? { avg: Math.round(sum / n), n } : null;
    })();
    const isSpeedTrap =
      picked !== null &&
      elapsed > Math.max(36, typePaceStats ? typePaceStats.avg * 1.25 : 42);

    return (
      <div
        className="zen-backdrop fixed inset-0 z-50 flex flex-col overflow-y-auto"
        style={{ color: 'var(--text)' }}
      >
        {/* Hairline animated progress rail pinned at very top edge */}
        <div className="sticky top-0 z-20 h-[3px] w-full shrink-0" style={{ backgroundColor: 'var(--surface-2)' }}>
          <div
            className="h-full transition-[width] duration-300"
            style={{
              width: `${progressPct}%`,
              background: 'linear-gradient(90deg, var(--accent), var(--success))',
            }}
          />
        </div>

        {/* Clean Minimal Studio Header */}
        <header
          className="sticky top-[3px] z-10 flex items-center justify-between gap-2 px-4 py-3 sm:px-6"
          style={{ backdropFilter: 'blur(8px)' }}
        >
          <button
            type="button"
            onClick={finishEarly}
            className="btn-subtle inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Stop Practice
          </button>

          <div
            className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold tabular-nums"
            style={{
              borderColor: 'var(--border)',
              backgroundColor: 'var(--surface)',
              color: 'var(--text-secondary)',
            }}
          >
            <span className="font-mono" style={{ color: 'var(--text)' }}>
              {String(idx + 1).padStart(2, '0')} / {queue.length}
            </span>
            {sessionAcc !== null && (
              <>
                <span className="opacity-35" aria-hidden="true">·</span>
                <span style={{ color: sessionAcc >= 80 ? 'var(--success)' : sessionAcc >= 50 ? 'var(--warning)' : 'var(--danger)' }}>
                  {sessionAcc}%
                </span>
              </>
            )}
            {streak >= 2 && (
              <>
                <span className="opacity-35" aria-hidden="true">·</span>
                <span
                  className="inline-flex items-center gap-0.5 font-bold"
                  style={{ color: 'var(--warning)' }}
                >
                  <Flame className="h-3 w-3" aria-hidden="true" />
                  {streak}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <span
              className="rounded-xl border px-2.5 py-1 font-mono text-[11.5px] font-bold tabular-nums transition-colors"
              style={{
                borderColor: 'var(--border)',
                backgroundColor: 'var(--surface)',
                color: paceColor,
              }}
              title="Time on this question (target <= 36s)"
            >
              {elapsed.toFixed(0)}s
            </span>
            {currentQ.shortcut && picked === null && (
              <button
                type="button"
                onClick={() => setShowHint((v) => !v)}
                className="btn-ghost inline-flex h-8 w-8 items-center justify-center rounded-xl border"
                aria-label="Toggle shortcut hint"
                aria-pressed={showHint}
                title="Hint (H)"
                style={{
                  borderColor: showHint ? 'var(--accent)' : 'var(--border)',
                  backgroundColor: showHint ? 'var(--accent-bg)' : 'var(--surface)',
                  color: showHint ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setRoughOpen((v) => !v)}
              className="btn-ghost inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-[11px] font-semibold"
              aria-label="Toggle rough sheet"
              aria-pressed={roughOpen}
              title="Rough Sheet (draw / type)"
              style={{
                borderColor: roughOpen ? 'var(--accent)' : 'var(--border)',
                backgroundColor: roughOpen ? 'var(--accent-bg)' : 'var(--surface)',
                color: roughOpen ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Rough</span>
            </button>
            <button
              type="button"
              onClick={() =>
                toggleStarId(currentQ.id, {
                  id: currentQ.id,
                  subject: currentQ.subject,
                  topic: currentQ.topic,
                  year: currentQ.year,
                  q: currentQ.q,
                  opts: currentQ.opts,
                  ans: currentQ.ans,
                  sol: currentQ.sol,
                  shortcut: currentQ.shortcut,
                })
              }
              className="btn-ghost inline-flex h-8 w-8 items-center justify-center rounded-xl border"
              aria-label={isStarred ? 'Remove star' : 'Star question'}
              aria-pressed={isStarred}
              title={isStarred ? 'Starred (S)' : 'Star (S)'}
              style={{
                borderColor: isStarred ? 'var(--warning)' : 'var(--border)',
                backgroundColor: isStarred ? 'var(--warning-bg)' : 'var(--surface)',
                color: isStarred ? 'var(--warning)' : 'var(--text-muted)',
              }}
            >
              <Star
                className="h-3.5 w-3.5"
                fill={isStarred ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
            </button>
          </div>
        </header>

        {/* Centered Elevated Studio Question Card */}
        <main className="mx-auto flex w-full max-w-[760px] flex-1 flex-col justify-center px-4 pb-10 pt-3 sm:px-6">
          <section
            key={currentQ.id}
            className="tab-panel-enter studio-card hero-surface relative overflow-hidden p-5 pl-6 sm:p-8 sm:pl-9"
          >
            <span
              className="pointer-events-none absolute bottom-5 left-0 top-5 w-[3.5px] rounded-r-full"
              style={{
                background:
                  picked === null
                    ? 'linear-gradient(180deg, var(--accent), var(--accent-soft, var(--accent)))'
                    : isCorrect
                      ? 'var(--success)'
                      : 'var(--danger)',
              }}
              aria-hidden="true"
            />

            {/* Quiet Eyebrow Metadata + Book Q# + Type Left/Wrong + Live Score */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <span
                  className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-[0.06em]"
                  style={{ color: 'var(--accent)' }}
                >
                  {currentQ.topic}
                  {currentQ.pattern ? ` · ${currentQ.pattern}` : ''}
                  {currentQ.year ? ` · ${currentQ.year}` : ''}
                </span>
                {currentQ.qNum && (
                  <span
                    className="shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                    title="Question number in chapter book order"
                  >
                    Book Q{currentQ.qNum}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5 font-mono text-[10.5px] font-semibold tabular-nums">
                <span
                  className="rounded-full px-2 py-0.5"
                  style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                  title={`${typeSolvedCount} of ${typeTotalCount} done in this type`}
                >
                  {typeSolvedCount}/{typeTotalCount}
                </span>
                {typeWrongCount > 0 && (
                  <span
                    className="rounded-full px-2 py-0.5"
                    style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                    title="Questions answered wrong in this type"
                  >
                    {typeWrongCount} wrong
                  </span>
                )}
                {results.length > 0 && (
                  <span
                    className="rounded-full px-2 py-0.5 font-bold"
                    style={{
                      backgroundColor: sessionScore >= 0 ? 'var(--success-bg)' : 'var(--danger-bg)',
                      color: sessionScore >= 0 ? 'var(--success)' : 'var(--danger)',
                    }}
                  >
                    {sessionScore >= 0 ? `+${sessionScore.toFixed(1)}` : sessionScore.toFixed(1)} pts
                  </span>
                )}
              </div>
            </div>

            {showHint && currentQ.shortcut && picked === null && (
              <div
                className="reveal-pop mb-4 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed"
                style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--accent-bg)', color: 'var(--text)' }}
              >
                <strong style={{ color: 'var(--accent)' }}>Shortcut: </strong>
                {renderMathText(currentQ.shortcut)}
              </div>
            )}

            <p
              className="text-[16.5px] font-semibold leading-[1.68] tracking-[-0.006em] sm:text-[18.5px]"
              style={{ textWrap: 'pretty', color: 'var(--text)' }}
            >
              {renderMathText(currentQ.q)}
            </p>

            {/* Tactile Full-Width Option Cards */}
            <div className="mt-6 space-y-2.5">
              {currentQ.opts.map((opt, oi) => {
                const isSelected = picked === oi;
                const isRight = oi === currentQ.ans;
                const isElim = picked === null && eliminatedOpts.includes(oi);
                let border = 'var(--border)';
                let bg = 'var(--bg)';
                if (picked !== null) {
                  if (isRight) {
                    border = 'var(--success)';
                    bg = 'var(--success-bg)';
                  } else if (isSelected && !isRight) {
                    border = 'var(--danger)';
                    bg = 'var(--danger-bg)';
                  }
                }
                return (
                  <button
                    key={oi}
                    type="button"
                    disabled={picked !== null}
                    onClick={() => handleAnswer(oi)}
                    onContextMenu={(e) => {
                      if (picked !== null) return;
                      e.preventDefault();
                      setEliminatedOpts((prev) =>
                        prev.includes(oi) ? prev.filter((x) => x !== oi) : [...prev, oi]
                      );
                    }}
                    className={`option-row group flex min-h-[54px] w-full items-center gap-3.5 rounded-xl border px-4 py-3 text-left text-[15px] transition-all ${
                      picked !== null && isRight
                        ? 'answer-pop'
                        : picked !== null && isSelected && !isRight
                          ? 'answer-shake'
                          : ''
                    }`}
                    style={{
                      borderColor: border,
                      backgroundColor: bg,
                      color: 'var(--text)',
                      opacity: isElim ? 0.42 : 1,
                    }}
                  >
                    <span
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-mono text-[11.5px] font-bold transition-colors group-hover:border-[var(--accent)] group-hover:text-[var(--accent)]"
                      style={{
                        borderColor:
                          picked !== null && isRight
                            ? 'var(--success)'
                            : picked !== null && isSelected
                              ? 'var(--danger)'
                              : 'var(--border)',
                        backgroundColor:
                          picked !== null && isRight
                            ? 'var(--success-bg)'
                            : picked !== null && isSelected
                              ? 'var(--danger-bg)'
                              : 'var(--surface-2)',
                        color:
                          picked !== null && isRight
                            ? 'var(--success)'
                            : picked !== null && isSelected
                              ? 'var(--danger)'
                              : 'var(--text-secondary)',
                      }}
                    >
                      {OPTION_KEYS[oi] ?? oi + 1}
                    </span>
                    <span className={`min-w-0 flex-1 font-medium leading-snug ${isElim ? 'line-through' : ''}`}>
                      {renderMathText(opt)}
                    </span>
                    {picked !== null && isRight && <CheckCircle2 className="icon-draw h-4.5 w-4.5 shrink-0" style={{ color: 'var(--success)' }} aria-hidden="true" />}
                    {picked !== null && isSelected && !isRight && <XCircle className="icon-draw h-4.5 w-4.5 shrink-0" style={{ color: 'var(--danger)' }} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>

            {/* Post-Answer Dopamine Feedback + Solution */}
            {picked !== null && (
              <div className="reveal-pop mt-5 space-y-3 border-t pt-4" style={{ borderColor: 'var(--border)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-3 py-1"
                      style={{
                        backgroundColor: isCorrect ? 'var(--success-bg)' : 'var(--danger-bg)',
                        color: isCorrect ? 'var(--success)' : 'var(--danger)',
                      }}
                    >
                      {isCorrect ? 'Correct · +2.0' : 'Missed · −0.5 · Saved to Mistakes'}
                    </span>
                    {isFast && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-1"
                        style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                      >
                        <Zap className="h-3 w-3" aria-hidden="true" />
                        Fast · {elapsed.toFixed(1)}s
                      </span>
                    )}
                    {isSpeedTrap && (
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1"
                        style={{
                          backgroundColor: 'var(--warning-bg)',
                          borderColor: 'var(--warning-border)',
                          color: 'var(--warning)',
                        }}
                      >
                        {typePaceStats
                          ? `Slow · ${elapsed.toFixed(0)}s (avg ${typePaceStats.avg}s)`
                          : `Time trap · ${elapsed.toFixed(0)}s`}
                        {!isStarred && (
                          <button
                            type="button"
                            onClick={() =>
                              toggleStarId(currentQ.id, {
                                id: currentQ.id,
                                subject: currentQ.subject,
                                topic: currentQ.topic,
                                year: currentQ.year,
                                q: currentQ.q,
                                opts: currentQ.opts,
                                ans: currentQ.ans,
                                sol: currentQ.sol,
                                shortcut: currentQ.shortcut,
                              })
                            }
                            className="underline decoration-dotted underline-offset-2 hover:opacity-80"
                          >
                            Bookmark
                          </button>
                        )}
                      </span>
                    )}
                    {isCorrect && streak >= 3 && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-1"
                        style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                      >
                        <Flame className="h-3 w-3" aria-hidden="true" />
                        {streak} in a row
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleNext}
                    className="btn-cta group inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                  >
                    {idx + 1 >= queue.length ? 'View Summary' : 'Next Question'}
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </button>
                </div>

                {!isCorrect && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                    <span style={{ color: 'var(--text-muted)' }}>Why missed?</span>
                    {MISTAKE_TAGS.map((tag) => {
                      const selected = activeTag === tag;
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            setActiveTag(tag);
                            tagMistake(currentQ.id, tag);
                          }}
                          className="rounded-full border px-2.5 py-0.5 font-semibold transition-colors"
                          style={{
                            borderColor: selected ? 'var(--accent)' : 'var(--border)',
                            backgroundColor: selected ? 'var(--accent-bg)' : 'var(--surface)',
                            color: selected ? 'var(--accent)' : 'var(--text-secondary)',
                          }}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                )}

                {(currentQ.shortcut || currentQ.sol) && (
                  <div className="space-y-2">
                    <SolutionCard sol={currentQ.sol} shortcut={currentQ.shortcut} />
                    <input
                      type="text"
                      maxLength={240}
                      aria-label="Personal note for this question"
                      placeholder={currentQ.qNum ? `Book Q${currentQ.qNum} note, page or trick…` : 'Quick trick or note…'}
                      value={questionNotes[currentQ.id] ?? ''}
                      onChange={(e) => setQuestionNote(currentQ.id, e.target.value)}
                      className="input-studio w-full px-3 py-2 text-xs"
                    />
                  </div>
                )}
              </div>
            )}
          </section>
        </main>

        {/* Sticky Slim Rhythm Rail (always visible even when solutions expand) */}
        {recentDots.length > 0 && (
          <footer
            className="sticky bottom-0 z-10 flex items-center justify-center gap-1.5 border-t px-4 py-2"
            style={{
              borderColor: 'var(--border)',
              backgroundColor: 'var(--bg)',
              backdropFilter: 'blur(8px)',
            }}
            aria-label={`Last ${recentDots.length} answers in this session`}
          >
            {recentDots.map((r, di) => (
              <span
                key={di}
                className="h-2 w-2 rounded-full transition-transform"
                title={`${r.correct ? 'Right' : 'Wrong'} · ${r.sec.toFixed(1)}s`}
                style={{
                  backgroundColor: !r.correct ? 'var(--danger)' : r.sec <= 25 ? 'var(--success)' : 'var(--accent)',
                  opacity: di === recentDots.length - 1 ? 1 : 0.72,
                  transform: di === recentDots.length - 1 ? 'scale(1.25)' : 'scale(1)',
                }}
              />
            ))}
            {bestStreak >= 2 && (
              <span className="ml-2 text-[10.5px] font-semibold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                Best {bestStreak}
              </span>
            )}
          </footer>
        )}
        <RoughSheet
          open={roughOpen}
          onClose={() => setRoughOpen(false)}
          contextLabel={currentQ.topic}
        />
      </div>
    );
  }

  // ---------------- CHAPTER LAUNCH VIEW (RESUME UNSOLVED OR PICK TYPE) ----------------
  if (!active && pendingChapter) {
    const chItems = pendingChapter.items;
    const chSolved = chItems.filter((qItem) => Boolean(solvedById[String(qItem.id)])).length;
    const chRemaining = Math.max(0, chItems.length - chSolved);
    const chPct = Math.round((chSolved / Math.max(1, chItems.length)) * 100);

    let lastSolvedIdx = -1;
    for (let i = 0; i < chItems.length; i++) {
      if (solvedById[String(chItems[i].id)]) lastSolvedIdx = i;
    }
    const nextUnsolved =
      chItems.slice(lastSolvedIdx + 1).find((x) => !solvedById[String(x.id)]) ??
      chItems.find((x) => !solvedById[String(x.id)]) ??
      chItems[0];

    const typeMap = new Map<string, { pattern: string; items: PracticeQuestion[]; solved: number; wrong: number; stage: number }>();
    for (const qItem of chItems) {
      const pat = qItem.pattern || 'General';
      const cur = typeMap.get(pat);
      const rec = solvedById[String(qItem.id)];
      const done = Boolean(rec);
      const isWrong = Boolean(rec && (rec.ok === false || rec.ok === 0 || rec.needFix));
      if (cur) {
        cur.items.push(qItem);
        if (done) cur.solved += 1;
        if (isWrong) cur.wrong += 1;
      } else {
        typeMap.set(pat, {
          pattern: pat,
          items: [qItem],
          solved: done ? 1 : 0,
          wrong: isWrong ? 1 : 0,
          stage: getPatternStageIndex(pat) ?? 999,
        });
      }
    }
    const types = Array.from(typeMap.values()).sort((a, b) => a.stage - b.stage);

    return (
      <div className="page-enter mx-auto max-w-4xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setPendingChapter(null)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold transition-colors hover:text-[var(--accent)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            All Chapters
          </button>
          <span className="tabular-nums text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            {chSolved}/{chItems.length} solved ({chPct}%)
          </span>
        </div>

        {/* Hero Resume Unsolved Card */}
        <section
          data-spotlight
          className="studio-card hero-surface studio-spotlight relative overflow-hidden p-5 pl-6 sm:p-6 sm:pl-7"
        >
          <span
            className="pointer-events-none absolute bottom-4 left-0 top-4 w-[3.5px] rounded-r-full"
            style={{ backgroundColor: 'var(--accent)' }}
            aria-hidden="true"
          />
          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--accent)' }}>
                {pendingChapter.subject} · {types.length} types
              </div>
              <h1 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">
                {pendingChapter.topic}
              </h1>
              <p className="mt-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                {chSolved === 0
                  ? `Ready to start from Q1 (${chItems.length} questions)`
                  : chRemaining > 0
                    ? `Resume unsolved: Q${nextUnsolved.qNum ?? ''}${nextUnsolved.pattern ? ` · ${nextUnsolved.pattern}` : ''} (${chRemaining} left)`
                    : `All ${chItems.length} solved — practice again anytime`}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = Math.round(Number(jumpQInput));
                  if (!Number.isFinite(n) || n < 1 || n > chItems.length) return;
                  const targetIdx = chItems.findIndex((x) => x.qNum === n);
                  const sliced = targetIdx >= 0 ? chItems.slice(targetIdx) : chItems.slice(n - 1);
                  const pc = pendingChapter;
                  setJumpQInput('');
                  setPendingChapter(null);
                  setSessionLabel(pc.label);
                  setSessionChapterItems(pc.items);
                  setTypeFilter(sliced[0]?.pattern || '');
                  setQueue(sliced);
                  setIdx(0);
                  setPicked(null);
                  setActiveTag(null);
                  setShowHint(false);
                  setEliminatedOpts([]);
                  setElapsed(0);
                  setResults([]);
                  setStreak(0);
                  setBestStreak(0);
                  setSummaryOpen(false);
                  setActive(true);
                }}
                className="inline-flex items-center gap-1 rounded-xl border px-2 py-1"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
              >
                <input
                  type="number"
                  min={1}
                  max={chItems.length}
                  placeholder={`Q1–${chItems.length}`}
                  aria-label="Jump to book question number"
                  value={jumpQInput}
                  onChange={(e) => setJumpQInput(e.target.value)}
                  className="no-spinner w-16 bg-transparent px-1 py-1 font-mono text-xs tabular-nums outline-none"
                  style={{ color: 'var(--text)' }}
                />
                <button
                  type="submit"
                  className="btn-subtle rounded-lg px-2 py-1 text-[11px] font-semibold"
                >
                  Go
                </button>
              </form>
              <button
                type="button"
                onClick={() => {
                  const pc = pendingChapter;
                  setPendingChapter(null);
                  beginQueue(
                    pc.label,
                    pc.items,
                    pc.items,
                    '',
                    { subject: pc.subject, quantBook: pc.book, topic: pc.topic },
                    pc.items
                  );
                }}
                className="btn-cta inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                {chSolved > 0 && chRemaining > 0 ? 'Resume Unsolved' : 'Start Chapter'}
              </button>
            </div>
          </div>
          <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{
                width: `${chPct}%`,
                background: 'linear-gradient(90deg, var(--accent), var(--success))',
              }}
            />
          </div>
        </section>

        {/* Pick a Specific Type */}
        <section className="studio-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5 sm:px-6">
            <div>
              <h2 className="text-[14.5px] font-bold">Or pick a specific type</h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Practice stays distraction-free inside Zen mode — stop anytime for summary.
              </p>
            </div>
          </div>
          <div className="divide-y divide-[var(--border)]">
            {types.map((t) => {
              const tPct = Math.round((t.solved / Math.max(1, t.items.length)) * 100);
              const tDone = t.solved >= t.items.length;
              const tWrongItems = t.items.filter((qItem) => {
                const rec = solvedById[String(qItem.id)];
                return rec && (rec.ok === false || rec.ok === 0 || rec.needFix);
              });
              const launchThisType = () => {
                const pc = pendingChapter;
                setPendingChapter(null);
                beginQueue(
                  pc.label,
                  t.items,
                  pc.items,
                  t.pattern,
                  { subject: pc.subject, quantBook: pc.book, topic: pc.topic },
                  pc.items
                );
              };
              return (
                <div
                  key={t.pattern}
                  onClick={launchThisType}
                  className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-[var(--surface-hover)] sm:flex-nowrap sm:px-6"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-semibold leading-snug">{t.pattern}</span>
                      {tDone && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold"
                          style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                        >
                          Done ✓
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="h-1 w-24 overflow-hidden rounded-full sm:w-36" style={{ backgroundColor: 'var(--surface-2)' }}>
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${tPct}%`,
                            backgroundColor: tDone ? 'var(--success)' : 'var(--accent)',
                          }}
                        />
                      </div>
                      <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {t.solved}/{t.items.length}
                        {t.items[0]?.qNum && t.items[t.items.length - 1]?.qNum
                          ? ` · Q${t.items[0].qNum}–${t.items[t.items.length - 1].qNum}`
                          : ''}
                      </span>
                      {t.wrong > 0 && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums"
                          style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                        >
                          {t.wrong} wrong
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {tWrongItems.length > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const pc = pendingChapter;
                          setPendingChapter(null);
                          setSessionLabel(`${pc.label} · Wrong`);
                          setSessionChapterItems(pc.items);
                          setTypeFilter(t.pattern);
                          setQueue(tWrongItems);
                          setIdx(0);
                          setPicked(null);
                          setActiveTag(null);
                          setShowHint(false);
                          setEliminatedOpts([]);
                          setElapsed(0);
                          setResults([]);
                          setStreak(0);
                          setBestStreak(0);
                          setSummaryOpen(false);
                          setActive(true);
                        }}
                        className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-opacity hover:opacity-85"
                        style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                      >
                        Retry {tWrongItems.length}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        launchThisType();
                      }}
                      className={`${!tDone && t.solved > 0 ? 'btn-cta' : 'btn-subtle'} shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-semibold`}
                    >
                      {tDone ? 'Revise' : t.solved > 0 ? 'Resume' : 'Start'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    );
  }

  // ---------------- SETUP VIEW ----------------
  const allSubjectItems = chapters.flatMap((c) => c.items);

  return (
    <div className="page-enter space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {(() => {
            const subTotal = chapters.reduce((s, c) => s + c.total, 0);
            const subSolved = chapters.reduce((s, c) => s + Math.min(c.solved, c.total), 0);
            const subPct = subTotal > 0 ? Math.round((subSolved / subTotal) * 100) : 0;
            const ringR = 14;
            const ringC = 2 * Math.PI * ringR;
            return subTotal > 0 ? (
              <svg
                width="36"
                height="36"
                viewBox="0 0 36 36"
                aria-label={`${subject}: ${subPct}% solved (${subSolved} of ${subTotal})`}
                className="shrink-0"
              >
                <circle cx="18" cy="18" r={ringR} fill="none" stroke="var(--surface-2)" strokeWidth="3.5" />
                <circle
                  cx="18"
                  cy="18"
                  r={ringR}
                  fill="none"
                  stroke={subPct >= 80 ? 'var(--success)' : 'var(--accent)'}
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeDasharray={ringC}
                  strokeDashoffset={ringC * (1 - subPct / 100)}
                  transform="rotate(-90 18 18)"
                />
                <text x="18" y="21.2" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--text)">
                  {subPct}%
                </text>
              </svg>
            ) : null;
          })()}
          <div>
            <h1 className="text-xl font-bold tracking-tight">Topic Practice</h1>
            <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
              Pick a subject and chapter to start a calm, focused set.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={loadingTopic !== null || (isPinnacle && allSubjectItems.length === 0) || (!isPinnacle && chapters.length === 0)}
          onClick={() => {
            if (isPinnacle) {
              startSession(`${subject} Mix`, allSubjectItems);
            } else if (chapters[0]) {
              void startRemoteChapter(subject, chapters[0].topic, subject === 'Quant' ? 'aditya' : undefined, '', true);
            }
          }}
          className="btn-cta inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-40"
        >
          {loadingTopic ? `Loading ${loadingTopic}…` : 'Start Practice'}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* 1-Tap Continue Where You Left Off */}
      {chapterResume && (
        <div className="studio-card relative flex flex-wrap items-center justify-between gap-3 overflow-hidden px-4 py-3 pl-5">
          <span
            className="pointer-events-none absolute bottom-2.5 left-0 top-2.5 w-[3.5px] rounded-r-full"
            style={{ backgroundColor: 'var(--accent)' }}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
              Continue where you left off
            </div>
            <div className="truncate text-[13.5px] font-semibold">
              {chapterResume.subject === 'Quant' ? (
                chapterResume.quantBook === 'pinnacle' ? (
                  `Pinnacle · ${chapterResume.topic}`
                ) : (
                  <>
                    <span className="cgl-pyq">CGL PYQ</span> · {chapterResume.topic}
                  </>
                )
              ) : (
                `${chapterResume.subject} · ${chapterResume.topic}`
              )}
              {chapterResume.pattern ? ` · ${chapterResume.pattern}` : ''}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {chapterResume.quantBook !== 'pinnacle' && (
              <button
                type="button"
                disabled={loadingTopic !== null}
                onClick={() => {
                  const r = chapterResume;
                  setSubject(r.subject);
                  if (r.subject === 'Quant' && r.quantBook) setQuantBook(r.quantBook);
                  void startRemoteChapter(r.subject, r.topic, r.quantBook, '', true);
                }}
                className="btn-subtle rounded-xl px-3 py-2 text-xs font-semibold"
              >
                Pick Type
              </button>
            )}
            <button
              type="button"
              disabled={loadingTopic !== null}
              onClick={() => {
                const r = chapterResume;
                setSubject(r.subject);
                if (r.subject === 'Quant' && r.quantBook) setQuantBook(r.quantBook);
                if (r.subject === 'Quant' && r.quantBook === 'pinnacle') {
                  void queryClient.fetchQuery({ queryKey: ['bank-pinnacle'], queryFn: loadPinnacleBank, staleTime: Infinity }).then((pin) => {
                    const qs = pin.questions
                      .filter((x) => x.topic.toLowerCase() === r.topic.toLowerCase())
                      .map<PracticeQuestion>((x) => ({
                        id: x.id,
                        subject: 'Quant',
                        topic: x.topic,
                        ch: x.ch,
                        qNum: x.qNum,
                        year: x.year,
                        shift: x.shift,
                        q: x.q,
                        opts: x.opts,
                        ans: x.ans,
                        sol: x.sol,
                        shortcut: x.shortcut,
                      }));
                    if (qs.length) startSession(r.topic, qs, r.topic);
                  });
                } else {
                  void startRemoteChapter(r.subject, r.topic, r.quantBook, r.pattern || '');
                }
              }}
              className="btn-cta inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Resume
            </button>
          </div>
        </div>
      )}

      {/* Compact Multi-Subject Syllabus Progress Strip */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {SUBJECTS.map((s) => {
          const solved = Object.entries(solvedById).filter(
            ([id, r]) => !id.startsWith('pin_') && String(r?.subject ?? '').toLowerCase() === (s.id === 'GS' ? 'gs' : s.id.toLowerCase())
          ).length;
          const totalRaw = s.id === 'Quant'
            ? adityaTotalQs
            : Object.values(allCounts?.[s.id] ?? {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
          const pct = totalRaw > 0 ? Math.min(100, Math.round((solved / totalRaw) * 100)) : 0;
          const active = subject === s.id;
          return (
            <button
              key={`strip-${s.id}`}
              type="button"
              onClick={() => {
                setSubject(s.id);
                setChapterQuery('');
                setShowAllChapters(false);
              }}
              className="studio-subcard px-3 py-2 text-left transition-colors hover:bg-[var(--surface-hover)]"
              style={active ? { borderColor: 'var(--accent)' } : undefined}
            >
              <div className="flex items-center justify-between gap-1 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--text)' }}>
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} aria-hidden="true" />
                  {s.id}
                </span>
                <span className="tabular-nums font-mono text-[10px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  {totalRaw > 0 ? `${pct}%` : `${solved}`}
                </span>
              </div>
              <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                <div
                  className="h-full rounded-full transition-[width] duration-500"
                  style={{ width: `${Math.max(solved > 0 ? 4 : 0, pct)}%`, backgroundColor: s.color }}
                />
              </div>
              <div className="tabular-nums mt-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {solved}{totalRaw > 0 ? ` / ${totalRaw}` : ''} solved
              </div>
            </button>
          );
        })}
      </div>

      <section className="studio-card space-y-4 p-4 sm:p-5">
        {/* Subject Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Subject">
            {SUBJECTS.map((s) => {
              const on = subject === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => {
                    setSubject(s.id);
                    setChapterQuery('');
                    setShowAllChapters(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors"
                  style={{
                    backgroundColor: on ? 'var(--cta-bg)' : 'var(--bg)',
                    color: on ? 'var(--cta-ink)' : 'var(--text-secondary)',
                    borderColor: on ? 'transparent' : 'var(--border)',
                  }}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: s.color }}
                    aria-hidden="true"
                  />
                  {s.id}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex rounded-lg border p-0.5"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
              role="group"
              aria-label="Queue order mode"
            >
              {([
                ['unseen', 'Unseen'],
                ['serial', 'Serial'],
                ['wrong', 'Wrong'],
              ] as const).map(([m, label]) => {
                const on = queueMode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setQueueMode(m)}
                    className="touch-seg rounded-md px-2.5 py-1 text-[11.5px] font-semibold transition-colors"
                    style={{
                      backgroundColor: on ? 'var(--surface)' : 'transparent',
                      color: on ? 'var(--text)' : 'var(--text-secondary)',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Quant Book Selector */}
        {subject === 'Quant' && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="inline-flex rounded-xl border p-1"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
              role="tablist"
              aria-label="Quant book"
            >
              <button
                type="button"
                role="tab"
                aria-selected={quantBook === 'aditya'}
                onClick={() => {
                  setQuantBook('aditya');
                  setChapterQuery('');
                  setShowAllChapters(false);
                  setLoadErr(null);
                }}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold tabular-nums"
                style={{
                  backgroundColor: quantBook === 'aditya' ? 'var(--surface)' : 'transparent',
                  color: quantBook === 'aditya' ? 'var(--text)' : 'var(--text-secondary)',
                }}
              >
                <span className="cgl-pyq">CGL PYQ</span> ({adityaTotalQs.toLocaleString()})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={quantBook === 'pinnacle'}
                onClick={() => {
                  setQuantBook('pinnacle');
                  setChapterQuery('');
                  setShowAllChapters(false);
                  setLoadErr(null);
                }}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold tabular-nums"
                style={{
                  backgroundColor: quantBook === 'pinnacle' ? 'var(--surface)' : 'transparent',
                  color: quantBook === 'pinnacle' ? 'var(--text)' : 'var(--text-secondary)',
                }}
              >
                Pinnacle (1,190)
              </button>
            </div>
            <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              {quantBook === 'aditya'
                ? '26 chapters · Type-wise SSC CGL PYQs'
                : '24 chapters · Variety Qs · Offline-ready'}
            </span>
          </div>
        )}

        {subject === 'Quant' && quantAnalytics.total >= 2 && (
          <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)] text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3.5 py-2.5">
              <span className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                Quant speed &amp; accuracy matrix
              </span>
              <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Tier-1 target ref: 36s/Q
              </span>
            </div>
            <div className="grid grid-cols-2 divide-x divide-[var(--border)]">
              <div className="px-3.5 py-2.5">
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Arithmetic ({quantAnalytics.arith.count} Qs)</div>
                <div className="tabular-nums mt-0.5 text-sm font-bold">
                  {quantAnalytics.arith.acc}% acc · <span style={{ color: quantAnalytics.arith.avgSec > 42 ? 'var(--warning)' : 'var(--success)' }}>{quantAnalytics.arith.avgSec}s/Q</span>
                </div>
              </div>
              <div className="px-3.5 py-2.5">
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Advance Maths ({quantAnalytics.adv.count} Qs)</div>
                <div className="tabular-nums mt-0.5 text-sm font-bold">
                  {quantAnalytics.adv.acc}% acc · <span style={{ color: quantAnalytics.adv.avgSec > 42 ? 'var(--warning)' : 'var(--success)' }}>{quantAnalytics.adv.avgSec}s/Q</span>
                </div>
              </div>
            </div>
            {(quantAnalytics.slowChapters.length > 0 || quantAnalytics.weakTypes.length > 0) && (
              <div className="space-y-1.5 border-t border-[var(--border)] px-3.5 py-2.5">
                {quantAnalytics.slowChapters.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Slowest:</span>
                    {quantAnalytics.slowChapters.map((c) => (
                      <button
                        key={c.topic}
                        type="button"
                        disabled={loadingTopic !== null}
                        onClick={() => void startRemoteChapter('Quant', c.topic, 'aditya', '', true)}
                        className="btn-subtle tabular-nums rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                      >
                        {c.topic} · {c.avgSec}s ({c.acc}%)
                      </button>
                    ))}
                  </div>
                )}
                {quantAnalytics.weakTypes.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Weakest types:</span>
                    {quantAnalytics.weakTypes.map((t) => (
                      <button
                        key={`${t.topic}-${t.pid}`}
                        type="button"
                        disabled={loadingTopic !== null}
                        onClick={() => void startRemoteChapter('Quant', t.topic, 'aditya', t.pid)}
                        className="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums transition-colors hover:brightness-110"
                        style={{ borderColor: 'var(--danger-border)', color: 'var(--danger)', backgroundColor: 'var(--danger-bg)' }}
                        title={`Drill weak type: ${humanizeTypeLabel(t.topic, t.pid)}`}
                      >
                        {humanizeTypeLabel(t.topic, t.pid)} ({t.acc}%)
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {loadErr && (
          <div
            className="rounded-xl border px-3.5 py-2.5 text-xs"
            style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
            role="alert"
          >
            {loadErr}
          </div>
        )}

        {/* Search & Mastery Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
              style={{ color: 'var(--text-muted)' }}
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Filter chapters"
              placeholder="Filter chapters…"
              value={chapterQuery}
              onChange={(e) => setChapterQuery(e.target.value)}
              className="input-studio w-full py-2 pl-9 pr-3 text-xs"
            />
          </div>
          <div
            className="inline-flex rounded-lg border p-0.5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
            role="group"
            aria-label="Chapter mastery filter"
          >
            {([
              ['all', 'All', chapters.length],
              ['active', 'In Progress', chapters.filter((c) => {
                const p = c.total > 0 ? (c.solved / c.total) * 100 : 0;
                return c.solved > 0 && p < 80;
              }).length],
              ['mastered', 'Mastered', chapters.filter((c) => (c.total > 0 ? (c.solved / c.total) * 100 : 0) >= 80).length],
              ['untouched', 'New', chapters.filter((c) => c.solved === 0).length],
            ] as const).map(([m, lbl, cnt]) => (
              <button
                key={m}
                type="button"
                onClick={() => setMasteryFilter(m)}
                className="tabular-nums rounded-md px-2 py-1 text-[11px] font-semibold"
                style={{
                  backgroundColor: masteryFilter === m ? 'var(--surface)' : 'transparent',
                  color: masteryFilter === m ? 'var(--text)' : 'var(--text-secondary)',
                }}
              >
                {lbl} ({cnt})
              </button>
            ))}
          </div>
        </div>

        {/* Chapter Grid */}
        {isLoading ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="skeleton h-20" />
            ))}
          </div>
        ) : remoteError ? (
          <p className="py-6 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            Could not reach online question bank right now. Try Pinnacle (offline-ready) or reload.
          </p>
        ) : visibleChapters.length === 0 ? (
          <div className="space-y-2.5 py-8 text-center">
            <div
              className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-2xl border"
              style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
              aria-hidden="true"
            >
              <Search className="h-5 w-5" />
            </div>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              No matching chapters found.
            </p>
            <button
              type="button"
              onClick={() => {
                setChapterQuery('');
                setMasteryFilter('all');
                setShowAllChapters(true);
              }}
              className="btn-subtle rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <>
            <div className={`-mx-4 overflow-hidden border-t border-[var(--border)] sm:-mx-5 ${chapters.length > 8 && !chapterQuery.trim() ? '' : '-mb-4 sm:-mb-5'}`}>
              <div className="grid-stagger -mb-px -mr-px grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
                {visibleChapters.map((ch) => {
                  const pct = Math.round((ch.solved / Math.max(1, ch.total)) * 100);
                  const busy = loadingTopic === ch.topic;
                  return (
                    <button
                      key={ch.key}
                      type="button"
                      disabled={loadingTopic !== null}
                      onClick={() => {
                        if (ch.remoteSubject) {
                          void startRemoteChapter(ch.remoteSubject, ch.topic, ch.remoteSubject === 'Quant' ? 'aditya' : undefined, '', true);
                        } else {
                          startSession(ch.topic, ch.items, ch.topic);
                        }
                      }}
                      className="group flex flex-col justify-between border-b border-r border-[var(--border)] p-4 text-left transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-60"
                      style={busy ? { backgroundColor: 'var(--accent-bg)' } : undefined}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="line-clamp-2 text-[13px] font-semibold leading-snug">
                          {ch.topic}
                        </span>
                        <span
                          className="tabular-nums inline-flex shrink-0 items-center gap-1 text-[11px] font-medium"
                          style={{ color: busy ? 'var(--accent)' : 'var(--text-muted)' }}
                        >
                          {busy ? 'Loading…' : ch.total}
                          {!busy && (
                            <span
                              className="opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100"
                              aria-hidden="true"
                            >
                              →
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="mt-3">
                        <div className="mb-1 flex justify-between text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          <span>{ch.solved > 0 ? `${ch.solved} solved` : 'Not started'}</span>
                          <span>{ch.solved > 0 ? `${pct}%` : ''}</span>
                        </div>
                        <div className="h-1 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${pct}%`, backgroundColor: 'var(--accent)' }}
                          />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {chapters.length > 8 && !chapterQuery.trim() && (
              <div className="border-t border-[var(--border)] pt-3">
                <button
                  type="button"
                  onClick={() => setShowAllChapters((v) => !v)}
                  className="btn-subtle rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  {showAllChapters ? 'Show fewer chapters' : `Show all ${chapters.length} chapters`}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
