import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ExternalLink } from 'lucide-react';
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
  const roRef = useRef<ResizeObserver | null>(null);
  useEffect(() => () => { roRef.current?.disconnect(); }, []);
  const [searchParams] = useSearchParams();
  const theme = useAppStore((s) => s.theme);
  const iframeTheme = theme === 'sepia' ? 'sepia' : theme === 'light' ? 'light' : 'dark';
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
    <div className="page-enter space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight sm:text-[26px]">Concepts</h1>
          <p className="mt-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            16 chapters · 106 sub-topics · 52 flashcards · 27-Q rapid drill
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() =>
              navigate(`/practice?subject=Quant&topic=${encodeURIComponent(practiceTopic)}&book=pyq2526`)
            }
            className="btn-cta inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
          >
            <span>Practice Qs</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <a
            href={standaloneHref}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open Concepts in new tab"
            title="Open standalone tab"
            className="btn-subtle inline-flex h-9 w-9 items-center justify-center rounded-xl"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>

      <section className="studio-card relative min-h-[560px] overflow-hidden">
        {!loaded && (
          <div
            className="absolute inset-0 z-10 flex flex-col gap-4 p-4 sm:p-6"
            style={{ backgroundColor: 'var(--surface)' }}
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
          scrolling="no"
          onLoad={(e) => {
            setLoaded(true);
            const frame = e.currentTarget;
            const doc = frame.contentDocument;
            if (!doc) return;
            const sync = () => {
              const contentH = doc.body.firstElementChild?.getBoundingClientRect().height ?? doc.body.scrollHeight;
              const h = Math.max(560, Math.ceil(contentH));
              if (Math.abs(h - parseFloat(frame.style.height || '0')) > 4) frame.style.height = `${h}px`;
            };
            sync();
            roRef.current?.disconnect();
                    const ro = new ResizeObserver(sync);
                    ro.observe(doc.body);
                    roRef.current = ro;
          }}
          className="block min-h-[560px] w-full border-0 transition-opacity duration-200"
          style={{ opacity: loaded ? 1 : 0 }}
        />
      </section>
    </div>
  );
}
