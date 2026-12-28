import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { PenTool, X } from 'lucide-react';
import { emitToast } from '@/components/ToastHost';
import {
  inboxTopic,
  onlineLobbyTopic,
  sendInviteReply,
  useOnlineFriendsStore,
  type OnlineFriendEntry,
  type WhiteboardInvitePayload,
} from '@/lib/friendInvites';
import { computeQuantPlan } from '@/lib/quantPlan';
import { supabase } from '@/lib/supabase';
import { getIstDateStr } from '@/lib/types';
import { useAppStore } from '@/store/useAppStore';

const INVITE_TTL_MS = 60_000;

/**
 * Global realtime host mounted once in App.tsx.
 * When signed in:
 * - Tracks online registered users + live roadmap Study Pulse (chapter progress, today's Qs, streak)
 * - Listens to personal inbox (`cglbuddy:inbox:<userId>`) for direct whiteboard invites & friendly nudges
 */
export function FriendInviteHost() {
  const navigate = useNavigate();
  const session = useAppStore((s) => s.session);
  const hunterName = useAppStore((s) => s.hunterName);
  const quantPlan = useAppStore((s) => s.quantPlan);
  const targetExamDate = useAppStore((s) => s.targetExamDate);
  const streak = useAppStore((s) => s.streak);
  const solvedById = useAppStore((s) => s.solvedById);
  const patternStats = useAppStore((s) => s.patternStats);
  const mockHistory = useAppStore((s) => s.mockHistory);
  const todaySolvedDate = useAppStore((s) => s.todaySolvedDate);
  const todaySolvedCount = useAppStore((s) => s.todaySolvedCount);
  const setOnlineMap = useOnlineFriendsStore((s) => s.setOnlineMap);
  const upsertPulse = useOnlineFriendsStore((s) => s.upsertPulse);

  const [invite, setInvite] = useState<WhiteboardInvitePayload | null>(null);
  const lobbyRef = useRef<RealtimeChannel | null>(null);
  const lobbyReadyRef = useRef(false);

  const todayStr = getIstDateStr();
  const myPulse = useMemo<OnlineFriendEntry | null>(() => {
    if (!session?.userId) return null;
    const displayName = (
      hunterName && hunterName !== 'Aspirant' ? hunterName : session.email.split('@')[0]
    ).slice(0, 24);
    const plan = computeQuantPlan({
      config: quantPlan,
      todayStr,
      targetExamDate,
      streak,
      solvedById: solvedById ?? {},
      patternStats: patternStats ?? {},
      mockHistory,
    });
    const active = plan.activeChapter;
    const totalQuantSolved = plan.allChapters.reduce((sum, c) => sum + c.solvedQs, 0);
    return {
      userId: session.userId,
      name: displayName,
      activeChapter: active?.topic ?? 'All Mastered',
      chSolved: active?.solvedQs ?? 0,
      chTotal: active?.totalQs ?? 0,
      chPct: active?.pct ?? 100,
      todaySolved: todaySolvedDate === todayStr ? todaySolvedCount : 0,
      totalSolved: totalQuantSolved,
      masteredCount: plan.masteredCount,
      streak: streak || 0,
      ts: Date.now(),
    };
  }, [
    session?.userId,
    session?.email,
    hunterName,
    quantPlan,
    todayStr,
    targetExamDate,
    streak,
    solvedById,
    patternStats,
    mockHistory,
    todaySolvedDate,
    todaySolvedCount,
  ]);
  const myPulseRef = useRef<OnlineFriendEntry | null>(myPulse);
  myPulseRef.current = myPulse;

  useEffect(() => {
    const userId = session?.userId;
    if (!userId) {
      setOnlineMap({});
      setInvite(null);
      lobbyRef.current = null;
      lobbyReadyRef.current = false;
      return;
    }

    // 1. Shared online presence + Study Pulse lobby
    const lobbyName = onlineLobbyTopic();
    const staleLobby = supabase.getChannels().find((c) => c.topic === `realtime:${lobbyName}`);
    if (staleLobby) {
      void staleLobby.unsubscribe();
      (staleLobby as unknown as { teardown?: () => void }).teardown?.();
    }
    const lobby = supabase.channel(lobbyName, {
      config: {
        presence: { key: userId },
        broadcast: { self: false, ack: false },
      },
    });
    lobbyRef.current = lobby;
    lobbyReadyRef.current = false;

    const toPulse = (item: Partial<OnlineFriendEntry>, fallbackId: string): OnlineFriendEntry => ({
      userId: item.userId || fallbackId,
      name: String(item.name || 'Friend').slice(0, 24),
      activeChapter: item.activeChapter ? String(item.activeChapter).slice(0, 48) : undefined,
      chSolved: Number.isFinite(Number(item.chSolved)) ? Number(item.chSolved) : undefined,
      chTotal: Number.isFinite(Number(item.chTotal)) ? Number(item.chTotal) : undefined,
      chPct: Number.isFinite(Number(item.chPct)) ? Number(item.chPct) : undefined,
      todaySolved: Number.isFinite(Number(item.todaySolved)) ? Number(item.todaySolved) : undefined,
      totalSolved: Number.isFinite(Number(item.totalSolved)) ? Number(item.totalSolved) : undefined,
      masteredCount: Number.isFinite(Number(item.masteredCount)) ? Number(item.masteredCount) : undefined,
      streak: Number.isFinite(Number(item.streak)) ? Number(item.streak) : undefined,
      ts: Number(item.ts) || Date.now(),
    });

    lobby.on('presence', { event: 'sync' }, () => {
      const state = lobby.presenceState<OnlineFriendEntry>();
      const map: Record<string, OnlineFriendEntry> = {};
      for (const k of Object.keys(state)) {
        const arr = state[k];
        if (arr && arr.length > 0) {
          const item = arr[arr.length - 1];
          map[item.userId || k] = toPulse(item, k);
        }
      }
      setOnlineMap(map);
    });
    // Low-latency live solve broadcast (<300ms updates across all open Roadmap Rivals cards)
    lobby.on('broadcast', { event: 'pulse' }, ({ payload }) => {
      if (!payload || typeof payload !== 'object' || !payload.userId) return;
      upsertPulse(toPulse(payload as Partial<OnlineFriendEntry>, String(payload.userId)));
    });
    lobby.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        lobbyReadyRef.current = true;
        if (myPulseRef.current) {
          const fresh = { ...myPulseRef.current, ts: Date.now() };
          void lobby.track(fresh);
          void lobby.send({ type: 'broadcast', event: 'pulse', payload: fresh });
        }
      }
    });

    const onVis = () => {
      if (document.visibilityState === 'visible' && lobbyReadyRef.current && myPulseRef.current) {
        const fresh = { ...myPulseRef.current, ts: Date.now() };
        void lobby.track(fresh);
        void lobby.send({ type: 'broadcast', event: 'pulse', payload: fresh });
      }
    };
    document.addEventListener('visibilitychange', onVis);

    // 2. Personal direct-invite & friendly nudge inbox
    const myInbox = inboxTopic(userId);
    const staleInbox = supabase.getChannels().find((c) => c.topic === `realtime:${myInbox}`);
    if (staleInbox) {
      void staleInbox.unsubscribe();
      (staleInbox as unknown as { teardown?: () => void }).teardown?.();
    }
    const inbox = supabase.channel(myInbox, {
      config: { broadcast: { self: false, ack: false } },
    });
    inbox
      .on('broadcast', { event: 'wb_invite' }, ({ payload }) => {
        if (!payload?.roomId || !payload?.fromUserId) return;
        const p: WhiteboardInvitePayload = {
          inviteId: String(payload.inviteId || Date.now()),
          roomId: String(payload.roomId),
          fromUserId: String(payload.fromUserId),
          fromName: String(payload.fromName || 'Friend').slice(0, 24),
          topic: payload.topic ? String(payload.topic).slice(0, 64) : undefined,
          questionNo: payload.questionNo,
          sentAt: Number(payload.sentAt) || Date.now(),
        };
        setInvite(p);
      })
      .on('broadcast', { event: 'wb_reply' }, ({ payload }) => {
        if (!payload?.fromName) return;
        if (payload.status === 'accepted') {
          emitToast(`${String(payload.fromName)} joined your whiteboard!`, 'success');
        } else if (payload.status === 'declined') {
          emitToast(`${String(payload.fromName)} declined the whiteboard invite.`, 'info');
        }
      })
      .on('broadcast', { event: 'wb_nudge' }, ({ payload }) => {
        if (!payload?.fromName) return;
        const who = String(payload.fromName).slice(0, 24);
        const ch = payload.chapter ? ` on ${String(payload.chapter).slice(0, 32)}` : '';
        emitToast(`${who} nudged you${ch}: keep the streak rolling!`, 'info');
      });
    inbox.subscribe();

    return () => {
      document.removeEventListener('visibilitychange', onVis);
      lobbyReadyRef.current = false;
      lobbyRef.current = null;
      void lobby.untrack();
      void supabase.removeChannel(lobby);
      void supabase.removeChannel(inbox);
    };
  }, [session?.userId, setOnlineMap, upsertPulse]);

  // Immediately broadcast updated Study Pulse (250ms coalesce) whenever user solves a question or advances chapter
  useEffect(() => {
    if (!myPulse || !lobbyRef.current || !lobbyReadyRef.current) return;
    const t = window.setTimeout(() => {
      if (lobbyRef.current && lobbyReadyRef.current) {
        const fresh = { ...myPulse, ts: Date.now() };
        void lobbyRef.current.track(fresh);
        void lobbyRef.current.send({ type: 'broadcast', event: 'pulse', payload: fresh });
      }
    }, 250);
    return () => window.clearTimeout(t);
  }, [
    myPulse?.name,
    myPulse?.activeChapter,
    myPulse?.chSolved,
    myPulse?.todaySolved,
    myPulse?.totalSolved,
    myPulse?.masteredCount,
    myPulse?.streak,
  ]);

  // Auto-expire incoming invite after 60s
  useEffect(() => {
    if (!invite) return;
    const t = window.setTimeout(() => setInvite(null), INVITE_TTL_MS);
    return () => window.clearTimeout(t);
  }, [invite]);

  if (!invite) return null;

  const isCbtActive =
    typeof document !== 'undefined' && Boolean(document.querySelector('[data-cbt-active]'));

  const handleJoin = () => {
    const myName =
      hunterName && hunterName !== 'Aspirant'
        ? hunterName
        : session?.email?.split('@')[0] || 'Friend';
    void sendInviteReply({
      toUserId: invite.fromUserId,
      inviteId: invite.inviteId,
      fromName: myName,
      roomId: invite.roomId,
      status: 'accepted',
    });
    const room = invite.roomId;
    setInvite(null);
    navigate(`/board?room=${encodeURIComponent(room)}`);
  };

  const handleDecline = () => {
    const myName =
      hunterName && hunterName !== 'Aspirant'
        ? hunterName
        : session?.email.split('@')[0] || 'Friend';
    void sendInviteReply({
      toUserId: invite.fromUserId,
      inviteId: invite.inviteId,
      fromName: myName,
      roomId: invite.roomId,
      status: 'declined',
    });
    setInvite(null);
  };

  return (
    <div
      role="alertdialog"
      aria-live="assertive"
      aria-label="Whiteboard collaboration invite"
      className={`fixed left-3 right-3 z-[95] mx-auto max-w-sm rounded-2xl border p-3.5 shadow-2xl backdrop-blur-md sm:left-auto sm:right-5 ${
        isCbtActive ? 'bottom-4' : 'top-[max(0.75rem,env(safe-area-inset-top))]'
      }`}
      style={{
        backgroundColor: 'color-mix(in srgb, var(--surface) 96%, transparent)',
        borderColor: 'var(--accent)',
        color: 'var(--text)',
      }}
    >
      <div className="flex items-start gap-3">
        <span
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white"
          style={{ background: 'linear-gradient(135deg, #2563eb, #7c3aed)' }}
        >
          <PenTool className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-bold">
            {invite.fromName} invited you to Whiteboard
          </div>
          <div className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {invite.topic
              ? `${invite.topic}${invite.questionNo ? ` · Q${invite.questionNo}` : ''} · Live solve`
              : `Room ${invite.roomId} · Live collaboration`}
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={handleJoin}
              className="btn-cta flex-1 rounded-lg px-3 py-1.5 text-xs font-bold"
            >
              Join Board
            </button>
            <button
              type="button"
              onClick={handleDecline}
              className="btn-subtle rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              Decline
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDecline}
          aria-label="Dismiss invite"
          className="btn-ghost inline-flex h-6 w-6 shrink-0 items-center justify-center rounded"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
