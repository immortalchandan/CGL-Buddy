import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Crown, Flame, PenTool, Star, UserPlus, Users } from 'lucide-react';
import { SegmentedTabs } from '@/components/SegmentedTabs';
import { emitToast } from '@/components/ToastHost';
import { pushCloudProgress } from '@/lib/cloudSync';
import {
  ROADMAP_RIVALS_BOOK,
  sendFriendRequest,
  sendStudyNudge,
  sendWhiteboardInvite,
  useOnlineFriendsStore,
  type OnlineFriendEntry,
} from '@/lib/friendInvites';
import type { ComputedQuantPlan } from '@/lib/quantPlan';
import { generateRoomCode } from '@/lib/roomCode';
import { useAppStore } from '@/store/useAppStore';

const EMPTY_FRIENDS: ReadonlyArray<{ userId: string; name: string; addedAt: number }> = [];

type RivalSort = 'chapter' | 'today' | 'streak';

function relTime(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const h = Math.round(diffMin / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function RoadmapRivalsCard({
  plan,
  compact = false,
}: {
  plan: ComputedQuantPlan;
  compact?: boolean;
}) {
  const navigate = useNavigate();
  const [sortBy, setSortBy] = useState<RivalSort>(() => {
    try {
      const s = localStorage.getItem('cgl_rivals_sort');
      if (s === 'chapter' || s === 'today' || s === 'streak') return s;
    } catch {
      // ignore
    }
    return 'chapter';
  });
  const setSortPersisted = (v: RivalSort) => {
    setSortBy(v);
    try {
      localStorage.setItem('cgl_rivals_sort', v);
    } catch {
      // ignore
    }
  };
  const [nudgedId, setNudgedId] = useState<string | null>(null);
  const [pendingFriendIds, setPendingFriendIds] = useState<Record<string, boolean>>({});
  const [confirmUnfriendId, setConfirmUnfriendId] = useState<string | null>(null);
  const unfriendTimerRef = useRef<number | null>(null);
  const nudgeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const onReply = (ev: Event) => {
      const detail = (ev as CustomEvent<{ userId?: string }>).detail;
      if (!detail?.userId) return;
      setPendingFriendIds((prev) => {
        if (!prev[detail.userId!]) return prev;
        const next = { ...prev };
        delete next[detail.userId!];
        return next;
      });
    };
    window.addEventListener('cgl:friend-reply', onReply);
    return () => {
      window.removeEventListener('cgl:friend-reply', onReply);
      if (unfriendTimerRef.current) window.clearTimeout(unfriendTimerRef.current);
      if (nudgeTimerRef.current) window.clearTimeout(nudgeTimerRef.current);
    };
  }, []);

  const session = useAppStore((s) => s.session);
  const hunterName = useAppStore((s) => s.hunterName);
  const streak = useAppStore((s) => s.streak);
  const favoriteFriendsRaw = useAppStore((s) => s.favoriteFriends);
  const favoriteFriends = favoriteFriendsRaw ?? EMPTY_FRIENDS;
  const removeFavoriteFriend = useAppStore((s) => s.removeFavoriteFriend);
  const setAuthOpen = useAppStore((s) => s.setAuthOpen);

  const onlineById = useOnlineFriendsStore((s) => s.onlineById);
  const knownPulsesById = useOnlineFriendsStore((s) => s.knownPulsesById);

  const active = plan.activeChapter;
  const myTotalQuant = useMemo(
    () => plan.allChapters.reduce((sum, c) => sum + c.solvedQs, 0),
    [plan.allChapters]
  );

  const myRow: OnlineFriendEntry = {
    userId: session?.userId ?? 'me',
    name: hunterName && hunterName !== 'Aspirant' ? hunterName : 'You',
    book: ROADMAP_RIVALS_BOOK,
    activeChapter: active?.topic ?? 'All Mastered',
    chSolved: active?.solvedQs ?? 0,
    chTotal: active?.totalQs ?? 0,
    chPct: active?.pct ?? 100,
    todaySolved: plan.todaySolvedQs,
    totalSolved: myTotalQuant,
    masteredCount: plan.masteredCount,
    streak: streak || 0,
    ts: Date.now(),
  };

  const rows = useMemo(() => {
    const chList = plan.allChapters;
    const clampToSequentialRoadmap = (p: OnlineFriendEntry): OnlineFriendEntry => {
      if (p.book !== ROADMAP_RIVALS_BOOK || chList.length === 0) return p;
      const total = Math.max(0, Number(p.totalSolved) || 0);
      const idx = chList.findIndex((c) => c.topic === p.activeChapter);
      // Sum total Qs required to complete every chapter before `idx`.
      const requiredBefore = (k: number) =>
        chList.slice(0, k).reduce((sum, c) => sum + c.totalQs, 0);
      const claimedIdx = idx >= 0 ? idx : Math.min(chList.length - 1, Math.max(0, Number(p.masteredCount) || 0));
      if (claimedIdx === 0 || total >= requiredBefore(claimedIdx)) {
        return p;
      }
      // Rival cannot physically have cleared earlier chapters with fewer total Qs solved:
      // clamp displayed chapter & mastered count to the highest chapter actually reachable.
      let rem = total;
      let reachIdx = 0;
      for (let i = 0; i < chList.length; i++) {
        if (rem >= chList[i].totalQs && i < chList.length - 1) {
          rem -= chList[i].totalQs;
          reachIdx = i + 1;
        } else {
          reachIdx = i;
          break;
        }
      }
      const ch = chList[reachIdx];
      const clampedSolved = Math.min(rem, ch.totalQs);
      const clampedPct = Math.min(99, Math.round((clampedSolved / Math.max(1, ch.totalQs)) * 100));
      return {
        ...p,
        activeChapter: ch.topic,
        chSolved: clampedSolved,
        chTotal: ch.totalQs,
        chPct: clampedPct,
        masteredCount: reachIdx,
      };
    };

    const others = Object.values(knownPulsesById ?? {})
      .filter((p) => p && typeof p.userId === 'string' && p.userId !== (session?.userId ?? 'me'))
      .map(clampToSequentialRoadmap);
    const all = [myRow, ...others];
    all.sort((a, b) => {
      // Keep 25-26 PYQ entries ahead of legacy un-migrated peers so apples-to-oranges totals never misrank
      const aMatch = a.book === ROADMAP_RIVALS_BOOK ? 1 : 0;
      const bMatch = b.book === ROADMAP_RIVALS_BOOK ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      if (sortBy === 'today') return (b.todaySolved ?? 0) - (a.todaySolved ?? 0);
      if (sortBy === 'streak') return (b.streak ?? 0) - (a.streak ?? 0);
      // chapter progress race (mastered chapters first, then total solved, then current chapter solved)
      return (
        (b.masteredCount ?? 0) - (a.masteredCount ?? 0) ||
        (b.totalSolved ?? 0) - (a.totalSolved ?? 0) ||
        (b.chSolved ?? 0) - (a.chSolved ?? 0)
      );
    });
    return all.slice(0, 12);
  }, [knownPulsesById, session?.userId, myRow, sortBy, plan.allChapters]);

  const totalOthersCount = useMemo(
    () =>
      Object.values(knownPulsesById ?? {}).filter(
        (p) => p && typeof p.userId === 'string' && p.userId !== (session?.userId ?? 'me')
      ).length,
    [knownPulsesById, session?.userId]
  );

  const visibleRows = useMemo(() => {
    if (!compact || rows.length <= 4) return rows;
    const top = rows.slice(0, 4);
    if (top.some((r) => r.userId === myRow.userId)) return top;
    return [...rows.slice(0, 3), myRow];
  }, [compact, rows, myRow]);

  const others = rows.filter((r) => r.userId !== myRow.userId);
  const comparableOthers = others.filter((r) => r.book === ROADMAP_RIVALS_BOOK);
  const maxVal = Math.max(
    1,
    ...rows
      .filter((r) => r.book === ROADMAP_RIVALS_BOOK)
      .map((r) =>
        sortBy === 'today' ? r.todaySolved ?? 0 : sortBy === 'streak' ? r.streak ?? 0 : r.chPct ?? 0
      )
  );

  const motivationLine = useMemo(() => {
    if (others.length === 0) {
      return session
        ? 'Live 25-26 PYQ progress appears automatically as friends open CGL-Buddy.'
        : 'Sign in to see live 25-26 PYQ progress alongside other aspirants.';
    }
    if (comparableOthers.length === 0) {
      return 'Friends are still on the older book — they sync automatically after refreshing.';
    }
    const metricOf = (r: OnlineFriendEntry) =>
      sortBy === 'today' ? r.todaySolved ?? 0 : sortBy === 'streak' ? r.streak ?? 0 : r.chSolved ?? 0;
    const unit = sortBy === 'streak' ? 'd' : 'Qs';
    const myVal = metricOf(myRow);
    const topOther = [...comparableOthers].sort((a, b) => metricOf(b) - metricOf(a))[0];
    const topVal = metricOf(topOther);
    const diff = myVal - topVal;
    if (diff > 0) return `Leading ${topOther.name} by +${diff} ${unit}`;
    if (diff < 0) return `${topOther.name} is ${Math.abs(diff)} ${unit} ahead`;
    return `Tied with ${topOther.name} at ${myVal} ${unit}`;
  }, [others.length, comparableOthers, sortBy, myRow, session]);

  const favSet = new Set((Array.isArray(favoriteFriends) ? favoriteFriends : EMPTY_FRIENDS).map((f) => f.userId));
  const myDisplayName =
    hunterName && hunterName !== 'Aspirant' ? hunterName : session?.email?.split('@')[0] || 'Friend';

  return (
    <section className="studio-card overflow-hidden">
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] ${
          compact ? 'px-4 py-3' : 'px-5 py-3.5 sm:px-6'
        }`}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Users className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <h2 className={compact ? 'text-[14px] font-semibold' : 'text-[15px] font-semibold'}>Roadmap Rivals</h2>
            <span
              className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
            >
              25-26 PYQ
            </span>
            {Object.keys(onlineById).length > 1 && (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--success)' }} aria-hidden="true" />
                {Object.keys(onlineById).length} live
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
            {motivationLine}
          </p>
        </div>

        <SegmentedTabs<RivalSort>
          size="sm"
          ariaLabel="Sort rivals"
          value={sortBy}
          onChange={setSortPersisted}
          items={[
            { value: 'chapter', label: 'Chapter' },
            { value: 'today', label: 'Today' },
            { value: 'streak', label: 'Streak' },
          ]}
        />
      </div>

      <div className="divide-y divide-[var(--border)]">
        {visibleRows.map((r) => {
          const idx = rows.findIndex((x) => x.userId === r.userId);
          const isMe = r.userId === myRow.userId;
          const isOnline = isMe || Boolean(onlineById[r.userId]);
          const isFav = favSet.has(r.userId);
          const isLegacyPeer = !isMe && r.book !== ROADMAP_RIVALS_BOOK;
          const rawBarPct = isLegacyPeer
            ? 0
            : sortBy === 'chapter'
              ? Number(r.chPct) || 0
              : Math.round(((Number(sortBy === 'today' ? r.todaySolved : r.streak) || 0) / maxVal) * 100);
          const barPct = Number.isFinite(rawBarPct) ? Math.min(100, Math.max(0, rawBarPct)) : 0;

          const primaryStat = isLegacyPeer
            ? 'Old book'
            : sortBy === 'today'
              ? `${r.todaySolved ?? 0} Qs today`
              : sortBy === 'streak'
                ? `${r.streak ?? 0}d streak`
                : `${r.chSolved ?? 0}/${r.chTotal || 0} (${r.chPct ?? 0}%)`;

          return (
            <div
              key={r.userId}
              className={`flex flex-col gap-2 ${
                compact ? 'px-4 py-2.5' : 'px-5 py-3 md:flex-row md:items-center md:justify-between md:gap-4 sm:px-6'
              }`}
              style={isMe ? { backgroundColor: 'color-mix(in srgb, var(--accent-bg) 55%, transparent)' } : undefined}
            >
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[11px] font-medium tabular-nums" style={{ backgroundColor: 'var(--surface-2)', color: idx === 0 && comparableOthers.length > 0 ? 'var(--warning)' : 'var(--text-muted)' }}>
                      {idx === 0 && comparableOthers.length > 0 ? (
                        <>
                          <Crown className="h-3 w-3" aria-hidden="true" />
                          <span className="sr-only">Rank 1</span>
                        </>
                      ) : (
                        idx + 1
                      )}
                    </span>
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: isOnline ? 'var(--success)' : 'var(--text-muted)' }}
                      title={isOnline ? 'Online now' : `Last seen ${relTime(r.ts)}`}
                      aria-hidden="true"
                    />
                    <span className="truncate text-xs font-semibold">
                      {isMe ? (r.name === 'You' ? 'You' : `${r.name} (You)`) : r.name}
                    </span>
                    <span className="truncate rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                      {r.activeChapter || 'Quant'}
                    </span>
                    {!isOnline && (
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {relTime(r.ts)}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-[11px] tabular-nums">
                    <span className="font-semibold" style={{ color: isLegacyPeer ? 'var(--text-muted)' : isMe ? 'var(--accent)' : 'var(--text)' }}>
                      {primaryStat}
                    </span>
                    {!compact && !isLegacyPeer && (
                      <span className="hidden text-[11px] sm:inline" style={{ color: 'var(--text-muted)' }}>
                        · {r.masteredCount ?? 0}/{plan.totalChapters} ch · {r.totalSolved ?? 0}/{plan.totalQs.toLocaleString('en-IN')} Qs
                      </span>
                    )}
                  </div>
                </div>

                {/* Progress Bar */}
                <div
                  role="progressbar"
                  aria-valuenow={barPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${r.name} progress`}
                  className={`${compact ? 'h-1.5' : 'h-2'} w-full overflow-hidden rounded-full`}
                  style={{ backgroundColor: 'color-mix(in srgb, var(--border-strong) 26%, var(--surface-2))' }}
                >
                  <div
                    className="h-full rounded-full transition-[width] duration-300"
                    style={{
                      width: `${Math.max(barPct > 0 ? 3 : 0, barPct)}%`,
                      backgroundColor: isMe
                        ? 'var(--accent)'
                        : idx === 0
                          ? 'var(--warning)'
                          : 'var(--text-muted)',
                    }}
                  />
                </div>
              </div>

              {/* Mutual-friend gated actions: hidden on Dashboard (compact) for a clutter-free leaderboard */}
              {!compact && !isMe && session && (
                <div className="flex shrink-0 items-center gap-1.5">
                  {isFav ? (
                    <>
                      <button
                        type="button"
                        disabled={nudgedId === r.userId}
                        onClick={async () => {
                          setNudgedId(r.userId);
                          const res = await sendStudyNudge({
                            toUserId: r.userId,
                            fromUserId: session.userId,
                            fromName: myDisplayName,
                            kind: 'fire',
                            chapter: r.activeChapter,
                          });
                          if (nudgeTimerRef.current) window.clearTimeout(nudgeTimerRef.current);
                          nudgeTimerRef.current = window.setTimeout(() => setNudgedId(null), 4000);
                          if (res.pushSent && res.pushSent > 0) {
                            emitToast(
                              `Nudged ${r.name} · ${res.pushSent} ${res.pushSent === 1 ? 'device' : 'devices'}`,
                              'success'
                            );
                          } else if (res.ok) {
                            emitToast(`Nudged ${r.name} (in-app · phone push off)`, 'success');
                          } else {
                            emitToast(`Could not reach ${r.name}`, 'warning');
                          }
                        }}
                        title="Send a friendly keep-going nudge"
                        className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold disabled:opacity-50"
                        style={{ color: 'var(--warning)' }}
                      >
                        <Flame className="h-3 w-3" aria-hidden="true" />
                        Nudge
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirmUnfriendId !== r.userId) {
                            setConfirmUnfriendId(r.userId);
                            if (unfriendTimerRef.current) window.clearTimeout(unfriendTimerRef.current);
                            unfriendTimerRef.current = window.setTimeout(() => {
                              setConfirmUnfriendId((cur) => (cur === r.userId ? null : cur));
                            }, 3500);
                            return;
                          }
                          if (unfriendTimerRef.current) window.clearTimeout(unfriendTimerRef.current);
                          setConfirmUnfriendId(null);
                          setPendingFriendIds((prev) => {
                            if (!prev[r.userId]) return prev;
                            const next = { ...prev };
                            delete next[r.userId];
                            return next;
                          });
                          removeFavoriteFriend(r.userId);
                          void pushCloudProgress(true);
                          emitToast(`Removed ${r.name} from friends.`, 'info');
                        }}
                        title={confirmUnfriendId === r.userId ? 'Tap again to remove friend' : 'Remove friend'}
                        aria-label={confirmUnfriendId === r.userId ? `Confirm remove friend ${r.name}` : `Remove friend ${r.name}`}
                        className="btn-subtle inline-flex min-h-[40px] min-w-[40px] lg:min-h-[34px] lg:min-w-[34px] items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-semibold"
                        style={
                          confirmUnfriendId === r.userId
                            ? { color: 'var(--danger, #fb7185)', borderColor: 'var(--danger, #fb7185)' }
                            : { color: 'var(--warning)' }
                        }
                      >
                        <Star className="h-3.5 w-3.5" fill={confirmUnfriendId === r.userId ? 'none' : 'currentColor'} aria-hidden="true" />
                        {confirmUnfriendId === r.userId && <span>Remove?</span>}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const room = generateRoomCode();
                          void sendWhiteboardInvite({
                            toUserId: r.userId,
                            fromUserId: session.userId,
                            fromName: myDisplayName,
                            roomId: room,
                            topic: active?.topic,
                          });
                          emitToast(`Invited ${r.name} to live board`, 'success');
                          navigate(`/board?room=${room}`);
                        }}
                        title="Invite friend to live whiteboard"
                        className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)', borderColor: 'color-mix(in srgb, var(--accent) 30%, var(--border))' }}
                      >
                        <PenTool className="h-3 w-3" aria-hidden="true" />
                        Invite
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={Boolean(pendingFriendIds[r.userId])}
                      onClick={async () => {
                        setPendingFriendIds((prev) => ({ ...prev, [r.userId]: true }));
                        const ok = await sendFriendRequest({
                          toUserId: r.userId,
                          fromUserId: session.userId,
                          fromName: myDisplayName,
                        });
                        if (!ok) {
                          setPendingFriendIds((prev) => {
                            const next = { ...prev };
                            delete next[r.userId];
                            return next;
                          });
                          emitToast(`Could not reach ${r.name}.`, 'warning');
                        } else {
                          emitToast(`Friend request sent to ${r.name}`, 'success');
                          // Clear pending state after 30s if no reply arrives so user can retry.
                          window.setTimeout(() => {
                            setPendingFriendIds((prev) => {
                              if (!prev[r.userId]) return prev;
                              const next = { ...prev };
                              delete next[r.userId];
                              return next;
                            });
                          }, 30_000);
                        }
                      }}
                      title="Send friend request before live collaboration"
                      className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold disabled:opacity-60"
                      style={{ color: 'var(--accent)', borderColor: 'var(--accent)' }}
                    >
                      <UserPlus className="h-3 w-3" aria-hidden="true" />
                      {pendingFriendIds[r.userId] ? 'Pending' : 'Add Friend'}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!session && (
        <div
          className={`flex items-center justify-between gap-2 border-t border-[var(--border)] text-[11px] ${
            compact ? 'px-4 py-2.5' : 'px-5 py-2.5 sm:px-6'
          }`}
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
        >
          <span>
            {compact
              ? 'Sign in to race friends live.'
              : 'Sign in to share your chapter progress, nudge friends & start 1-tap collaborative boards.'}
          </span>
          <button type="button" onClick={() => setAuthOpen(true)} className="btn-subtle shrink-0 inline-flex min-h-[40px] lg:min-h-[34px] items-center rounded-lg px-3 text-xs font-semibold"
            style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)', borderColor: 'color-mix(in srgb, var(--accent) 30%, var(--border))' }}>
            Sign in
          </button>
        </div>
      )}
      {compact && (
        <button
          type="button"
          onClick={() => navigate('/quant-plan?focus=rivals')}
          className="flex min-h-[40px] w-full items-center justify-start gap-1.5 border-t border-[var(--border)] px-4 py-2 text-left text-[11.5px] font-semibold transition-colors hover:bg-[var(--surface-hover)]"
          style={{ color: 'var(--accent)' }}
        >
          <span className="tabular-nums">
            {totalOthersCount > 4
              ? `All ${totalOthersCount + 1} aspirants · Full race`
              : 'Full race & roadmap'}
          </span>
          <span aria-hidden="true">→</span>
        </button>
      )}
    </section>
  );
}
