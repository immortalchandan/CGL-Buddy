import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { pushCloudProgress } from '@/lib/cloudSync';
import { useAppStore } from '@/store/useAppStore';

/** Maps Quant topic names in CGL-Buddy to chapter IDs (1–17) inside `complete-maths-revision.html`. */
export const MATHS_GUIDE_CHAPTER_MAP: Readonly<Record<string, number>> = {
  'Number System': 1,
  'LCM & HCF': 2,
  Percentage: 3,
  Ratio: 4,
  Proportion: 4,
  Age: 4,
  Partnership: 4,
  'Profit & Loss': 5,
  Discount: 6,
  'Time & Work': 7,
  'Pipe & Cistern': 7,
  'Simple Interest': 8,
  'Compound Interest': 9,
  'Mixture & Alligation': 10,
  'Time & Distance': 11,
  'Boat & Stream': 12,
  Train: 12,
  'Race & Circular Motion': 12,
  Geometry: 13,
  'Mensuration 2D & 3D': 14,
  'Co-ordinate Geometry': 15,
  Algebra: 16,
  Trigonometry: 17,
};

const CHAPTER_TO_PRACTICE_TOPIC: Readonly<Record<number, string>> = {
  1: 'Number System',
  2: 'LCM & HCF',
  3: 'Percentage',
  4: 'Ratio',
  5: 'Profit & Loss',
  6: 'Discount',
  7: 'Time & Work',
  8: 'Simple Interest',
  9: 'Compound Interest',
  10: 'Mixture & Alligation',
  11: 'Time & Distance',
  12: 'Train',
  13: 'Geometry',
  14: 'Mensuration 2D & 3D',
  15: 'Co-ordinate Geometry',
  16: 'Algebra',
  17: 'Trigonometry',
};

export function getMathsGuideChapterId(topic: string): number | null {
  return MATHS_GUIDE_CHAPTER_MAP[topic] ?? null;
}

export function MathsRevisionPage({ defaultCh }: { defaultCh?: number } = {}) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const theme = useAppStore((s) => s.theme);
  const accent = useAppStore((s) => s.accent ?? 'indigo');
  const conceptsProgress = useAppStore((s) => s.conceptsProgress);
  const setConceptsProgress = useAppStore((s) => s.setConceptsProgress);
  const iframeTheme = theme === 'sepia' ? 'sepia' : theme === 'light' ? 'light' : 'dark';

  const initialChId = useMemo(() => {
    const rawCh = Number(searchParams.get('ch') || defaultCh || 0);
    if (Number.isInteger(rawCh) && rawCh >= 1 && rawCh <= 17) return rawCh;
    const topicParam = searchParams.get('topic');
    if (topicParam && MATHS_GUIDE_CHAPTER_MAP[topicParam]) return MATHS_GUIDE_CHAPTER_MAP[topicParam];
    const cloudLast = conceptsProgress?.lastChapterId;
    if (cloudLast && Number.isInteger(cloudLast) && cloudLast >= 1 && cloudLast <= 17) return cloudLast;
    try {
      const saved = Number(localStorage.getItem('cgl_concepts_last_ch') || 0);
      if (Number.isInteger(saved) && saved >= 1 && saved <= 17) return saved;
    } catch {
      // ignore storage errors
    }
    return 1;
  }, [searchParams, defaultCh, conceptsProgress?.lastChapterId]);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const roRef = useRef<ResizeObserver | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [activeChId, setActiveChId] = useState(initialChId);
  const activeChIdRef = useRef(initialChId);
  activeChIdRef.current = activeChId;
  const [progress, setProgress] = useState<{ revised: number; total: number } | null>(null);

  // Pin initial src with cache-buster so browsers/PWAs never serve a stale iframe HTML after content updates
  const initialSrcRef = useRef(
    `./complete-maths-revision.html?v=17-cosec-2#theme=${iframeTheme}&accent=${accent}&ch=${initialChId}&embedded=1`
  );

  // Instant theme + accent sync without iframe reload
  useEffect(() => {
    const frame = iframeRef.current;
    if (!frame || !loaded) return;
    try {
      const root = frame.contentDocument?.documentElement;
      if (root) {
        root.setAttribute('data-cgl-theme', iframeTheme);
        root.setAttribute('data-accent', accent);
        root.classList.toggle('dark', iframeTheme === 'dark');
        root.style.backgroundColor = 'transparent';
      }
      frame.contentWindow?.postMessage(
        { type: 'cgl:sync', theme: iframeTheme, accent },
        window.location.origin
      );
    } catch {
      // ignore cross-origin guards
    }
  }, [iframeTheme, accent, loaded]);

  // Listen to iframe state, height, and smooth scroll requests
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin && e.origin !== 'null') return;
      const data = e.data as {
        type?: string;
        chId?: number;
        revised?: number;
        total?: number;
        height?: number;
      } | null;
      if (!data) return;
      if (data.type === 'cgl:scroll-top') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (data.type !== 'cgl:concepts-state') return;
      if (typeof data.chId === 'number' && data.chId >= 1 && data.chId <= 17) {
        setActiveChId(data.chId);
        try { localStorage.setItem('cgl_concepts_last_ch', String(data.chId)); } catch { /* ignore */ }
      }
      // Mirror local Concepts progress + last chapter to cloud store for cross-device sync
      try {
        const raw = localStorage.getItem('cgl_buddy_complete_maths_v3');
        const parsed = raw ? (JSON.parse(raw) as { revisedSubKeys?: string[]; bookmarkedIds?: number[]; masteredFcIds?: string[] }) : {};
        const nextRev = Array.isArray(parsed.revisedSubKeys) ? parsed.revisedSubKeys : [];
        const nextBm = Array.isArray(parsed.bookmarkedIds) ? parsed.bookmarkedIds : [];
        const nextFc = Array.isArray(parsed.masteredFcIds) ? parsed.masteredFcIds : [];
        const nextCh =
          typeof data.chId === 'number' && data.chId >= 1 && data.chId <= 17
            ? data.chId
            : activeChIdRef.current;
        const cur = useAppStore.getState().conceptsProgress;
        const changed =
          !cur ||
          cur.lastChapterId !== nextCh ||
          cur.revisedSubKeys.length !== nextRev.length ||
          cur.bookmarkedIds.length !== nextBm.length ||
          cur.masteredFcIds.length !== nextFc.length;
        if (changed) {
          setConceptsProgress({
            revisedSubKeys: nextRev,
            bookmarkedIds: nextBm,
            masteredFcIds: nextFc,
            lastChapterId: nextCh,
            updatedAt: Date.now(),
          });
          void pushCloudProgress(true);
        }
      } catch {
        // ignore storage errors
      }
      if (typeof data.revised === 'number' && typeof data.total === 'number') {
        setProgress({ revised: data.revised, total: data.total });
      }
      if (typeof data.height === 'number' && iframeRef.current) {
        const h = Math.max(560, Math.ceil(data.height));
        if (Math.abs(h - parseFloat(iframeRef.current.style.height || '0')) > 4) {
          iframeRef.current.style.height = `${h}px`;
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Hydrate cloud-synced Concepts progress into the iframe whenever cloud pull updates it
  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    if (!loaded || !win || !conceptsProgress) return;
    win.postMessage(
      {
        type: 'cgl:hydrate-progress',
        revisedSubKeys: conceptsProgress.revisedSubKeys,
        bookmarkedIds: conceptsProgress.bookmarkedIds,
        masteredFcIds: conceptsProgress.masteredFcIds,
      },
      window.location.origin
    );
  }, [loaded, conceptsProgress?.updatedAt]);

  // Sync when outer route query param changes (e.g. jumping from Roadmap)
  useEffect(() => {
    setActiveChId(initialChId);
    const win = iframeRef.current?.contentWindow;
    if (loaded && win) {
      win.postMessage({ type: 'cgl:goto-ch', chId: initialChId }, window.location.origin);
    }
  }, [initialChId, loaded]);

  // Offline / slow load timeout guard
  useEffect(() => {
    if (loaded) return;
    const t = window.setTimeout(() => setLoadFailed(true), 12000);
    return () => window.clearTimeout(t);
  }, [loaded]);

  useEffect(() => () => { roRef.current?.disconnect(); }, []);

  const practiceTopic = CHAPTER_TO_PRACTICE_TOPIC[activeChId] ?? 'Algebra';

  const handleLoad = (e: React.SyntheticEvent<HTMLIFrameElement>) => {
    const frame = e.currentTarget;
    setLoadFailed(false);
    setLoaded(true);
    try {
      const doc = frame.contentDocument;
      if (!doc) return;
      doc.documentElement.setAttribute('data-cgl-theme', iframeTheme);
      doc.documentElement.setAttribute('data-accent', accent);
      doc.documentElement.classList.toggle('dark', iframeTheme === 'dark');
      doc.documentElement.style.backgroundColor = 'transparent';

      const syncHeight = () => {
        const rootEl = doc.getElementById('appRoot');
        const measured = rootEl
          ? rootEl.getBoundingClientRect().height
          : Math.max(doc.documentElement?.scrollHeight ?? 0, doc.body?.scrollHeight ?? 0);
        const h = Math.max(560, Math.ceil(measured));
        if (Math.abs(h - parseFloat(frame.style.height || '0')) > 4) {
          frame.style.height = `${h}px`;
        }
      };
      syncHeight();
      roRef.current?.disconnect();
      const ro = new ResizeObserver(syncHeight);
      const rootEl = doc.getElementById('appRoot');
      if (rootEl) ro.observe(rootEl);
      else if (doc.body) ro.observe(doc.body);
      roRef.current = ro;

      frame.contentWindow?.postMessage(
        { type: 'cgl:sync', theme: iframeTheme, accent },
        window.location.origin
      );
    } catch {
      // ignore cross-origin guards
    }
  };

  return (
    <div className="page-enter -mx-4 sm:mx-0 sm:space-y-3">
      {/* Slim contextual utility strip (zero redundant h1/subtitle chrome) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-2.5 sm:px-0 sm:pb-0">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <span
            className="truncate font-display text-[13.5px] font-semibold tracking-tight sm:text-sm"
            style={{ color: 'var(--text)' }}
          >
            Ch {String(activeChId).padStart(2, '0')} · {practiceTopic}
          </span>
          {progress && (
            <span
              className="shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums"
              style={{
                backgroundColor: 'var(--accent-bg)',
                borderColor: 'var(--nav-active-border)',
                color: 'var(--accent)',
              }}
            >
              {progress.revised}/{progress.total}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              navigate(`/practice?subject=Quant&topic=${encodeURIComponent(practiceTopic)}&book=pyq2526`)
            }
            className="btn-cta inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold xl:h-8 xl:min-h-0"
          >
            <span>Practice {practiceTopic}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Seamless canvas: frameless edge-to-edge on mobile, hairline studio surface on sm+ */}
      <section
        className="relative min-h-[560px] overflow-hidden border-y sm:rounded-[var(--r-shell)] sm:border"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        {!loaded && !loadFailed && (
          <div
            className="absolute inset-0 z-10 flex flex-col gap-4 p-4 sm:p-6"
            style={{ backgroundColor: 'var(--surface)' }}
            aria-busy="true"
            aria-label="Loading Concepts guide"
          >
            <div className="flex gap-2">
              <div className="skeleton h-9 w-28 rounded-lg" />
              <div className="skeleton h-9 w-24 rounded-lg" />
              <div className="skeleton hidden h-9 w-28 rounded-lg sm:block" />
            </div>
            <div className="skeleton h-12 w-full rounded-xl" />
            <div className="skeleton flex-1 rounded-xl" />
          </div>
        )}
        {loadFailed && !loaded && (
          <div
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 p-6 text-center"
            style={{ backgroundColor: 'var(--surface)' }}
          >
            <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              Couldn&apos;t load the Concepts guide.
            </p>
            <p className="max-w-xs text-xs" style={{ color: 'var(--text-muted)' }}>
              Check your connection and retry.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setLoadFailed(false);
                  setLoaded(false);
                  if (iframeRef.current) {
                    const [pathPart, hashPart = ''] = initialSrcRef.current.split('#');
                    const sep = pathPart.includes('?') ? '&' : '?';
                    iframeRef.current.src = `${pathPart}${sep}r=${Date.now()}${hashPart ? `#${hashPart}` : ''}`;
                  }
                }}
                className="btn-cta min-h-[36px] rounded-lg px-3.5 text-xs font-semibold"
              >
                Retry
              </button>
            </div>
          </div>
        )}
        <iframe
          ref={iframeRef}
          title="Concepts — 17 Chapters · 116 Sub-Topics"
          src={initialSrcRef.current}
          scrolling="no"
          onLoad={handleLoad}
          className="block min-h-[560px] w-full border-0 transition-opacity duration-200"
          style={{ opacity: loaded ? 1 : 0, backgroundColor: 'transparent' }}
        />
      </section>
    </div>
  );
}
