import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Layers } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';

/** Maps Quant topic names in CGL-Buddy to chapter IDs (1–16) inside `complete-maths-revision.html`. */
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
};

export function getMathsGuideChapterId(topic: string): number | null {
  return MATHS_GUIDE_CHAPTER_MAP[topic] ?? null;
}

export function MathsRevisionPage({ defaultCh }: { defaultCh?: number } = {}) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const theme = useAppStore((s) => s.theme);
  const iframeTheme = theme === 'dark' ? 'dark' : 'light';
  const [loaded, setLoaded] = useState(false);

  const chId = useMemo(() => {
    const rawCh = Number(searchParams.get('ch') || defaultCh || 0);
    if (Number.isInteger(rawCh) && rawCh >= 1 && rawCh <= 16) return rawCh;
    const topicParam = searchParams.get('topic');
    if (topicParam && MATHS_GUIDE_CHAPTER_MAP[topicParam]) return MATHS_GUIDE_CHAPTER_MAP[topicParam];
    return 1;
  }, [searchParams, defaultCh]);

  const practiceTopic = CHAPTER_TO_PRACTICE_TOPIC[chId] ?? 'Algebra';
  const iframeSrc = `./complete-maths-revision.html#theme=${iframeTheme}&ch=${chId}&embedded=1`;
  const standaloneHref = `./complete-maths-revision.html#theme=${iframeTheme}&ch=${chId}`;

  useEffect(() => {
    document.title = 'Concepts — CGL-Buddy';
  }, []);

  return (
    <div
      className="flex h-[100dvh] flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
    >
      <header
        className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-4"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="btn-subtle inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Back</span>
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold tracking-tight">Concepts</h1>
            <p className="hidden truncate text-[10.5px] sm:block" style={{ color: 'var(--text-muted)' }}>
              16 Chapters · 106 Sub-Topics · 52 Flashcards · 27-Q Drill
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              navigate(`/practice?subject=Quant&topic=${encodeURIComponent(practiceTopic)}&book=pyq2526`)
            }
            className="btn-cta inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Practice Qs</span>
          </button>
          <a
            href={standaloneHref}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open Concepts in new tab"
            title="Open standalone tab"
            className="btn-subtle inline-flex h-8 w-8 items-center justify-center rounded-lg"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </header>

      <div className="relative flex-1 overflow-hidden">
        {!loaded && (
          <div
            className="absolute inset-0 z-10 flex flex-col gap-4 p-4 sm:p-6"
            style={{ backgroundColor: 'var(--bg)' }}
            aria-busy="true"
            aria-label="Loading Concepts guide"
          >
            <div className="skeleton h-10 w-full max-w-md rounded-xl" />
            <div className="grid flex-1 gap-4 lg:grid-cols-12">
              <div className="skeleton hidden rounded-2xl lg:col-span-4 lg:block" />
              <div className="skeleton rounded-2xl lg:col-span-8" />
            </div>
          </div>
        )}
        <iframe
          title="Concepts — 16 Chapters · 106 Sub-Topics"
          src={iframeSrc}
          onLoad={() => setLoaded(true)}
          className="h-full w-full border-0 transition-opacity duration-200"
          style={{ opacity: loaded ? 1 : 0 }}
        />
      </div>
    </div>
  );
}
