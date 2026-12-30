import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Award, FileDown, Play, RefreshCw, Trophy, Users } from 'lucide-react';
import {
  buildDailyCumulativeArenaPaper,
  canonicalizeChapters,
  fetchCumulativeLeaderboard,
  getCumulativeCohortLabel,
  getCumulativeCohortWeekId,
} from '@/lib/cumulativeArena';
import { exportArenaChallengePdf } from '@/lib/exportArenaPdf';
import { emitToast } from '@/components/ToastHost';

interface CumulativeArenaCardProps {
  dateStr: string;
  masteredChapters: string[];
  excludedOngoing?: string | null;
  hunterName: string;
  userId?: string | null;
  launching: boolean;
  onStart: (chapters: string[]) => void;
}

export function CumulativeArenaCard({
  dateStr,
  masteredChapters,
  excludedOngoing,
  hunterName,
  userId,
  launching,
  onStart,
}: CumulativeArenaCardProps) {
  const [exportingPdf, setExportingPdf] = useState(false);
  const canon = canonicalizeChapters(masteredChapters);
  const weekId = canon.length > 0 ? getCumulativeCohortWeekId(dateStr, canon) : '';
  const cohortLabel = getCumulativeCohortLabel(canon);

  const { data: lb, isFetching, refetch } = useQuery({
    queryKey: ['arena-lb', weekId],
    queryFn: () => fetchCumulativeLeaderboard(weekId),
    enabled: canon.length > 0,
    staleTime: 20_000,
    refetchInterval: 45_000,
  });

  if (canon.length === 0) {
    return (
      <section className="studio-card hero-surface p-5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--accent)' }}>
              <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
              Daily Cumulative Challenge
            </div>
            <h2 className="mt-1 text-base font-bold">Unlock Today&apos;s Shared Quant Test</h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              {excludedOngoing
                ? `Your only marked chapter (${excludedOngoing}) is still ongoing — finish it or mark another completed chapter to unlock today's challenge.`
                : 'Complete any Quant chapter below (≥80% solved or Mark mastered — even outside roadmap order, e.g. Algebra or Geometry) to unlock your daily 25-Q challenge + leaderboard.'}
            </p>
          </div>
        </div>
      </section>
    );
  }

  const rows = lb?.rows ?? [];
  const myIdx = rows.findIndex(
    (r) =>
      (userId && r.user_id === userId) ||
      String(r.display_name || '').trim().toLowerCase() === String(hunterName || '').trim().toLowerCase()
  );
  const myRow = myIdx >= 0 ? rows[myIdx] : null;
  const myRank = myIdx >= 0 ? myIdx + 1 : null;
  const beatPct =
    myRank !== null && rows.length > 1
      ? Math.round(((rows.length - myRank) / (rows.length - 1)) * 100)
      : myRank === 1
        ? 100
        : null;
  const aboveRow = myIdx > 0 ? rows[myIdx - 1] : null;
  const gapPts = aboveRow && myRow ? Math.max(0.1, Number((Number(aboveRow.score) - Number(myRow.score)).toFixed(1))) : null;

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const paper = await buildDailyCumulativeArenaPaper({
        dateStr,
        chapters: canon,
        count: 25,
        mins: 15,
      });
      await exportArenaChallengePdf(paper, dateStr);
      emitToast(`Exported Daily Challenge PDF (${paper.sections[0]?.questions.length ?? 25} Qs + Answer Key)`, 'success');
    } catch {
      emitToast('Could not export Daily Challenge PDF', 'warning');
    } finally {
      setExportingPdf(false);
    }
  };

  const rankBadgeBg = (rank: number) =>
    rank === 1 ? 'var(--warning-bg)' : rank === 2 ? 'var(--surface-2)' : rank === 3 ? 'var(--warning-bg)' : 'var(--surface-2)';
  const rankBadgeFg = (rank: number) =>
    rank === 1 ? 'var(--warning)' : rank === 2 ? 'var(--text)' : rank === 3 ? 'var(--warning)' : 'var(--text-secondary)';

  const shownRows = rows.slice(0, 8);
  const myOutOfTop = myRow && myIdx >= 8 ? [{ row: myRow, rank: myIdx + 1 }] : [];

  return (
    <section
      data-spotlight
      className="studio-card hero-surface studio-spotlight relative overflow-hidden"
    >
      <span
        className="pointer-events-none absolute bottom-4 left-0 top-4 w-[3.5px] rounded-r-full"
        style={{ background: 'linear-gradient(180deg, var(--accent), var(--success))' }}
        aria-hidden="true"
      />

      {/* Arena Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--border)] p-5 pl-6 sm:flex-row sm:items-center sm:px-6 sm:pl-7">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--accent)' }}>
              <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
              Daily Cumulative Arena
            </span>
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-bold"
              style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
            >
              Same 25 Qs for everyone
            </span>
            {myRow && (
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
              >
                Rank #{myRank} today
              </span>
            )}
          </div>
          <h2 className="mt-1 text-lg font-bold tracking-tight">
            {canon.length}-Chapter Mix · {cohortLabel}
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {dateStr} · Completed chapters only{excludedOngoing ? ` (excludes ongoing: ${excludedOngoing})` : ''}, rotating fresh types daily.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingPdf}
            onClick={() => void handleExportPdf()}
            className="btn-subtle inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold disabled:opacity-50"
            title="Download printable PDF with 25 questions, Answer Key, and Solutions"
          >
            <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
            {exportingPdf ? 'Exporting…' : 'Export PDF'}
          </button>
          <button
            type="button"
            disabled={launching}
            onClick={() => onStart(canon)}
            className="btn-cta inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            {myRow ? 'Retake Arena' : 'Start Arena (25 Qs · 15m)'}
          </button>
        </div>
      </div>

      {/* Benchmark KPI Strip */}
      <div className="grid grid-cols-2 border-b border-[var(--border)] sm:grid-cols-4">
        {[
          { label: 'Aspirants', val: rows.length > 0 ? String(rows.length) : '0', icon: Users },
          { label: 'Arena Avg', val: rows.length > 0 ? `${lb?.avgScore.toFixed(1)} / 50` : '—', icon: Award },
          { label: 'Topper Score', val: rows.length > 0 ? `${lb?.topScore.toFixed(1)} / 50` : '—', icon: Trophy },
          { label: 'Topper Speed', val: rows.length > 0 && (lb?.topSec ?? 0) < 999 ? `${lb?.topSec.toFixed(1)}s/Q` : '—', icon: Trophy },
        ].map((k, ki) => (
          <div
            key={k.label}
            className={`px-5 py-3 text-center ${ki < 3 ? 'border-b border-r sm:border-b-0' : ''} ${ki === 1 ? 'border-r-0 sm:border-r' : ''}`}
            style={{ borderColor: 'var(--border)' }}
          >
            <div className="text-[10.5px] font-medium" style={{ color: 'var(--text-muted)' }}>
              {k.label}
            </div>
            <div className="font-display tabular-nums mt-0.5 text-sm font-bold">{k.val}</div>
          </div>
        ))}
      </div>

      {/* Live Cohort Leaderboard */}
      <div className="p-4 sm:px-6">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold">
            {myRow ? (
              gapPts !== null ? (
                <span style={{ color: 'var(--accent)' }}>
                  Rank #{myRank} of {rows.length} · Beat {beatPct}% · +{gapPts} pts to pass #{myIdx}
                </span>
              ) : (
                <span style={{ color: 'var(--success)' }}>
                  Leading today&apos;s arena (#1 of {rows.length}) — export PDF to share with friends!
                </span>
              )
            ) : (
              <span style={{ color: 'var(--text-secondary)' }}>
                Live Leaderboard · {canon.length}-chapter cohort ({dateStr})
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => void refetch()}
            className="btn-ghost inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold"
            style={{ color: 'var(--text-muted)' }}
          >
            <RefreshCw className={`h-3 w-3 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
        </div>

        {rows.length === 0 ? (
          <div className="rounded-xl border px-4 py-5 text-center text-xs" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
            No scores yet for today&apos;s {cohortLabel} cohort — be the first to set the benchmark and invite your study group!
          </div>
        ) : (
          <div className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)]">
            {shownRows.map((r, ri) => {
              const rank = ri + 1;
              const isMe =
                (userId && r.user_id === userId) ||
                String(r.display_name || '').trim().toLowerCase() === String(hunterName || '').trim().toLowerCase();
              return (
                <div
                  key={`${r.user_id ?? r.display_name}-${ri}`}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  style={{ backgroundColor: isMe ? 'var(--accent-bg)' : undefined }}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-bold tabular-nums"
                      style={{ backgroundColor: rankBadgeBg(rank), color: rankBadgeFg(rank) }}
                    >
                      #{rank}
                    </span>
                    <span className="truncate font-semibold">
                      {r.display_name || 'Aspirant'}
                      {isMe && (
                        <span className="ml-1.5 text-[10px] font-bold" style={{ color: 'var(--accent)' }}>
                          (You)
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 font-mono text-[11.5px] tabular-nums">
                    <span style={{ color: 'var(--text-muted)' }}>{r.accuracy}%</span>
                    <span className="hidden sm:inline" style={{ color: 'var(--text-muted)' }}>
                      {Number(r.avg_sec || 0).toFixed(1)}s/Q
                    </span>
                    <strong style={{ color: 'var(--text)' }}>
                      {Number(r.score || 0).toFixed(1)}/{r.max_score || 50}
                    </strong>
                  </div>
                </div>
              );
            })}
            {myOutOfTop.map(({ row: r, rank }) => (
              <div
                key="me-tail"
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                style={{ backgroundColor: 'var(--accent-bg)' }}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-bold tabular-nums" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--accent)' }}>
                    #{rank}
                  </span>
                  <span className="truncate font-semibold">{r.display_name || 'Aspirant'} (You)</span>
                </div>
                <div className="flex shrink-0 items-center gap-3 font-mono text-[11.5px] tabular-nums">
                  <span style={{ color: 'var(--text-muted)' }}>{r.accuracy}%</span>
                  <strong style={{ color: 'var(--text)' }}>
                    {Number(r.score || 0).toFixed(1)}/{r.max_score || 50}
                  </strong>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
