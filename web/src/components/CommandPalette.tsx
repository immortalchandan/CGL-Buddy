import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { ADITYA_CHAPTERS, PYQ_2025_26_COUNT_MAP } from '@/lib/banks';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';

interface CmdItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  onOpenShortcuts,
}: {
  open: boolean;
  onClose: () => void;
  onOpenShortcuts?: () => void;
}) {
  const navigate = useNavigate();
  const { cycleTheme, solvedById = {}, accent = 'indigo', setAccent } = useAppStore(
    useShallow((s) => ({ cycleTheme: s.cycleTheme, solvedById: s.solvedById, accent: s.accent, setAccent: s.setAccent })),
  );
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(t);
    }
  }, [open]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    itemRefs.current[activeIdx]?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIdx]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const items = useMemo<CmdItem[]>(() => {
    const pages: CmdItem[] = [
      { id: 'p-home', group: 'Navigate', label: 'Dashboard', hint: 'Home', run: () => navigate('/') },
      { id: 'p-prac', group: 'Navigate', label: 'Topic Practice', hint: 'All 5 subjects', run: () => navigate('/practice') },
      { id: 'p-sprint', group: 'Quick Launch', label: '5-Min Streak Saver (10 Qs)', hint: 'Fast mixed Quant set to protect streak', run: () => navigate('/practice?subject=Quant&mode=sprint10') },
      { id: 'p-mock', group: 'Navigate', label: 'Mock Tests', hint: 'Daily Ranked & CBT', run: () => navigate('/mocks') },
      { id: 'p-speed', group: 'Navigate', label: 'Speed & Skills', hint: 'Calc Blitz & DEST', run: () => navigate('/speed') },
      { id: 'p-vault', group: 'Navigate', label: 'PYQs & Formulas', hint: 'Search & GS News', run: () => navigate('/vault') },
      { id: 'p-mist', group: 'Navigate', label: 'Mistake Vault', hint: '2× revision & starred', run: () => navigate('/mistakes') },
      { id: 'p-ows', group: 'Navigate', label: 'Blackbook OWS', hint: 'Flashcards & quiz', run: () => navigate('/ows') },
      { id: 'p-qplan', group: 'Navigate', label: 'Quant Mastery Roadmap', hint: '26 chapters, deadlines & weekly tests', run: () => navigate('/quant-plan') },
      { id: 'p-mathrev', group: 'Quick Launch', label: 'Concepts (17 Chapters)', hint: '116 Sub-Topics · 60 Flashcards · 33-Q Drill', run: () => navigate('/maths-revision') },
      { id: 'p-trigrev', group: 'Quick Launch', label: 'Concepts · Trigonometry (Ch 17)', hint: 'Triplets, ASTC, Identities, Maxima-Minima', run: () => navigate('/maths-revision?ch=17') },
      { id: 'p-algrev', group: 'Quick Launch', label: 'Concepts · Algebra (Ch 16)', hint: 'Reciprocal Calc · 20 Flashcards · Drill', run: () => navigate('/maths-revision?ch=16') },
      { id: 'p-con-geo', group: 'Quick Launch', label: 'Concepts · Geometry (Ch 13)', hint: 'Lines, triangles & circles', run: () => navigate('/maths-revision?ch=13') },
      { id: 'p-con-men', group: 'Quick Launch', label: 'Concepts · Mensuration (Ch 14)', hint: '2D & 3D formulas & nets', run: () => navigate('/maths-revision?ch=14') },
      { id: 'p-con-ns', group: 'Quick Launch', label: 'Concepts · Number System (Ch 01)', hint: 'Divisibility, remainders & factors', run: () => navigate('/maths-revision?ch=1') },
      { id: 'p-con-pct', group: 'Quick Launch', label: 'Concepts · Percentage (Ch 03)', hint: 'Fractions & successive change', run: () => navigate('/maths-revision?ch=3') },
      { id: 'p-con-pl', group: 'Quick Launch', label: 'Concepts · Profit & Loss (Ch 05)', hint: 'CP, SP, markup & ratios', run: () => navigate('/maths-revision?ch=5') },
      { id: 'p-con-tw', group: 'Quick Launch', label: 'Concepts · Time & Work (Ch 07)', hint: 'Efficiency & pipes', run: () => navigate('/maths-revision?ch=7') },
      { id: 'p-con-tsd', group: 'Quick Launch', label: 'Concepts · Time & Distance (Ch 11)', hint: 'Relative speed & avg speed', run: () => navigate('/maths-revision?ch=11') },
      { id: 'p-gs', group: 'Navigate', label: 'GS Roadmap (121 Chapters)', hint: 'Fatman 2026 · 3,822 activities', run: () => navigate('/quant-plan?tab=gs') },
      { id: 'p-rivals', group: 'Navigate', label: 'Roadmap Rivals', hint: 'Live friend progress & nudges', run: () => navigate('/quant-plan?focus=rivals') },
      { id: 'p-gs-rescue', group: 'Quick Launch', label: 'GS 2-Min Rescue', hint: '10–12 traps & due cards', run: () => navigate('/quant-plan?tab=gs&mode=rescue') },
      { id: 'p-gs-reels', group: 'Quick Launch', label: 'GS Reels Feed', hint: '1,092 Myth & Twin cards', run: () => navigate('/quant-plan?tab=gs&mode=reels') },
      { id: 'p-gs-twins', group: 'Quick Launch', label: 'GS Confusion Pairs', hint: '592 lookalike Trap Killer rounds', run: () => navigate('/quant-plan?tab=gs&mode=twins') },
      { id: 'p-gs-audio', group: 'Quick Launch', label: 'GS Commute Audio', hint: '320 notes · 2s silent recall', run: () => navigate('/quant-plan?tab=gs&mode=audio') },
      { id: 'p-gs-heat', group: 'Quick Launch', label: 'GS 121-Chapter Heatmap', hint: 'Fresh / fading / red grid', run: () => navigate('/quant-plan?tab=gs&mode=heatmap') },
      { id: 'p-board', group: 'Quick Launch', label: 'Live Whiteboard (Stylus & Collab)', hint: 'Phone mirror + friend share link/QR', run: () => navigate('/board') },
      { id: 'p-custmock', group: 'Quick Launch', label: 'Custom PYQ Mock Builder', hint: 'Pick subjects, chapters & years', run: () => navigate('/mocks?tab=custom') },
      { id: 'p-arena', group: 'Quick Launch', label: 'Daily Cumulative Challenge', hint: 'Completed chapters leaderboard', run: () => navigate('/mocks?tab=daily') },
      { id: 'p-chtests', group: 'Quick Launch', label: 'Chapterwise Retention Tests', hint: 'Type-rotating tests', run: () => navigate('/mocks?tab=chapter') },
      { id: 'a-theme', group: 'Action', label: 'Switch Theme', hint: 'Dark / Paper / Sepia', run: () => cycleTheme() },
      {
        id: 'a-accent',
        group: 'Action',
        label: 'Cycle Accent Color',
        hint: 'Indigo / Emerald / Slate',
        run: () => {
          const order = ['indigo', 'emerald', 'slate'] as const;
          const next = order[(order.indexOf(accent) + 1) % order.length];
          setAccent(next);
        },
      },
      ...(onOpenShortcuts
        ? [
            {
              id: 'a-keys',
              group: 'Action',
              label: 'Keyboard Shortcuts',
              hint: '?',
              run: () => onOpenShortcuts(),
            },
          ]
        : []),
    ];
    const solvedByTopic = new Map<string, number>();
    const solved2526ByTopic = new Map<string, number>();
    for (const [id, rec] of Object.entries(solvedById)) {
      if (id.startsWith('pin_') || !rec || rec.subject !== 'Quant' || !rec.topic) continue;
      if (id.startsWith('PYQ2526-')) {
        solved2526ByTopic.set(rec.topic, (solved2526ByTopic.get(rec.topic) ?? 0) + 1);
      } else {
        solvedByTopic.set(rec.topic, (solvedByTopic.get(rec.topic) ?? 0) + 1);
      }
    }
    const chapters2526: CmdItem[] = Array.from(PYQ_2025_26_COUNT_MAP.entries()).map(([topic, count], i) => {
      const done = solved2526ByTopic.get(topic) ?? 0;
      const pct = count > 0 ? Math.min(100, Math.round((done / count) * 100)) : 0;
      return {
        id: `p2526-${i}`,
        group: '25-26 PYQ Quant',
        label: topic,
        hint: done > 0 ? `${pct}% · ${count} Qs` : `${count} Qs`,
        run: () => navigate(`/practice?subject=Quant&topic=${encodeURIComponent(topic)}&book=pyq2526`),
      };
    });
    const chapters: CmdItem[] = ADITYA_CHAPTERS.map((ch) => {
      const done = solvedByTopic.get(ch.topic) ?? 0;
      const pct = ch.count > 0 ? Math.min(100, Math.round((done / ch.count) * 100)) : 0;
      return {
        id: `ar-${ch.ch}`,
        group: 'CGL PYQ Quant',
        label: ch.topic,
        hint: done > 0 ? `${pct}% · ${ch.count} PYQs` : `${ch.count} PYQs`,
        run: () => navigate(`/practice?subject=Quant&topic=${encodeURIComponent(ch.topic)}&book=aditya`),
      };
    });
    const all = [...pages, ...chapters2526, ...chapters];
    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 14);
    return all.filter(
      (it) =>
        it.label.toLowerCase().includes(q) ||
        it.group.toLowerCase().includes(q) ||
        (it.hint ?? '').toLowerCase().includes(q)
    ).slice(0, 16);
  }, [query, navigate, cycleTheme, accent, setAccent, solvedById, onOpenShortcuts]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop fixed inset-0 z-50 flex items-start justify-center bg-black/55 p-4 pt-[12vh] backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Quick search command palette"
      onClick={onClose}
    >
      <div
        className="modal-panel studio-card w-full max-w-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b px-3.5 py-2.5" style={{ borderColor: 'var(--border)' }}>
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              } else if (e.key === 'ArrowDown' && items.length > 0) {
                e.preventDefault();
                setActiveIdx((i) => (i + 1) % items.length);
              } else if (e.key === 'ArrowUp' && items.length > 0) {
                e.preventDefault();
                setActiveIdx((i) => (i - 1 + items.length) % items.length);
              } else if (e.key === 'Enter' && items[activeIdx]) {
                e.preventDefault();
                items[activeIdx].run();
                onClose();
              }
            }}
            placeholder="Jump to page or chapter… (e.g. Geometry, DEST, OWS)"
            className="w-full bg-transparent text-base outline-none sm:text-sm"
            style={{ color: 'var(--text)' }}
          />
          <kbd className="rounded border px-1.5 py-0.5 text-[11px]" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
            Esc
          </kbd>
        </div>
        <div className="max-h-[55dvh] overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No matches found.
            </div>
          ) : (
            items.map((it, idx) => {
              const selected = idx === activeIdx;
              return (
                <button
                  key={it.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => {
                    it.run();
                    onClose();
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors"
                  style={{
                    color: 'var(--text)',
                    backgroundColor: selected ? 'var(--surface-hover)' : 'transparent',
                  }}
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{it.label}</div>
                    <div className={`text-[11px] ${it.group.includes('CGL PYQ') ? 'cgl-pyq' : ''}`} style={{ color: 'var(--text-muted)' }}>{it.group}</div>
                  </div>
                  {it.hint && (
                    <span className="tabular-nums shrink-0 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {it.hint}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
        <div
          className="hidden items-center justify-between border-t px-3.5 py-2 text-[11px] sm:flex"
          style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
        >
          <span>↑↓ Navigate · ↵ Open</span>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  );
}
