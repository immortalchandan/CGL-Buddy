import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileUp,
  Flame,
  NotebookPen,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  GS_CHAPTERS,
  GS_PACE_SPECS,
  GS_SUBJECTS,
  GS_SUBJECT_BY_ID,
  GS_TIER_META,
  computeGsPlan,
  formatGsShortDate,
  type GsChapterDef,
  type GsTier,
} from '@/lib/gsPlan';
import {
  clearFatmanPdf,
  loadFatmanPdf,
  peekFatmanPdfMeta,
  saveFatmanPdf,
  type StoredLocalPdfMeta,
} from '@/lib/localPdfStore';
import { type GsPlanPace, getIstDateStr } from '@/lib/types';
import { useAppStore } from '@/store/useAppStore';
import { emitToast } from '@/components/ToastHost';
import type { FatmanReaderTarget } from '@/components/FatmanPdfReader';

const LazyFatmanPdfReader = lazy(() =>
  import('@/components/FatmanPdfReader').then((m) => ({ default: m.FatmanPdfReader }))
);

type FilterMode = 'all' | 'pending' | 'done' | 'due' | 'notes';

function boxBadgeStyle(box?: number, due?: boolean): { label: string; bg: string; fg: string } {
  if (due) {
    return { label: `Box ${box ?? 1} · Due`, bg: 'var(--warning-bg)', fg: 'var(--warning)' };
  }
  const b = box ?? 1;
  if (b >= 4) {
    return { label: `Box ${b}`, bg: 'var(--success-bg)', fg: 'var(--success)' };
  }
  return { label: `Box ${b}`, bg: 'var(--accent-bg)', fg: 'var(--accent)' };
}

export function GsRoadmapPanel() {
  const navigate = useNavigate();
  const { gsPlan, setGsPlanMeta, toggleGsChapterDone, advanceGsChapterPages, reviewGsChapter, setGsChapterNote } =
    useAppStore();
  const todayStr = getIstDateStr();

  const plan = useMemo(() => computeGsPlan(gsPlan, todayStr), [gsPlan, todayStr]);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');

  // Private local-only Fatman PDF state (stored in IndexedDB — never uploaded!)
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pdfMeta, setPdfMeta] = useState<StoredLocalPdfMeta | null>(() => peekFatmanPdfMeta());
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [savingPdf, setSavingPdf] = useState(false);
  const [readerTarget, setReaderTarget] = useState<FatmanReaderTarget | null>(null);
  const [attachPromptOpen, setAttachPromptOpen] = useState(false);
  const pendingOpenRef = useRef<FatmanReaderTarget | null>(null);

  useEffect(() => {
    let alive = true;
    void loadFatmanPdf().then((rec) => {
      if (!alive) return;
      if (rec) {
        setPdfMeta({ name: rec.name, size: rec.size, savedAt: rec.savedAt });
        setPdfBlob(rec.blob);
      } else {
        setPdfMeta(null);
        setPdfBlob(null);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const openReader = async (target: FatmanReaderTarget) => {
    if (pdfBlob) {
      setReaderTarget(target);
      return;
    }
    const rec = await loadFatmanPdf();
    if (rec?.blob) {
      setPdfBlob(rec.blob);
      setPdfMeta({ name: rec.name, size: rec.size, savedAt: rec.savedAt });
      setReaderTarget(target);
      return;
    }
    // Show explicit in-app prompt so the file picker opens on a direct user click (works on iOS Safari & explains why).
    pendingOpenRef.current = target;
    setAttachPromptOpen(true);
  };

  const handlePdfPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAttachPromptOpen(false);
    setSavingPdf(true);
    try {
      const meta = await saveFatmanPdf(file);
      setPdfMeta(meta);
      setPdfBlob(file);
      emitToast(`Fatman PDF saved offline (${(file.size / 1024 / 1024).toFixed(0)} MB).`, 'success');
      if (pendingOpenRef.current) {
        setReaderTarget(pendingOpenRef.current);
        pendingOpenRef.current = null;
      }
    } catch {
      // Fallback: still open in-memory for this session even if IndexedDB blocks large blob!
      setPdfMeta({ name: file.name, size: file.size, savedAt: Date.now() });
      setPdfBlob(file);
      emitToast('Opened for this session (browser limited offline storage).', 'warning');
      if (pendingOpenRef.current) {
        setReaderTarget(pendingOpenRef.current);
        pendingOpenRef.current = null;
      }
    } finally {
      setSavingPdf(false);
    }
  };

  const removeStoredPdf = async () => {
    await clearFatmanPdf();
    setPdfMeta(null);
    setPdfBlob(null);
    setReaderTarget(null);
    emitToast('Local PDF removed from this device.', 'info');
  };

  // Open the subject of today's core bite by default
  const defaultOpenId = plan.todayCoreBites[0]?.subjectId ?? 'polity';
  const [openSubjects, setOpenSubjects] = useState<Record<string, boolean>>({
    [defaultOpenId]: true,
    static_gk: true,
  });

  const toggleSubject = (id: string) =>
    setOpenSubjects((prev) => ({ ...prev, [id]: !prev[id] }));

  const openNoteEditor = (ch: GsChapterDef) => {
    if (editingNoteId === ch.id) {
      setEditingNoteId(null);
      return;
    }
    setEditingNoteId(ch.id);
    setDraftNote(plan.config.chapters[ch.id]?.note ?? '');
  };

  const saveNote = (chId: string) => {
    setGsChapterNote(chId, draftNote);
    setEditingNoteId(null);
    emitToast('Memory hook saved & synced.', 'success');
  };

  const launchGsPyqs = (subjectId: keyof typeof GS_SUBJECT_BY_ID) => {
    const meta = GS_SUBJECT_BY_ID[subjectId];
    navigate(`/practice?subject=GS&topic=${encodeURIComponent(meta.practiceTopic)}`);
  };

  const markBiteRead = (ch: GsChapterDef) => {
    const already = Boolean(plan.config.chapters[ch.id]?.done);
    toggleGsChapterDone(ch.id);
    if (!already) {
      emitToast(`Marked "${ch.title}" read · Box 1 recall tomorrow!`, 'success');
    }
  };

  const normQ = query.trim().toLowerCase();

  const matchesFilter = (ch: GsChapterDef): boolean => {
    const p = plan.config.chapters[ch.id];
    const done = Boolean(p?.done);
    const due = done && (p?.dueDate ?? '') <= todayStr;
    if (filter === 'pending' && done) return false;
    if (filter === 'done' && !done) return false;
    if (filter === 'due' && !due) return false;
    if (filter === 'notes' && !p?.note?.trim()) return false;
    if (normQ) {
      const subjName = GS_SUBJECT_BY_ID[ch.subjectId].name.toLowerCase();
      return (
        ch.title.toLowerCase().includes(normQ) ||
        subjName.includes(normQ) ||
        String(ch.pageStart).includes(normQ)
      );
    }
    return true;
  };

  const filteredChaptersBySubj = useMemo(() => {
    const map = new Map<string, GsChapterDef[]>();
    for (const ch of GS_CHAPTERS) {
      if (!matchesFilter(ch)) continue;
      const list = map.get(ch.subjectId) ?? [];
      list.push(ch);
      map.set(ch.subjectId, list);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan.config.chapters, filter, normQ, todayStr]);

  const tiers: GsTier[] = [1, 2, 3, 4];

  return (
    <div className="space-y-5">
      {/* Compact Hero Header & Pace Picker */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
          >
            <BookOpen className="h-3 w-3" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            Parmar SSC Fatman · 2nd Ed 2026
          </div>
          <h2 className="mt-2 text-[22px] font-bold tracking-tight sm:text-[26px]">GS Bite-Size Roadmap</h2>
          <p className="mt-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            All 11 subjects · {plan.totalChapters} chapters · {plan.totalPages} book pages · dual-track Core + Static GK drip + 5-box recall.
          </p>
        </div>

        {/* Pace Switcher */}
        <div
          className="inline-flex items-center rounded-xl border p-1"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          role="group"
          aria-label="GS daily reading pace"
        >
          {(['steady', 'balanced', 'sprint'] as GsPlanPace[]).map((pId) => {
            const sp = GS_PACE_SPECS[pId];
            const active = plan.config.pace === pId;
            return (
              <button
                key={pId}
                type="button"
                aria-pressed={active}
                onClick={() => setGsPlanMeta({ pace: pId })}
                className="rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors sm:px-3"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? '#fff' : 'var(--text-secondary)',
                }}
              >
                {sp.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="studio-card p-3.5 sm:p-4">
          <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>Book Pages Read</div>
          <div className="tabular-nums mt-1 text-xl font-bold tracking-tight">
            {plan.donePages} <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>/ {plan.totalPages}</span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{ width: `${plan.pct}%`, background: 'linear-gradient(90deg, var(--accent), var(--success))' }}
            />
          </div>
        </div>
        <div className="studio-card p-3.5 sm:p-4">
          <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>Chapters Done</div>
          <div className="tabular-nums mt-1 text-xl font-bold tracking-tight">
            {plan.doneCount} <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>/ {plan.totalChapters}</span>
          </div>
          <div className="mt-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            {plan.pct}% complete · {plan.notesCount} hooks
          </div>
        </div>
        <div className="studio-card p-3.5 sm:p-4">
          <div className="flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            <Calendar className="h-3 w-3" aria-hidden="true" />
            Finish ETA
          </div>
          <div className="tabular-nums mt-1 text-xl font-bold tracking-tight">
            {plan.daysLeft > 0 ? formatGsShortDate(plan.etaDate) : 'Done!'}
          </div>
          <div className="mt-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            {plan.daysLeft > 0 ? `${plan.daysLeft}d left · ${plan.spec.totalPerDay}/day` : 'All 509 pp read'}
          </div>
        </div>
        <div className="studio-card p-3.5 sm:p-4">
          <div className="flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            <Flame className="h-3 w-3" style={{ color: plan.dueReviews.length > 0 ? 'var(--warning)' : 'var(--success)' }} aria-hidden="true" />
            Recall Due
          </div>
          <div
            className="tabular-nums mt-1 text-xl font-bold tracking-tight"
            style={{ color: plan.dueReviews.length > 0 ? 'var(--warning)' : 'var(--success)' }}
          >
            {plan.dueReviews.length}
          </div>
          <div className="mt-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            {plan.dueReviews.length > 0 ? 'Quick 5-min SRS review' : 'Memory queue clear'}
          </div>
        </div>
      </div>

      {/* Hidden local PDF picker (zero upload — stays inside this device) */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        onChange={(e) => void handlePdfPicked(e)}
        className="hidden"
        aria-label="Choose Fatman 2026 PDF file"
      />

      {/* In-App Fatman Book Strip */}
      <div
        className="studio-card flex flex-wrap items-center justify-between gap-2.5 px-4 py-3"
        style={{
          borderColor: pdfMeta ? 'var(--success-border)' : 'var(--border)',
          backgroundColor: pdfMeta ? 'var(--success-bg)' : 'var(--surface)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <BookOpen
            className="h-4 w-4 shrink-0"
            style={{ color: pdfMeta ? 'var(--success)' : 'var(--accent)' }}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="truncate text-xs font-bold">
              {pdfMeta
                ? `In-App Reader Ready · ${Math.round(pdfMeta.size / 1024 / 1024)} MB`
                : 'Read Fatman 2026 right inside CGL-Buddy'}
            </div>
            <div className="truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {pdfMeta
                ? 'Private on this device · tap Read on any chapter to jump to its exact page.'
                : 'Select your PDF once — stored privately on this device (never uploaded), works offline.'}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {pdfMeta && (
            <button
              type="button"
              onClick={() => void removeStoredPdf()}
              title="Remove stored PDF from this device"
              aria-label="Remove local PDF"
              className="btn-ghost inline-flex h-8 w-8 items-center justify-center rounded-lg border"
              style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            disabled={savingPdf}
            onClick={() => fileInputRef.current?.click()}
            className={pdfMeta ? 'btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold' : 'btn-cta inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold'}
          >
            <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
            {savingPdf ? 'Saving…' : pdfMeta ? 'Change PDF' : 'Attach PDF'}
          </button>
        </div>
      </div>

      {/* Today's Reading Bite Card (Core + Static GK Drip) */}
      {(plan.todayCoreBites.length > 0 || plan.todayStaticBite) && (
        <section
          className="studio-card overflow-hidden border"
          style={{ borderColor: 'color-mix(in srgb, var(--accent) 42%, var(--border))' }}
        >
          <div className="flex items-center justify-between gap-2 border-b px-4 py-3 sm:px-5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--accent-bg)' }}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
              <Sparkles className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              <span className="text-sm font-bold tracking-tight">Today&apos;s Bite</span>
              <span className="tabular-nums rounded-full px-2 py-0.5 text-[10.5px] font-bold"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--accent)' }}
              >
                {plan.todayTotalPages} pp · {plan.spec.estMins}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setGsPlanMeta({ startDate: todayStr });
                emitToast('GS schedule re-synced from today.', 'info');
              }}
              className="btn-subtle inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Sync
            </button>
          </div>

          <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {plan.todayCoreBites.map((ch) => {
              const subj = GS_SUBJECT_BY_ID[ch.subjectId];
              return (
                <div
                  key={ch.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                        style={{ backgroundColor: subj.accent }}
                      >
                        {subj.name}
                      </span>
                      <span style={{ color: 'var(--text-muted)' }}>Core Track</span>
                      <span className="tabular-nums rounded border px-1.5 py-0.5 text-[10px] font-bold"
                        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                      >
                        {ch.pageStart === ch.pageEnd ? `p. ${ch.pageStart}` : `pp. ${ch.pageStart}–${ch.pageEnd}`} ({ch.pages}p)
                      </span>
                    </div>
                    <div className="mt-1 text-[14.5px] font-bold tracking-tight">{ch.title}</div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        void openReader({
                          chapter: ch,
                          pageStart: ch.pageStart,
                          pageEnd: ch.pageEnd,
                          markLabel: 'Mark Read',
                          isDone: Boolean(plan.config.chapters[ch.id]?.done),
                          onMarkDone: () => markBiteRead(ch),
                          onLaunchPyqs: () => launchGsPyqs(ch.subjectId),
                          note: plan.config.chapters[ch.id]?.note ?? '',
                          onSaveNote: (text) => {
                            setGsChapterNote(ch.id, text);
                            emitToast('Memory hook saved & synced.', 'success');
                          },
                        })
                      }
                      className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      Read
                    </button>
                    <button
                      type="button"
                      onClick={() => launchGsPyqs(ch.subjectId)}
                      className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    >
                      PYQs
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => markBiteRead(ch)}
                      className="btn-cta inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Mark Read
                    </button>
                  </div>
                </div>
              );
            })}
            {plan.todayStaticBite && (() => {
              const s = plan.todayStaticBite;
              const subj = GS_SUBJECT_BY_ID[s.chapter.subjectId];
              return (
                <div
                  key={`${s.chapter.id}-p${s.partNo}`}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                        style={{ backgroundColor: subj.accent }}
                      >
                        {subj.name}
                      </span>
                      <span style={{ color: 'var(--text-muted)' }}>
                        Drip{s.totalParts > 1 ? ` · Part ${s.partNo}/${s.totalParts}` : ''}
                      </span>
                      <span className="tabular-nums rounded border px-1.5 py-0.5 text-[10px] font-bold"
                        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                      >
                        {s.pageStart === s.pageEnd ? `p. ${s.pageStart}` : `pp. ${s.pageStart}–${s.pageEnd}`} ({s.pages}p)
                      </span>
                    </div>
                    <div className="mt-1 text-[14.5px] font-bold tracking-tight">{s.chapter.title}</div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        void openReader({
                          chapter: s.chapter,
                          pageStart: s.pageStart,
                          pageEnd: s.pageEnd,
                          slicePartLabel: s.totalParts > 1 ? `Part ${s.partNo}/${s.totalParts}` : undefined,
                          markLabel: s.isFinalPart ? 'Mark Read' : `Done (${s.pages}p)`,
                          isDone: false,
                          onMarkDone: () => {
                            advanceGsChapterPages(s.chapter.id, s.nextPagesRead, s.chapter.pages);
                            emitToast(
                              s.isFinalPart
                                ? `Finished "${s.chapter.title}" · Box 1 recall tomorrow!`
                                : `Read ${s.pages}p of "${s.chapter.title}" (${s.nextPagesRead}/${s.chapter.pages}p).`,
                              'success'
                            );
                          },
                          onLaunchPyqs: () => launchGsPyqs(s.chapter.subjectId),
                          note: plan.config.chapters[s.chapter.id]?.note ?? '',
                          onSaveNote: (text) => {
                            setGsChapterNote(s.chapter.id, text);
                            emitToast('Memory hook saved & synced.', 'success');
                          },
                        })
                      }
                      className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      Read
                    </button>
                    <button
                      type="button"
                      onClick={() => launchGsPyqs(s.chapter.subjectId)}
                      className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    >
                      PYQs
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        advanceGsChapterPages(s.chapter.id, s.nextPagesRead, s.chapter.pages);
                        emitToast(
                          s.isFinalPart
                            ? `Finished "${s.chapter.title}" · Box 1 recall tomorrow!`
                            : `Read ${s.pages}p of "${s.chapter.title}" (${s.nextPagesRead}/${s.chapter.pages}p).`,
                          'success'
                        );
                      }}
                      className="btn-cta inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      {s.isFinalPart ? 'Mark Read' : `Done (${s.pages}p)`}
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </section>
      )}

      {/* 5-Box Spaced Recall Queue */}
      {plan.dueReviews.length > 0 && (
        <section
          className="studio-card overflow-hidden border"
          style={{ borderColor: 'var(--warning)' }}
        >
          <div className="flex items-center justify-between border-b px-4 py-2.5 sm:px-5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--warning-bg)' }}
          >
            <div className="flex items-center gap-2 text-xs font-bold" style={{ color: 'var(--warning)' }}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Spaced Recall Due ({plan.dueReviews.length} {plan.dueReviews.length === 1 ? 'chapter' : 'chapters'})
            </div>
            <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>Skim your hook + key facts</span>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {plan.dueReviews.slice(0, 6).map(({ chapter, progress }) => {
              const subj = GS_SUBJECT_BY_ID[chapter.subjectId];
              return (
                <div
                  key={chapter.id}
                  className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-bold" style={{ color: subj.accent }}>{subj.name}</span>
                      <span style={{ color: 'var(--text-muted)' }}>
                        · pp. {chapter.pageStart === chapter.pageEnd ? chapter.pageStart : `${chapter.pageStart}–${chapter.pageEnd}`} · Box {progress.box ?? 1}
                      </span>
                    </div>
                    <div className="text-[13.5px] font-semibold">{chapter.title}</div>
                    {progress.note && (
                      <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                        Hook: {progress.note}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        void openReader({
                          chapter,
                          pageStart: chapter.pageStart,
                          pageEnd: chapter.pageEnd,
                          markLabel: 'Got it ✓',
                          isDone: false,
                          onMarkDone: () => {
                            reviewGsChapter(chapter.id, true);
                            const nextB = Math.min(5, (progress.box ?? 1) + 1);
                            emitToast(`Promoted "${chapter.title}" to Box ${nextB}!`, 'success');
                          },
                          onLaunchPyqs: () => launchGsPyqs(chapter.subjectId),
                          note: progress.note ?? '',
                          onSaveNote: (text) => {
                            setGsChapterNote(chapter.id, text);
                            emitToast('Memory hook saved & synced.', 'success');
                          },
                        })
                      }
                      className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold"
                    >
                      <BookOpen className="h-3 w-3" aria-hidden="true" />
                      Read
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        reviewGsChapter(chapter.id, false);
                        emitToast(`Reset "${chapter.title}" to Box 1 (due tomorrow).`, 'info');
                      }}
                      className="btn-subtle rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold"
                      style={{ color: 'var(--danger)' }}
                    >
                      Forgot
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        reviewGsChapter(chapter.id, true);
                        const nextB = Math.min(5, (progress.box ?? 1) + 1);
                        emitToast(`Promoted "${chapter.title}" to Box ${nextB}!`, 'success');
                      }}
                      className="btn-subtle rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold"
                      style={{ borderColor: 'var(--success-border)', backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                    >
                      Got it ✓
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chapter, subject or page…"
            aria-label="Search Fatman GS chapters"
            className="input-studio w-full py-1.5 pl-8 pr-3 text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {([
            ['all', 'All'],
            ['pending', 'Unread'],
            ['done', 'Read'],
            ['due', `Due (${plan.dueReviews.length})`],
            ['notes', `Hooks (${plan.notesCount})`],
          ] as Array<[FilterMode, string]>).map(([id, label]) => {
            const active = filter === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(id)}
                className="rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors"
                style={{
                  borderColor: active ? 'var(--accent)' : 'var(--border)',
                  backgroundColor: active ? 'var(--accent-bg)' : 'var(--surface)',
                  color: active ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4-Tier Collapsible Subject Syllabus */}
      <div className="space-y-4">
        {tiers.map((tier) => {
          const meta = GS_TIER_META[tier];
          const tierSubjects = GS_SUBJECTS.filter((s) => s.tier === tier);
          const visibleSubjects = tierSubjects.filter((s) => (filteredChaptersBySubj.get(s.id)?.length ?? 0) > 0);
          if (visibleSubjects.length === 0) return null;

          return (
            <section key={tier} className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold tracking-tight">{meta.title}</h3>
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                    >
                      {meta.badge}
                    </span>
                  </div>
                  <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>{meta.desc}</p>
                </div>
              </div>

              <div className="space-y-2">
                {visibleSubjects.map((subj) => {
                  const allSubjChs = GS_CHAPTERS.filter((c) => c.subjectId === subj.id);
                  const subjDonePages = allSubjChs.reduce((s, c) => {
                    const cp = plan.config.chapters[c.id];
                    if (cp?.done) return s + c.pages;
                    return s + Math.min(c.pages - 1, Math.max(0, cp?.pagesRead ?? 0));
                  }, 0);
                  const subjTotalPages = subj.pageEnd - subj.pageStart + 1;
                  const subjPct = Math.round((subjDonePages / Math.max(1, subjTotalPages)) * 100);
                  const visibleChs = filteredChaptersBySubj.get(subj.id) ?? [];
                  const expanded = Boolean(normQ || filter !== 'all' || openSubjects[subj.id]);

                  return (
                    <div key={subj.id} className="studio-card overflow-hidden">
                      <button
                        type="button"
                        onClick={() => toggleSubject(subj.id)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--surface-hover)]"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[10px] font-bold text-white"
                            style={{ backgroundColor: subj.accent }}
                          >
                            {String(subj.bookOrder).padStart(2, '0')}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[13.5px] font-bold">{subj.name}</span>
                              <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                pp. {subj.pageStart}–{subj.pageEnd} · {allSubjChs.length} ch
                              </span>
                            </div>
                            <div className="mt-1 h-1 w-28 overflow-hidden rounded-full sm:w-40" style={{ backgroundColor: 'var(--surface-2)' }}>
                              <div
                                className="h-full rounded-full transition-[width] duration-300"
                                style={{ width: `${subjPct}%`, backgroundColor: subj.accent }}
                              />
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <span className="tabular-nums text-[11.5px] font-bold" style={{ color: subjPct === 100 ? 'var(--success)' : 'var(--text-secondary)' }}>
                            {subjDonePages}/{subjTotalPages}p
                          </span>
                          {expanded ? (
                            <ChevronDown className="h-4 w-4" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                          )}
                        </div>
                      </button>

                      {expanded && (
                        <div className="divide-y border-t" style={{ borderColor: 'var(--border)' }}>
                          {visibleChs.map((ch) => {
                            const prog = plan.config.chapters[ch.id];
                            const done = Boolean(prog?.done);
                            const due = done && (prog?.dueDate ?? '') <= todayStr;
                            const badge = done ? boxBadgeStyle(prog?.box, due) : null;
                            const isEditing = editingNoteId === ch.id;

                            return (
                              <div key={ch.id} className="px-4 py-2.5">
                                <div className="flex items-start justify-between gap-2.5">
                                  <div className="flex min-w-0 items-start gap-2.5">
                                    <button
                                      type="button"
                                      onClick={() => markBiteRead(ch)}
                                      aria-label={done ? `Mark ${ch.title} unread` : `Mark ${ch.title} read`}
                                      className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors"
                                      style={{
                                        borderColor: done ? 'var(--success)' : 'var(--border-strong)',
                                        backgroundColor: done ? 'var(--success)' : 'transparent',
                                        color: '#ffffff',
                                      }}
                                    >
                                      {done && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                                    </button>
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span
                                          className={`text-[13px] font-semibold ${done ? 'line-through opacity-75' : ''}`}
                                        >
                                          {ch.chapterNo}. {ch.title}
                                        </span>
                                        {badge && (
                                          <span
                                            className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold"
                                            style={{ backgroundColor: badge.bg, color: badge.fg }}
                                          >
                                            {badge.label}
                                          </span>
                                        )}
                                      </div>
                                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                        <span>pp. {ch.pageStart === ch.pageEnd ? ch.pageStart : `${ch.pageStart}–${ch.pageEnd}`} ({ch.pages}p)</span>
                                        {done && prog?.dueDate && !due && (
                                          <span>· next recall {formatGsShortDate(prog.dueDate)}</span>
                                        )}
                                      </div>
                                      {prog?.note && !isEditing && (
                                        <div className="mt-1 rounded-md px-2 py-1 text-[11.5px]"
                                          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                                        >
                                          {prog.note}
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void openReader({
                                          chapter: ch,
                                          pageStart: ch.pageStart,
                                          pageEnd: ch.pageEnd,
                                          markLabel: 'Mark Read',
                                          isDone: done,
                                          onMarkDone: () => {
                                            if (!done) markBiteRead(ch);
                                          },
                                          onLaunchPyqs: () => launchGsPyqs(ch.subjectId),
                                          note: prog?.note ?? '',
                                          onSaveNote: (text) => {
                                            setGsChapterNote(ch.id, text);
                                            emitToast('Memory hook saved & synced.', 'success');
                                          },
                                        })
                                      }
                                      title={`Read pp. ${ch.pageStart}–${ch.pageEnd} inside app`}
                                      aria-label={`Read ${ch.title}`}
                                      className="btn-subtle inline-flex h-7 items-center gap-1 rounded-md px-2 text-[10.5px] font-semibold"
                                    >
                                      <BookOpen className="h-3 w-3" aria-hidden="true" />
                                      Read
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openNoteEditor(ch)}
                                      title="Add 3-line memory hook / mnemonic"
                                      aria-label={`Edit memory hook for ${ch.title}`}
                                      className="btn-ghost inline-flex h-7 w-7 items-center justify-center rounded-md border"
                                      style={{
                                        borderColor: prog?.note || isEditing ? 'var(--accent)' : 'var(--border)',
                                        color: prog?.note || isEditing ? 'var(--accent)' : 'var(--text-muted)',
                                      }}
                                    >
                                      <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => launchGsPyqs(ch.subjectId)}
                                      className="btn-subtle rounded-md px-2 py-1 text-[10.5px] font-semibold"
                                    >
                                      PYQs
                                    </button>
                                  </div>
                                </div>

                                {isEditing && (
                                  <div className="mt-2 ml-7 space-y-1.5">
                                    <textarea
                                      rows={2}
                                      maxLength={280}
                                      value={draftNote}
                                      onChange={(e) => setDraftNote(e.target.value)}
                                      placeholder="Key articles, dates, rivers, mnemonics (max 280 chars)…"
                                      className="input-studio w-full px-2.5 py-1.5 text-xs"
                                    />
                                    <div className="flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setEditingNoteId(null)}
                                        className="btn-subtle rounded-md px-2.5 py-1 text-[11px] font-semibold"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => saveNote(ch.id)}
                                        className="btn-cta inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold"
                                      >
                                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                        Save Hook
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}

        {filteredChaptersBySubj.size === 0 && (
          <div className="studio-card p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            No chapters match your current filter.
          </div>
        )}
      </div>

      {/* Explicit in-app attach prompt via portal (avoids unexpected OS dialog & keeps iOS Safari user gesture valid) */}
      {attachPromptOpen && createPortal(
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Attach Fatman 2026 PDF"
          onClick={() => {
            setAttachPromptOpen(false);
            pendingOpenRef.current = null;
          }}
        >
          <div
            className="studio-card w-full max-w-sm space-y-3 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2">
              <BookOpen className="h-5 w-5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              <h3 className="text-base font-bold tracking-tight">Open Fatman 2026 inside app</h3>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Pick your <strong>Parmar SSC Fatman 2nd Ed 2026 PDF</strong> once. It stays privately on this device (never uploaded or downloaded) and opens every chapter right inside CGL-Buddy, even offline.
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setAttachPromptOpen(false);
                  pendingOpenRef.current = null;
                }}
                className="btn-subtle rounded-lg px-3 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn-cta inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold"
              >
                <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
                Choose PDF
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Lazy In-App Fatman PDF Reader Modal */}
      {readerTarget && pdfBlob && (
        <Suspense fallback={null}>
          <LazyFatmanPdfReader
            pdfBlob={pdfBlob}
            target={readerTarget}
            onClose={() => setReaderTarget(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
