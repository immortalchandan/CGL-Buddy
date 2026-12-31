import { useShallow } from 'zustand/react/shallow';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Calendar, FileDown, Layers, Play, Printer, RefreshCw, RotateCcw, Search, X } from 'lucide-react';
import {
  ACTIVE_CBT_SAVE_KEY,
  CbtRunner,
  type CbtFinishedPayload,
  type SavedCbtSnapshot,
} from '@/components/CbtRunner';
import { MockQuestionReviewer } from '@/components/MockQuestionReviewer';
import { SimilarPracticeModal } from '@/components/SimilarPracticeModal';
import { SegmentedTabs } from '@/components/SegmentedTabs';
import { ScrollTopButton } from '@/components/ScrollTopButton';
import { CountUp } from '@/components/CountUp';
import { emitToast } from '@/components/ToastHost';
import { exportMockAnalysisPdf } from '@/lib/exportMockPdf';
import { ADITYA_CHAPTERS, type PracticeSubject, fetchAllBankCounts } from '@/lib/banks';
import {
  buildChapterwiseTest,
  chapterMasteryKey,
  computeChapterRetentionPlan,
  getLastTestedInfo,
  getSeenTypeStats,
} from '@/lib/chapterTests';
import { buildMultiChapterQuantTest, computeQuantPlan, formatShortDate } from '@/lib/quantPlan';
import { buildDailyCumulativeArenaPaper, getEligibleArenaChapters } from '@/lib/cumulativeArena';
import { CumulativeArenaCard } from '@/components/CumulativeArenaCard';
import { TypeSrsPanel } from '@/components/TypeSrsPanel';
import { buildDueTypesDailyPaper } from '@/lib/typeSrs';
import {
  buildWeakTopicsRecoveryPaper,
  mapMockSubjectToPractice,
  mapMockTopicToChapter,
} from '@/lib/similarQuestions';
import {
  type BuiltMockPaper,
  type MockQuestion,
  allocateQuantBlueprint,
  buildBalancedQuantDrill,
  buildCustomMockPaper,
  buildDailyRankedPaper,
  computeNormalizedScore,
  computeQuantWeakWeights,
  loadCombinedPair,
  loadCuratedPaper,
  loadDailySchedulePayload,
  loadMockIndex,
  loadSectionalFromPaper,
} from '@/lib/mockBuilder';
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from '@/lib/supabase';
import { useAppStore } from '@/store/useAppStore';
import {
  type DailyMode,
  type LeaderboardRow,
  getIstDateStr,
  getPaperSpec,
} from '@/lib/types';

const LOCAL_LB_KEY = 'cgl_v2_daily_lb_local';

function formatDisplayDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function readLocalLb(): Record<string, LeaderboardRow[]> {
  try {
    const raw = localStorage.getItem(LOCAL_LB_KEY);
    return raw ? (JSON.parse(raw) as Record<string, LeaderboardRow[]>) : {};
  } catch {
    return {};
  }
}

function saveLocalLbRow(weekId: string, row: LeaderboardRow) {
  try {
    const store = readLocalLb();
    const list = Array.isArray(store[weekId]) ? store[weekId] : [];
    const idx = list.findIndex(
      (x) => (row.user_id && x.user_id === row.user_id) || x.display_name.toLowerCase() === row.display_name.toLowerCase()
    );
    if (idx >= 0) {
      if (row.score >= list[idx].score) list[idx] = row;
    } else {
      list.push(row);
    }
    store[weekId] = list;
    localStorage.setItem(LOCAL_LB_KEY, JSON.stringify(store));
  } catch {
    // ignore quota
  }
}

function mergeLbRows(remote: LeaderboardRow[], local: LeaderboardRow[]): LeaderboardRow[] {
  const best = new Map<string, LeaderboardRow>();
  for (const r of [...remote, ...local]) {
    if (!r) continue;
    const key = r.user_id || `name:${String(r.display_name || 'aspirant').trim().toLowerCase()}`;
    const prev = best.get(key);
    if (!prev || Number(r.score) > Number(prev.score) || (Number(r.score) === Number(prev.score) && Number(r.accuracy) > Number(prev.accuracy))) {
      best.set(key, r);
    }
  }
  return Array.from(best.values()).sort(
    (a, b) => Number(b.score) - Number(a.score) || Number(b.accuracy) - Number(a.accuracy)
  );
}

async function fetchLeaderboard(
  weekId: string,
  dateStr: string,
  mode: DailyMode,
  tier: string
): Promise<LeaderboardRow[]> {
  const localStore = readLocalLb();
  const localRows: LeaderboardRow[] = [
    ...(localStore[weekId] ?? []),
    ...(mode === 'FULL' && tier === 'T1' ? (localStore[`DAILY-${dateStr}`] ?? []) : []),
  ];

  // Query both canonical week_id and legacy DAILY-YYYY-MM-DD (for T1 FULL)
  const weekFilter =
    mode === 'FULL' && tier === 'T1'
      ? `week_id=in.(${encodeURIComponent(weekId)},${encodeURIComponent(`DAILY-${dateStr}`)})`
      : `week_id=eq.${encodeURIComponent(weekId)}`;

  const url = `${SUPABASE_URL}/rest/v1/mock_attempts?${weekFilter}&select=user_id,display_name,score,max_score,accuracy,avg_sec,format,created_at&order=score.desc,accuracy.desc&limit=100`;

  let bearer = SUPABASE_ANON_KEY;
  try {
    const { data: authData } = await supabase.auth.getSession();
    if (authData.session?.access_token) bearer = authData.session.access_token;
  } catch {
    // stay on anon
  }

  let remoteRows: LeaderboardRow[] = [];
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 10_000);
  try {
    let res = await fetch(url, {
      cache: 'no-store',
      signal: ctrl.signal,
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${bearer}` },
    });
    if (res.status === 401 && bearer !== SUPABASE_ANON_KEY) {
      res = await fetch(url, {
        cache: 'no-store',
        signal: ctrl.signal,
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
      });
    }
    if (res.ok) {
      const data = (await res.json()) as LeaderboardRow[];
      if (Array.isArray(data)) remoteRows = data;
    }
  } catch {
    // offline fallback still shows local rows
  } finally {
    window.clearTimeout(timer);
  }
  return mergeLbRows(remoteRows, localRows);
}

const LAST_REPORT_KEY = 'cgl_v2_last_mock_report';
const REPORTS_ARCHIVE_KEY = 'cgl_v2_mock_reports_v1';

type MockHistoryRow = ReturnType<typeof useAppStore.getState>['mockHistory'][number];

function attemptArchiveKey(h: { id?: string; date?: string; title?: string; rawScore?: number; maxScore?: number }): string {
  return String(h.id || `${h.date || ''}|${h.title || ''}|${h.rawScore ?? 0}|${h.maxScore ?? 0}`);
}

function readReportsArchive(): Record<string, CbtFinishedPayload> {
  try {
    const raw = localStorage.getItem(REPORTS_ARCHIVE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, CbtFinishedPayload>) : {};
  } catch {
    return {};
  }
}

function saveArchivedReport(res: CbtFinishedPayload): void {
  const key = attemptArchiveKey({
    id: res.paper.id,
    title: res.paper.title,
    rawScore: res.rawScore,
    maxScore: res.maxScore,
  });
  const cur = readReportsArchive();
  // Move newest to end so pruning drops oldest first
  delete cur[key];
  cur[key] = res;
  const keys = Object.keys(cur);
  for (const cap of [20, 12, 6, 3]) {
    const kept = keys.slice(-cap);
    const trimmed: Record<string, CbtFinishedPayload> = {};
    for (const k of kept) trimmed[k] = cur[k];
    try {
      localStorage.setItem(REPORTS_ARCHIVE_KEY, JSON.stringify(trimmed));
      return;
    } catch {
      // retry smaller cap
    }
  }
}

function findSavedReportForAttempt(
  h: MockHistoryRow,
  cloudReports: Record<string, import('@/lib/types').ArchivedMockReport>
): CbtFinishedPayload | null {
  const fromCloud =
    (h.id && cloudReports[h.id]) || cloudReports[attemptArchiveKey(h)];
  if (fromCloud && Array.isArray(fromCloud.items) && fromCloud.items.length > 0) {
    return fromCloud as unknown as CbtFinishedPayload;
  }
  const archive = readReportsArchive();
  if (h.id && archive[h.id]) return archive[h.id];
  const fallbackKey = attemptArchiveKey(h);
  if (archive[fallbackKey]) return archive[fallbackKey];
  // Match by paper id OR title+score against LAST_REPORT_KEY (covers attempts taken right before this update)
  try {
    const raw = localStorage.getItem(LAST_REPORT_KEY);
    if (raw) {
      const last = JSON.parse(raw) as CbtFinishedPayload;
      const sameId = Boolean(h.id && last?.paper?.id && h.id === last.paper.id);
      const sameStats =
        last?.paper?.title === h.title &&
        Math.abs((Number(last.rawScore) || 0) - (Number(h.rawScore) || 0)) < 0.05 &&
        Number(last.maxScore) === Number(h.maxScore);
      if (sameId || sameStats) return last;
    }
  } catch {
    // ignore
  }
  return null;
}

function buildLegacyReportPayload(h: MockHistoryRow): CbtFinishedPayload {
  const tier = h.tier === 'T2' ? 'T2' : 'T1';
  const pos = tier === 'T2' ? 3 : 2;
  const neg = tier === 'T2' ? 1 : 0.5;
  const sections = (h.sections ?? []).map((s) => ({
    name: s.name,
    subject: s.subject,
    correct: s.correct,
    wrong: s.wrong,
    skipped: s.skipped,
    total: s.total,
  }));
  const totCorrect = Number(h.correct ?? sections.reduce((sum, s) => sum + s.correct, 0));
  const totWrong = Number(h.wrong ?? sections.reduce((sum, s) => sum + s.wrong, 0));
  const totSkip = Number(h.skipped ?? sections.reduce((sum, s) => sum + s.skipped, 0));
  const fallbackTotal = Math.max(1, Math.round((Number(h.maxScore) || 200) / pos));
  const finalSections = sections.length
    ? sections
    : [
        {
          name: h.title || 'Mock Section',
          subject: 'Quant',
          correct: totCorrect,
          wrong: totWrong,
          skipped: Math.max(0, totSkip || fallbackTotal - totCorrect - totWrong),
          total: Math.max(totCorrect + totWrong + totSkip, fallbackTotal),
        },
      ];
  return {
    paper: {
      id: h.id || `LEGACY-${h.date || ''}`,
      title: h.title || 'Previous Mock Attempt',
      tier,
      pos,
      neg,
      maxScore: Number(h.maxScore) || fallbackTotal * pos,
      sections: [],
    },
    items: [],
    rawScore: Number(h.rawScore) || 0,
    maxScore: Number(h.maxScore) || fallbackTotal * pos,
    correct: totCorrect,
    wrong: totWrong,
    skipped: totSkip,
    accuracy: Number(h.accuracy) || 0,
    avgSec: Number(h.avgSec) || 0,
    sectionSummaries: finalSections,
  };
}

const CUSTOM_SUBJECTS = ['Quant', 'Reasoning', 'English', 'GS', 'Computer'];

export function Mocks() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    tierMode,
    hunterName,
    session,
    mockHistory,
    mockReports = {},
    customRotation,
    typeSrs,
    quantPlan,
    targetExamDate,
    streak,
    saveMockAttempt,
    saveMockReport,
    recordCustomRotation,
    recordTypeSrsBatch,
    starredIds = [],
    toggleStarId,
    solvedById = {},
    patternStats = {},
    toggleChapterMastered,
    chapterResume,
    questionNotes = {},
    shadows = [],
    tagMistake,
    setQuestionNote,
  } = useAppStore(
    useShallow((s) => ({ tierMode: s.tierMode, hunterName: s.hunterName, session: s.session, mockHistory: s.mockHistory, mockReports: s.mockReports, customRotation: s.customRotation, typeSrs: s.typeSrs, quantPlan: s.quantPlan, targetExamDate: s.targetExamDate, streak: s.streak, saveMockAttempt: s.saveMockAttempt, saveMockReport: s.saveMockReport, recordCustomRotation: s.recordCustomRotation, recordTypeSrsBatch: s.recordTypeSrsBatch, starredIds: s.starredIds, toggleStarId: s.toggleStarId, solvedById: s.solvedById, patternStats: s.patternStats, toggleChapterMastered: s.toggleChapterMastered, chapterResume: s.chapterResume, questionNotes: s.questionNotes, shadows: s.shadows, tagMistake: s.tagMistake, setQuestionNote: s.setQuestionNote })),
  );

  const [mode, setMode] = useState<DailyMode>('FULL');
  const [dateStr, setDateStr] = useState(() => getIstDateStr(0));
  const [tab, setTab] = useState<'daily' | 'queue' | 'chapter' | 'custom' | 'history'>('daily');
  const [chSubj, setChSubj] = useState<PracticeSubject>('Quant');
  const [chCount, setChCount] = useState<15 | 20 | 25>(15);
  const [chQuery, setChQuery] = useState('');
  const deepLinkRef = useRef('');
  const [tierFilter, setTierFilter] = useState<'ALL' | 'T1' | 'T2' | 'QUANT' | 'REA'>('ALL');
  const [attemptFilter, setAttemptFilter] = useState<'ALL' | 'UNATTEMPTED' | 'ATTEMPTED'>('ALL');
  const [similarSource, setSimilarSource] = useState<MockQuestion | null>(null);
  const [showAllPairs, setShowAllPairs] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [exportingWeakPdf, setExportingWeakPdf] = useState(false);
  const [drillingWeak, setDrillingWeak] = useState(false);

  const bestByPaper = useMemo(() => {
    const map = new Map<string, { score: number; maxScore: number; accuracy: number; count: number }>();
    for (const h of mockHistory) {
      const keys = [h.id, h.title].filter((x): x is string => Boolean(x));
      const score = Number(h.rawScore) || 0;
      const maxScore = Number(h.maxScore) || 0;
      const accuracy = Math.round(Number(h.accuracy) || 0);
      for (const k of keys) {
        const prev = map.get(k);
        if (!prev || score > prev.score) {
          map.set(k, { score, maxScore, accuracy, count: (prev?.count ?? 0) + 1 });
        } else {
          map.set(k, { ...prev, count: prev.count + 1 });
        }
      }
    }
    return map;
  }, [mockHistory]);

  // Custom Mock Builder state
  const [customSubjs, setCustomSubjs] = useState<string[]>(['Quant', 'Reasoning']);
  const [customQuantCh, setCustomQuantCh] = useState<string[]>([]);
  const [customQFilter, setCustomQFilter] = useState<'all' | 'unsolved' | 'wrong'>('all');
  const [customYearRange, setCustomYearRange] = useState<'all' | 'recent'>('all');
  const [customWeakWeighted, setCustomWeakWeighted] = useState(false);
  const [autoPace, setAutoPace] = useState(true);
  const [perSubj, setPerSubj] = useState<number>(15);
  const [minsPerSubj, setMinsPerSubj] = useState<number>(9);

  const quantWeakData = useMemo(
    () => computeQuantWeakWeights({ solvedById, shadows, mockReports }),
    [solvedById, shadows, mockReports]
  );
  const trackedTypesCount = Object.keys(customRotation?.typeLastSeen ?? {}).length;

  // Active CBT & Report state (persisted so reload doesn't lose Post-Mock Report)
  const [activePaper, setActivePaper] = useState<BuiltMockPaper | null>(null);
  const [resumeSnap, setResumeSnap] = useState<SavedCbtSnapshot | null>(() => {
    try {
      const raw = localStorage.getItem(ACTIVE_CBT_SAVE_KEY);
      return raw ? (JSON.parse(raw) as SavedCbtSnapshot) : null;
    } catch {
      return null;
    }
  });
  const [activeInitialSnap, setActiveInitialSnap] = useState<SavedCbtSnapshot | null>(null);
  const [hoverDot, setHoverDot] = useState<string | null>(null);
  const [histMetric, setHistMetric] = useState<'score' | 'acc'>('score');
  const [histSort, setHistSort] = useState<'date' | 'score' | 'acc'>('date');
  const [paperQuery, setPaperQuery] = useState('');
  const [report, setReport] = useState<CbtFinishedPayload | null>(() => {
    try {
      const raw = localStorage.getItem(LAST_REPORT_KEY);
      return raw ? (JSON.parse(raw) as CbtFinishedPayload) : null;
    } catch {
      return null;
    }
  });
  const [reportFromHistory, setReportFromHistory] = useState(false);
  const [legacyAttemptMeta, setLegacyAttemptMeta] = useState<{
    date?: string;
    topicStats: NonNullable<MockHistoryRow['topicStats']>;
  } | null>(null);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [lbNotice, setLbNotice] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  const spec = getPaperSpec(mode, tierMode);
  const weekId = `DAILY-${dateStr}-${tierMode}-${mode}`;
  const dates = Array.from({ length: 14 }, (_, i) => getIstDateStr(-i));

  const { data: rows = [], isFetching, isError, dataUpdatedAt, refetch } = useQuery({
    queryKey: ['daily-lb', weekId],
    queryFn: () => fetchLeaderboard(weekId, dateStr, mode, tierMode),
    staleTime: 20_000,
    enabled: tab === 'daily' && !activePaper && !report,
    refetchInterval: tab === 'daily' && !activePaper && !report ? 45_000 : false,
  });

  const { data: mockIndex = [], isLoading: loadingIndex } = useQuery({
    queryKey: ['mock-index'],
    queryFn: loadMockIndex,
    enabled: tab === 'queue',
    staleTime: Infinity,
  });

  const { data: schedulePayload } = useQuery({
    queryKey: ['mock-schedule'],
    queryFn: loadDailySchedulePayload,
    enabled: tab === 'daily',
    staleTime: Infinity,
  });

  const { data: allBankCounts } = useQuery({
    queryKey: ['bank-all-counts'],
    queryFn: fetchAllBankCounts,
    enabled: tab === 'chapter',
    staleTime: 10 * 60_000,
  });

  const retentionPlan = useMemo(
    () => computeChapterRetentionPlan(solvedById, patternStats, mockHistory, getIstDateStr(), allBankCounts),
    [solvedById, patternStats, mockHistory, allBankCounts]
  );

  // Support /mocks?tab=chapter&subject=Quant&topic=Percentage&autostart=1, weekly/phase, AND shared daily cumulative arena
  useEffect(() => {
    const tParam = searchParams.get('tab');
    const sParam = searchParams.get('subject') as PracticeSubject | null;
    const topicParam = searchParams.get('topic');
    const autoParam = searchParams.get('autostart');
    const weeklyParam = searchParams.get('weekly');
    const arenaParam = searchParams.get('arena');
    const prefixParam = searchParams.get('prefix');
    const titleParam = searchParams.get('title');
    const chaptersParam = searchParams.get('chapters');
    const focusParam = searchParams.get('focus');
    if (!tParam && !topicParam && !weeklyParam && !arenaParam && !focusParam) {
      deepLinkRef.current = '';
      return;
    }
    const key = `${tParam}|${sParam}|${topicParam}|${autoParam}|${weeklyParam}|${arenaParam}|${prefixParam}|${chaptersParam}|${focusParam}`;
    if (deepLinkRef.current === key) return;
    deepLinkRef.current = key;
    if (tParam === 'library' || tParam === 'queue') {
      setTab('queue');
    } else if (tParam === 'daily' || tParam === 'chapter' || tParam === 'custom' || tParam === 'history') {
      setTab(tParam);
    }
    if (sParam && ['Quant', 'Reasoning', 'English', 'GS', 'Computer'].includes(sParam)) {
      setChSubj(sParam);
    }
    setSearchParams({}, { replace: true });
    if (focusParam === 'arena' || focusParam === 'srs') {
      const targetId = focusParam === 'arena' ? 'cumulative-arena-section' : 'type-srs-section';
      window.setTimeout(() => {
        document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
      return;
    }
    if (arenaParam === '1' && chaptersParam && autoParam === '1') {
      const chList = chaptersParam.split('||').map((x) => x.trim()).filter(Boolean);
      setLaunching(true);
      setLaunchError(null);
      buildDailyCumulativeArenaPaper({
        dateStr: getIstDateStr(),
        chapters: chList,
        count: 25,
        mins: 15,
      })
        .then((p) => {
          setActivePaper(p);
          emitToast(
            `${p.coveredTypes} of ${p.totalTypes} types · shared daily arena${
              p.offlineFallback ? ' (offline pool)' : ''
            }`,
            'info'
          );
        })
        .catch(() => setLaunchError('Could not load Daily Cumulative Arena.'))
        .finally(() => setLaunching(false));
      return;
    }
    if (weeklyParam === '1' && chaptersParam && prefixParam && autoParam === '1') {
      // Strictly lock Weekly Checkpoint tests (`WKTST-*`) to their scheduled test date only
      if (prefixParam.startsWith('WKTST-')) {
        const plan = computeQuantPlan({
          config: quantPlan,
          todayStr: getIstDateStr(),
          targetExamDate,
          streak,
          solvedById,
          patternStats,
          mockHistory,
        });
        const target = plan.weeklyCheckpoints.find((w) => w.testIdPrefix === prefixParam);
        if (target && !target.isTestDay) {
          emitToast(
            target.isPastDate
              ? `Week ${target.week} test window closed (${formatShortDate(target.endDate)}).`
              : `Week ${target.week} test unlocks only on ${formatShortDate(target.endDate)}.`,
            'warning'
          );
          return;
        }
      }
      const chList = chaptersParam.split('||').map((x) => x.trim()).filter(Boolean);
      const testTitle = titleParam || 'Weekly Quant Checkpoint';
      setLaunching(true);
      setLaunchError(null);
      buildMultiChapterQuantTest({
        idPrefix: prefixParam,
        title: testTitle,
        chapters: chList,
        count: 25,
        mins: 15,
        mockHistory,
        solvedById,
      })
        .then((p) => {
          setActivePaper(p);
          emitToast(
            `${p.coveredTypes} of ${p.totalTypes} types sampled${
              p.newTypesPicked > 0 ? ` (${p.newTypesPicked} new)` : ' (rotating oldest)'
            }`,
            'info'
          );
        })
        .catch(() => setLaunchError(`Could not load ${testTitle}.`))
        .finally(() => setLaunching(false));
      return;
    }
    if (tParam === 'chapter' && topicParam && autoParam === '1') {
      const targetSubj: PracticeSubject =
        sParam && ['Quant', 'Reasoning', 'English', 'GS', 'Computer'].includes(sParam) ? sParam : 'Quant';
      setLaunching(true);
      setLaunchError(null);
      buildChapterwiseTest({
        subject: targetSubj,
        chapter: topicParam,
        count: 15,
        mins: 9,
        mockHistory,
        solvedById,
      })
        .then((p) => {
          setActivePaper(p);
          emitToast(
            `${p.coveredTypes} of ${p.totalTypes} types sampled${
              p.newTypesPicked > 0 ? ` (${p.newTypesPicked} new)` : ' (rotating oldest)'
            }`,
            'info'
          );
        })
        .catch(() => setLaunchError(`Could not load chapterwise test for ${topicParam}.`))
        .finally(() => setLaunching(false));
    }
  }, [searchParams, setSearchParams, mockHistory, solvedById]);

  const myRow = rows.find(
    (r) =>
      (session?.userId && r.user_id === session.userId) ||
      String(r.display_name || '').trim().toLowerCase() === String(hunterName || '').trim().toLowerCase()
  );
  const updatedText = dataUpdatedAt
    ? `Updated ${new Date(dataUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : 'Live ranking';

  async function launchDaily() {
    setLaunching(true);
    setLaunchError(null);
    try {
      const paper = await buildDailyRankedPaper(dateStr, mode, tierMode);
      setActivePaper(paper);
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : 'Failed to build paper.');
    } finally {
      setLaunching(false);
    }
  }

  async function handleFinishMock(res: CbtFinishedPayload) {
    setActivePaper(null);
    setActiveInitialSnap(null);
    setResumeSnap(null);
    setReport(res);
    setReportFromHistory(false);
    setLegacyAttemptMeta(null);
    saveArchivedReport(res);
    saveMockReport(res as unknown as Omit<import('@/lib/types').ArchivedMockReport, 'savedAt'>);
    try {
      localStorage.setItem(LAST_REPORT_KEY, JSON.stringify(res));
    } catch {
      // ignore quota
    }

    const topicAgg = new Map<
      string,
      { subject: string; topic: string; subTopic?: string; right: number; wrong: number; skipped: number; sec: number }
    >();
    for (const it of res.items) {
      const k = `${it.subject}|${it.question.topic}|${it.question.subTopic ?? ''}`;
      const cur = topicAgg.get(k) ?? {
        subject: it.subject,
        topic: it.question.topic,
        subTopic: it.question.subTopic,
        right: 0,
        wrong: 0,
        skipped: 0,
        sec: 0,
      };
      cur.sec += it.timeSpent;
      if (it.userAns === null) cur.skipped++;
      else if (it.userAns === it.question.ans) cur.right++;
      else cur.wrong++;
      topicAgg.set(k, cur);
    }

    // Update 5-box Type Memory SRS with SSC CGL 36s/45s speed gate on every timed test
    recordTypeSrsBatch(
      res.items.map((it) => ({
        subject: it.subject,
        chapter: it.question.topic,
        pattern: it.question.bookPattern || it.question.subTopic || it.question.topic,
        outcome: it.userAns === null ? 'skipped' : it.userAns === it.question.ans ? 'correct' : 'wrong',
        sec: it.timeSpent,
        timed: true,
      }))
    );

    saveMockAttempt({
      id: res.paper.id,
      title: res.paper.title,
      tier: res.paper.tier,
      rawScore: res.rawScore,
      maxScore: res.maxScore,
      accuracy: res.accuracy,
      avgSec: res.avgSec,
      correct: res.correct,
      wrong: res.wrong,
      skipped: res.skipped,
      sections: res.sectionSummaries,
      topicStats: Array.from(topicAgg.values()).map((t) => ({
        ...t,
        sec: Math.round(t.sec * 10) / 10,
      })),
      wrongQuestions: res.items
        .filter((it) => it.userAns !== null && it.userAns !== it.question.ans)
        .map((it) => ({
          id: it.question.id,
          subject: it.subject,
          topic: it.question.topic,
          subTopic: it.question.subTopic,
          targetSec: it.question.timeSec,
          passTag: it.question.passTag,
          q: it.question.q,
          opts: it.question.opts,
          ans: it.question.ans,
          sol: it.question.sol,
          shortcut: it.question.shortcut,
          timeSpent: it.timeSpent,
        })),
    });

    // Always save Daily Ranked attempt locally AND publish to Supabase (signed-in JWT or anon fallback)
    if (res.paper.dailyMeta) {
      const dm = res.paper.dailyMeta;
      const lbRow: LeaderboardRow = {
        user_id: session?.userId ?? null,
        display_name: hunterName || 'Aspirant',
        score: Math.round(res.rawScore * 100) / 100,
        max_score: res.maxScore,
        accuracy: res.accuracy,
        avg_sec: res.avgSec,
        format: `${dm.tier}_${dm.mode}_DAILY`,
        created_at: new Date().toISOString(),
      };
      saveLocalLbRow(dm.weekId, lbRow);

      try {
        const { data: authData } = await supabase.auth.getSession();
        const bearer = authData.session?.access_token || SUPABASE_ANON_KEY;
        const postBody = JSON.stringify({
          week_id: dm.weekId,
          user_id: lbRow.user_id,
          display_name: lbRow.display_name,
          score: lbRow.score,
          max_score: lbRow.max_score,
          accuracy: lbRow.accuracy,
          avg_sec: lbRow.avg_sec,
          format: lbRow.format,
        });
        let postRes = await fetch(`${SUPABASE_URL}/rest/v1/mock_attempts`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${bearer}`,
            Prefer: 'return=minimal',
          },
          body: postBody,
        });
        if (!postRes.ok && bearer !== SUPABASE_ANON_KEY && (postRes.status === 401 || postRes.status === 403)) {
          postRes = await fetch(`${SUPABASE_URL}/rest/v1/mock_attempts`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: SUPABASE_ANON_KEY,
              Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
              Prefer: 'return=minimal',
            },
            body: postBody,
          });
        }
        if (postRes.ok) {
          setLbNotice('Score published to Daily Leaderboard.');
        } else {
          setLbNotice(`Saved on this device — live leaderboard sync returned HTTP ${postRes.status}.`);
        }
      } catch {
        setLbNotice('Saved on this device — will appear online once connected.');
      }
      qc.invalidateQueries({ queryKey: ['daily-lb', dm.weekId] });
      qc.invalidateQueries({ queryKey: ['arena-lb', dm.weekId] });
    }
  }

  // ---------------- ACTIVE CBT FULL-SCREEN ----------------
  if (activePaper) {
    return (
      <CbtRunner
        paper={activePaper}
        candidateName={hunterName}
        initialState={activeInitialSnap}
        onFinish={handleFinishMock}
        onExit={() => {
          setActivePaper(null);
          setActiveInitialSnap(null);
          try {
            const raw = localStorage.getItem(ACTIVE_CBT_SAVE_KEY);
            setResumeSnap(raw ? (JSON.parse(raw) as SavedCbtSnapshot) : null);
          } catch {
            // ignore
          }
        }}
      />
    );
  }

  // ---------------- POST-MOCK REPORT VIEW ----------------
  if (report) {
    const pct = Math.round((Math.max(0, report.rawScore) / Math.max(1, report.maxScore)) * 100);
    const wrongOnlyItems = report.items.filter((it) => it.userAns !== null && it.userAns !== it.question.ans);
    const slowQuantItems = report.items.filter(
      (it) => it.subject === 'Quant' && it.timeSpent > 45
    );
    return (
      <div className="page-enter space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              const backToHist = reportFromHistory;
              setReport(null);
              setReportFromHistory(false);
              setLegacyAttemptMeta(null);
              if (backToHist) {
                setTab('history');
              } else {
                try {
                  localStorage.removeItem(LAST_REPORT_KEY);
                } catch {
                  // ignore
                }
              }
            }}
            className="btn-subtle inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            {reportFromHistory ? 'Back to History' : 'Back to Mock Tests'}
          </button>
          {report.items.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setReport(null);
                setActiveInitialSnap(null);
                setActivePaper(report.paper);
              }}
              className="btn-subtle inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Re-attempt Full
            </button>
            {report.wrong + report.skipped > 0 && (
              <button
                type="button"
                onClick={() => {
                  const retryItems = report.items.filter(
                    (it) => it.userAns === null || it.userAns === undefined || it.userAns !== it.question.ans
                  );
                  if (retryItems.length === 0) return;
                  const bySubj = new Map<string, MockQuestion[]>();
                  for (const it of retryItems) {
                    const key = it.subject || it.question.subject || 'Quant';
                    const arr = bySubj.get(key) ?? [];
                    arr.push(it.question);
                    bySubj.set(key, arr);
                  }
                  const retrySections = Array.from(bySubj.entries()).map(([subj, qs]) => ({
                    name: `${subj} (Retry)`,
                    subject: subj,
                    mins: Math.max(1, Math.ceil(qs.length * 0.6)),
                    questions: qs,
                  }));
                  const totalRetry = retryItems.length;
                  const retryPaper: BuiltMockPaper = {
                    id: `RETRY-${report.paper.id}-${Date.now()}`,
                    title: `Retry Wrong + Skipped · ${report.paper.title}`,
                    tier: report.paper.tier,
                    pos: report.paper.pos,
                    neg: report.paper.neg,
                    maxScore: totalRetry * report.paper.pos,
                    shiftTier: report.paper.shiftTier,
                    sections: retrySections,
                  };
                  setReport(null);
                  setActiveInitialSnap(null);
                  setActivePaper(retryPaper);
                  emitToast(`Loaded ${totalRetry} wrong/skipped Qs (${Math.max(1, Math.ceil(totalRetry * 0.6))}m SSC pace)`, 'info');
                }}
                className="btn-subtle inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--accent)' }}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Re-attempt Wrong + Skipped ({report.wrong + report.skipped})
              </button>
            )}
            <button
              type="button"
              disabled={exportingPdf}
              onClick={async () => {
                setExportingPdf(true);
                try {
                  await exportMockAnalysisPdf(report, hunterName);
                } finally {
                  setExportingPdf(false);
                }
              }}
              className="btn-subtle inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
              {exportingPdf ? 'Building PDF…' : 'Export Analysis PDF'}
            </button>
            {report.wrong + report.skipped > 0 && (
              <button
                type="button"
                disabled={exportingWeakPdf}
                onClick={async () => {
                  setExportingWeakPdf(true);
                  try {
                    await exportMockAnalysisPdf(report, hunterName, { onlyWeak: true });
                    emitToast('Exported Weak Qs revision PDF', 'success');
                  } finally {
                    setExportingWeakPdf(false);
                  }
                }}
                className="btn-subtle inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
              >
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                {exportingWeakPdf ? 'Exporting…' : 'Weak Qs PDF'}
              </button>
            )}
            {report.wrong + report.skipped > 0 && (
              <button
                type="button"
                disabled={drillingWeak}
                onClick={async () => {
                  setDrillingWeak(true);
                  try {
                    const targets = report.items
                      .filter((it) => it.userAns !== it.question.ans)
                      .sort((a, b) => {
                        const aw = a.userAns !== null ? 0 : 1;
                        const bw = b.userAns !== null ? 0 : 1;
                        if (aw !== bw) return aw - bw;
                        return b.timeSpent - a.timeSpent;
                      })
                      .map((it) => it.question);
                    const drill = await buildWeakTopicsRecoveryPaper(targets, 15);
                    if (drill.sections[0]?.questions.length) {
                      setReport(null);
                      setActivePaper(drill);
                    } else {
                      emitToast('No extra similar questions available yet', 'info');
                    }
                  } finally {
                    setDrillingWeak(false);
                  }
                }}
                className="btn-subtle inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                style={{ color: 'var(--accent)', borderColor: 'var(--border-strong)' }}
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                {drillingWeak ? 'Building Drill…' : 'Drill Weak Topics (15 Qs)'}
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="btn-subtle hidden items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold sm:inline-flex"
              aria-label="Print mock report"
              title="Print clean A4 report"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print
            </button>
            {slowQuantItems.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const slowPaper: BuiltMockPaper = {
                    id: `slow-q-${Date.now()}`,
                    title: `${report.paper.title} · Slow Quant (>45s)`,
                    tier: report.paper.tier,
                    pos: report.paper.pos,
                    neg: report.paper.neg,
                    maxScore: slowQuantItems.length * report.paper.pos,
                    sections: [
                      {
                        name: 'Slow Quant Speed Retry',
                        subject: 'Quant',
                        mins: Math.max(2, Math.ceil(slowQuantItems.length * 0.6)),
                        questions: slowQuantItems.map((it) => it.question),
                      },
                    ],
                  };
                  setReport(null);
                  setActivePaper(slowPaper);
                }}
                className="btn-subtle inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
                style={{ color: 'var(--warning)' }}
              >
                <Play className="h-3 w-3" aria-hidden="true" />
                Retry {slowQuantItems.length} Slow Quant (&gt;45s)
              </button>
            )}
            {wrongOnlyItems.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const retryPaper: BuiltMockPaper = {
                    id: `retry-${Date.now()}`,
                    title: `${report.paper.title} · Wrong Only`,
                    tier: report.paper.tier,
                    pos: report.paper.pos,
                    neg: report.paper.neg,
                    maxScore: wrongOnlyItems.length * report.paper.pos,
                    sections: [
                      {
                        name: 'Wrong Questions Retry',
                        subject: wrongOnlyItems[0].subject,
                        mins: Math.max(2, wrongOnlyItems.length),
                        questions: wrongOnlyItems.map((it) => it.question),
                      },
                    ],
                  };
                  setReport(null);
                  setActivePaper(retryPaper);
                }}
                className="btn-cta inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
              >
                <Play className="h-3 w-3" aria-hidden="true" />
                Retry {wrongOnlyItems.length} Wrong
              </button>
            )}
          </div>
          )}
        </div>

        {lbNotice && (
          <div
            className="rounded-xl border px-3.5 py-2 text-xs font-medium"
            style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--accent-bg)', color: 'var(--text)' }}
          >
            {lbNotice}
          </div>
        )}

        <section data-spotlight className="studio-card hero-surface studio-spotlight space-y-5 overflow-hidden p-5 sm:p-6">
          {(() => {
            const norm = computeNormalizedScore(report.rawScore, report.maxScore, report.paper.shiftTier);
            const deltaSign = norm.delta >= 0 ? '+' : '';
            const shiftColor =
              norm.shift === 'Hard'
                ? { bg: 'var(--danger-bg)', fg: 'var(--danger)' }
                : norm.shift === 'Easy'
                  ? { bg: 'var(--success-bg)', fg: 'var(--success)' }
                  : { bg: 'var(--warning-bg)', fg: 'var(--warning)' };
            const ringR = 34;
            const ringC = 2 * Math.PI * ringR;
            const ringPct = Math.max(0, Math.min(100, pct));
            const ringOff = ringC * (1 - ringPct / 100);
            const isT2Report = report.paper.tier === 'T2';
            const meritSecSum = isT2Report
              ? report.sectionSummaries
                  .filter((s) => s.subject !== 'Computer')
                  .reduce((acc, s) => acc + (s.correct * report.paper.pos - s.wrong * report.paper.neg), 0)
              : null;
            const compSec = isT2Report ? report.sectionSummaries.find((s) => s.subject === 'Computer') : null;
            const compMarks = compSec ? compSec.correct * report.paper.pos - compSec.wrong * report.paper.neg : 0;
            return (
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-1 items-center gap-4">
                  {/* Inline SVG Radial Score Ring */}
                  <div className="relative h-[82px] w-[82px] shrink-0" aria-label={`Score ${pct}%`}>
                    <svg viewBox="0 0 84 84" className="h-full w-full -rotate-90">
                      <circle cx="42" cy="42" r={ringR} fill="none" stroke="var(--surface-2)" strokeWidth="7" />
                      <circle
                        cx="42"
                        cy="42"
                        r={ringR}
                        fill="none"
                        stroke={ringPct >= 65 ? 'var(--success)' : ringPct >= 40 ? 'var(--accent)' : 'var(--warning)'}
                        strokeWidth="7"
                        strokeLinecap="round"
                        strokeDasharray={ringC}
                        strokeDashoffset={ringOff}
                        style={{ transition: 'stroke-dashoffset 0.8s cubic-bezier(0.22, 1, 0.36, 1)' }}
                      />
                    </svg>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="tabular-nums text-[15px] font-semibold leading-none"><CountUp value={pct} suffix="%" /></span>
                      <span className="mt-0.5 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                        score
                      </span>
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                        Mock report · {report.paper.title}
                      </span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                        style={{ backgroundColor: shiftColor.bg, color: shiftColor.fg }}
                        title="Hidden during exam — revealed only after submit to mirror real SSC shifts"
                      >
                        {norm.shift} shift (revealed post-submit)
                      </span>
                    </div>
                    <h1 className="tabular-nums mt-1 text-2xl font-medium tracking-tight sm:text-[26px]">
                      <CountUp value={report.rawScore} decimals={2} />{' '}
                      <span className="text-base font-medium" style={{ color: 'var(--text-muted)' }}>
                        / {report.maxScore}
                      </span>
                    </h1>
                    <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {report.correct} right · {report.wrong} wrong · {report.skipped} skipped · {report.accuracy}% accuracy · {report.avgSec}s/Q
                    </p>
                    {isT2Report && meritSecSum !== null && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs tabular-nums">
                        <span
                          className="rounded-lg border px-2.5 py-1 font-medium"
                          style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--accent-bg)', color: 'var(--text)' }}
                        >
                          Paper-I merit: <strong>{meritSecSum.toFixed(1)}</strong> / 390
                        </span>
                        <span
                          className="rounded-lg border border-dashed px-2.5 py-1"
                          style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                        >
                          Qualifying Computer: <strong style={{ color: 'var(--text)' }}>{compMarks.toFixed(1)}</strong> / 60 (not in rank)
                        </span>
                      </div>
                    )}
                  </div>
                </div>
                <div className="studio-subcard px-4 py-2.5 text-right">
                  <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    Est. normalized score
                  </div>
                  <div className="tabular-nums mt-0.5 text-lg font-semibold">
                    <CountUp value={norm.normalized} decimals={2} />{' '}
                    <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>/ {report.maxScore}</span>
                  </div>
                  <div className="tabular-nums text-[11px] font-semibold" style={{ color: norm.delta >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                    {deltaSign}{norm.delta.toFixed(1)} shift adj.
                  </div>
                </div>
              </div>
            );
          })()}

          <div
            className={`grid-stagger grid grid-cols-2 gap-2.5 ${
              report.sectionSummaries.length === 5
                ? 'md:grid-cols-3 lg:grid-cols-5'
                : report.sectionSummaries.length <= 2
                  ? 'sm:grid-cols-2'
                  : 'sm:grid-cols-2 lg:grid-cols-4'
            }`}
          >
            {report.sectionSummaries.map((s) => {
              const sMarks = (s.correct * report.paper.pos - s.wrong * report.paper.neg).toFixed(1);
              const sMax = s.total * report.paper.pos;
              const sAcc = s.correct + s.wrong > 0 ? Math.round((s.correct / (s.correct + s.wrong)) * 100) : 0;
              const shortLabel =
                s.subject === 'Quant'
                  ? 'Quant'
                  : s.subject === 'Reasoning'
                    ? 'Reasoning'
                    : s.subject === 'English'
                      ? 'English'
                      : s.subject === 'GA'
                        ? 'General Awareness'
                        : s.subject === 'Computer'
                          ? 'Computer'
                          : s.name;
              const okW = (s.correct / Math.max(1, s.total)) * 100;
              const badW = (s.wrong / Math.max(1, s.total)) * 100;
              const ringR = 16;
              const ringC = 2 * Math.PI * ringR;
              const okLen = (okW / 100) * ringC;
              const badLen = (badW / 100) * ringC;
              const secAttemptItems = report.items.filter((it) => it.sectionName === s.name && it.userAns !== null);
              const secAvgSec =
                secAttemptItems.length > 0
                  ? Math.round(secAttemptItems.reduce((sum, it) => sum + it.timeSpent, 0) / secAttemptItems.length)
                  : null;
              const timeColor =
                secAvgSec === null
                  ? 'var(--text-muted)'
                  : secAvgSec <= 36
                    ? 'var(--success)'
                    : secAvgSec <= 50
                      ? 'var(--warning)'
                      : 'var(--danger)';
              const timeBg =
                secAvgSec === null
                  ? 'var(--surface-2)'
                  : secAvgSec <= 36
                    ? 'var(--success-bg)'
                    : secAvgSec <= 50
                      ? 'var(--warning-bg)'
                      : 'var(--danger-bg)';
              const paceWord = secAvgSec === null ? '' : secAvgSec <= 36 ? 'Fast' : secAvgSec <= 50 ? 'OK' : 'Slow';
              return (
                <div
                  key={s.name}
                  className={`studio-subcard p-3 ${s.subject === 'Computer' ? 'border-dashed' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">{shortLabel}</span>
                    {s.subject === 'Computer' ? (
                      <span className="rounded px-1.5 py-0.5 text-[11px] font-semibold" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}>
                        Qual.
                      </span>
                    ) : (
                      secAvgSec !== null && (
                        <span
                          className="tabular-nums rounded px-1.5 py-0.5 text-[11px] font-semibold"
                          style={{ backgroundColor: timeBg, color: timeColor }}
                          title="Average time per attempted Q (Tier-1 benchmark: 36s)"
                        >
                          {secAvgSec}s · {paceWord}
                        </span>
                      )
                    )}
                  </div>
                  <div className="mt-2 flex items-center gap-3">
                    <svg width="42" height="42" viewBox="0 0 42 42" className="shrink-0 -rotate-90" aria-hidden="true">
                      <circle cx="21" cy="21" r={ringR} fill="none" stroke="var(--surface-2)" strokeWidth="4.5" />
                      <circle
                        cx="21"
                        cy="21"
                        r={ringR}
                        fill="none"
                        stroke="var(--success)"
                        strokeWidth="4.5"
                        strokeDasharray={`${okLen} ${ringC}`}
                        strokeLinecap="round"
                        style={{ transition: 'stroke-dasharray 0.55s ease' }}
                      />
                      <circle
                        cx="21"
                        cy="21"
                        r={ringR}
                        fill="none"
                        stroke="var(--danger)"
                        strokeWidth="4.5"
                        strokeDasharray={`${badLen} ${ringC}`}
                        strokeDashoffset={-okLen}
                        style={{ transition: 'stroke-dasharray 0.55s ease' }}
                      />
                    </svg>
                    <div className="min-w-0 flex-1">
                      <div className="tabular-nums text-sm font-semibold">
                        {sMarks} <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>/ {sMax}</span>
                      </div>
                      <div className="tabular-nums mt-0.5 flex flex-wrap items-center justify-between gap-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        <span>{s.correct}✓ · {s.wrong}✕ · {s.skipped} skip</span>
                        <span className="font-semibold" style={{ color: sAcc >= 75 ? 'var(--success)' : sAcc >= 55 ? 'var(--text)' : 'var(--warning)' }}>
                          {sAcc}%
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Real-Exam Time-Management Diagnostic + Percentile & Cutoff Ruler */}
          {(() => {
            let fastRight = 0;
            let slowRight = 0;
            let hurryMiss = 0;
            let timeSink = 0;
            let skipSaveSec = 0;
            for (const it of report.items) {
              if (it.userAns === null) continue;
              const ok = it.userAns === it.question.ans;
              if (ok && it.timeSpent <= 30) fastRight++;
              else if (ok && it.timeSpent > 45) slowRight++;
              else if (!ok && it.timeSpent <= 20) hurryMiss++;
              else if (!ok && it.timeSpent > 45) timeSink++;
              if (!ok && it.timeSpent > 50) skipSaveSec += it.timeSpent - 20;
            }
            const bucketSum = Math.max(1, fastRight + slowRight + hurryMiss + timeSink);
            const scorePct = Math.max(0, Math.min(100, (report.rawScore / Math.max(1, report.maxScore)) * 100));
            const estPctile = Math.min(99.9, Math.max(1, Math.round(scorePct * 1.12 * 10) / 10));
            const isT2 = report.paper.tier === 'T2';
            const scaleMax = isT2 ? 390 : 200;
            const meritRaw = isT2
              ? report.sectionSummaries
                  .filter((s) => s.subject !== 'Computer')
                  .reduce((acc, s) => acc + (s.correct * report.paper.pos - s.wrong * report.paper.neg), 0)
              : report.rawScore;
            const scaledScore =
              report.maxScore >= 180
                ? Math.max(0, meritRaw)
                : (Math.max(0, report.rawScore) / Math.max(1, report.maxScore)) * scaleMax;
            const cutoffs: ReadonlyArray<[string, number]> = isT2
              ? [['ST', 268], ['SC', 282], ['EWS', 302], ['OBC', 308], ['UR', 325]]
              : [['ST', 108], ['SC', 118], ['EWS', 134], ['OBC', 138], ['UR', 148]];
            const userPinPct = Math.max(1, Math.min(99, (scaledScore / scaleMax) * 100));
            return (
              <div className={`grid grid-cols-1 divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)] ${report.items.length > 0 ? 'lg:grid-cols-2 lg:divide-x lg:divide-y-0' : ''}`}>
                {/* Stacked 4-segment Speed Diagnostic Bar (hidden on legacy summary reports without per-Q timings) */}
                {report.items.length > 0 && (
                <div className="space-y-2.5 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold">Pacing breakdown</span>
                    {skipSaveSec > 0 && (
                      <span className="tabular-nums text-xs" style={{ color: 'var(--text-muted)' }}>
                        2-round skip saves ~{Math.round(skipSaveSec)}s
                      </span>
                    )}
                  </div>
                  <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                    {fastRight > 0 && <div style={{ width: `${(fastRight / bucketSum) * 100}%`, backgroundColor: 'var(--success)' }} />}
                    {slowRight > 0 && <div style={{ width: `${(slowRight / bucketSum) * 100}%`, backgroundColor: 'var(--accent)' }} />}
                    {hurryMiss > 0 && <div style={{ width: `${(hurryMiss / bucketSum) * 100}%`, backgroundColor: 'var(--warning)' }} />}
                    {timeSink > 0 && <div style={{ width: `${(timeSink / bucketSum) * 100}%`, backgroundColor: 'var(--danger)' }} />}
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                    {([
                      ['Fast & right (≤30s)', fastRight, 'var(--success)'],
                      ['Slow & right (>45s)', slowRight, 'var(--accent)'],
                      ['Hurry miss (≤20s)', hurryMiss, 'var(--warning)'],
                      ['Time sink (>45s wrong)', timeSink, 'var(--danger)'],
                    ] as const).map(([label, val, col]) => (
                      <div key={label} className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: col }} />
                          <span className="truncate">{label}</span>
                        </span>
                        <span className="tabular-nums font-semibold">{val}</span>
                      </div>
                    ))}
                  </div>
                  {(() => {
                    let p1Miss = 0;
                    let traps = 0;
                    let trapSec = 0;
                    for (const it of report.items) {
                      const target = it.question.timeSec ?? 36;
                      if (it.userAns !== null && it.userAns !== it.question.ans && it.question.passTag === 'PASS_1_FAST') p1Miss++;
                      if (it.timeSpent > target * 1.5) {
                        traps++;
                        trapSec += it.timeSpent - target;
                      }
                    }
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        <span>Pass-1 misses: <strong style={{ color: p1Miss > 0 ? 'var(--danger)' : 'var(--text)' }}>{p1Miss}</strong></span>
                        <span>Time traps (&gt;1.5× target): <strong style={{ color: traps > 0 ? 'var(--warning)' : 'var(--text)' }}>{traps}</strong>{trapSec > 0 ? ` (−${Math.round(trapSec)}s)` : ''}</span>
                      </div>
                    );
                  })()}
                </div>
                )}

                {/* Horizontal Cutoff Ruler */}
                <div className="space-y-2.5 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold">
                      Est. percentile:{' '}
                      <span className="tabular-nums" style={{ color: 'var(--accent)' }}>~{estPctile}%ile</span>
                      <span className="ml-2 text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                        vs {isT2 ? 'Paper-I (390)' : 'Tier-1 (200)'}
                      </span>
                    </div>
                    <span className="tabular-nums text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      You: {scaledScore.toFixed(1)} / {scaleMax}
                    </span>
                  </div>
                  <div className="relative pb-2 pt-2">
                    <div className="relative h-2 w-full rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                      <div
                        className="bar-grow-x h-full rounded-full transition-[width] duration-300"
                        style={{
                          width: `${userPinPct}%`,
                          backgroundColor: 'var(--accent)',
                        }}
                      />
                      {cutoffs.map(([cat, req]) => {
                        const pos = (req / scaleMax) * 100;
                        const pass = scaledScore >= req;
                        return (
                          <div
                            key={cat}
                            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
                            style={{ left: `${pos}%` }}
                            title={`${cat}: ${req}`}
                          >
                            <div
                              className="h-3.5 w-[2px] rounded-full"
                              style={{ backgroundColor: pass ? 'var(--success)' : 'var(--text-muted)' }}
                            />
                          </div>
                        );
                      })}
                      {/* User Score Pin */}
                      <div
                        className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow"
                        style={{
                          left: `${userPinPct}%`,
                          backgroundColor: 'var(--surface)',
                          borderColor: 'var(--accent)',
                        }}
                        title={`Your score: ${scaledScore.toFixed(1)}`}
                      />
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                      {cutoffs.map(([cat, req]) => {
                        const pass = scaledScore >= req;
                        const gap = Math.round(scaledScore - req);
                        return (
                          <span
                            key={cat}
                            className="font-medium"
                            style={{ color: pass ? 'var(--success)' : 'var(--text-muted)' }}
                          >
                            {cat} {req}{' '}
                            <span className="text-[11px] font-semibold">
                              {pass ? 'Cleared' : `(−${Math.abs(gap)})`}
                            </span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </section>

        {legacyAttemptMeta ? (
          <section className="studio-card space-y-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Saved Attempt Summary</h2>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {legacyAttemptMeta.date ? `Attempted on ${legacyAttemptMeta.date} · ` : ''}
                  Full question-by-question review is saved automatically for attempts completed after this update.
                </p>
              </div>
            </div>
            {legacyAttemptMeta.topicStats.length > 0 ? (
              <div className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]">
                {legacyAttemptMeta.topicStats.map((ts, ti) => {
                  const att = ts.right + ts.wrong;
                  const tAcc = att > 0 ? Math.round((ts.right / att) * 100) : 0;
                  const tAvg = att + ts.skipped > 0 ? Math.round(ts.sec / (att + ts.skipped)) : 0;
                  const col = tAcc >= 75 ? 'var(--success)' : tAcc >= 50 ? 'var(--warning)' : 'var(--danger)';
                  const pSubj = mapMockSubjectToPractice(ts.subject);
                  const pTopic = pSubj === 'Quant' ? mapMockTopicToChapter('Quant', ts.topic) : ts.topic;
                  return (
                    <div key={`${ts.subject}-${ts.topic}-${ti}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold">
                          {pSubj} · {pTopic}
                          {ts.subTopic ? ` · ${ts.subTopic}` : ''}
                        </div>
                        <div className="tabular-nums mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {ts.right}✓ · {ts.wrong}✕ · {ts.skipped} skip · {tAvg}s/Q
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5">
                        <span className="font-semibold tabular-nums" style={{ color: col }}>
                          {att > 0 ? `${tAcc}%` : '—'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const params = new URLSearchParams({ subject: pSubj, topic: pTopic });
                            if (ts.subTopic) {
                              params.set('pattern', ts.subTopic);
                              if (pSubj === 'Quant') params.set('book', 'aditya');
                            } else if (pSubj === 'Quant') {
                              params.set('book', 'pyq2526');
                            }
                            navigate(`/practice?${params.toString()}`);
                          }}
                          className="btn-subtle rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                          style={{ color: 'var(--accent)' }}
                        >
                          Revise →
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                Section scores and percentile estimates above are reconstructed from your saved attempt history.
              </p>
            )}
          </section>
        ) : (
        <MockQuestionReviewer
          report={report}
          starredIds={starredIds}
          questionNotes={questionNotes}
          solvedById={solvedById}
          typeSrs={typeSrs}
          existingTags={(() => {
            const map: Record<string, import('@/lib/types').MistakeTag> = {};
            for (const [id, rec] of Object.entries(solvedById)) {
              if (rec?.mistakeTag) map[id] = rec.mistakeTag;
            }
            for (const s of shadows) {
              if (s.mistakeTag) map[s.id] = s.mistakeTag;
            }
            return map;
          })()}
          onToggleStar={(id, snap) => toggleStarId(id, snap)}
          onTagMistake={(id, tag, fallbackShadow) => {
            tagMistake(id, tag, fallbackShadow);
            emitToast(`Tagged as ${tag} · saved to Mistake Vault`, 'success');
          }}
          onSetNote={(id, note) => setQuestionNote(id, note)}
          onPracticeSimilar={(q) => setSimilarSource(q)}
          onReviseType={(subj, topic, pat) => {
            const params = new URLSearchParams({ subject: subj, topic });
            if (pat) {
              params.set('pattern', pat);
              if (subj === 'Quant') params.set('book', 'aditya');
            } else if (subj === 'Quant') {
              params.set('book', 'pyq2526');
            }
            navigate(`/practice?${params.toString()}`);
          }}
        />
        )}
        {similarSource && (
          <SimilarPracticeModal
            source={similarSource}
            onClose={() => setSimilarSource(null)}
          />
        )}
      </div>
    );
  }

  // ---------------- LOBBY VIEW ----------------
  return (
    <div className="page-enter space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[24px] font-medium tracking-tight sm:text-[26px]">Mock Tests</h1>
        <SegmentedTabs
          ariaLabel="Mock Tests sections"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'daily', label: 'Daily' },
            { value: 'queue', label: 'Library' },
            { value: 'chapter', label: 'Chapter' },
            { value: 'custom', label: 'Custom' },
            { value: 'history', label: 'History' },
          ]}
        />
      </div>

      {launchError && (
        <div
          className="rounded-xl border px-4 py-2.5 text-xs font-medium"
          style={{
            borderColor: 'var(--danger)',
            backgroundColor: 'var(--danger-bg)',
            color: 'var(--danger)',
          }}
        >
          {launchError}
        </div>
      )}

      {resumeSnap && (
        <div
          className="studio-card flex flex-wrap items-center justify-between gap-3 overflow-hidden border-l-[3.5px] px-4 py-3 sm:px-5"
          style={{ borderLeftColor: 'var(--warning)' }}
        >
          <div className="min-w-0 text-xs">
            <div className="text-[11px] font-semibold" style={{ color: 'var(--warning)' }}>
              Unfinished mock saved
            </div>
            <div className="truncate text-[13.5px] font-semibold">
              {resumeSnap.paper.title} · Sec {resumeSnap.secIdx + 1}/{resumeSnap.paper.sections.length} · Q{resumeSnap.qIdx + 1} · {Math.floor(Math.max(0, resumeSnap.timeLeft) / 60)}m {Math.floor(Math.max(0, resumeSnap.timeLeft) % 60)}s left
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setResumeSnap(null);
                try {
                  localStorage.removeItem(ACTIVE_CBT_SAVE_KEY);
                } catch {
                  // ignore
                }
                emitToast('Saved mock discarded', 'info');
              }}
              className="btn-subtle rounded-lg px-2.5 py-1.5 text-xs font-semibold"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveInitialSnap(resumeSnap);
                setActivePaper(resumeSnap.paper);
              }}
              className="btn-cta inline-flex items-center gap-1 rounded-lg px-3.5 py-1.5 text-xs font-semibold"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Resume
            </button>
          </div>
        </div>
      )}

      {tab === 'daily' && (
        <section data-spotlight className="tab-panel-enter studio-card studio-spotlight space-y-4 overflow-hidden p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-medium tracking-tight">Daily Ranked Papers</h2>
                <span className="text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                  2027 pattern · detailed solutions
                </span>
              </div>
              <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                {spec.subtitle} · Same 2027-pattern paper for all users on {formatDisplayDate(dateStr)}
                {(mode === 'QUANT' || mode === 'REASONING') &&
                !mockIndex.some((p) => p.patternGroup === (mode === 'QUANT' ? 'QUANT-SPRINT' : 'REA-SPRINT'))
                  ? ' (drawn from uploaded Tier‑1 mocks)'
                  : ''}
              </p>
            </div>
            <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
              <button
                type="button"
                onClick={() => setScheduleOpen((v) => !v)}
                className="btn-subtle inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold sm:px-2.5 lg:min-h-0"
              >
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                Schedule
              </button>
              <select
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
                aria-label="Select daily paper date"
                className="input-studio min-h-[40px] min-w-0 flex-1 truncate px-3 py-1.5 text-xs font-medium sm:flex-none lg:min-h-0"
              >
                {dates.map((d, i) => {
                  const label = formatDisplayDate(d);
                  return (
                    <option key={d} value={d}>
                      {i === 0 ? `Today (${label})` : i === 1 ? `Yesterday (${label})` : label}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {scheduleOpen && schedulePayload && (() => {
            const todayIso = getIstDateStr(0);
            const entries = Object.entries(schedulePayload.dailySchedule).sort(([a], [b]) => a.localeCompare(b));
            const titleById = new Map(schedulePayload.papers.map((p) => [p.id, p.title]));
            const recentPast = entries.filter(([d]) => d < todayIso).slice(-4);
            const upcoming = entries.filter(([d]) => d >= todayIso).slice(0, 7);
            const shown = [...recentPast, ...upcoming];
            return (
              <div className="rounded-xl border p-3.5 text-xs" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold">Pinned Daily Schedule</span>
                    <span className="ml-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Fixed per IST date · spoiler-free
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setScheduleOpen(false)}
                    aria-label="Close schedule"
                    className="btn-ghost rounded-md p-1"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                <div className="divide-y divide-[var(--border)]">
                  {shown.map(([d, slots]) => {
                    const isToday = d === todayIso;
                    const isPast = d < todayIso;
                    const fullDone = Boolean(mockHistory.some((h) => h.id === `DAILY-${d}-T1-FULL`));
                    const qDone = Boolean(mockHistory.some((h) => h.id === `DAILY-${d}-T1-QUANT`));
                    const rDone = Boolean(mockHistory.some((h) => h.id === `DAILY-${d}-T1-REASONING`));
                    return (
                      <div
                        key={d}
                        className="flex flex-wrap items-center justify-between gap-2 py-2"
                        style={isToday ? { backgroundColor: 'var(--accent-bg)', borderRadius: 8, paddingInline: 8 } : undefined}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-semibold tabular-nums">
                            {formatDisplayDate(d)}
                          </span>
                          {isToday && (
                            <span className="rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold" style={{ backgroundColor: 'var(--surface)', color: 'var(--accent)' }}>
                              Today
                            </span>
                          )}
                          <span style={{ color: 'var(--text-secondary)' }}>
                            {slots.FULL ? `${titleById.get(slots.FULL)?.replace(/SSC CGL 2027 Tier-I · /, '') ?? slots.FULL}${fullDone ? ' ✓' : ''}` : '—'}
                            {' · '}
                            {slots.QUANT ? `${titleById.get(slots.QUANT)?.replace('Daily ', '') ?? slots.QUANT}${qDone ? ' ✓' : ''}` : '—'}
                            {' · '}
                            {slots.REASONING ? `${titleById.get(slots.REASONING)?.replace('Daily ', '') ?? slots.REASONING}${rDone ? ' ✓' : ''}` : '—'}
                          </span>
                        </div>
                        {isPast && (
                          <button
                            type="button"
                            onClick={() => {
                              setDateStr(d);
                              setScheduleOpen(false);
                            }}
                            className="font-semibold hover:opacity-80"
                            style={{ color: 'var(--accent)' }}
                          >
                            Load →
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="grid w-full grid-cols-3 rounded-xl border p-1 sm:inline-flex sm:w-auto"
              style={{ backgroundColor: 'var(--seg-track-bg, var(--surface-2))', borderColor: 'var(--border)' }}
              role="tablist"
              aria-label="Daily paper mode"
            >
              {([
                ['FULL', 'Full Mock', 'Full Mock'],
                ['QUANT', 'Daily Quant', 'Quant'],
                ['REASONING', 'Daily Reasoning', 'Reasoning'],
              ] as const).map(([m, label, shortLabel]) => {
                const active = mode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setMode(m)}
                    className="min-h-[36px] truncate rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors sm:px-3 lg:min-h-0"
                    style={{
                      backgroundColor: active ? 'var(--seg-active-bg, var(--surface))' : 'transparent',
                      color: active ? 'var(--seg-active-ink, var(--text))' : 'var(--text-secondary)',
                      boxShadow: active ? 'var(--seg-active-shadow, var(--shadow-sm))' : 'none',
                    }}
                  >
                    <span className="sm:hidden">{shortLabel}</span>
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              disabled={launching}
              onClick={launchDaily}
              className="btn-cta inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold disabled:opacity-50 sm:min-h-0 sm:w-auto"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {launching ? 'Loading Paper…' : `Start ${spec.shortLabel} (${spec.totalQs} Qs · ${spec.mins}m)`}
            </button>
          </div>

          <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)] sm:grid-cols-4">
            <div className="border-b border-r border-[var(--border)] p-3.5 sm:border-b-0">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Your rank</div>
              <div className="font-display tabular-nums mt-0.5 text-sm font-semibold">
                {myRow ? `#${rows.indexOf(myRow) + 1}` : 'Not attempted'}
              </div>
            </div>
            <div className="border-b border-[var(--border)] p-3.5 sm:border-b-0 sm:border-r">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Your score</div>
              <div className="font-display tabular-nums mt-0.5 text-sm font-semibold">
                {myRow ? `${Number(myRow.score).toFixed(2)} / ${spec.maxScore}` : `— / ${spec.maxScore}`}
              </div>
            </div>
            <div className="border-r border-[var(--border)] p-3.5">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Top score</div>
              <div className="font-display tabular-nums mt-0.5 text-sm font-semibold">
                {rows[0] ? `${Number(rows[0].score).toFixed(2)} / ${spec.maxScore}` : `— / ${spec.maxScore}`}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Ranked takers</div>
              <div className="font-display tabular-nums mt-0.5 text-sm font-semibold">{rows.length}</div>
            </div>
          </div>

          <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Live Leaderboard</h3>
                <p className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {isFetching ? 'Refreshing…' : isError ? 'Offline · retry shortly' : updatedText}
                </p>
              </div>
              <button
                type="button"
                onClick={() => refetch()}
                className="btn-subtle inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold lg:min-h-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh
              </button>
            </div>

            {rows.length === 0 ? (
              <p className="py-4 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                No ranked attempts yet for {formatDisplayDate(dateStr)} · {spec.shortLabel}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead style={{ color: 'var(--text-muted)' }}>
                    <tr className="border-b" style={{ borderColor: 'var(--border)' }}>
                      <th className="py-2 pr-3 font-semibold">Rank</th>
                      <th className="py-2 pr-3 font-semibold">Aspirant</th>
                      <th className="py-2 pr-3 font-semibold">Score</th>
                      <th className="py-2 pr-3 font-semibold">Acc</th>
                      <th className="py-2 font-semibold">Avg/Q</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {rows.slice(0, 20).map((r, i) => {
                      const isMe =
                        (session?.userId && r.user_id === session.userId) ||
                        String(r.display_name || '').trim().toLowerCase() === String(hunterName || '').trim().toLowerCase();
                      const medalStyle: React.CSSProperties | undefined =
                        i === 0
                          ? { backgroundColor: 'rgba(245, 158, 11, 0.16)', color: '#d97706' }
                          : i === 1
                            ? { backgroundColor: 'rgba(148, 163, 184, 0.22)', color: 'var(--text)' }
                            : i === 2
                              ? { backgroundColor: 'rgba(180, 83, 9, 0.16)', color: '#b45309' }
                              : undefined;
                      return (
                        <tr
                          key={`${r.user_id ?? r.display_name}-${i}`}
                          className="border-b last:border-0"
                          style={{
                            borderColor: 'var(--border)',
                            backgroundColor: isMe ? 'var(--accent-bg)' : undefined,
                          }}
                        >
                          <td className="py-2 pr-3 font-semibold">
                            {medalStyle ? (
                              <span className="inline-flex h-5 min-w-[26px] items-center justify-center rounded-full px-1.5 text-[10.5px] font-semibold" style={medalStyle}>
                                #{i + 1}
                              </span>
                            ) : (
                              `#${i + 1}`
                            )}
                          </td>
                          <td className="py-2 pr-3">
                            <span className={isMe ? 'font-semibold' : undefined}>{r.display_name || 'Aspirant'}</span>
                            {isMe && (
                              <span
                                className="ml-1.5 rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold"
                                style={{ backgroundColor: 'var(--surface)', color: 'var(--accent)' }}
                              >
                                You
                              </span>
                            )}
                          </td>
                          <td className="py-2 pr-3 font-semibold">
                            {Number(r.score).toFixed(2)} / {r.max_score}
                          </td>
                          <td className="py-2 pr-3">{Math.round(r.accuracy || 0)}%</td>
                          <td className="py-2">{Math.round(r.avg_sec || 0)}s</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {tab === 'queue' && (() => {
        const t2Count = mockIndex.filter((e) => (e.tier ?? 'T1') === 'T2').length;
        const quantCount = mockIndex.filter((e) => e.patternGroup === 'QUANT-SPRINT').length;
        const reaCount = mockIndex.filter((e) => e.patternGroup === 'REA-SPRINT').length;
        const t1Count = mockIndex.length - t2Count - quantCount - reaCount;
        const totalQs = mockIndex.reduce((s, e) => s + (e.curatedCount ?? 0), 0);
        const summaryParts: string[] = [];
        if (t1Count > 0) summaryParts.push(`${t1Count} Tier-1`);
        if (t2Count > 0) summaryParts.push(`${t2Count} Tier-2`);
        if (quantCount > 0) summaryParts.push(`${quantCount} Quant`);
        if (reaCount > 0) summaryParts.push(`${reaCount} Reasoning`);
        const filterChips: Array<readonly ['ALL' | 'T1' | 'T2' | 'QUANT' | 'REA', string]> = [
          ['ALL', 'All'],
          ...(t1Count > 0 ? [['T1', 'Tier-1'] as const] : []),
          ...(t2Count > 0 ? [['T2', 'Tier-2'] as const] : []),
          ...(quantCount > 0 ? [['QUANT', 'Quant'] as const] : []),
          ...(reaCount > 0 ? [['REA', 'Reasoning'] as const] : []),
        ];
        return (
        <section className="tab-panel-enter studio-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] p-5 sm:px-6">
            <div>
              <h2 className="text-base font-semibold">Full &amp; Sectional Paper Library</h2>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {loadingIndex
                  ? 'Loading paper library…'
                  : mockIndex.length === 0
                    ? 'No mock papers uploaded yet.'
                    : `${summaryParts.join(' · ')} (${mockIndex.length} ${mockIndex.length === 1 ? 'paper' : 'papers'} · ${totalQs.toLocaleString()} unique Qs). Every question includes shortcut & step-by-step solutions.`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[160px] flex-1 sm:w-[190px] sm:flex-none">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                  style={{ color: 'var(--text-muted)' }}
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label="Search mock papers"
                  placeholder="Search papers"
                  value={paperQuery}
                  onChange={(e) => setPaperQuery(e.target.value)}
                  className="input-studio min-h-[36px] w-full py-1.5 pl-8 pr-2.5 text-base sm:text-xs xl:min-h-[32px]"
                />
              </div>
              {filterChips.length > 2 && (
              <div
                className="inline-flex max-w-full flex-nowrap overflow-x-auto rounded-lg border p-0.5"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
              >
                {filterChips.map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setTierFilter(k)}
                    className="min-h-[34px] shrink-0 whitespace-nowrap rounded-md px-3 py-1 text-[11px] font-semibold xl:min-h-[30px]"
                    style={{
                      backgroundColor: tierFilter === k ? 'var(--surface)' : 'transparent',
                      color: tierFilter === k ? 'var(--text)' : 'var(--text-secondary)',
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              )}
              <div
                className="inline-flex max-w-full flex-nowrap overflow-x-auto no-scrollbar rounded-lg border p-0.5"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                role="group"
                aria-label="Filter papers by attempt status"
              >
                {([
                  ['ALL', 'Any'],
                  ['UNATTEMPTED', 'Unattempted'],
                  ['ATTEMPTED', 'Attempted'],
                ] as const).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setAttemptFilter(k)}
                    className="min-h-[34px] shrink-0 whitespace-nowrap rounded-md px-3 py-1 text-[11px] font-semibold xl:min-h-[30px]"
                    style={{
                      backgroundColor: attemptFilter === k ? 'var(--surface)' : 'transparent',
                      color: attemptFilter === k ? 'var(--text)' : 'var(--text-secondary)',
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {loadingIndex ? (
            <div className="grid grid-cols-1 gap-2.5 p-5 sm:grid-cols-2 sm:p-6 xl:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="skeleton h-[92px]" />
              ))}
            </div>
          ) : (() => {
            const tokens = paperQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
            const visibleEntries = mockIndex.filter((e) => {
              const tierOk =
                tierFilter === 'ALL'
                  ? true
                  : tierFilter === 'T2'
                    ? (e.tier ?? 'T1') === 'T2'
                    : tierFilter === 'QUANT'
                      ? e.patternGroup === 'QUANT-SPRINT'
                      : tierFilter === 'REA'
                        ? e.patternGroup === 'REA-SPRINT'
                        : (e.tier ?? 'T1') === 'T1' && e.patternGroup !== 'QUANT-SPRINT' && e.patternGroup !== 'REA-SPRINT';
              if (!tierOk) return false;
              if (tokens.length > 0) {
                const hay = `${e.title} ${e.yearTag ?? ''} ${e.tier ?? 'T1'} ${e.patternGroup ?? ''}`.toLowerCase();
                if (!tokens.every((tok) => hay.includes(tok))) return false;
              }
              const solved = Boolean(bestByPaper.get(e.id) || bestByPaper.get(e.title));
              if (attemptFilter === 'ATTEMPTED') return solved;
              if (attemptFilter === 'UNATTEMPTED') return !solved;
              return true;
            });
            const nextUnattempted = visibleEntries.find((e) => !bestByPaper.get(e.id) && !bestByPaper.get(e.title));
            const pairGroups = Array.from(
              mockIndex.reduce((map, e) => {
                if (e.pairId) map.set(e.pairId, (map.get(e.pairId) ?? 0) + 1);
                return map;
              }, new Map<string, number>())
            )
              .filter(([, cnt]) => cnt >= 2)
              .map(([pid]) => pid)
              .sort();
            if (visibleEntries.length === 0) {
              return (
                <div className="px-4 py-12 text-center">
                  <div
                    className="mx-auto mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl border"
                    style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                    aria-hidden="true"
                  >
                    <Search className="h-5 w-5" />
                  </div>
                  <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                    No papers match these filters.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setTierFilter('ALL');
                      setAttemptFilter('ALL');
                      setPaperQuery('');
                    }}
                    className="btn-subtle mt-3 rounded-lg px-3 py-1.5 text-xs font-semibold"
                  >
                    Reset filters
                  </button>
                </div>
              );
            }
            return (
            <>
            {nextUnattempted && attemptFilter !== 'ATTEMPTED' && (
              <div
                className="relative flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-2.5 text-xs sm:px-6"
                style={{ backgroundColor: 'var(--surface-2)', boxShadow: 'inset 2px 0 0 var(--accent)' }}
              >
                <span className="truncate font-medium" style={{ color: 'var(--text)' }}>
                  <span className="mr-1.5 font-semibold" style={{ color: 'var(--accent)' }}>Up next</span>
                  {nextUnattempted.title}
                </span>
                <button
                  type="button"
                  disabled={launching}
                  onClick={async () => {
                    setLaunching(true);
                    try {
                      setActivePaper(await loadCuratedPaper(nextUnattempted));
                    } catch {
                      setLaunchError('Failed to load mock paper.');
                    } finally {
                      setLaunching(false);
                    }
                  }}
                  className="shrink-0 font-semibold transition-opacity hover:opacity-80"
                  style={{ color: 'var(--accent)' }}
                >
                  Start now →
                </button>
              </div>
            )}
            {pairGroups.length > 0 && tierFilter !== 'T1' && (() => {
              const unattemptedPairs = pairGroups.filter((pid) => !bestByPaper.get(pid));
              const collapsedList = showAllPairs
                ? pairGroups
                : (unattemptedPairs.length ? unattemptedPairs : pairGroups).slice(0, 3);
              return (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-2.5 text-xs sm:px-6">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>Combined Q+R</span>
                    <span style={{ color: 'var(--text-muted)' }}>· 50 Qs · 30m:</span>
                    {collapsedList.map((pid) => {
                      const setLabel = pid.replace(/^qr_\d+_/, 'Set ');
                      const bestPair = bestByPaper.get(pid);
                      return (
                        <button
                          key={pid}
                          type="button"
                          disabled={launching}
                          onClick={async () => {
                            setLaunching(true);
                            setLaunchError(null);
                            try {
                              setActivePaper(await loadCombinedPair(pid, setLabel));
                            } catch {
                              setLaunchError('Failed to load combined Q+R paper.');
                            } finally {
                              setLaunching(false);
                            }
                          }}
                          className="btn-subtle inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                        >
                          <Play className="h-3 w-3" aria-hidden="true" />
                          {setLabel}
                          {bestPair ? ` (${bestPair.score}/${bestPair.maxScore})` : ''}
                        </button>
                      );
                    })}
                  </div>
                  {pairGroups.length > 3 && (
                    <button
                      type="button"
                      onClick={() => setShowAllPairs((v) => !v)}
                      className="shrink-0 text-[11px] font-semibold hover:opacity-80"
                      style={{ color: 'var(--accent)' }}
                    >
                      {showAllPairs ? 'Show fewer' : `Show all ${pairGroups.length} sets`}
                    </button>
                  )}
                </div>
              );
            })()}
            <div
              className={`grid-stagger -mb-px -mr-px grid grid-cols-1 ${
                visibleEntries.length === 1
                  ? ''
                  : visibleEntries.length === 2 || visibleEntries.length === 4
                    ? 'sm:grid-cols-2'
                    : visibleEntries.length >= 8 && visibleEntries.length % 4 === 0
                      ? 'sm:grid-cols-2 xl:grid-cols-4'
                      : 'sm:grid-cols-2 xl:grid-cols-3'
              }`}
            >
              {visibleEntries.map((entry) => {
                  const best = bestByPaper.get(entry.id) ?? bestByPaper.get(entry.title);
                  const isT2 = (entry.tier ?? 'T1') === 'T2';
                  const isSprint = entry.patternGroup === 'QUANT-SPRINT' || entry.patternGroup === 'REA-SPRINT';
                  const secBtns: Array<[string, string]> = isT2
                    ? [['Quant', 'Q'], ['Reasoning', 'R'], ['English', 'E'], ['GA', 'G'], ['Computer', 'C']]
                    : [['Quant', 'Q'], ['Reasoning', 'R'], ['English', 'E'], ['GA', 'G']];
                  return (
                    <div
                      key={entry.id}
                      className="flex h-full min-h-[108px] flex-col justify-between gap-2.5 border-b border-r border-[var(--border)] p-4 transition-colors hover:bg-[var(--surface-hover)] sm:p-5"
                      style={best ? { boxShadow: 'inset 3px 0 0 var(--success)' } : undefined}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[13px] font-semibold leading-snug" style={{ textWrap: 'balance' }}>
                              {entry.title.replace(/Tier-([IVX\d]+)/g, 'Tier\u2011$1')}
                            </span>
                            {best && (
                              <span
                                className="inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums"
                                style={{
                                  backgroundColor: best.accuracy >= 70 ? 'var(--success-bg)' : 'var(--accent-bg)',
                                  borderColor: best.accuracy >= 70 ? 'var(--success-border)' : 'var(--border-strong)',
                                  color: best.accuracy >= 70 ? 'var(--success)' : 'var(--accent)',
                                }}
                                title={`Best attempt: ${best.score}/${best.maxScore} (${best.accuracy}% accuracy)`}
                              >
                                <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true" className="shrink-0">
                                  <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity="0.22" strokeWidth="2.2" />
                                  <circle
                                    cx="8"
                                    cy="8"
                                    r="6"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.2"
                                    strokeLinecap="round"
                                    strokeDasharray={2 * Math.PI * 6}
                                    strokeDashoffset={2 * Math.PI * 6 * (1 - Math.max(0, Math.min(100, best.accuracy)) / 100)}
                                    transform="rotate(-90 8 8)"
                                  />
                                </svg>
                                {best.score}/{best.maxScore} · {best.accuracy}%
                              </span>
                            )}
                          </div>
                          <div className="mt-1 truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                            {isSprint
                              ? `${entry.curatedCount ?? 25} Qs · 15m`
                              : isT2
                                ? `${entry.curatedCount ?? 150} Qs · Tier-2`
                                : `${entry.curatedCount ?? 100} Qs · Tier-1`}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={launching}
                          onClick={async () => {
                            setLaunching(true);
                            try {
                              setActivePaper(await loadCuratedPaper(entry));
                            } catch {
                              setLaunchError('Failed to load mock paper.');
                            } finally {
                              setLaunching(false);
                            }
                          }}
                          className="btn-ghost shrink-0 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:border-[var(--accent)] hover:text-[var(--accent)]" 
                        >
                          {best ? 'Retry' : 'Start'}
                        </button>
                      </div>
                      {!isSprint && (
                      <div className="flex flex-wrap items-center gap-1" role="group" aria-label={`Sectionals for ${entry.title}`}>
                        {secBtns.map(([subj, short]) => (
                          <button
                            key={subj}
                            type="button"
                            disabled={launching}
                            aria-label={`${subj} sectional for ${entry.title}`}
                            title={`${subj} sectional`}
                            onClick={async () => {
                              setLaunching(true);
                              setLaunchError(null);
                              try {
                                setActivePaper(await loadSectionalFromPaper(entry, subj));
                              } catch {
                                setLaunchError(`Failed to load ${subj} sectional.`);
                              } finally {
                                setLaunching(false);
                              }
                            }}
                            className="btn-ghost rounded-md border border-[var(--border)] px-2 py-0.5 text-[11px] font-semibold"
                          >
                            {short}
                          </button>
                        ))}
                      </div>
                      )}
                    </div>
                  );
                })}
            </div>
            </>
            );
          })()}
        </section>
        );
      })()}

      {tab === 'chapter' && (() => {
        const subjSummary = retentionPlan.bySubject[chSubj];
        const baseChapters: Array<{ topic: string; total: number }> =
          chSubj === 'Quant'
            ? ADITYA_CHAPTERS.map((c) => ({ topic: c.topic, total: c.count }))
            : Object.entries(allBankCounts?.[chSubj] ?? {}).map(([topic, count]) => ({
                topic,
                total: Number(count) || 40,
              }));
        // Merge in any manually mastered or touched chapters if Supabase counts are still loading/offline
        const seenTopics = new Set(baseChapters.map((c) => c.topic.toLowerCase()));
        for (const m of subjSummary.masteredChapters) {
          if (!seenTopics.has(m.topic.toLowerCase())) {
            baseChapters.push({ topic: m.topic, total: m.total });
            seenTopics.add(m.topic.toLowerCase());
          }
        }
        const qTok = chQuery.trim().toLowerCase();
        const visibleCh = baseChapters.filter((c) => !qTok || c.topic.toLowerCase().includes(qTok));
        const minsForCount = chCount === 15 ? 9 : chCount === 20 ? 12 : 15;
        const solvedMap = new Map<string, number>();
        for (const rec of Object.values(solvedById)) {
          if (!rec?.subject || !rec?.topic) continue;
          const subj = mapMockSubjectToPractice(rec.subject);
          if (subj !== chSubj) continue;
          const chName = subj === 'Quant' ? mapMockTopicToChapter('Quant', rec.topic) : rec.topic;
          solvedMap.set(chName, (solvedMap.get(chName) ?? 0) + 1);
        }

        const ongoingQuant = chapterResume?.subject === 'Quant' ? chapterResume.topic : null;
        const { eligible: quantMasteredTopics, excludedOngoing } = getEligibleArenaChapters(
          retentionPlan.bySubject.Quant.masteredChapters,
          ongoingQuant
        );

        return (
          <div className="tab-panel-enter space-y-4">
            <div id="type-srs-section" className="scroll-mt-20">
            <TypeSrsPanel
              typeSrs={typeSrs}
              launching={launching}
              onStartDue={async (count) => {
                setLaunching(true);
                setLaunchError(null);
                try {
                  const p = await buildDueTypesDailyPaper({
                    typeSrs,
                    count,
                    rotation: customRotation,
                    fallbackChapters: quantMasteredTopics,
                  });
                  recordCustomRotation(p.sections.flatMap((s) => s.questions));
                  setActivePaper(p);
                  emitToast(p.sourceNote, 'info');
                } catch {
                  setLaunchError('Could not load Due Types SRS sprint.');
                } finally {
                  setLaunching(false);
                }
              }}
              onReviseType={(subj, chapter, pattern) => {
                const params = new URLSearchParams({ subject: subj, topic: chapter });
                if (pattern && pattern !== chapter) {
                  params.set('pattern', pattern);
                  if (subj === 'Quant') params.set('book', 'aditya');
                } else if (subj === 'Quant') {
                  params.set('book', 'pyq2526');
                }
                navigate(`/practice?${params.toString()}`);
              }}
            />
            </div>

            <div id="cumulative-arena-section" className="scroll-mt-20">
            <CumulativeArenaCard
              dateStr={getIstDateStr()}
              masteredChapters={quantMasteredTopics}
              excludedOngoing={excludedOngoing}
              hunterName={hunterName}
              userId={session?.userId}
              launching={launching}
              onStart={async (chList) => {
                setLaunching(true);
                setLaunchError(null);
                try {
                  const p = await buildDailyCumulativeArenaPaper({
                    dateStr: getIstDateStr(),
                    chapters: chList,
                    count: 25,
                    mins: 15,
                  });
                  setActivePaper(p);
                  emitToast(
                    `${p.coveredTypes} of ${p.totalTypes} types · shared daily arena${
                      p.offlineFallback ? ' (offline pool)' : ''
                    }`,
                    'info'
                  );
                } catch {
                  setLaunchError('Could not load Daily Cumulative Arena.');
                } finally {
                  setLaunching(false);
                }
              }}
            />
            </div>

            <section className="studio-card overflow-hidden">
            <div className="space-y-3 border-b border-[var(--border)] p-5 sm:px-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold">Chapterwise Retention Tests</h2>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {subjSummary.allMastered
                      ? `All ${subjSummary.totalChapters} ${chSubj} chapters mastered — switch to full mocks.`
                      : `${subjSummary.masteredChapters.length} / ${subjSummary.totalChapters} ${chSubj} chapters mastered · ${
                          subjSummary.nextDue
                            ? `Next due retention test: ${subjSummary.nextDue.topic}`
                            : 'Mark or master a chapter (≥80% solved) to add it to Today’s Plan'
                        }`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('/quant-plan')}
                    className="btn-subtle rounded-lg px-2.5 py-1.5 text-[11px] font-semibold"
                  >
                    Quant Roadmap →
                  </button>
                  <div
                    className="inline-flex max-w-full flex-nowrap overflow-x-auto no-scrollbar rounded-lg border p-0.5"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                    role="group"
                    aria-label="Chapterwise test question count"
                  >
                    {([
                      [15, '15 Qs · 9m'],
                      [20, '20 Qs · 12m'],
                      [25, '25 Qs · 15m'],
                    ] as const).map(([n, lbl]) => (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={chCount === n}
                        onClick={() => setChCount(n)}
                        className="min-h-[34px] whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold xl:min-h-[30px]"
                        style={{
                          backgroundColor: chCount === n ? 'var(--surface)' : 'transparent',
                          color: chCount === n ? 'var(--text)' : 'var(--text-secondary)',
                        }}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className="inline-flex max-w-full flex-nowrap overflow-x-auto rounded-lg border p-0.5"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                >
                  {(['Quant', 'Reasoning', 'English', 'GS', 'Computer'] as PracticeSubject[]).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setChSubj(s)}
                      className="min-h-[34px] shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold xl:min-h-[30px]"
                      style={{
                        backgroundColor: chSubj === s ? 'var(--surface)' : 'transparent',
                        color: chSubj === s ? 'var(--text)' : 'var(--text-secondary)',
                      }}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <div className="relative min-w-[160px] flex-1 sm:w-[200px] sm:flex-none">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                    style={{ color: 'var(--text-muted)' }}
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    aria-label="Filter chapters"
                    placeholder="Filter chapters"
                    value={chQuery}
                    onChange={(e) => setChQuery(e.target.value)}
                    className="input-studio min-h-[36px] w-full py-1.5 pl-8 pr-2.5 text-base sm:text-xs xl:min-h-[32px]"
                  />
                </div>
              </div>
            </div>

            {visibleCh.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                {chSubj === 'Quant'
                  ? 'No chapters match that filter.'
                  : `Connect online once to list all ${chSubj} chapters, or start practicing ${chSubj} in Topic Practice.`}
              </div>
            ) : (
              <div className="grid-stagger -mb-px -mr-px grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
                {visibleCh.map((ch) => {
                  const solved = solvedMap.get(ch.topic) ?? 0;
                  const pct = ch.total > 0 ? Math.min(100, Math.round((solved / ch.total) * 100)) : 0;
                  const autoMastered = ch.total > 0 && solved / ch.total >= 0.8;
                  const manualMastered = Boolean(patternStats[chapterMasteryKey(chSubj, ch.topic)]?.mastered);
                  const isMastered = autoMastered || manualMastered;
                  const isDueNext = subjSummary.nextDue?.topic === ch.topic;
                  const { lastTestedDate, bestPct } = getLastTestedInfo(mockHistory, chSubj, ch.topic);
                  const seenTypeCount = getSeenTypeStats(mockHistory, chSubj, ch.topic).size;

                  return (
                    <div
                      key={`${chSubj}-${ch.topic}`}
                      className="flex flex-col justify-between gap-2.5 border-b border-r border-[var(--border)] p-4 transition-colors hover:bg-[var(--surface-hover)]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[13px] font-semibold leading-snug">{ch.topic}</span>
                            {isMastered && (
                              <span
                                className="rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold"
                                style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                              >
                                {isDueNext ? 'Due test' : 'Mastered'}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            <span className="whitespace-nowrap">
                              {solved}/{ch.total} solved ({pct}%)
                            </span>
                            {' · '}
                            <span className="whitespace-nowrap">
                              {lastTestedDate
                                ? `Tested ${lastTestedDate}${bestPct !== null ? ` (${bestPct}%)` : ''}${
                                    seenTypeCount > 0 ? ` · ${seenTypeCount} types` : ''
                                  }`
                                : 'Never tested'}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={launching}
                          onClick={async () => {
                            setLaunching(true);
                            setLaunchError(null);
                            try {
                              const p = await buildChapterwiseTest({
                                subject: chSubj,
                                chapter: ch.topic,
                                count: chCount,
                                mins: minsForCount,
                                mockHistory,
                                solvedById,
                              });
                              setActivePaper(p);
                              emitToast(
                                `${p.coveredTypes} of ${p.totalTypes} types sampled${
                                  p.newTypesPicked > 0 ? ` (${p.newTypesPicked} new)` : ' (rotating oldest)'
                                }`,
                                'info'
                              );
                            } catch {
                              setLaunchError(`No questions found yet for ${chSubj} · ${ch.topic}.`);
                            } finally {
                              setLaunching(false);
                            }
                          }}
                          className={`${isDueNext ? 'btn-cta' : 'btn-subtle'} shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold`}
                        >
                          Start Test
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="h-1 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${isMastered ? Math.max(pct, 100) : pct}%`,
                              backgroundColor: isMastered ? 'var(--success)' : 'var(--accent)',
                            }}
                          />
                        </div>
                        {!autoMastered && (
                          <button
                            type="button"
                            onClick={() => toggleChapterMastered(chSubj, ch.topic)}
                            className="shrink-0 text-[10.5px] font-semibold transition-opacity hover:opacity-80"
                            style={{ color: manualMastered ? 'var(--success)' : 'var(--text-muted)' }}
                          >
                            {manualMastered ? 'Mastered ✓' : 'Mark mastered'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
          </div>
        );
      })()}

      {tab === 'custom' && (
        <section className="tab-panel-enter studio-card space-y-4 p-5 sm:p-6">
          <div>
            <h2 className="text-base font-semibold">Custom PYQ Mock Builder</h2>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Uses 2026/27 exam chapter weightage with strictly authentic PYQ book questions for Quant (excludes 2027 Predicted/Auto/Batch &amp; mock packs).
            </p>
          </div>

          <div>
            <div className="mb-2 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
              Quick Presets
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={launching}
                onClick={async () => {
                  setLaunching(true);
                  setLaunchError(null);
                  try {
                    setActivePaper(await buildBalancedQuantDrill(tierMode));
                  } catch {
                    setLaunchError('Could not launch balanced Quant drill.');
                  } finally {
                    setLaunching(false);
                  }
                }}
                className="btn-subtle rounded-xl px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--accent)' }}
              >
                Balanced Quant ({tierMode === 'T2' ? '30 Qs · 30m' : '25 Qs · 15m'})
              </button>
              {([
                { label: 'Quick Quant 15m', subjects: ['Quant'], per: 15, mins: 15 },
                { label: 'Tier-2 Sec I (60m)', subjects: ['Quant', 'Reasoning'], per: 30, mins: 30 },
                { label: 'English + GA Sprint', subjects: ['English', 'GS'], per: 25, mins: 15 },
                { label: 'Computer 15m', subjects: ['Computer'], per: 20, mins: 15 },
              ] as const).map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={launching}
                  onClick={async () => {
                    setCustomSubjs([...preset.subjects]);
                    setCustomQuantCh([]);
                    setPerSubj(preset.per);
                    setMinsPerSubj(preset.mins);
                    setLaunching(true);
                    setLaunchError(null);
                    try {
                      const p = await buildCustomMockPaper({
                        subjects: [...preset.subjects],
                        perSubject: preset.per,
                        tier: preset.label.startsWith('Tier-2') ? 'T2' : tierMode,
                        minsPerSubject: preset.mins,
                        weakWeighted: customWeakWeighted,
                        weakMultipliers: quantWeakData.multipliers,
                        rotation: customRotation,
                        mockReports,
                      });
                      recordCustomRotation(p.sections.flatMap((s) => s.questions));
                      setActivePaper(p);
                      if (p.sourceNote) emitToast(p.sourceNote, 'info');
                    } catch {
                      setLaunchError(`Could not launch ${preset.label}.`);
                    } finally {
                      setLaunching(false);
                    }
                  }}
                  className="btn-subtle rounded-xl px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
              1. Subjects
            </div>
            <div className="flex flex-wrap gap-2">
              {CUSTOM_SUBJECTS.map((s) => {
                const on = customSubjs.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() =>
                      setCustomSubjs((prev) =>
                        on ? (prev.length > 1 ? prev.filter((x) => x !== s) : prev) : [...prev, s]
                      )
                    }
                    className="min-h-[38px] rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-colors xl:min-h-[34px]"
                    style={{
                      backgroundColor: on ? 'var(--cta-bg)' : 'var(--bg)',
                      color: on ? 'var(--cta-ink)' : 'var(--text-secondary)',
                      borderColor: on ? 'transparent' : 'var(--border)',
                    }}
                  >
                    {s === 'GS' ? 'General Awareness' : s}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="v2-cust-qs" className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                2. Questions per Subject
              </label>
              <select
                id="v2-cust-qs"
                value={perSubj}
                onChange={(e) => {
                  const nextPer = Number(e.target.value);
                  setPerSubj(nextPer);
                  if (autoPace) setMinsPerSubj(Math.max(1, Math.ceil(nextPer * 0.6)));
                }}
                className="input-studio h-10 w-full px-3 py-1.5 text-xs font-medium"
              >
                {[10, 15, 20, 25, 30].map((n) => (
                  <option key={n} value={n}>{n} Qs / subject ({n * customSubjs.length} total)</option>
                ))}
              </select>
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label htmlFor="v2-cust-mins" className="block text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                  3. Minutes per Subject
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const next = !autoPace;
                    setAutoPace(next);
                    if (next) setMinsPerSubj(Math.max(1, Math.ceil(perSubj * 0.6)));
                  }}
                  className="inline-flex min-h-[32px] items-center rounded-md px-2.5 py-0.5 text-[11px] font-semibold transition-colors xl:min-h-[26px]"
                  style={{
                    backgroundColor: autoPace ? 'var(--accent-bg)' : 'var(--surface-2)',
                    color: autoPace ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                  title="Auto-sync timer to exact SSC CGL Tier-1 pace (36s/Q)"
                >
                  {autoPace ? '✓ 36s/Q Auto' : 'Use 36s/Q'}
                </button>
              </div>
              <select
                id="v2-cust-mins"
                value={minsPerSubj}
                onChange={(e) => {
                  setMinsPerSubj(Number(e.target.value));
                  setAutoPace(false);
                }}
                className="input-studio h-10 w-full px-3 py-1.5 text-xs font-medium"
              >
                {[6, 9, 10, 12, 15, 18, 20, 30].map((n) => (
                  <option key={n} value={n}>
                    {n} min / section ({n * customSubjs.length}m total){n === Math.ceil(perSubj * 0.6) ? ' · SSC pace' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {customSubjs.includes('Quant') && (
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Optional: Pick specific Quant chapters ({customQuantCh.length === 0 ? 'All chapters' : `${customQuantCh.length} selected`})
                </span>
                {customQuantCh.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCustomQuantCh([])}
                    className="text-[11px] font-semibold"
                    style={{ color: 'var(--accent)' }}
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto rounded-xl border p-2.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
                {ADITYA_CHAPTERS.map((ch) => {
                  const on = customQuantCh.includes(ch.topic);
                  return (
                    <button
                      key={ch.topic}
                      type="button"
                      onClick={() =>
                        setCustomQuantCh((prev) =>
                          on ? prev.filter((x) => x !== ch.topic) : [...prev, ch.topic]
                        )
                      }
                      className="min-h-[34px] rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors xl:min-h-[28px] xl:px-2 xl:text-[10.5px]"
                      style={{
                        borderColor: on ? 'var(--accent)' : 'var(--border)',
                        backgroundColor: on ? 'var(--accent-bg)' : 'var(--surface)',
                        color: on ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {ch.topic}
                    </button>
                  );
                })}
              </div>
              {customQuantCh.length === 0 && (
                <div
                  className="mt-2 rounded-xl border px-3 py-2"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                >
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-[10.5px]">
                    <span className="font-semibold" style={{ color: 'var(--text)' }}>
                      2026/27 Quant Weightage Blueprint ({perSubj} Qs · {customWeakWeighted ? 'Weak-Weighted' : 'PYQ Book Only'})
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      Distinct book Types + 7d cooldown{trackedTypesCount > 0 ? ` (${trackedTypesCount} Types rotated)` : ''}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {allocateQuantBlueprint(
                      perSubj,
                      undefined,
                      undefined,
                      customWeakWeighted ? quantWeakData.multipliers : undefined
                    ).map((item) => {
                      const boosted = customWeakWeighted && item.factor >= 1.25;
                      return (
                        <span
                          key={item.topic}
                          className="rounded-md border px-1.5 py-0.5 text-[10px] font-medium tabular-nums"
                          style={{
                            borderColor: boosted ? 'var(--accent)' : 'var(--border)',
                            backgroundColor: boosted ? 'var(--accent-bg)' : 'var(--surface)',
                            color: boosted ? 'var(--accent)' : 'var(--text-secondary)',
                          }}
                        >
                          {item.topic === 'Mensuration 2D & 3D'
                            ? 'Mensuration'
                            : item.topic === 'Co-ordinate Geometry'
                              ? 'Co-ord Geo'
                              : item.topic === 'Mixture & Alligation'
                                ? 'Mixture'
                                : item.topic === 'Compound Interest'
                                  ? 'CI'
                                  : item.topic === 'Simple Interest'
                                    ? 'SI'
                                    : item.topic === 'Height & Distance'
                                      ? 'H&D'
                                      : item.topic === 'Race & Circular Motion'
                                        ? 'Race'
                                        : item.topic}{' '}
                          <strong style={{ color: 'var(--accent)' }}>
                            {item.count}{boosted ? '↑' : ''}
                          </strong>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <div className="mb-1.5 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                4. Question Pool
              </div>
              <div
                className="inline-flex max-w-full flex-nowrap overflow-x-auto no-scrollbar rounded-lg border p-0.5"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                role="group"
                aria-label="Custom mock question filter"
              >
                {([
                  ['all', 'All PYQs'],
                  ['unsolved', 'Unsolved only'],
                  ['wrong', 'Wrong before'],
                ] as const).map(([val, lbl]) => {
                  const on = customQFilter === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setCustomQFilter(val)}
                      className="min-h-[34px] whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors xl:min-h-[30px]"
                      style={{
                        backgroundColor: on ? 'var(--surface)' : 'transparent',
                        color: on ? 'var(--text)' : 'var(--text-secondary)',
                      }}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                5. Exam Year
              </div>
              <div
                className="inline-flex max-w-full flex-nowrap overflow-x-auto no-scrollbar rounded-lg border p-0.5"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                role="group"
                aria-label="Custom mock exam year filter"
              >
                {([
                  ['all', 'All years'],
                  ['recent', '2022–2026 recent'],
                ] as const).map(([val, lbl]) => {
                  const on = customYearRange === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setCustomYearRange(val)}
                      className="min-h-[34px] whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors xl:min-h-[30px]"
                      style={{
                        backgroundColor: on ? 'var(--surface)' : 'transparent',
                        color: on ? 'var(--text)' : 'var(--text-secondary)',
                      }}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                6. Chapter Weighting
              </div>
              <div
                className="inline-flex max-w-full flex-nowrap overflow-x-auto no-scrollbar rounded-lg border p-0.5"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                role="group"
                aria-label="Custom mock chapter weighting mode"
              >
                {([
                  [false, 'Exam Weight'],
                  [true, quantWeakData.boostedCount > 0 ? `Weak-Weighted (${quantWeakData.boostedCount}↑)` : 'Weak-Weighted'],
                ] as const).map(([val, lbl]) => {
                  const on = customWeakWeighted === val;
                  return (
                    <button
                      key={String(val)}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setCustomWeakWeighted(val)}
                      className="min-h-[34px] whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors xl:min-h-[30px]"
                      style={{
                        backgroundColor: on ? 'var(--surface)' : 'transparent',
                        color: on ? 'var(--text)' : 'var(--text-secondary)',
                      }}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={launching}
              onClick={async () => {
                setLaunching(true);
                setLaunchError(null);
                try {
                  const p = await buildCustomMockPaper({
                    subjects: customSubjs,
                    perSubject: perSubj,
                    tier: tierMode,
                    minsPerSubject: minsPerSubj,
                    quantChapters: customQuantCh.length > 0 ? customQuantCh : undefined,
                    questionFilter: customQFilter,
                    yearRange: customYearRange,
                    solvedById,
                    weakWeighted: customWeakWeighted,
                    weakMultipliers: quantWeakData.multipliers,
                    rotation: customRotation,
                    mockReports,
                  });
                  recordCustomRotation(p.sections.flatMap((s) => s.questions));
                  setActivePaper(p);
                  if (p.sourceNote) emitToast(p.sourceNote, 'info');
                } catch {
                  setLaunchError('Could not build custom PYQ mock.');
                } finally {
                  setLaunching(false);
                }
              }}
              className="btn-cta inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              {launching ? 'Building…' : `Launch Custom PYQ Mock (${perSubj * customSubjs.length} Qs)`}
            </button>
          </div>
        </section>
      )}

      {tab === 'history' && (
        <section className="tab-panel-enter studio-card space-y-4 p-5 sm:p-6">
          <h2 className="text-base font-semibold">Attempt History &amp; Trends</h2>
          {mockHistory.length === 0 ? (
            <p className="py-6 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
              No completed mocks yet. Launch a Daily Paper or Custom Mock to record your first benchmark.
            </p>
          ) : (() => {
            const recent = [...mockHistory].slice(0, 10).reverse();
            const avgAcc = Math.round(recent.reduce((s, h) => s + (Number(h.accuracy) || 0), 0) / recent.length);
            const avgSec = (recent.reduce((s, h) => s + (Number(h.avgSec) || 0), 0) / recent.length).toFixed(1);
            const bestPct = Math.round(
              Math.max(...recent.map((h) => ((Number(h.rawScore) || 0) / Math.max(1, Number(h.maxScore) || 200)) * 100))
            );
            const subjMap = new Map<string, { right: number; wrong: number }>();
            for (const h of mockHistory) {
              for (const sec of h.sections ?? []) {
                const cur = subjMap.get(sec.subject) ?? { right: 0, wrong: 0 };
                cur.right += sec.correct;
                cur.wrong += sec.wrong;
                subjMap.set(sec.subject, cur);
              }
            }
            const subjBars = Array.from(subjMap.entries()).map(([subject, v]) => {
              const attempted = v.right + v.wrong;
              return {
                subject,
                attempted,
                acc: attempted > 0 ? Math.round((v.right / attempted) * 100) : 0,
              };
            });

            return (
              <>
                <div className="grid grid-cols-3 divide-x divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]">
                  <div className="p-3.5" title="Highest raw score as % of total paper marks (partial tests count skipped Qs as 0)">
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Best raw score %</div>
                    <div className="font-display tabular-nums mt-0.5 text-lg font-semibold">{bestPct}%</div>
                  </div>
                  <div className="p-3.5" title="Accuracy across attempted questions only">
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Avg accuracy</div>
                    <div className="font-display tabular-nums mt-0.5 text-lg font-semibold">{avgAcc}%</div>
                  </div>
                  <div className="p-3.5">
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Avg pace</div>
                    <div className="font-display tabular-nums mt-0.5 text-lg font-semibold">{avgSec}s/Q</div>
                  </div>
                </div>

                {recent.length >= 2 && (() => {
                  const leftPad = 36;
                  const rightX = 626;
                  const spanX = rightX - leftPad;
                  const topY = 14;
                  const botY = 84;
                  const spanY = botY - topY;
                  const coords = recent.map((h, i) => {
                    const x = (i / (recent.length - 1)) * spanX + leftPad;
                    const raw = Number(h.rawScore) || 0;
                    const max = Math.max(1, Number(h.maxScore) || 200);
                    const scorePct = Math.max(0, Math.min(100, (raw / max) * 100));
                    const accPct = Math.max(0, Math.min(100, Number(h.accuracy) || 0));
                    const pct = histMetric === 'acc' ? accPct : scorePct;
                    const y = botY - (pct / 100) * spanY;
                    return {
                      x,
                      y,
                      pct: Math.round(pct),
                      label:
                        histMetric === 'acc'
                          ? `${h.title || 'Mock'} · ${h.date || ''} · ${Math.round(accPct)}% accuracy`
                          : `${h.title || 'Mock'} · ${h.date || ''} · ${raw.toFixed(1)}/${max} (${Math.round(scorePct)}%)`,
                    };
                  });
                  const linePts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
                  const areaPts = `${leftPad},${botY} ${linePts} ${coords[coords.length - 1].x.toFixed(1)},${botY}`;
                  const cutoffY = botY - 0.74 * spanY;
                  const midY = botY - 0.5 * spanY;
                  return (
                    <div className="studio-subcard p-3.5">
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                        <span className="font-semibold" style={{ color: 'var(--text-muted)' }}>
                          {hoverDot || `${histMetric === 'acc' ? 'Accuracy' : 'Raw score'} trend (last ${recent.length} mocks)`}
                        </span>
                        <div className="flex items-center gap-2">
                          <div
                            className="inline-flex rounded-md border p-0.5"
                            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
                            role="group"
                            aria-label="Trend chart metric"
                          >
                            {([
                              ['score', 'Raw %'],
                              ['acc', 'Acc %'],
                            ] as const).map(([m, lbl]) => (
                              <button
                                key={m}
                                type="button"
                                aria-pressed={histMetric === m}
                                onClick={() => setHistMetric(m)}
                                className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                                style={{
                                  backgroundColor: histMetric === m ? 'var(--surface-2)' : 'transparent',
                                  color: histMetric === m ? 'var(--text)' : 'var(--text-muted)',
                                }}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                          <span className="text-[10.5px]" style={{ color: 'var(--success)' }}>
                            — — 74% target
                          </span>
                        </div>
                      </div>
                      <svg
                        viewBox="0 0 640 100"
                        className="h-[112px] w-full"
                        aria-label="Mock score trend chart"
                        onMouseLeave={() => setHoverDot(null)}
                      >
                        <defs>
                          <linearGradient id="mockTrendGrad" x1="0" x2="0" y1="0" y2="1">
                            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.30" />
                            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
                          </linearGradient>
                        </defs>
                        {([[100, topY], [50, midY], [0, botY]] as const).map(([lbl, yy]) => (
                          <g key={lbl}>
                            <text x="30" y={yy + 3.5} textAnchor="end" fontSize="10" fill="var(--text-muted)">
                              {lbl}%
                            </text>
                            <line x1={leftPad} y1={yy} x2={rightX} y2={yy} stroke="var(--border)" strokeWidth="0.9" />
                          </g>
                        ))}
                        <line x1={leftPad} y1={cutoffY} x2={rightX} y2={cutoffY} stroke="var(--success)" strokeOpacity="0.55" strokeDasharray="5 5" strokeWidth="1.2" />
                        <polygon points={areaPts} fill="url(#mockTrendGrad)" className="area-fade" />
                        <polyline
                          pathLength="1"
                          className="draw-stroke"
                          fill="none"
                          stroke="var(--accent)"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={linePts}
                        />
                        {coords.map((c, idx) => (
                          <circle
                            key={idx}
                            cx={c.x}
                            cy={c.y}
                            r="4.5"
                            className="dot-pop cursor-pointer"
                            style={{ animationDelay: `${180 + idx * 65}ms` }}
                            fill="var(--surface)"
                            stroke="var(--accent)"
                            strokeWidth="2.2"
                            onMouseEnter={() => setHoverDot(c.label)}
                            onClick={() => setHoverDot(c.label)}
                          >
                            <title>{c.label}</title>
                          </circle>
                        ))}
                      </svg>
                    </div>
                  );
                })()}

                {subjBars.length > 0 && (
                  <div className="studio-subcard space-y-2.5 p-3.5">
                    <div className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                      Subject accuracy across mocks
                    </div>
                    {subjBars.map((b) => {
                      const barColor =
                        b.attempted === 0
                          ? 'var(--surface-2)'
                          : b.acc >= 75
                            ? 'var(--success)'
                            : b.acc >= 50
                              ? 'var(--warning)'
                              : 'var(--danger)';
                      return (
                        <div key={b.subject} className="space-y-1 text-xs">
                          <div className="flex justify-between tabular-nums">
                            <span className="font-medium">{b.subject}</span>
                            <span style={{ color: b.attempted === 0 ? 'var(--text-muted)' : 'var(--text-secondary)' }}>
                              {b.attempted > 0 ? `${b.attempted} Q${b.attempted > 1 ? 's' : ''} · ${b.acc}%` : 'No attempts'}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                            <div className="bar-grow-x h-full rounded-full transition-[width]" style={{ width: `${b.attempted > 0 ? b.acc : 0}%`, backgroundColor: barColor }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {(() => {
                  const tAgg = new Map<
                    string,
                    { subject: string; topic: string; subTopic?: string; right: number; wrong: number; skipped: number; sec: number }
                  >();
                  for (const h of mockHistory) {
                    for (const ts of h.topicStats ?? []) {
                      const k = `${ts.subject}|${ts.topic}|${ts.subTopic ?? ''}`;
                      const cur = tAgg.get(k) ?? { ...ts, right: 0, wrong: 0, skipped: 0, sec: 0 };
                      cur.right += ts.right;
                      cur.wrong += ts.wrong;
                      cur.skipped += ts.skipped;
                      cur.sec += ts.sec;
                      tAgg.set(k, cur);
                    }
                  }
                  const heatRows = Array.from(tAgg.values())
                    .map((r) => {
                      const att = r.right + r.wrong;
                      const tot = att + r.skipped;
                      return {
                        ...r,
                        att,
                        tot,
                        acc: att > 0 ? Math.round((r.right / att) * 100) : 0,
                        avgSec: tot > 0 ? Math.round(r.sec / tot) : 0,
                      };
                    })
                    .filter((r) => r.att > 0 || r.wrong > 0)
                    .sort((a, b) => a.acc - b.acc || b.wrong - a.wrong)
                    .slice(0, 12);
                  if (!heatRows.length) return null;
                  return (
                    <div className="studio-subcard space-y-2.5 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold" style={{ color: 'var(--text-muted)' }}>
                          Topic &amp; micro-pattern accuracy (weakest first)
                        </span>
                        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {heatRows.length} tracked
                        </span>
                      </div>
                      <div className="divide-y divide-[var(--border)]">
                        {heatRows.map((r) => {
                          const col = r.acc >= 75 ? 'var(--success)' : r.acc >= 50 ? 'var(--warning)' : 'var(--danger)';
                          return (
                            <div
                              key={`${r.subject}|${r.topic}|${r.subTopic ?? ''}`}
                              className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-semibold">
                                  {r.subTopic ? `${r.topic} · ${r.subTopic}` : r.topic}
                                </div>
                                <div className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                  {r.subject} · {r.right}✓ {r.wrong}✕ {r.skipped} skip · {r.avgSec}s/Q
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-2.5">
                                <div className="hidden h-1.5 w-16 overflow-hidden rounded-full sm:block" style={{ backgroundColor: 'var(--surface-2)' }}>
                                  <div className="h-full rounded-full" style={{ width: `${r.acc}%`, backgroundColor: col }} />
                                </div>
                                <span className="w-9 text-right font-semibold tabular-nums" style={{ color: col }}>
                                  {r.acc}%
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSimilarSource({
                                      id: `heat_${r.subject}_${r.topic}`,
                                      subject: r.subject,
                                      topic: r.topic,
                                      subTopic: r.subTopic,
                                      q: '',
                                      opts: [],
                                      ans: 0,
                                      sol: '',
                                    })
                                  }
                                  className="btn-subtle rounded-md px-2 py-0.5 text-[10.5px] font-semibold"
                                >
                                  Drill
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2.5">
                    <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                      Completed attempts ({mockHistory.length})
                    </span>
                    <div
                      className="inline-flex max-w-full flex-nowrap overflow-x-auto no-scrollbar rounded-lg border p-0.5"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                      role="group"
                      aria-label="Sort mock history"
                    >
                      {([
                        ['date', 'Date'],
                        ['score', 'Score'],
                        ['acc', 'Acc'],
                      ] as const).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setHistSort(k)}
                          className="rounded-md px-2 py-0.5 text-[10.5px] font-semibold"
                          style={{
                            backgroundColor: histSort === k ? 'var(--surface)' : 'transparent',
                            color: histSort === k ? 'var(--text)' : 'var(--text-secondary)',
                          }}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="divide-y divide-[var(--border)]">
                  {[...mockHistory]
                    .sort((a, b) => {
                      if (histSort === 'score') {
                        const pa = (Number(a.rawScore) || 0) / Math.max(1, Number(a.maxScore) || 200);
                        const pb = (Number(b.rawScore) || 0) / Math.max(1, Number(b.maxScore) || 200);
                        return pb - pa;
                      }
                      if (histSort === 'acc') return (Number(b.accuracy) || 0) - (Number(a.accuracy) || 0);
                      return String(b.date ?? '').localeCompare(String(a.date ?? ''));
                    })
                    .map((h, i) => {
                      const saved = findSavedReportForAttempt(h, mockReports);
                      const hasFull = Boolean(saved && saved.items.length > 0);
                      return (
                        <button
                          key={`${h.id ?? h.title}-${i}`}
                          type="button"
                          onClick={() => {
                            if (hasFull && saved) {
                              setLegacyAttemptMeta(null);
                              setReportFromHistory(true);
                              setReport(saved);
                            } else {
                              setLegacyAttemptMeta({
                                date: h.date,
                                topicStats: h.topicStats ?? [],
                              });
                              setReportFromHistory(true);
                              setReport(buildLegacyReportPayload(h));
                            }
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="group flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left text-xs transition-colors hover:bg-[var(--surface-hover)]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[13.5px] font-semibold">{h.title || 'Mock Test'}</span>
                              <span
                                className="rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold"
                                style={{
                                  backgroundColor: hasFull ? 'var(--accent-bg)' : 'var(--surface-2)',
                                  color: hasFull ? 'var(--accent)' : 'var(--text-muted)',
                                }}
                              >
                                {hasFull ? 'Full Review' : 'Summary'}
                              </span>
                            </div>
                            <div className="tabular-nums mt-0.5" style={{ color: 'var(--text-muted)' }}>
                              {h.date || ''} · Acc {h.accuracy ?? 0}% · {h.avgSec ?? 0}s/Q
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-3">
                            <div className="tabular-nums text-sm font-semibold">
                              {Number(h.rawScore ?? 0).toFixed(2)} / {h.maxScore ?? 200}
                            </div>
                            <span
                              className="text-[11px] font-semibold opacity-70 transition-[color,background-color,border-color,opacity,transform] group-hover:translate-x-0.5 group-hover:opacity-100"
                              style={{ color: 'var(--accent)' }}
                            >
                              Analysis →
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            );
          })()}
        </section>
      )}
      <ScrollTopButton />
      {similarSource && (
        <SimilarPracticeModal source={similarSource} onClose={() => setSimilarSource(null)} />
      )}
    </div>
  );
}
