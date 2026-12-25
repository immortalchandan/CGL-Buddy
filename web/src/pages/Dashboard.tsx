import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { type DailyHours, getIstDateStr } from '@/lib/types';

function greetingForNow(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export function Dashboard() {
  const navigate = useNavigate();
  const {
    hunterName,
    streak,
    tierMode,
    targetExamDate,
    totalSolved,
    totalCorrect,
    totalTimeSec,
    todaySolvedDate,
    todaySolvedCount,
    projectedTier2,
    mockHistory,
    patternStats,
    shadows,
    owsProgress,
    dailyHours,
    setDailyHours,
    tipDismissed,
    dismissTip,
  } = useAppStore();

  const todayStr = getIstDateStr();
  const daysLeft = Math.max(
    0,
    Math.ceil((new Date(`${targetExamDate}T09:00:00`).getTime() - Date.now()) / 86400000)
  );
  const solvedToday = todaySolvedDate === todayStr ? todaySolvedCount : 0;
  const accuracy = totalSolved > 0 ? Math.round((totalCorrect / totalSolved) * 100) : 0;
  const avgSec = totalSolved > 0 ? (totalTimeSec / totalSolved).toFixed(1) : '0.0';
  const mastered = Object.values(patternStats).filter((p) => p?.mastered).length;
  const totalPats = Math.max(28, Object.keys(patternStats).length);
  const dueShadows = shadows.filter((s) => s.level < 4 && Date.now() >= (s.nextReviewTs ?? 0)).length;
  const dueOws = Object.values(owsProgress ?? {}).filter((r) => r?.due && r.due <= todayStr).length;
  const hasMock = mockHistory.length > 0 || projectedTier2 > 0;

  const qTarget = dailyHours === 2 ? 25 : dailyHours === 4 ? 50 : 80;
  const srsMin = dailyHours === 2 ? 25 : dailyHours === 4 ? 45 : 60;
  const mockMin = dailyHours === 2 ? 30 : dailyHours === 4 ? 60 : 90;
  const qualMin = dailyHours === 2 ? 15 : dailyHours === 4 ? 25 : 35;
  const drillMin = Math.max(30, dailyHours * 60 - srsMin - mockMin - qualMin);

  const steps = [
    {
      title: 'Revise Due Mistakes & Blackbook OWS',
      mins: srsMin,
      meta:
        dueShadows === 0 && dueOws === 0
          ? 'No overdue revisions — quick vocab warmup ready'
          : `${dueShadows} Mistakes · ${dueOws} Blackbook OWS due`,
      done: totalSolved > 0 && dueShadows === 0 && dueOws === 0,
      cta: 'Revise',
      to: dueShadows > 0 ? '/mistakes' : '/ows',
    },
    {
      title: 'Topic Practice Drill',
      mins: drillMin,
      meta: `${solvedToday} / ${qTarget} Qs solved today`,
      done: solvedToday >= qTarget,
      cta: solvedToday >= qTarget ? 'More Qs' : 'Practice',
      to: '/practice',
    },
    {
      title: `Daily Ranked Paper (${tierMode === 'T2' ? 'Tier-2' : 'Tier-1'})`,
      mins: mockMin,
      meta: tierMode === 'T2' ? '150 Qs · Official Tier-2 timing' : '100 Qs · 4×15m Tier-1 timing',
      done: mockHistory.some((m) => String(m.date ?? '').slice(0, 10) === todayStr),
      cta: 'Start Mock',
      to: '/mocks',
    },
    {
      title: 'Speed Math & Qualifying Touch',
      mins: qualMin,
      meta: 'Calc blitz, DEST typing, or Computer drill',
      done: false,
      cta: 'Open Speed',
      to: '/speed',
    },
  ];

  const doneCount = steps.filter((s) => s.done).length;
  const firstTodoIdx = steps.findIndex((s) => !s.done);
  const progressPct = Math.round((doneCount / steps.length) * 100);

  return (
    <div className="page-enter space-y-5">
      {/* Greeting Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight">
            {greetingForNow()}, {hunterName}
          </h1>
          <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            One calm focus at a time — steady daily reps beat cramming.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="studio-card tabular-nums rounded-full px-3 py-1 text-xs font-semibold"
            style={{ color: 'var(--text-secondary)' }}
          >
            <strong style={{ color: 'var(--text)' }}>{daysLeft}d</strong> to exam
          </span>
          <span
            className="studio-card tabular-nums rounded-full px-3 py-1 text-xs font-semibold"
            style={{ color: 'var(--text-secondary)' }}
          >
            <strong style={{ color: 'var(--text)' }}>{streak}d</strong> streak
          </span>
          <span
            className="studio-card rounded-full px-3 py-1 text-xs font-semibold"
            style={{ color: 'var(--text-secondary)' }}
          >
            {tierMode === 'T2' ? 'Tier-2' : 'Tier-1'}
          </span>
        </div>
      </div>

      {/* Dismissible First-Run Orientation Banner */}
      {totalSolved === 0 && !tipDismissed && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-[13px]"
          style={{ backgroundColor: 'var(--accent-bg)', borderColor: 'var(--border-strong)' }}
        >
          <span>
            <strong>New here?</strong> Start with the highlighted step below — scores and analytics fill in automatically.
          </span>
          <button
            type="button"
            onClick={dismissTip}
            className="btn-subtle rounded-lg px-3 py-1 text-xs font-semibold"
          >
            Got it
          </button>
        </div>
      )}

      {/* 2-Column Bento Workspace */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(270px,1fr)] lg:gap-5">
        {/* Left Primary Column */}
        <div className="space-y-4">
          {/* Recommended Next Step Focus Card */}
          <section
            className="studio-card overflow-hidden p-5 sm:p-6"
            style={{ borderLeft: '3.5px solid var(--accent)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div
                  className="mb-1 text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: 'var(--accent)' }}
                >
                  Recommended Next Step
                </div>
                <h2 className="text-lg font-bold tracking-tight sm:text-[19px]">
                  {totalSolved === 0
                    ? 'Start With a Calm 10-Question Practice'
                    : dueShadows >= 5
                      ? `Clear ${dueShadows} Due Mistakes`
                      : `Take Today's ${tierMode === 'T2' ? 'Tier-2' : 'Tier-1'} Daily Mock`}
                </h2>
                <p className="mt-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                  {daysLeft} days to exam · {dueShadows} Mistakes · {solvedToday} Qs practiced today
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate(totalSolved === 0 ? '/practice' : dueShadows >= 5 ? '/mistakes' : '/mocks')}
                className="btn-cta inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold sm:w-auto"
              >
                {totalSolved === 0 ? 'Start Practice' : dueShadows >= 5 ? 'Review Mistakes' : 'Open Mocks'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </section>

          {/* Unified Today's Study Plan */}
          <section className="studio-card p-5 sm:p-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[15.5px] font-bold tracking-tight">Today&apos;s Study Plan</h2>
                <p className="tabular-nums text-xs" style={{ color: 'var(--text-muted)' }}>
                  {doneCount} of {steps.length} done · {dailyHours}h daily plan
                </p>
              </div>
              <div
                className="inline-flex rounded-lg border p-0.5"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                role="group"
                aria-label="Daily study hours"
              >
                {([2, 4, 6] as DailyHours[]).map((h) => {
                  const active = dailyHours === h;
                  return (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setDailyHours(h)}
                      className="rounded-md px-2.5 py-1 text-[11.5px] font-semibold transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--accent)' : 'transparent',
                        color: active ? 'var(--cta-ink)' : 'var(--text-secondary)',
                      }}
                    >
                      {h}h
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mb-4 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
              <div
                className="h-full rounded-full transition-[width] duration-300"
                style={{ width: `${progressPct}%`, backgroundColor: 'var(--accent)' }}
              />
            </div>

            <div className="space-y-2.5">
              {steps.map((s, idx) => {
                const isNext = idx === firstTodoIdx;
                return (
                  <div
                    key={s.title}
                    className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 transition-colors"
                    style={{
                      backgroundColor: s.done ? 'rgba(16,185,129,0.06)' : 'var(--bg)',
                      borderColor: s.done ? 'rgba(16,185,129,0.32)' : 'var(--border)',
                    }}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span
                        className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px]"
                        style={{
                          borderColor: s.done ? 'var(--success)' : 'var(--border-strong)',
                          backgroundColor: s.done ? 'var(--success)' : 'transparent',
                          color: '#fff',
                        }}
                        aria-hidden="true"
                      >
                        {s.done && <Check className="h-3 w-3" />}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-semibold leading-snug">
                          {s.title}
                          <span className="tabular-nums ml-1.5 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                            · {s.mins}m
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {s.meta}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(s.to)}
                      className={`${isNext ? 'btn-cta' : 'btn-subtle'} shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold`}
                    >
                      {s.cta}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right Glanceable Column */}
        <div className="space-y-4">
          {/* 2x2 KPI Bento */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="studio-card p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                Questions Solved
              </div>
              <div className="tabular-nums mt-1 text-xl font-bold tracking-tight">{totalSolved}</div>
              <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                Accuracy: {accuracy}%
              </div>
            </div>
            <div className="studio-card p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                Avg Solve Speed
              </div>
              <div className="tabular-nums mt-1 text-xl font-bold tracking-tight">{avgSec}s</div>
              <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                Target: ≤36s / Q
              </div>
            </div>
            <div className="studio-card p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                Projected Tier-2
              </div>
              <div className="tabular-nums mt-1 text-xl font-bold tracking-tight">
                {hasMock ? `${projectedTier2} / 390` : '— / 390'}
              </div>
              <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                {hasMock ? 'Based on mocks' : 'Take 1 mock to estimate'}
              </div>
            </div>
            <div className="studio-card p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                Topics Mastered
              </div>
              <div className="tabular-nums mt-1 text-xl font-bold tracking-tight">
                {mastered} / {totalPats}
              </div>
              <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                {dueShadows} Due Mistakes
              </div>
            </div>
          </div>

          {/* Quick Jump */}
          <section className="studio-card p-4">
            <h3
              className="mb-2.5 px-0.5 text-[11px] font-bold uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              Quick Jump
            </h3>
            <div className="space-y-2">
              {[
                { label: 'Topic Practice', meta: 'Focused chapter-by-chapter Qs', to: '/practice' },
                { label: 'Daily Ranked Mock', meta: `${tierMode === 'T2' ? 'Tier-2' : 'Tier-1 · 15m/section'} timed test`, to: '/mocks' },
                { label: 'Blackbook OWS', meta: 'Daily vocab active recall', to: '/ows' },
              ].map((q) => (
                <button
                  key={q.to}
                  type="button"
                  onClick={() => navigate(q.to)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors"
                  style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)' }}
                >
                  <div>
                    <div className="text-[13px] font-semibold">{q.label}</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                      {q.meta}
                    </div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
