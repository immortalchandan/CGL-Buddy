import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@/lib/supabase';
import { useAppStore } from '@/store/useAppStore';
import {
  type DailyMode,
  type LeaderboardRow,
  getIstDateStr,
  getPaperSpec,
} from '@/lib/types';

async function fetchLeaderboard(weekId: string): Promise<LeaderboardRow[]> {
  const url = `${SUPABASE_URL}/rest/v1/mock_attempts?week_id=eq.${encodeURIComponent(weekId)}&select=user_id,display_name,score,max_score,accuracy,avg_sec,format,created_at&order=score.desc,accuracy.desc&limit=100`;
  const res = await fetch(url, {
    cache: 'no-store',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
  });
  if (!res.ok) throw new Error(`Leaderboard fetch failed (${res.status})`);
  const data = (await res.json()) as LeaderboardRow[];
  return Array.isArray(data) ? data : [];
}

export function Mocks() {
  const { tierMode, hunterName } = useAppStore();
  const [mode, setMode] = useState<DailyMode>('FULL');
  const [dateStr, setDateStr] = useState(() => getIstDateStr(0));
  const [tab, setTab] = useState<'daily' | 'queue' | 'custom' | 'history'>('daily');

  const spec = getPaperSpec(mode, tierMode);
  const weekId = `DAILY-${dateStr}-${tierMode}-${mode}`;

  const dates = Array.from({ length: 14 }, (_, i) => getIstDateStr(-i));

  const { data: rows = [], isFetching, isError, dataUpdatedAt, refetch } = useQuery({
    queryKey: ['daily-lb', weekId],
    queryFn: () => fetchLeaderboard(weekId),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const myRow = rows.find((r) => r.display_name === hunterName);
  const updatedText = dataUpdatedAt
    ? `Updated ${new Date(dataUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : 'Live ranking';

  return (
    <div className="page-enter space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold tracking-tight">Mock Tests</h1>
        <div
          className="inline-flex flex-wrap gap-1 rounded-xl border p-1"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          role="tablist"
          aria-label="Mock Tests sections"
        >
          {([
            ['daily', 'Daily Papers'],
            ['queue', 'Full Queue'],
            ['custom', 'Custom Mock'],
            ['history', 'History'],
          ] as const).map(([key, lbl]) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(key)}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
                style={{
                  backgroundColor: active ? 'var(--cta-bg)' : 'transparent',
                  color: active ? 'var(--cta-ink)' : 'var(--text-secondary)',
                }}
              >
                {lbl}
              </button>
            );
          })}
        </div>
      </div>

      {tab === 'daily' ? (
        <section className="studio-card space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold tracking-tight">Daily Ranked Papers</h2>
              <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                {spec.subtitle} · Same paper for all users on {dateStr}
              </p>
            </div>
            <select
              value={dateStr}
              onChange={(e) => setDateStr(e.target.value)}
              aria-label="Select daily paper date"
              className="input-studio px-3 py-1.5 text-xs font-medium"
            >
              {dates.map((d, i) => (
                <option key={d} value={d}>
                  {i === 0 ? `Today (${d})` : i === 1 ? `Yesterday (${d})` : d}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="inline-flex rounded-xl border p-1"
              style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)' }}
              role="tablist"
              aria-label="Daily paper mode"
            >
              {([
                ['FULL', 'Full Mock'],
                ['QUANT', 'Daily Quant'],
                ['REASONING', 'Daily Reasoning'],
              ] as const).map(([m, label]) => {
                const active = mode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setMode(m)}
                    className="rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--surface)' : 'transparent',
                      color: active ? 'var(--text)' : 'var(--text-secondary)',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              CBT runner migrates in Phase 3 (live on main)
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Your Rank</div>
              <div className="tabular-nums mt-0.5 text-sm font-bold">
                {myRow ? `#${rows.indexOf(myRow) + 1}` : 'Not attempted'}
              </div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Your Score</div>
              <div className="tabular-nums mt-0.5 text-sm font-bold">
                {myRow ? `${Number(myRow.score).toFixed(2)} / ${spec.maxScore}` : `— / ${spec.maxScore}`}
              </div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Top Score</div>
              <div className="tabular-nums mt-0.5 text-sm font-bold">
                {rows[0] ? `${Number(rows[0].score).toFixed(2)} / ${spec.maxScore}` : `— / ${spec.maxScore}`}
              </div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Ranked Takers</div>
              <div className="tabular-nums mt-0.5 text-sm font-bold">{rows.length}</div>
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
                className="btn-subtle inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh
              </button>
            </div>

            {rows.length === 0 ? (
              <p className="py-4 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                No ranked attempts yet for {dateStr} · {spec.shortLabel}.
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
                    {rows.slice(0, 20).map((r, i) => (
                      <tr key={`${r.user_id ?? r.display_name}-${i}`} className="border-b last:border-0" style={{ borderColor: 'var(--border)' }}>
                        <td className="py-2 pr-3 font-semibold">#{i + 1}</td>
                        <td className="py-2 pr-3">{r.display_name || 'Aspirant'}</td>
                        <td className="py-2 pr-3 font-semibold">
                          {Number(r.score).toFixed(2)} / {r.max_score}
                        </td>
                        <td className="py-2 pr-3">{Math.round(r.accuracy || 0)}%</td>
                        <td className="py-2">{Math.round(r.avg_sec || 0)}s</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      ) : (
        <section className="studio-card p-6 text-center">
          <h2 className="text-base font-bold capitalize">{tab === 'queue' ? 'Full Mock Queue' : tab === 'custom' ? 'Custom Mock Builder' : 'Mock History'}</h2>
          <p className="mx-auto mt-1 max-w-md text-sm" style={{ color: 'var(--text-secondary)' }}>
            Scheduled for Phase 3 migration alongside the authentic Eduquity (Tier-1) and TCS iON (Tier-2) CBT engine.
          </p>
        </section>
      )}
    </div>
  );
}
