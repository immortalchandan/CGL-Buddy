import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { PenTool, UserPlus, X } from 'lucide-react';
import { emitToast } from '@/components/ToastHost';
import { pushCloudProgress } from '@/lib/cloudSync';
import {
  ROADMAP_RIVALS_BOOK,
  inboxTopic,
  onlineLobbyTopic,
  sendFriendReply,
  sendInviteReply,
  useOnlineFriendsStore,
  type FriendRequestPayload,
  type OnlineFriendEntry,
  type WhiteboardInvitePayload,
} from '@/lib/friendInvites';
import { useNotifInboxStore } from '@/lib/notifInbox';
import {
  checkLocalStudyReminders,
  getNotificationSupportStatus,
  isNotifExplicitlyOptedOut,
  readNotificationPrefs,
  showPhoneNotification,
} from '@/lib/notifications';
import { subscribeToWebPush } from '@/lib/webPush';
import { usePyq202526TopicMap } from '@/hooks/usePyq202526TopicMap';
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
  const setOnlineMap = useOnlineFriendsStore((s) => s.setOnlineMap);
  const upsertPulse = useOnlineFriendsStore((s) => s.upsertPulse);

  const [invite, setInvite] = useState<WhiteboardInvitePayload | null>(null);
  const [friendReqs, setFriendReqs] = useState<FriendRequestPayload[]>([]);
  const friendReq = friendReqs[0] ?? null;
  const lobbyRef = useRef<RealtimeChannel | null>(null);
  const lobbyReadyRef = useRef(false);

  const todayStr = getIstDateStr();
  const pyqTopicMap = usePyq202526TopicMap();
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
      validPyqTopicById: pyqTopicMap,
      patternStats: patternStats ?? {},
      mockHistory,
    });
    const active = plan.activeChapter;
    const totalQuantSolved = plan.allChapters.reduce((sum, c) => sum + c.solvedQs, 0);
    return {
      userId: session.userId,
      name: displayName,
      book: ROADMAP_RIVALS_BOOK,
      activeChapter: active?.topic ?? 'All Mastered',
      chSolved: active?.solvedQs ?? 0,
      chTotal: active?.totalQs ?? 0,
      chPct: active?.pct ?? 100,
      todaySolved: plan.todaySolvedQs,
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
    pyqTopicMap,
    patternStats,
    mockHistory,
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
      book: typeof item.book === 'string' && item.book.trim() ? item.book.trim().slice(0, 24) : undefined,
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
        const fromId = String(payload.fromUserId);
        // Strictly allow direct collaboration invites ONLY from accepted friends!
        const friends = useAppStore.getState().favoriteFriends ?? [];
        if (!friends.some((f) => f.userId === fromId)) return;
        const p: WhiteboardInvitePayload = {
          inviteId: String(payload.inviteId || Date.now()),
          roomId: String(payload.roomId),
          fromUserId: fromId,
          fromName: String(payload.fromName || 'Friend').slice(0, 24),
          topic: payload.topic ? String(payload.topic).slice(0, 64) : undefined,
          questionNo: payload.questionNo,
          sentAt: Number(payload.sentAt) || Date.now(),
        };
        setInvite(p);
        useNotifInboxStore.getState().pushItem({
          id: `inv_${p.inviteId}`,
          kind: 'invite',
          title: `${p.fromName} invited you to a board`,
          body: p.topic ? `Topic: ${p.topic}` : `Room ${p.roomId}`,
          route: `/board?room=${encodeURIComponent(p.roomId)}`,
        });
        if (document.visibilityState !== 'visible') {
          const prefs = readNotificationPrefs();
          if (prefs.enabled && prefs.friendAlerts) {
            void showPhoneNotification(
              `${p.fromName} invited you to a board`,
              p.topic ? `Topic: ${p.topic}` : `Room ${p.roomId}`,
              { tag: `cgl-inv-${p.inviteId}` }
            );
          }
        }
      })
      .on('broadcast', { event: 'friend_req' }, ({ payload }) => {
        if (!payload?.fromUserId) return;
        const fromId = String(payload.fromUserId);
        const st = useAppStore.getState();
        const friends = st.favoriteFriends ?? [];
        if (friends.some((f) => f.userId === fromId)) {
          // Sender may have removed us and is now re-adding us: auto-reply accepted
          // so they are not silently stuck on "Pending" forever.
          const myId = st.session?.userId;
          if (myId && myId !== fromId) {
            const myName = (st.hunterName || st.session?.email?.split('@')[0] || 'Aspirant').slice(0, 24);
            void sendFriendReply({
              toUserId: fromId,
              fromUserId: myId,
              fromName: myName,
              status: 'accepted',
            });
          }
          return;
        }
        const nextReq: FriendRequestPayload = {
          reqId: String(payload.reqId || Date.now()),
          fromUserId: fromId,
          fromName: String(payload.fromName || 'Aspirant').slice(0, 24),
          sentAt: Number(payload.sentAt) || Date.now(),
        };
        setFriendReqs((prev) =>
          prev.some((x) => x.fromUserId === fromId) ? prev : [...prev, nextReq].slice(0, 10)
        );
        useNotifInboxStore.getState().pushItem({
          id: `freq_${nextReq.reqId}`,
          kind: 'friend_req',
          title: 'New friend request',
          body: `${nextReq.fromName} wants to study with you.`,
          route: '/quant-plan?focus=rivals',
        });
        if (document.visibilityState !== 'visible') {
          const prefs = readNotificationPrefs();
          if (prefs.enabled && prefs.friendAlerts) {
            void showPhoneNotification(
              'New friend request',
              `${nextReq.fromName} wants to study with you on CGL-Buddy.`,
              { tag: `cgl-freq-${fromId}` }
            );
          }
        }
      })
      .on('broadcast', { event: 'friend_reply' }, ({ payload }) => {
        if (!payload?.fromUserId || !payload?.fromName) return;
        const fromId = String(payload.fromUserId);
        const who = String(payload.fromName).slice(0, 24);
        window.dispatchEvent(
          new CustomEvent('cgl:friend-reply', {
            detail: { userId: fromId, status: payload.status },
          })
        );
        if (payload.status === 'accepted') {
          useAppStore.getState().addFavoriteFriend({ userId: fromId, name: who });
          void pushCloudProgress(true);
          emitToast(`${who} accepted your friend request · ready to invite`, 'success');
        } else if (payload.status === 'declined') {
          emitToast(`${who} declined your friend request.`, 'info');
        }
      })
      .on('broadcast', { event: 'wb_reply' }, ({ payload }) => {
        if (!payload?.fromName) return;
        if (payload.status === 'accepted') {
          emitToast(`${String(payload.fromName)} joined your whiteboard`, 'success');
        } else if (payload.status === 'declined') {
          emitToast(`${String(payload.fromName)} declined the whiteboard invite.`, 'info');
        }
      })
      .on('broadcast', { event: 'wb_nudge' }, ({ payload }) => {
        if (!payload?.fromName || !payload?.fromUserId) return;
        const fromId = String(payload.fromUserId);
        // Strictly allow study nudges ONLY from accepted friends!
        const friends = useAppStore.getState().favoriteFriends ?? [];
        if (!friends.some((f) => f.userId === fromId)) return;
        const who = String(payload.fromName).slice(0, 24);
        const ch = payload.chapter ? ` on ${String(payload.chapter).slice(0, 32)}` : '';
        emitToast(`${who} nudged you${ch} · keep the streak going`, 'info');
        useNotifInboxStore.getState().pushItem({
          kind: 'nudge',
          title: `${who} nudged you`,
          body: `Keep your streak going${ch}.`,
          route: payload.chapter
            ? `/practice?subject=Quant&topic=${encodeURIComponent(String(payload.chapter))}&book=pyq2526`
            : '/quant-plan',
        });
        if (document.visibilityState !== 'visible') {
          const prefs = readNotificationPrefs();
          if (prefs.enabled && prefs.friendAlerts) {
            void showPhoneNotification(
              `${who} nudged you`,
              `Keep your streak going${ch}.`,
              { tag: `cgl-nudge-${fromId}-${Date.now()}` }
            );
          }
        }
      });
    inbox.subscribe();

    const runReminders = () => {
      const p = myPulseRef.current;
      void checkLocalStudyReminders({
        solvedToday: p?.todaySolved ?? 0,
        streak: p?.streak ?? 0,
        activeChapter: p?.activeChapter,
      });
    };
    const prefs = readNotificationPrefs();
    const permGranted = getNotificationSupportStatus() === 'granted';
    if (permGranted && !isNotifExplicitlyOptedOut()) {
      // Auto-register any already-granted device (PC or phone) unless explicitly disabled on this device.
      void subscribeToWebPush({ ...prefs, enabled: true });
    }

    const onSwMessage = (ev: MessageEvent) => {
      const msg = ev.data as { type?: string; title?: string; body?: string; tag?: string; url?: string } | null;
      if (!msg || msg.type !== 'cgl_push_received' || !msg.title) return;
      const hashIdx = typeof msg.url === 'string' ? msg.url.indexOf('#') : -1;
      const route = hashIdx >= 0 ? msg.url!.slice(hashIdx + 1) : undefined;
      const tag = msg.tag ?? '';
      const kind = tag.startsWith('cgl-inv-')
        ? 'invite'
        : tag.startsWith('cgl-nudge-')
          ? 'nudge'
          : tag.startsWith('cgl-freq-')
            ? 'friend_req'
            : 'reminder';
      useNotifInboxStore.getState().pushItem({
        id: tag ? `sw_${tag}` : undefined,
        kind,
        title: msg.title,
        body: msg.body ?? '',
        route: route && route.startsWith('/') ? route : undefined,
      });
    };
    navigator.serviceWorker?.addEventListener('message', onSwMessage);

    const remInit = window.setTimeout(runReminders, 4000);
    const remTimer = window.setInterval(runReminders, 60_000);

    return () => {
      window.clearTimeout(remInit);
      window.clearInterval(remTimer);
      document.removeEventListener('visibilitychange', onVis);
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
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
      const latest = myPulseRef.current;
      if (latest && lobbyRef.current && lobbyReadyRef.current) {
        const fresh = { ...latest, ts: Date.now() };
        void lobbyRef.current.track(fresh);
        void lobbyRef.current.send({ type: 'broadcast', event: 'pulse', payload: fresh });
      }
    }, 250);
    return () => window.clearTimeout(t);
  }, [
    myPulse?.name,
    myPulse?.book,
    myPulse?.activeChapter,
    myPulse?.chSolved,
    myPulse?.chTotal,
    myPulse?.chPct,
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

  if (!invite && !friendReq) return null;

  const isCbtActive =
    typeof document !== 'undefined' && Boolean(document.querySelector('[data-cbt-active]'));

  const myDisplayName =
    hunterName && hunterName !== 'Aspirant'
      ? hunterName
      : session?.email?.split('@')[0] || 'Friend';

  const handleAcceptFriend = () => {
    if (!friendReq || !session?.userId) return;
    useAppStore.getState().addFavoriteFriend({ userId: friendReq.fromUserId, name: friendReq.fromName });
    void pushCloudProgress(true);
    void sendFriendReply({
      toUserId: friendReq.fromUserId,
      fromUserId: session.userId,
      fromName: myDisplayName,
      status: 'accepted',
    });
    emitToast(`${friendReq.fromName} added as friend`, 'success');
    setFriendReqs((prev) => prev.filter((x) => x.fromUserId !== friendReq.fromUserId));
  };

  const handleDeclineFriend = () => {
    if (!friendReq) return;
    if (session?.userId) {
      void sendFriendReply({
        toUserId: friendReq.fromUserId,
        fromUserId: session.userId,
        fromName: myDisplayName,
        status: 'declined',
      });
    }
    setFriendReqs((prev) => prev.filter((x) => x.fromUserId !== friendReq.fromUserId));
  };

  const handleJoin = () => {
    if (!invite) return;
    void sendInviteReply({
      toUserId: invite.fromUserId,
      inviteId: invite.inviteId,
      fromName: myDisplayName,
      roomId: invite.roomId,
      status: 'accepted',
    });
    const room = invite.roomId;
    setInvite(null);
    navigate(`/board?room=${encodeURIComponent(room)}`);
  };

  const handleDecline = () => {
    if (!invite) return;
    void sendInviteReply({
      toUserId: invite.fromUserId,
      inviteId: invite.inviteId,
      fromName: myDisplayName,
      roomId: invite.roomId,
      status: 'declined',
    });
    setInvite(null);
  };

  return (
    <div
      className={`fixed left-3 right-3 z-[95] mx-auto flex max-w-sm flex-col gap-2 sm:left-auto sm:right-5 ${
        isCbtActive ? 'bottom-4' : 'top-[max(0.75rem,env(safe-area-inset-top))]'
      }`}
    >
      {invite && (
        <div
          role="alertdialog"
          aria-live="assertive"
          aria-label="Whiteboard collaboration invite"
          className="rounded-2xl border p-3.5 backdrop-blur-md"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--surface) 96%, transparent)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-hover)',
            color: 'var(--text)',
          }}
        >
          <div className="flex items-start gap-3">
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
            >
              <PenTool className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold">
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
                  className="btn-cta flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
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
              className="btn-ghost inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {friendReq && (
        <div
          role="alertdialog"
          aria-live="assertive"
          aria-label="Friend request"
          className="rounded-2xl border p-3.5 backdrop-blur-md"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--surface) 96%, transparent)',
            borderColor: 'var(--success-border)',
            boxShadow: 'var(--shadow-hover)',
            color: 'var(--text)',
          }}
        >
          <div className="flex items-start gap-3">
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold">
                {friendReq.fromName} sent a friend request
                {friendReqs.length > 1 ? ` (1/${friendReqs.length})` : ''}
              </div>
              <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Accept to collaborate live on whiteboard &amp; questions together.
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAcceptFriend}
                  className="btn-cta flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  Accept
                </button>
                <button
                  type="button"
                  onClick={handleDeclineFriend}
                  className="btn-subtle rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  Decline
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDeclineFriend}
              aria-label="Dismiss friend request"
              className="btn-ghost inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
