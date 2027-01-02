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
  UserPlus,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  ADITYA_CHAPTERS,
  PYQ_2025_26_TOTAL,
  type PracticeQuestion,
  type PracticeSubject,
  type QuantBook,
  fetchAllBankCounts,
  fetchTopicQuestions,
  getPatternStageIndex,
  getPrefetchedQuantChapter,
  loadPinnacleBank,
  loadPyq202526Bank,
} from '@/lib/banks';
import { hapticTap } from '@/lib/appRefresh';
import { renderMathText } from '@/lib/mathFormat';
import { SolutionCard } from '@/components/SolutionCard';
import { RoughSheet } from '@/components/RoughSheet';
import { LiquidHeart } from '@/components/LiquidHeart';
import { ReportQuestionButton, ReportedQuestionsPill } from '@/components/ReportQuestionButton';
import { useOnlineFriendsStore } from '@/lib/friendInvites';
import { QUANT_PHASES } from '@/lib/quantPlan';
import { useWakeLock } from '@/hooks/useWakeLock';
import { type MistakeTag } from '@/lib/types';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';

const EMPTY_FRIENDS: ReadonlyArray<{ userId: string; name: string; addedAt: number }> = [];

const MISTAKE_TAGS: MistakeTag[] = ['Silly', 'Formula', 'Concept', 'Time'];

const SUBJECTS: Array<{ id: PracticeSubject; color: string }> = [
  { id: 'Quant', color: 'var(--accent)' },
  { id: 'Reasoning', color: '#8b5cf6' },
  { id: 'English', color: '#0ea5e9' },
  { id: 'GS', color: '#10b981' },
  { id: 'Computer', color: '#f59e0b' },
];

const OPTION_KEYS = ['A', 'B', 'C', 'D'];
function slugifyType(raw: string): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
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
    quantBook = 'pyq2526',
    setQuantBook,
    chapterResume,
    setChapterResume,
    recordAnswer,
    recordTypeSrsBatch,
    tagMistake,
    setQuestionNote,
    toggleStarId,
  } = useAppStore(
    useShallow((s) => ({ solvedById: s.solvedById, starredIds: s.starredIds, questionNotes: s.questionNotes, quantBook: s.quantBook, setQuantBook: s.setQuantBook, chapterResume: s.chapterResume, setChapterResume: s.setChapterResume, recordAnswer: s.recordAnswer, recordTypeSrsBatch: s.recordTypeSrsBatch, tagMistake: s.tagMistake, setQuestionNote: s.setQuestionNote, toggleStarId: s.toggleStarId })),
  );

  const [subject, setSubject] = useState<PracticeSubject>('Quant');
  const [chapterQuery, setChapterQuery] = useState('');
  const [showAllChapters, setShowAllChapters] = useState(false);
  const [masteryFilter, setMasteryFilter] = useState<'all' | 'active' | 'mastered' | 'untouched'>('all');
  const [quantSort, setQuantSort] = useState<'roadmap' | 'alpha'>('roadmap');
  const [queueMode, setQueueMode] = useState<'unseen' | 'serial' | 'wrong'>('unseen');
  const [loadingTopic, setLoadingTopic] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [activeTag, setActiveTag] = useState<MistakeTag | null>(null);
  const [jumpQInput, setJumpQInput] = useState('');
  const [typeSearch, setTypeSearch] = useState('');
  const deepLinkHandledRef = useRef<string>('');
  const optPressTimerRef = useRef<number | null>(null);
  const optPressFiredRef = useRef(false);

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
  const [inviteMenuOpen, setInviteMenuOpen] = useState(false);
  const [externalInvite, setExternalInvite] = useState<{ seq: number; userId: string; name: string } | null>(null);
  const session = useAppStore((s) => s.session);
  const favoriteFriendsRaw = useAppStore((s) => s.favoriteFriends);
  const favoriteFriends = favoriteFriendsRaw ?? EMPTY_FRIENDS;
  const onlineById = useOnlineFriendsStore((s) => s.onlineById);
  // Strictly friends-only direct invite list (no strangers from public lobby!)
  const invitableFriends = useMemo(() => {
    const myId = session?.userId ?? '';
    return favoriteFriends
      .filter((f) => f?.userId && f.userId !== myId)
      .map((f) => ({
        userId: f.userId,
        name: f.name,
        online: Boolean(onlineById[f.userId]),
        fav: true,
      }))
      .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
  }, [favoriteFriends, onlineById, session?.userId]);
  const [eliminatedOpts, setEliminatedOpts] = useState<number[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const [results, setResults] = useState<SessionResult[]>([]);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [summaryOpen, setSummaryOpen] = useState(false);

  // Keep phone/tablet screen awake inside active Zen Practice
  useWakeLock(active && !summaryOpen);

  const qStartRef = useRef<number>(Date.now());
  const preSessionSolvedCountRef = useRef<number>(0);

  const isPinnacle = subject === 'Quant' && quantBook === 'pinnacle';
  const isPyq2526 = subject === 'Quant' && quantBook === 'pyq2526';
  const isAditya = subject === 'Quant' && quantBook === 'aditya';
  const [pyqYearFilter, setPyqYearFilter] = useState<'all' | '2026' | '2025'>('all');
  const [shiftPickerOpen, setShiftPickerOpen] = useState(false);

  const { data: pinnacle, isLoading: loadingPin } = useQuery({
    queryKey: ['bank-pinnacle'],
    queryFn: loadPinnacleBank,
    enabled: isPinnacle,
    staleTime: Infinity,
  });

  const { data: pyq2526, isLoading: loadingPyq2526 } = useQuery({
    queryKey: ['bank-pyq2526'],
    queryFn: loadPyq202526Bank,
    enabled: isPyq2526,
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
      const next = (Date.now() - qStartRef.current) / 1000;
      setElapsed((prev) => (Math.floor(next) === Math.floor(prev) ? prev : next));
    }, 500);
    return () => window.clearInterval(id);
  }, [active, summaryOpen, idx, picked]);

  const currentQ = active && !summaryOpen ? queue[idx] : undefined;

  // Keyboard shortcuts: 1-4 / A-D select, Enter/N next, H hint, S star (disabled while Rough Sheet is open)
  useEffect(() => {
    if (!active || summaryOpen || !currentQ) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || el?.isContentEditable) return;
      const k = e.key.toLowerCase();
      if (k === 'r' && !el?.closest?.('[role="dialog"]:not([data-no-stack-recede])')) {
        e.preventDefault();
        setRoughOpen((v) => !v);
        return;
      }
      if (roughOpen) return;
      if (el?.closest?.('[role="dialog"]')) return;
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
          img: currentQ.img,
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

  // Pre-count solved entries by subject+topic (exclude Pinnacle & standalone 25-26 PYQ packs)
  const solvedBySubjectTopic = useMemo(() => {
    const map = new Map<string, number>();
    for (const [id, rec] of Object.entries(solvedById)) {
      if (id.startsWith('pin_') || id.startsWith('PYQ2526-')) continue;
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

  // Available chapters for setup grid
  const chapters = useMemo(() => {
    const q = chapterQuery.trim().toLowerCase();
    const roadmapIdx = new Map(QUANT_PHASES.flatMap((p) => p.chapters).map((t, i) => [t.toLowerCase(), i]));
    const sortQuant = <T extends { topic: string }>(a: T, b: T) => {
      if (quantSort === 'roadmap') {
        const ia = roadmapIdx.get(a.topic.toLowerCase()) ?? Number.MAX_SAFE_INTEGER;
        const ib = roadmapIdx.get(b.topic.toLowerCase()) ?? Number.MAX_SAFE_INTEGER;
        if (ia !== ib) return ia - ib;
      }
      return a.topic.localeCompare(b.topic, 'en', { sensitivity: 'base' });
    };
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
      }).sort(sortQuant);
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
      }).sort(sortQuant);
      return q ? list.filter((c) => c.topic.toLowerCase().includes(q)) : list;
    }

    if (isPyq2526 && pyq2526) {
      const yr = pyqYearFilter;
      const list = pyq2526.chapters.map((c) => {
        const qs = pyq2526.questions.filter(
          (x) => x.topic === c.topic && (yr === 'all' || String(x.year) === yr)
        );
        const solved = qs.filter((x) => Boolean(solvedById[x.id])).length;
        return {
          key: `p2526-${c.ch}-${yr}`,
          topic: c.topic,
          total: qs.length,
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
            pattern: x.shift || undefined,
            q: x.q,
            img: x.img,
            opts: x.opts,
            ans: x.ans,
            sol: x.sol,
            shortcut: x.shortcut,
          })),
        };
      }).filter((c) => c.total > 0).sort(sortQuant);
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
      .sort((a, b) => a.topic.localeCompare(b.topic, 'en', { sensitivity: 'base' }));
    return q ? list.filter((c) => c.topic.toLowerCase().includes(q)) : list;
  }, [subject, isAditya, isPinnacle, isPyq2526, pinnacle, pyq2526, pyqYearFilter, adityaCounts, allCounts, solvedBySubjectTopic, chapterQuery, solvedById, quantSort]);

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

  const visibleChapters =
    showAllChapters || chapterQuery.trim() || masteryFilter !== 'all' || filteredChapters.length <= 16
      ? filteredChapters
      : filteredChapters.slice(0, 12);
  const isLoading = isPinnacle ? loadingPin : isPyq2526 ? loadingPyq2526 : isAditya ? false : loadingCounts;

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
    const chapterAll = fullChapterForAdvance ?? poolOverride ?? effectivePool;
    preSessionSolvedCountRef.current = chapterAll.filter((x) => Boolean(solvedById[String(x.id)])).length;
    setTypeSearch('');
    setSessionLabel(label);
    setSessionChapterItems(chapterAll);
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

  function startSession(label: string, items: PracticeQuestion[], resumeTopic?: string, resumeBook?: QuantBook) {
    setLoadErr(null);
    beginQueue(
      label,
      items,
      [],
      '',
      resumeTopic ? { subject, quantBook: subject === 'Quant' ? resumeBook ?? quantBook : undefined, topic: resumeTopic } : undefined
    );
  }

  function launchQuantBookChapter(topic: string, targetBook: QuantBook, pattern = '', showChooser = false, keepPatternLocked = false) {
    setSubject('Quant');
    setQuantBook(targetBook);
    if (targetBook === 'pinnacle') {
      void queryClient.fetchQuery({ queryKey: ['bank-pinnacle'], queryFn: loadPinnacleBank, staleTime: Infinity }).then((pin) => {
        const qs = pin.questions
          .filter((x) => x.topic.toLowerCase() === topic.toLowerCase())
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
        if (qs.length) startSession(topic, qs, topic, 'pinnacle');
      });
    } else if (targetBook === 'pyq2526') {
      void queryClient.fetchQuery({ queryKey: ['bank-pyq2526'], queryFn: loadPyq202526Bank, staleTime: Infinity }).then((pack) => {
        const qs = pack.questions
          .filter((x) => x.topic.toLowerCase() === topic.toLowerCase())
          .map<PracticeQuestion>((x) => ({
            id: x.id,
            subject: 'Quant',
            topic: x.topic,
            ch: x.ch,
            qNum: x.qNum,
            year: x.year,
            shift: x.shift,
            pattern: x.shift || undefined,
            q: x.q,
            img: x.img,
            opts: x.opts,
            ans: x.ans,
            sol: x.sol,
            shortcut: x.shortcut,
          }));
        if (qs.length) startSession(`25-26 PYQ · ${topic}`, qs, topic, 'pyq2526');
      });
    } else {
      void startRemoteChapter('Quant', topic, 'aditya', pattern, showChooser, keepPatternLocked);
    }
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
        queryFn: () => {
          if (targetSubj === 'Quant') {
            const warm = getPrefetchedQuantChapter(topic);
            if (warm && warm.length > 0) return Promise.resolve(warm);
          }
          return fetchTopicQuestions(targetSubj, topic);
        },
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

  // Deep-link launcher: #/practice?subject=GS or #/practice?subject=Quant&topic=Percentage&book=aditya&pattern=Type%20I...
  useEffect(() => {
    const rawSubj = searchParams.get('subject');
    const tParam = searchParams.get('topic');
    const bParam = searchParams.get('book') as QuantBook | null;
    const pParam = searchParams.get('pattern') || '';
    const modeParam = searchParams.get('mode') || '';
    if (!rawSubj && !tParam && !modeParam) {
      deepLinkHandledRef.current = '';
      return;
    }
    const key = `${rawSubj ?? ''}|${tParam ?? ''}|${bParam ?? ''}|${pParam}|${modeParam}`;
    if (deepLinkHandledRef.current === key) return;
    deepLinkHandledRef.current = key;
    if (modeParam === 'sprint10') {
      setSubject('Quant');
      setQuantBook('pyq2526');
      setSearchParams({}, { replace: true });
      void loadPyq202526Bank().then((bank) => {
        const rows = bank.questions ?? [];
        const unsolved = rows.filter((q) => !solvedById[q.id]);
        const pool = unsolved.length >= 10 ? unsolved : rows;
        const picked = [...pool].sort(() => Math.random() - 0.5).slice(0, 10);
        if (picked.length > 0) {
          startSession(
            '5-Min Streak Saver',
            picked.map((q) => ({
              id: q.id,
              subject: 'Quant' as PracticeSubject,
              topic: q.topic,
              pattern: '2025–26 PYQ',
              q: q.q,
              opts: q.opts,
              ans: q.ans,
              sol: q.sol,
              shortcut: q.shortcut,
              img: q.img,
              examMeta: q.shift ? `${q.year} · ${q.shift}` : String(q.year),
            }))
          );
        }
      }).catch(() => {
        setLoadErr('Could not load 2025–26 PYQ bank for the 5-min sprint. Check your connection.');
      });
      return;
    }
    const sLow = String(rawSubj ?? '').trim().toLowerCase();
    const targetSubj: PracticeSubject =
      sLow === 'reasoning'
        ? 'Reasoning'
        : sLow === 'english'
          ? 'English'
          : sLow === 'gs' || sLow === 'ga' || sLow === 'general awareness'
            ? 'GS'
            : sLow === 'computer'
              ? 'Computer'
              : 'Quant';
    const effectiveBook: QuantBook | undefined =
      targetSubj === 'Quant'
        ? bParam === 'pinnacle' || bParam === 'aditya' || bParam === 'pyq2526'
          ? bParam
          : pParam
            ? 'aditya'
            : 'pyq2526'
        : undefined;
    setSubject(targetSubj);
    if (targetSubj === 'Quant' && effectiveBook) {
      setQuantBook(effectiveBook);
    }
    setSearchParams({}, { replace: true });
    if (!tParam) {
      setChapterQuery('');
      setMasteryFilter('all');
      setShowAllChapters(false);
      setPendingChapter(null);
      setActive(false);
      setSummaryOpen(false);
      return;
    }
    if (targetSubj === 'Quant' && effectiveBook) {
      launchQuantBookChapter(tParam, effectiveBook, pParam, !pParam, Boolean(pParam));
    } else {
      void startRemoteChapter(targetSubj, tParam, undefined, pParam, !pParam, Boolean(pParam));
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
    if (currentQ.subject === 'Quant' && currentQ.topic) {
      recordTypeSrsBatch([
        {
          subject: currentQ.subject,
          chapter: currentQ.topic,
          pattern: currentQ.pattern || currentQ.topic,
          outcome: correct ? 'correct' : 'wrong',
          sec,
          timed: false,
        },
      ]);
    }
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

  function handlePrev() {
    if (idx <= 0) return;
    setIdx((i) => Math.max(0, i - 1));
    setPicked(null);
    setActiveTag(null);
    setShowHint(false);
    setEliminatedOpts([]);
    setElapsed(0);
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

    // Check if this chapter just crossed the 80% auto-mastery threshold!
    const chTopic = sessionChapterItems[0]?.topic ?? '';
    const chSubj = sessionChapterItems[0]?.subject ?? '';
    const chTotalAll = sessionChapterItems.length;
    const chSolvedAll = sessionChapterItems.filter((x) => Boolean(solvedById[String(x.id)])).length;
    const crossedAutoMastery =
      chTotalAll >= 10 &&
      chSolvedAll / chTotalAll >= 0.8 &&
      preSessionSolvedCountRef.current / chTotalAll < 0.8;
    const roadmapOrder = QUANT_PHASES.flatMap((p) => p.chapters);
    const curRoadIdx = chSubj === 'Quant' ? roadmapOrder.indexOf(chTopic) : -1;
    const nextRoadmapChapter = curRoadIdx >= 0 ? roadmapOrder[curRoadIdx + 1] ?? null : null;

    return (
      <div className="page-enter mx-auto max-w-xl space-y-4">
        <div className="studio-card space-y-5 p-6 text-center">
          <div>
            <div className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
              Session complete · {sessionLabel}
            </div>
            <h1 className="mt-1 text-2xl font-medium tracking-tight tabular-nums">
              {acc >= 80 ? 'Sharp Work!' : acc >= 50 ? 'Solid Progress!' : 'Great Warm-Up!'}
            </h1>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              You solved {right} of {total} correctly ({acc}% accuracy).
            </p>
          </div>
          {crossedAutoMastery && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-left text-xs"
              style={{
                borderColor: 'var(--success-border)',
                backgroundColor: 'var(--success-bg)',
                color: 'var(--success)',
              }}
            >
              <div>
                <div className="font-semibold">{chTopic} auto-mastered! ({Math.round((chSolvedAll / chTotalAll) * 100)}%)</div>
                <div className="opacity-85">Roadmap updated automatically from solved questions.</div>
              </div>
              {nextRoadmapChapter && (
                <button
                  type="button"
                  onClick={() => {
                    setActive(false);
                    setSummaryOpen(false);
                    launchQuantBookChapter(nextRoadmapChapter, 'pyq2526', '', true, false);
                  }}
                  className="btn-cta shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-semibold"
                >
                  Start {nextRoadmapChapter} →
                </button>
              )}
            </div>
          )}

          {chSubj === 'Quant' && total > 0 && (() => {
            const interleavePick = QUANT_PHASES.flatMap((p) => p.chapters).find(
              (c) => c !== chTopic && (solvedById ? Object.values(solvedById).some((r) => r.subject === 'Quant' && r.topic === c) : false)
            ) ?? roadmapOrder.find((c) => c !== chTopic) ?? null;
            return (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-left text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
              >
                <div className="min-w-0">
                  <div className="font-semibold" style={{ color: 'var(--text)' }}>
                    Memory lock: {results.filter((r) => r.sec <= 36 && r.correct).length}/{total} fast (≤36s)
                  </div>
                  <div className="text-[11px]">
                    Mix with another chapter next (interleaving) &amp; re-test {chTopic || 'this chapter'} in 24h.
                  </div>
                </div>
                {interleavePick && (
                  <button
                    type="button"
                    onClick={() => {
                      setActive(false);
                      setSummaryOpen(false);
                      launchQuantBookChapter(interleavePick, quantBook, '', true, false);
                    }}
                    className="btn-subtle shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold"
                  >
                    Mix: {interleavePick} →
                  </button>
                )}
              </div>
            );
          })()}

          <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)] sm:grid-cols-4">
            <div className="border-b border-r border-[var(--border)] p-3.5 sm:border-b-0">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Score</div>
              <div className="font-display tabular-nums mt-0.5 text-lg font-semibold">{score}</div>
            </div>
            <div className="border-b border-[var(--border)] p-3.5 sm:border-b-0 sm:border-r">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Avg pace</div>
              <div className="font-display tabular-nums mt-0.5 text-lg font-semibold">{avgSec}s</div>
            </div>
            <div className="border-r border-[var(--border)] p-3.5">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Fastest</div>
              <div className="font-display tabular-nums mt-0.5 text-lg font-semibold">{fastest}s</div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Best streak</div>
              <div className="font-display tabular-nums mt-0.5 text-lg font-semibold">{bestStreak}</div>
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
                          className="tabular-nums font-semibold"
                          style={{ color: tAcc >= 80 ? 'var(--success)' : tAcc >= 50 ? 'var(--warning)' : 'var(--danger)' }}
                        >
                          {tb.right}/{tb.total} ({tAcc}%)
                        </span>
                        {tb.wrongQs.length > 0 && (
                          <button
                            type="button"
                            onClick={() => startSession(`${sessionLabel} · Retry`, tb.wrongQs)}
                            className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold"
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
          : elapsed > 45
            ? 'var(--danger)'
            : elapsed > 36
              ? 'var(--warning)'
              : 'var(--text-secondary)'
        : elapsed > 45
          ? 'var(--danger)'
          : elapsed > 30
            ? 'var(--warning)'
            : 'var(--success)';
    const paceBg =
      elapsed > 45
        ? 'var(--danger-bg)'
        : elapsed > 30
          ? 'var(--warning-bg)'
          : 'var(--success-bg)';
    const paceBorder =
      elapsed > 45
        ? 'var(--danger-border, var(--border))'
        : elapsed > 30
          ? 'var(--warning-border, var(--border))'
          : 'var(--success-border, var(--border))';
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
        className={`zen-backdrop fixed left-0 top-0 z-50 flex flex-col overflow-y-auto transition-[right,bottom] duration-200 ${
          roughOpen ? 'bottom-[48dvh] right-0 md:bottom-0 md:right-[35vw]' : 'bottom-0 right-0'
        }`}
        style={{ color: 'var(--text)' }}
      >
        {/* Hairline animated progress rail pinned at very top edge */}
        <div className="sticky top-0 z-20 h-[3px] w-full shrink-0" style={{ backgroundColor: 'var(--surface-2)' }}>
          <div
            className="h-full transition-[width] duration-300"
            style={{
              width: `${progressPct}%`,
              backgroundColor: 'var(--accent)',
            }}
          />
        </div>

        {/* Clean Minimal Studio Header (safe-area aware for iPhone Dynamic Island & 360px-440px fit) */}
        <header
          className="sticky top-[3px] z-10 flex items-center justify-between gap-1.5 pb-2.5 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.625rem,env(safe-area-inset-top))] sm:gap-2 sm:pb-3 sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))] sm:pt-[max(0.75rem,env(safe-area-inset-top))]"
          style={{ backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)' }}
        >
          <button
            type="button"
            onClick={finishEarly}
            className="btn-subtle inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold sm:gap-1.5 sm:px-3"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sm:hidden">Stop</span>
            <span className="hidden sm:inline">Stop Practice</span>
          </button>

          <div
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold tabular-nums sm:gap-2 sm:px-3"
            style={{
              borderColor: 'var(--border)',
              backgroundColor: 'var(--surface)',
              color: 'var(--text-secondary)',
            }}
          >
            <span className="whitespace-nowrap font-mono" style={{ color: 'var(--text)' }}>
              {String(idx + 1).padStart(2, '0')}
              <span className="hidden sm:inline"> </span>
              /
              <span className="hidden sm:inline"> </span>
              {queue.length}
            </span>
            {sessionAcc !== null && (
              <>
                <span className="hidden opacity-35 sm:inline" aria-hidden="true">·</span>
                <span
                  className="hidden sm:inline"
                  style={{ color: sessionAcc >= 80 ? 'var(--success)' : sessionAcc >= 50 ? 'var(--warning)' : 'var(--danger)' }}
                >
                  {sessionAcc}%
                </span>
              </>
            )}
            {streak >= 2 && (
              <>
                <span className="hidden opacity-35 sm:inline" aria-hidden="true">·</span>
                <span
                  className="hidden items-center gap-0.5 font-semibold sm:inline-flex"
                  style={{ color: 'var(--warning)' }}
                >
                  <Flame className="h-3 w-3" aria-hidden="true" />
                  {streak}
                </span>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <span
              className="shrink-0 whitespace-nowrap rounded-xl border px-2 py-1 font-mono text-[11.5px] font-semibold tabular-nums transition-colors duration-300 sm:px-2.5"
              style={{
                borderColor: paceBorder,
                backgroundColor: paceBg,
                color: paceColor,
              }}
              title="Time on this question"
            >
              {elapsed.toFixed(0)}s
            </span>
            {currentQ.shortcut && picked === null && (
              <button
                type="button"
                onClick={() => setShowHint((v) => !v)}
                className="btn-ghost inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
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
            {session && invitableFriends.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setInviteMenuOpen((v) => !v)}
                  className="btn-ghost inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border px-2 text-[11.5px] font-semibold sm:px-2.5"
                  aria-label="Invite friend to this question"
                  aria-expanded={inviteMenuOpen}
                  title="Invite a friend directly to solve this question together"
                  style={{
                    borderColor: inviteMenuOpen ? 'var(--accent)' : 'var(--border)',
                    backgroundColor: inviteMenuOpen ? 'var(--accent-bg)' : 'var(--surface)',
                    color: inviteMenuOpen ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Invite</span>
                </button>
                {inviteMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-30"
                      onClick={() => setInviteMenuOpen(false)}
                      aria-hidden="true"
                    />
                    <div
                      className="popover-enter origin-top-right absolute right-0 top-10 z-40 min-w-[190px] rounded-xl border p-1.5 shadow-xl backdrop-blur-md"
                      style={{ backgroundColor: 'color-mix(in srgb, var(--surface) 97%, transparent)', borderColor: 'var(--border-strong)' }}
                    >
                      <div className="px-2 py-1 text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                        Invite to Q{currentQ.qNum ?? idx + 1}
                      </div>
                      <div className="max-h-56 space-y-0.5 overflow-y-auto">
                        {invitableFriends.map((f) => (
                          <button
                            key={f.userId}
                            type="button"
                            onClick={() => {
                              setInviteMenuOpen(false);
                              setRoughOpen(true);
                              setExternalInvite({ seq: Date.now(), userId: f.userId, name: f.name });
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-semibold transition-colors hover:bg-[var(--surface-hover)]"
                            style={{ color: 'var(--text)' }}
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span
                                className="h-1.5 w-1.5 shrink-0 rounded-full"
                                style={{ backgroundColor: f.online ? 'var(--success)' : 'var(--text-muted)' }}
                                aria-hidden="true"
                              />
                              <span className="truncate">{f.name}</span>
                            </span>
                            {f.fav && <Star className="h-3 w-3 shrink-0" fill="currentColor" style={{ color: 'var(--warning)' }} aria-hidden="true" />}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => setRoughOpen((v) => !v)}
              className="btn-ghost hidden h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold md:inline-flex"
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
              <span>Rough</span>
            </button>
            <LiquidHeart
              variant="star"
              active={isStarred}
              onToggle={() =>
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
              className="btn-ghost h-10 w-10 rounded-xl border sm:h-9 sm:w-9"
              ariaLabel={isStarred ? 'Remove star' : 'Star question'}
              title={isStarred ? 'Starred (S)' : 'Star (S)'}
            />
            <ReportQuestionButton
              question={{
                id: currentQ.id,
                book: currentQ.subject === 'Quant' ? quantBook : 'aditya',
                subject: currentQ.subject,
                topic: currentQ.topic,
                year: currentQ.year,
                shift: currentQ.shift,
                q: currentQ.q,
                img: currentQ.img,
                opts: currentQ.opts,
                ans: currentQ.ans,
                sol: currentQ.sol,
              }}
              className="btn-ghost h-10 w-10 rounded-xl border sm:h-9 sm:w-9"
              onSkipNext={handleNext}
            />
          </div>
        </header>

        {/* Centered Elevated Studio Question Card (anchors to top on mobile split so question never clips!) */}
        <main
          className={`mx-auto flex w-full max-w-[760px] flex-1 flex-col pl-[max(0.875rem,env(safe-area-inset-left))] pr-[max(0.875rem,env(safe-area-inset-right))] sm:px-6 ${
            roughOpen
              ? 'justify-start pb-4 pt-2 md:justify-center md:pb-10 md:pt-3'
              : recentDots.length > 0
                ? 'justify-center pb-[max(6.5rem,calc(5.75rem+env(safe-area-inset-bottom)))] pt-2.5 md:pb-10 md:pt-3'
                : 'justify-center pb-[max(5rem,calc(4.25rem+env(safe-area-inset-bottom)))] pt-2.5 md:pb-10 md:pt-3'
          }`}
        >
          <section
            key={currentQ.id}
            className={`tab-panel-enter studio-card hero-surface relative overflow-hidden ${
              roughOpen ? 'p-4 pl-5 md:p-8 md:pl-9' : 'p-5 pl-6 sm:p-8 sm:pl-9'
            }`}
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

            {/* Clean Two-Tier Question Header: Topic + Q# + Year (never truncated) + Pattern subtitle */}
            <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[13px] font-semibold tracking-tight" style={{ color: 'var(--accent)' }}>
                    {currentQ.topic}
                  </span>
                  {currentQ.qNum && (
                    <span
                      className="shrink-0 whitespace-nowrap rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                      title="Question number in chapter book order"
                    >
                      Q{currentQ.qNum}
                    </span>
                  )}
                  {currentQ.year && (
                    <span
                      className="shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums"
                      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                    >
                      {currentQ.year}
                    </span>
                  )}
                </div>
                {currentQ.pattern && (
                  <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                    {currentQ.pattern}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] font-semibold tabular-nums">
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
                    className="rounded-full px-2 py-0.5 font-semibold"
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

            {currentQ.img ? (
              <div className="space-y-2">
                <div className="q-scan-frame sm:p-3">
                  <img
                    src={currentQ.img}
                    alt={`${currentQ.topic}${currentQ.qNum ? ` Q${currentQ.qNum}` : ''} question`}
                    loading="eager" decoding="async"
                    className="q-scan-img mx-auto max-h-[300px] sm:max-h-[420px]"
                  />
                </div>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Select the matching option below (exact original scan — preserves fractions, roots &amp; diagrams).
                </p>
              </div>
            ) : (
              <p
                className="editorial-measure text-[16.5px] font-semibold leading-[1.68] tracking-[-0.008em] sm:text-[18.5px]"
                style={{ textWrap: 'pretty', color: 'var(--text)' }}
              >
                {renderMathText(currentQ.q)}
              </p>
            )}

            {/* Tactile Full-Width Option Cards */}
            <div className="mt-6 space-y-2.5">
              {currentQ.opts.map((opt, oi) => {
                const isSelected = picked === oi;
                const isRight = oi === currentQ.ans;
                const isElim = picked === null && eliminatedOpts.includes(oi);
                let border = 'var(--border)';
                let bg = 'var(--surface-2)';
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
                    onClick={() => {
                      if (optPressFiredRef.current) {
                        optPressFiredRef.current = false;
                        return;
                      }
                      hapticTap(6);
                      handleAnswer(oi);
                    }}
                    onTouchStart={() => {
                      if (picked !== null) return;
                      optPressFiredRef.current = false;
                      if (optPressTimerRef.current) window.clearTimeout(optPressTimerRef.current);
                      optPressTimerRef.current = window.setTimeout(() => {
                        optPressFiredRef.current = true;
                        hapticTap(10);
                        setEliminatedOpts((prev) =>
                          prev.includes(oi) ? prev.filter((x) => x !== oi) : [...prev, oi]
                        );
                      }, 420);
                    }}
                    onTouchEnd={() => {
                      if (optPressTimerRef.current) {
                        window.clearTimeout(optPressTimerRef.current);
                        optPressTimerRef.current = null;
                      }
                    }}
                    onTouchMove={() => {
                      if (optPressTimerRef.current) {
                        window.clearTimeout(optPressTimerRef.current);
                        optPressTimerRef.current = null;
                      }
                    }}
                    onContextMenu={(e) => {
                      if (picked !== null) return;
                      e.preventDefault();
                      setEliminatedOpts((prev) =>
                        prev.includes(oi) ? prev.filter((x) => x !== oi) : [...prev, oi]
                      );
                    }}
                    className={`option-row group flex min-h-[54px] w-full items-center gap-3.5 rounded-xl border px-4 py-3 text-left text-[15px] transition-[transform,border-color,background-color,opacity] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-[0.988] motion-reduce:transition-none motion-reduce:transform-none ${
                      picked !== null && isRight
                        ? 'answer-pop'
                        : picked !== null && isSelected && !isRight
                          ? 'answer-shake'
                          : ''
                    }`}
                    style={{
                      borderColor: isElim ? 'var(--border)' : border,
                      backgroundColor: bg,
                      color: 'var(--text)',
                      opacity: isElim ? 0.44 : 1,
                      borderStyle: isElim ? 'dashed' : undefined,
                    }}
                    title={picked === null ? (isElim ? 'Right-click / long-press to restore' : 'Right-click / long-press to strike out') : undefined}
                  >
                    <span
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-mono text-[11.5px] font-semibold transition-colors group-hover:border-[var(--accent)] group-hover:text-[var(--accent)]"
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
                    <span
                      className={`min-w-0 flex-1 font-medium leading-snug ${
                        isElim ? 'line-through decoration-2 decoration-[var(--danger)]/60' : ''
                      }`}
                    >
                      {renderMathText(opt)}
                    </span>
                    {picked !== null && isRight && <CheckCircle2 className="icon-draw h-[18px] w-[18px] shrink-0" style={{ color: 'var(--success)' }} aria-hidden="true" />}
                    {picked !== null && isSelected && !isRight && <XCircle className="icon-draw h-[18px] w-[18px] shrink-0" style={{ color: 'var(--danger)' }} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>

            {/* Post-Answer Dopamine Feedback + Solution */}
            {picked !== null && (
              <div className="reveal-pop mt-5 space-y-3 border-t pt-4" style={{ borderColor: 'var(--border)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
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
                        {currentQ.subject === 'Quant' && isCorrect && (
                          <span className="hidden opacity-85 sm:inline">· lock faster shortcut</span>
                        )}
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
                    className="btn-cta group inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold"
                  >
                    {idx + 1 >= queue.length ? 'View Summary' : 'Next Question'}
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transform-none" aria-hidden="true" />
                  </button>
                </div>

                {!isCorrect && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                    <span style={{ color: 'var(--text-muted)' }}>Why missed? (naming the slip locks memory)</span>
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
                          className="min-h-[34px] rounded-full border px-3 py-1 font-semibold transition-colors"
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
                    <SolutionCard sol={currentQ.sol} shortcut={currentQ.shortcut} topic={currentQ.topic} subject={currentQ.subject} />
                    <input
                      type="text"
                      maxLength={240}
                      aria-label="Personal note for this question"
                      placeholder={currentQ.qNum ? `Book Q${currentQ.qNum} note, page or trick…` : 'Quick trick or note…'}
                      value={questionNotes[currentQ.id] ?? ''}
                      onChange={(e) => setQuestionNote(currentQ.id, e.target.value)}
                      className="input-studio min-h-[40px] w-full px-3 py-2 text-base sm:text-xs"
                    />
                  </div>
                )}
              </div>
            )}
          </section>
        </main>

        {/* Sticky Bottom Rhythm & Mobile Action Dock (never overlaps options or CTAs) */}
        <footer
          className="sticky bottom-0 z-20 border-t px-4 pb-[max(0.6rem,env(safe-area-inset-bottom))] pt-2"
          style={{
            borderColor: 'var(--border)',
            backgroundColor: 'color-mix(in srgb, var(--bg) 94%, transparent)',
            backdropFilter: 'blur(10px)',
          }}
        >
          <div className="mx-auto flex max-w-[760px] items-center justify-between gap-2">
            {recentDots.length > 0 ? (
              <div
                className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar md:justify-center"
                aria-label={`Last ${recentDots.length} answers in this session`}
              >
                {recentDots.map((r, di) => (
                  <span
                    key={di}
                    className="h-2 w-2 shrink-0 rounded-full transition-transform"
                    title={`${r.correct ? 'Right' : 'Wrong'} · ${r.sec.toFixed(1)}s`}
                    style={{
                      backgroundColor: !r.correct ? 'var(--danger)' : r.sec <= 25 ? 'var(--success)' : 'var(--accent)',
                      opacity: di === recentDots.length - 1 ? 1 : 0.72,
                      transform: di === recentDots.length - 1 ? 'scale(1.25)' : 'scale(1)',
                    }}
                  />
                ))}
                {sessionAcc !== null && (
                  <span
                    className="ml-1.5 shrink-0 text-[11px] font-semibold tabular-nums sm:hidden"
                    style={{ color: sessionAcc >= 80 ? 'var(--success)' : sessionAcc >= 50 ? 'var(--warning)' : 'var(--danger)' }}
                  >
                    {sessionAcc}%
                  </span>
                )}
                {streak >= 2 && (
                  <span
                    className="ml-1 inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold tabular-nums sm:hidden"
                    style={{ color: 'var(--warning)' }}
                  >
                    <Flame className="h-3 w-3" aria-hidden="true" />
                    {streak}
                  </span>
                )}
                {bestStreak >= 2 && (
                  <span className="ml-1.5 shrink-0 text-[11px] font-semibold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    Best {bestStreak}
                  </span>
                )}
              </div>
            ) : (
              <div className="flex-1 text-[11px] md:hidden" style={{ color: 'var(--text-muted)' }}>
                {idx + 1} of {queue.length}
              </div>
            )}
            <div
              className="hidden shrink-0 items-center gap-2.5 text-[11px] lg:flex"
              style={{ color: 'var(--text-muted)' }}
              aria-hidden="true"
            >
              <span className="inline-flex items-center gap-1">
                <kbd className="kbd-hint">1–4</kbd> Answer
              </span>
              <span className="inline-flex items-center gap-1">
                <kbd className="kbd-hint">H</kbd> Hint
              </span>
              <span className="inline-flex items-center gap-1">
                <kbd className="kbd-hint">Enter</kbd> Next
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2 md:hidden">
              {!roughOpen && (
                <button
                  type="button"
                  onClick={() => {
                    hapticTap(8);
                    setRoughOpen(true);
                  }}
                  aria-label="Open rough sheet"
                  className="btn-subtle inline-flex min-h-[40px] touch-manipulation items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
                >
                  <PenTool className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                  Rough
                </button>
              )}
              {picked !== null && (
                <button
                  type="button"
                  onClick={handleNext}
                  className="btn-cta inline-flex min-h-[40px] touch-manipulation items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold"
                >
                  {idx + 1 >= queue.length ? 'Summary' : 'Next'}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </footer>
        <RoughSheet
          open={roughOpen}
          onClose={() => setRoughOpen(false)}
          contextLabel={currentQ.topic}
          questionSnapshot={{
            id: currentQ.id,
            pid: currentQ.pattern,
            subject: currentQ.subject,
            topic: currentQ.topic,
            questionNo: currentQ.qNum ?? (idx + 1),
            prompt: currentQ.q,
            opts: currentQ.opts,
            ans: currentQ.ans,
            sol: currentQ.sol,
            shortcut: currentQ.shortcut,
            canNavigate: true,
            navIdx: idx,
            navTotal: queue.length,
          }}
          hostPickedChoice={picked}
          externalInvite={externalInvite}
          onQuestionNav={(delta) => {
            if (delta < 0) handlePrev();
            else handleNext();
          }}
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
              <div className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                {pendingChapter.subject} · {types.length} types
              </div>
              <h1 className="mt-1 text-xl font-medium tracking-tight sm:text-2xl">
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
                className="inline-flex items-center gap-1 rounded-xl border px-2 py-1 focus-within:ring-2 focus-within:ring-[var(--accent)]"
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
                  className="no-spinner w-20 bg-transparent px-1.5 py-1 font-mono text-base tabular-nums outline-none sm:text-xs"
                  style={{ color: 'var(--text)' }}
                />
                <button
                  type="submit"
                  className="btn-subtle min-h-[36px] rounded-lg px-2.5 py-1 text-xs font-semibold"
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
                backgroundColor: 'var(--accent)',
              }}
            />
          </div>
        </section>

        {/* Pick a Specific Type */}
        <section className="studio-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3.5 sm:px-6">
            <div>
              <h2 className="text-[14.5px] font-semibold">Or pick a specific type</h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Practice stays distraction-free inside Zen mode — stop anytime for summary.
              </p>
            </div>
            {types.length >= 6 && (
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                <input
                  type="text"
                  value={typeSearch}
                  onChange={(e) => setTypeSearch(e.target.value)}
                  placeholder="Filter types…"
                  aria-label="Filter chapter types"
                  className="input-studio w-full py-1.5 pl-8 pr-2.5 text-base sm:text-xs"
                />
              </div>
            )}
          </div>
          <div className="divide-y divide-[var(--border)]">
            {types
              .filter((t) => !typeSearch.trim() || t.pattern.toLowerCase().includes(typeSearch.trim().toLowerCase()))
              .map((t) => {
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
                  pc.items,
                  tDone
                );
              };
              return (
                <div
                  key={t.pattern}
                  role="button"
                  tabIndex={0}
                  onClick={launchThisType}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      launchThisType();
                    }
                  }}
                  className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-[var(--surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)] sm:flex-nowrap sm:px-6"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-semibold leading-snug">{t.pattern}</span>
                      {tDone && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[11px] font-semibold"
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
                          className="rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums"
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
                        className="min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-85"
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
                      className="btn-subtle min-h-[38px] shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-semibold"
                      style={!tDone && t.solved > 0 ? { borderColor: 'var(--accent)', color: 'var(--accent)', backgroundColor: 'var(--accent-bg)' } : undefined}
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
        <div className="flex items-center gap-4">
          {(() => {
            const subTotal = chapters.reduce((s, c) => s + c.total, 0);
            const subSolved = chapters.reduce((s, c) => s + Math.min(c.solved, c.total), 0);
            const subPct = subTotal > 0 ? Math.round((subSolved / subTotal) * 100) : 0;
            const ringR = 14;
            const ringC = 2 * Math.PI * ringR;
            return subTotal > 0 ? (
              <svg
                width="42"
                height="42"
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
          <h1 className="text-[24px] font-medium tracking-tight sm:text-[26px]">Topic Practice</h1>
        </div>
        <button
          type="button"
          disabled={loadingTopic !== null || ((isPinnacle || isPyq2526) && allSubjectItems.length === 0) || (!isPinnacle && !isPyq2526 && chapters.length === 0)}
          onClick={() => {
            if (isPinnacle) {
              startSession(`${subject} Mix`, allSubjectItems, undefined, 'pinnacle');
            } else if (isPyq2526) {
              startSession('25-26 PYQ Mix', allSubjectItems, undefined, 'pyq2526');
            } else if (chapters[0]) {
              void startRemoteChapter(subject, chapters[0].topic, subject === 'Quant' ? 'aditya' : undefined, '', true);
            }
          }}
          className={`${chapterResume ? 'btn-subtle' : 'btn-cta'} inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-40`}
        >
          {loadingTopic ? `Loading ${loadingTopic}…` : chapterResume ? 'Quick Mix' : 'Start Practice'}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* 1-Tap Continue Where You Left Off */}
      {chapterResume && (
        <div
          data-spotlight
          className="studio-card hero-surface studio-spotlight relative flex flex-wrap items-center justify-between gap-3 overflow-hidden px-5 py-4 pl-6"
        >
          <span
            className="pointer-events-none absolute bottom-3 left-0 top-3 w-[3.5px] rounded-r-full"
            style={{ backgroundColor: 'var(--accent)' }}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
              Continue where you left off
            </div>
            <div className="mt-0.5 truncate text-[15px] font-semibold tracking-tight">
              {chapterResume.subject === 'Quant' ? (
                chapterResume.quantBook === 'pinnacle' ? (
                  `Pinnacle · ${chapterResume.topic}`
                ) : chapterResume.quantBook === 'pyq2526' ? (
                  `25-26 PYQ · ${chapterResume.topic}`
                ) : (
                  <>
                    <span className="cgl-pyq">CGL PYQ</span> · {chapterResume.topic}
                  </>
                )
              ) : (
                `${chapterResume.subject} · ${chapterResume.topic}`
              )}
            </div>
            {chapterResume.pattern && (
              <div className="mt-0.5 truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                {chapterResume.pattern}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {chapterResume.quantBook !== 'pinnacle' && chapterResume.quantBook !== 'pyq2526' && (
              <button
                type="button"
                disabled={loadingTopic !== null}
                onClick={() => {
                  const r = chapterResume;
                  setSubject(r.subject);
                  if (r.subject === 'Quant' && r.quantBook) setQuantBook(r.quantBook);
                  void startRemoteChapter(r.subject, r.topic, r.quantBook, '', true);
                }}
                className="btn-subtle rounded-xl px-3.5 py-2 text-xs font-semibold"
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
                    if (qs.length) startSession(r.topic, qs, r.topic, 'pinnacle');
                  });
                } else if (r.subject === 'Quant' && r.quantBook === 'pyq2526') {
                  void queryClient.fetchQuery({ queryKey: ['bank-pyq2526'], queryFn: loadPyq202526Bank, staleTime: Infinity }).then((pack) => {
                    const qs = pack.questions
                      .filter((x) => x.topic.toLowerCase() === r.topic.toLowerCase())
                      .map<PracticeQuestion>((x) => ({
                        id: x.id,
                        subject: 'Quant',
                        topic: x.topic,
                        ch: x.ch,
                        qNum: x.qNum,
                        year: x.year,
                        shift: x.shift,
                        pattern: x.shift || undefined,
                        q: x.q,
                        img: x.img,
                        opts: x.opts,
                        ans: x.ans,
                        sol: x.sol,
                        shortcut: x.shortcut,
                      }));
                    if (qs.length) startSession(`25-26 PYQ · ${r.topic}`, qs, r.topic, 'pyq2526');
                  });
                } else {
                  void startRemoteChapter(r.subject, r.topic, r.quantBook, r.pattern || '');
                }
              }}
              className="btn-cta inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Resume
            </button>
          </div>
        </div>
      )}

      {/* Unified 5-Subject Syllabus Selector (replaces duplicate strip + pill row) */}
      <div
        className="flex flex-nowrap gap-2 overflow-x-auto pb-1 no-scrollbar sm:grid sm:grid-cols-2 sm:gap-2.5 sm:overflow-visible sm:pb-0 md:grid-cols-5"
        role="tablist"
        aria-label="Subject"
      >
        {SUBJECTS.map((s) => {
          const solved = Object.entries(solvedById).filter(([id, r]) => {
            const subj = String(r?.subject ?? '').trim().toLowerCase();
            if (s.id === 'GS') {
              if (subj !== 'gs' && subj !== 'ga' && subj !== 'general awareness') return false;
            } else if (subj !== s.id.toLowerCase()) {
              return false;
            }
            if (s.id === 'Quant') {
              if (quantBook === 'pyq2526') return id.startsWith('PYQ2526-');
              if (quantBook === 'pinnacle') return id.startsWith('pin_');
              return !id.startsWith('pin_') && !id.startsWith('PYQ2526-');
            }
            return !id.startsWith('pin_') && !id.startsWith('PYQ2526-');
          }).length;
          const totalRaw = s.id === 'Quant'
            ? quantBook === 'pyq2526'
              ? PYQ_2025_26_TOTAL
              : quantBook === 'pinnacle'
                ? (pinnacle?.questions?.length ?? 1190)
                : adityaTotalQs
            : Object.values(allCounts?.[s.id] ?? {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
          const pct = totalRaw > 0 ? Math.min(100, Math.round((solved / totalRaw) * 100)) : 0;
          const activeSubj = subject === s.id;
          return (
            <button
              key={`strip-${s.id}`}
              type="button"
              role="tab"
              aria-selected={activeSubj}
              onClick={() => {
                setSubject(s.id);
                setChapterQuery('');
                setMasteryFilter('all');
                setShowAllChapters(false);
              }}
              className="group relative min-w-[126px] shrink-0 rounded-2xl border px-3 py-2.5 text-left transition-[color,background-color,border-color,opacity,transform] hover:border-[var(--border-strong)] sm:min-w-0 sm:p-3.5"
              style={{
                backgroundColor: activeSubj ? 'var(--surface)' : 'var(--bg)',
                borderColor: activeSubj ? s.color : 'var(--border)',
                boxShadow: activeSubj ? `0 0 0 1px color-mix(in srgb, ${s.color} 20%, transparent), var(--shadow-sm)` : undefined,
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ color: activeSubj ? 'var(--text)' : 'var(--text-secondary)' }}>
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: s.color }}
                    aria-hidden="true"
                  />
                  {s.id}
                </span>
                <span className="tabular-nums font-mono text-[11px] font-semibold" style={{ color: activeSubj ? s.color : 'var(--text-muted)' }}>
                  {totalRaw > 0 ? `${pct}%` : solved}
                </span>
              </div>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                <div
                  className="h-full rounded-full transition-[width] duration-500"
                  style={{ width: `${Math.max(solved > 0 ? 4 : 0, pct)}%`, backgroundColor: s.color }}
                />
              </div>
              <div className="tabular-nums mt-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {solved}{totalRaw > 0 ? ` / ${totalRaw.toLocaleString()}` : ''} solved
              </div>
            </button>
          );
        })}
      </div>

      <section className="studio-card space-y-4 p-4 sm:p-5">
        {/* Clean Single Toolbar: Book Selector (Quant) + Queue Order + Search + Mastery Filter */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {subject === 'Quant' ? (
              <div
                className="grid w-full grid-cols-3 rounded-xl border p-0.5 sm:inline-flex sm:w-auto"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                role="tablist"
                aria-label="Quant book"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={quantBook === 'pyq2526'}
                  onClick={() => {
                    setQuantBook('pyq2526');
                    setChapterQuery('');
                    setMasteryFilter('all');
                    setShowAllChapters(false);
                    setLoadErr(null);
                  }}
                  className="flex min-h-[38px] flex-col items-center justify-center rounded-lg px-2 py-1.5 text-[11px] font-semibold leading-tight tabular-nums transition-colors sm:flex-row sm:gap-1 sm:px-3 sm:text-xs xl:min-h-[32px]"
                  style={{
                    backgroundColor: quantBook === 'pyq2526' ? 'var(--surface)' : 'transparent',
                    color: quantBook === 'pyq2526' ? 'var(--text)' : 'var(--text-secondary)',
                  }}
                >
                  <span className="whitespace-nowrap">25-26 PYQ</span>
                  <span className="text-[11px] opacity-80 sm:text-xs">({PYQ_2025_26_TOTAL.toLocaleString()})</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={quantBook === 'pinnacle'}
                  onClick={() => {
                    setQuantBook('pinnacle');
                    setChapterQuery('');
                    setMasteryFilter('all');
                    setShowAllChapters(false);
                    setLoadErr(null);
                  }}
                  className="flex min-h-[38px] flex-col items-center justify-center rounded-lg px-2 py-1.5 text-[11px] font-semibold leading-tight tabular-nums transition-colors sm:flex-row sm:gap-1 sm:px-3 sm:text-xs xl:min-h-[32px]"
                  style={{
                    backgroundColor: quantBook === 'pinnacle' ? 'var(--surface)' : 'transparent',
                    color: quantBook === 'pinnacle' ? 'var(--text)' : 'var(--text-secondary)',
                  }}
                >
                  <span className="whitespace-nowrap">Pinnacle</span>
                  <span className="text-[11px] opacity-80 sm:text-xs">(1,190)</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={quantBook === 'aditya'}
                  onClick={() => {
                    setQuantBook('aditya');
                    setChapterQuery('');
                    setMasteryFilter('all');
                    setShowAllChapters(false);
                    setLoadErr(null);
                  }}
                  className="flex min-h-[38px] flex-col items-center justify-center rounded-lg px-2 py-1.5 text-[11px] font-semibold leading-tight tabular-nums transition-colors sm:flex-row sm:gap-1 sm:px-3 sm:text-xs xl:min-h-[32px]"
                  style={{
                    backgroundColor: quantBook === 'aditya' ? 'var(--surface)' : 'transparent',
                    color: quantBook === 'aditya' ? 'var(--text)' : 'var(--text-secondary)',
                  }}
                >
                  <span className="cgl-pyq whitespace-nowrap">CGL PYQ</span>
                  <span className="text-[11px] opacity-80 sm:text-xs">({adityaTotalQs.toLocaleString()})</span>
                </button>
              </div>
            ) : (
              <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                {subject} · {chapters.length} chapters
              </div>
            )}

            <ReportedQuestionsPill />

            <div
              className="inline-flex rounded-xl border p-0.5"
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
                    aria-pressed={on}
                    onClick={() => setQueueMode(m)}
                    className="touch-seg min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors lg:min-h-[34px]"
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

          {isPyq2526 && pyq2526 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <div
                  className="inline-flex rounded-lg border p-0.5"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                  role="group"
                  aria-label="Filter 25-26 PYQ by exam year"
                >
                  {(['all', '2026', '2025'] as const).map((yr) => {
                    const on = pyqYearFilter === yr;
                    return (
                      <button
                        key={yr}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setPyqYearFilter(yr)}
                        className="min-h-[40px] rounded-md px-3 py-1 font-mono text-xs font-semibold transition-colors lg:min-h-[32px] lg:px-2.5"
                        style={{
                          backgroundColor: on ? 'var(--surface)' : 'transparent',
                          color: on ? 'var(--text)' : 'var(--text-secondary)',
                        }}
                      >
                        {yr === 'all' ? 'All' : yr}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  aria-expanded={shiftPickerOpen}
                  onClick={() => setShiftPickerOpen((v) => !v)}
                  className="btn-subtle min-h-[40px] rounded-lg px-3 text-xs font-semibold lg:min-h-[34px]"
                >
                  {shiftPickerOpen ? 'Hide Shifts' : 'Full Shifts (101)'}
                </button>
              </div>
            </div>
          )}

          {isPyq2526 && pyq2526 && shiftPickerOpen && (
            <div className="max-h-56 overflow-y-auto rounded-xl border p-2.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from(
                  pyq2526.questions.reduce((m, q) => {
                    if (pyqYearFilter !== 'all' && String(q.year) !== pyqYearFilter) return m;
                    const arr = m.get(q.shift) ?? [];
                    arr.push(q);
                    m.set(q.shift, arr);
                    return m;
                  }, new Map<string, typeof pyq2526.questions>()).entries()
                )
                  .sort((a, b) => (b[1][0]?.year ?? 0) - (a[1][0]?.year ?? 0) || a[0].localeCompare(b[0]))
                  .map(([shiftName, sqs]) => (
                    <button
                      key={shiftName}
                      type="button"
                      onClick={() => {
                        setShiftPickerOpen(false);
                        startSession(
                          shiftName,
                          sqs.map<PracticeQuestion>((x) => ({
                            id: x.id,
                            subject: 'Quant',
                            topic: x.topic,
                            ch: x.ch,
                            qNum: x.qNum,
                            year: x.year,
                            shift: x.shift,
                            pattern: x.shift || undefined,
                            q: x.q,
                            img: x.img,
                            opts: x.opts,
                            ans: x.ans,
                            sol: x.sol,
                            shortcut: x.shortcut,
                          })),
                          shiftName,
                          'pyq2526'
                        );
                      }}
                      className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors hover:border-[var(--accent)]"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
                    >
                      <span className="truncate">{shiftName}</span>
                      <span className="shrink-0 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {sqs.length}Q
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>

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
              placeholder="Filter chapters"
              value={chapterQuery}
              onChange={(e) => setChapterQuery(e.target.value)}
              className="input-studio min-h-[40px] w-full py-2 pl-9 pr-3 text-base sm:text-xs lg:min-h-[36px]"
            />
          </div>
          {subject === 'Quant' && (
            <div
              className="inline-flex rounded-xl border p-0.5"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
              role="group"
              aria-label="Quant chapter sort order"
            >
              {([
                ['roadmap', 'Roadmap'],
                ['alpha', 'A–Z'],
              ] as const).map(([key, lbl]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={quantSort === key}
                  onClick={() => setQuantSort(key)}
                  className="min-h-[36px] rounded-lg px-3 py-1 text-[11px] font-semibold transition-colors xl:min-h-[30px]"
                  style={{
                    backgroundColor: quantSort === key ? 'var(--surface)' : 'transparent',
                    color: quantSort === key ? 'var(--text)' : 'var(--text-secondary)',
                  }}
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}
          <div
            className="inline-flex max-w-full flex-nowrap overflow-x-auto no-scrollbar rounded-xl border p-0.5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--seg-track-bg, var(--surface-2))' }}
            role="group"
            aria-label="Chapter mastery filter"
          >
            {([
              ['all', 'All', chapters.length],
              ['active', 'In Progress', chapters.filter((c) => {
                const p = c.total > 0 ? (c.solved / c.total) * 100 : 0;
                return c.solved > 0 && p < 80;
              }).length],
              ['mastered', 'Done', chapters.filter((c) => (c.total > 0 ? (c.solved / c.total) * 100 : 0) >= 80).length],
              ['untouched', 'New', chapters.filter((c) => c.solved === 0).length],
            ] as const).map(([m, lbl, cnt]) => (
              <button
                key={m}
                type="button"
                aria-pressed={masteryFilter === m}
                onClick={() => setMasteryFilter(m)}
                className="tabular-nums min-h-[40px] whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors lg:min-h-[34px]"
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

        {/* Spaced Bento Chapter Grid */}
        {isLoading ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="skeleton h-24 rounded-xl" />
            ))}
          </div>
        ) : remoteError && !isPinnacle && !isPyq2526 ? (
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
            <div className="grid-stagger grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {visibleChapters.map((ch, chIdx) => {
                const pct = Math.round((ch.solved / Math.max(1, ch.total)) * 100);
                const busy = loadingTopic === ch.topic;
                const isDone = ch.total > 0 && pct >= 80;
                const inProgress = ch.solved > 0 && !isDone;
                return (
                  <button
                    key={ch.key}
                    type="button"
                    disabled={loadingTopic !== null}
                    onClick={() => {
                      if (ch.remoteSubject) {
                        void startRemoteChapter(ch.remoteSubject, ch.topic, ch.remoteSubject === 'Quant' ? 'aditya' : undefined, '', true);
                      } else if (isPyq2526) {
                        startSession(`25-26 PYQ · ${ch.topic}`, ch.items, ch.topic, 'pyq2526');
                      } else {
                        startSession(ch.topic, ch.items, ch.topic, 'pinnacle');
                      }
                    }}
                    className="detent-press group flex flex-col justify-between rounded-xl border p-3.5 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)] disabled:opacity-60"
                    style={{
                      backgroundColor: busy
                        ? 'var(--accent-bg)'
                        : isDone
                          ? 'var(--success-bg)'
                          : 'var(--bg)',
                      borderColor: busy
                        ? 'var(--accent)'
                        : isDone
                          ? 'var(--success-border)'
                          : inProgress
                            ? 'var(--border-strong)'
                            : 'var(--border)',
                    }}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {String(chIdx + 1).padStart(2, '0')}
                        </span>
                        {isDone ? (
                          <span
                            className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold"
                            style={{ color: 'var(--success)' }}
                          >
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Done
                          </span>
                        ) : (
                          <span
                            className="tabular-nums inline-flex items-center gap-0.5 font-medium"
                            style={{ color: busy ? 'var(--accent)' : 'var(--text-muted)' }}
                          >
                            {busy ? 'Loading…' : `${ch.total} Qs`}
                            {!busy && (
                              <span
                                className="opacity-0 transition-[color,background-color,border-color,opacity,transform] group-hover:translate-x-0.5 group-hover:opacity-100"
                                aria-hidden="true"
                              >
                                →
                              </span>
                            )}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 line-clamp-2 text-[13.5px] font-semibold leading-snug" style={{ color: 'var(--text)' }}>
                        {ch.topic}
                      </div>
                    </div>
                    <div className="mt-3.5">
                      <div
                        className="mb-1 flex justify-between text-[11px] font-medium tabular-nums"
                        style={{ color: ch.solved > 0 ? 'var(--text-muted)' : 'var(--text-secondary)' }}
                      >
                        <span>{ch.solved > 0 ? `${ch.solved}/${ch.total}` : 'Start fresh'}</span>
                        <span>{ch.solved > 0 ? `${pct}%` : ''}</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                        <div
                          className="h-full rounded-full transition-[width] duration-300"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: isDone ? 'var(--success)' : 'var(--accent)',
                          }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {filteredChapters.length > 16 && !chapterQuery.trim() && masteryFilter === 'all' && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setShowAllChapters((v) => !v)}
                  className="btn-subtle min-h-[38px] rounded-xl px-4 py-2 text-xs font-semibold lg:min-h-0"
                >
                  {showAllChapters ? 'Show fewer chapters' : `Show all ${filteredChapters.length} chapters`}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
