import { create } from 'zustand';
import { supabase } from '@/lib/supabase';
import { triggerFriendWebPush } from '@/lib/webPush';
import { sanitizeRoomCode } from '@/lib/roomCode';

export interface OnlineFriendEntry {
  userId: string;
  name: string;
  /** Identifies which roadmap bank produced these metrics ('pyq2526'). */
  book?: string;
  activeChapter?: string;
  chSolved?: number;
  chTotal?: number;
  chPct?: number;
  todaySolved?: number;
  totalSolved?: number;
  masteredCount?: number;
  streak?: number;
  ts: number;
}

export interface WhiteboardInvitePayload {
  inviteId: string;
  roomId: string;
  fromUserId: string;
  fromName: string;
  topic?: string;
  questionNo?: string | number;
  sentAt: number;
}

export interface FriendRequestPayload {
  reqId: string;
  fromUserId: string;
  fromName: string;
  sentAt: number;
}

export type StudyNudgeKind = 'fire' | 'catchup' | 'gg';

export const ROADMAP_RIVALS_BOOK = 'pyq2526';
const PULSE_CACHE_KEY = 'cgl_peer_pulses_v4_pyq2526_canonical';
const PULSE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function sanitizePulseEntry(raw: unknown): OnlineFriendEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  const userId = typeof v.userId === 'string' ? v.userId.trim() : '';
  if (!userId) return null;
  const num = (x: unknown): number | undefined => {
    const n = Number(x);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  };
  return {
    userId: userId.slice(0, 80),
    name: typeof v.name === 'string' && v.name.trim() ? v.name.trim().slice(0, 24) : 'Friend',
    book: typeof v.book === 'string' && v.book.trim() ? v.book.trim().slice(0, 24) : undefined,
    activeChapter: typeof v.activeChapter === 'string' && v.activeChapter.trim() ? v.activeChapter.trim().slice(0, 48) : undefined,
    chSolved: num(v.chSolved),
    chTotal: num(v.chTotal),
    chPct: num(v.chPct),
    todaySolved: num(v.todaySolved),
    totalSolved: num(v.totalSolved),
    masteredCount: num(v.masteredCount),
    streak: num(v.streak),
    ts: Number.isFinite(Number(v.ts)) ? Number(v.ts) : 0,
  };
}

function readCachedPulses(): Record<string, OnlineFriendEntry> {
  try {
    const raw = localStorage.getItem(PULSE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const now = Date.now();
    const out: Record<string, OnlineFriendEntry> = {};
    for (const [k, rawEntry] of Object.entries(parsed as Record<string, unknown>)) {
      const v = sanitizePulseEntry(rawEntry);
      if (v && now - v.ts < PULSE_TTL_MS) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveCachedPulses(map: Record<string, OnlineFriendEntry>) {
  try {
    const sorted = Object.values(map)
      .sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0))
      .slice(0, 50);
    const out: Record<string, OnlineFriendEntry> = {};
    for (const item of sorted) out[item.userId] = item;
    localStorage.setItem(PULSE_CACHE_KEY, JSON.stringify(out));
  } catch {
    // ignore quota
  }
}

interface OnlineFriendsStore {
  onlineById: Record<string, OnlineFriendEntry>;
  knownPulsesById: Record<string, OnlineFriendEntry>;
  setOnlineMap: (map: Record<string, OnlineFriendEntry>) => void;
  upsertPulse: (entry: OnlineFriendEntry) => void;
}

export const useOnlineFriendsStore = create<OnlineFriendsStore>((set, get) => ({
  onlineById: {},
  knownPulsesById: readCachedPulses(),
  setOnlineMap: (onlineById) => {
    const merged: Record<string, OnlineFriendEntry> = { ...get().knownPulsesById };
    let changed = false;
    for (const [k, v] of Object.entries(onlineById)) {
      const prev = merged[k];
      if (
        !prev ||
        (Number(v.ts) || 0) >= (Number(prev.ts) || 0) ||
        (v.book ?? '') !== (prev.book ?? '') ||
        (v.chSolved ?? 0) !== (prev.chSolved ?? 0) ||
        (v.todaySolved ?? 0) !== (prev.todaySolved ?? 0)
      ) {
        merged[k] = v;
        changed = true;
      }
    }
    if (changed) saveCachedPulses(merged);
    set({ onlineById, knownPulsesById: merged });
  },
  upsertPulse: (entry) => {
    const clean = sanitizePulseEntry(entry);
    if (!clean) return;
    const prevOnline = get().onlineById;
    const prevKnown = get().knownPulsesById;
    const nextOnline = { ...prevOnline, [clean.userId]: clean };
    const nextKnown = { ...prevKnown, [clean.userId]: clean };
    saveCachedPulses(nextKnown);
    set({ onlineById: nextOnline, knownPulsesById: nextKnown });
  },
}));

export function inboxTopic(userId: string): string {
  return `cglbuddy:inbox:${userId.trim()}`;
}

export function onlineLobbyTopic(): string {
  return 'cglbuddy:friends:online';
}

function makeInviteId(): string {
  return `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

async function sendOneShotBroadcast(topic: string, event: string, payload: unknown): Promise<boolean> {
  return new Promise((resolve) => {
    const existing = supabase.getChannels().find((c) => c.topic === `realtime:${topic}`);
    if (existing && existing.state === 'joined') {
      void existing.send({ type: 'broadcast', event, payload });
      resolve(true);
      return;
    }

    const ch = supabase.channel(topic, { config: { broadcast: { self: false, ack: false } } });
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      window.setTimeout(() => {
        void supabase.removeChannel(ch);
      }, 300);
      resolve(ok);
    };
    const timer = window.setTimeout(() => finish(false), 4500);
    ch.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        window.clearTimeout(timer);
        try {
          await ch.send({ type: 'broadcast', event, payload });
        } catch {
          finish(false);
          return;
        }
        window.setTimeout(() => finish(true), 500);
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        window.clearTimeout(timer);
        finish(false);
      }
    });
  });
}

export async function sendWhiteboardInvite(opts: {
  toUserId: string;
  fromUserId: string;
  fromName: string;
  roomId: string;
  topic?: string;
  questionNo?: string | number;
}): Promise<boolean> {
  const cleanRoom = sanitizeRoomCode(opts.roomId);
  if (!opts.toUserId || !cleanRoom || opts.toUserId === opts.fromUserId) return false;
  const payload: WhiteboardInvitePayload = {
    inviteId: makeInviteId(),
    roomId: cleanRoom,
    fromUserId: opts.fromUserId,
    fromName: (opts.fromName || 'Friend').slice(0, 24),
    topic: opts.topic ? String(opts.topic).slice(0, 64) : undefined,
    questionNo: opts.questionNo,
    sentAt: Date.now(),
  };
  const ok = await sendOneShotBroadcast(inboxTopic(opts.toUserId), 'wb_invite', payload);
  void triggerFriendWebPush({
    toUserId: opts.toUserId,
    title: `${payload.fromName} invited you to a board`,
    body: payload.topic ? `Topic: ${payload.topic}` : `Room ${cleanRoom}`,
    tag: `cgl-inv-${payload.inviteId}`,
    url: `https://immortalchandan.github.io/CGL-Buddy/#/board?room=${encodeURIComponent(cleanRoom)}`,
  });
  return ok;
}

export async function sendInviteReply(opts: {
  toUserId: string;
  inviteId: string;
  fromName: string;
  roomId: string;
  status: 'accepted' | 'declined';
}): Promise<boolean> {
  if (!opts.toUserId) return false;
  return sendOneShotBroadcast(inboxTopic(opts.toUserId), 'wb_reply', {
    inviteId: opts.inviteId,
    fromName: (opts.fromName || 'Friend').slice(0, 24),
    roomId: sanitizeRoomCode(opts.roomId),
    status: opts.status,
    ts: Date.now(),
  });
}

export async function sendStudyNudge(opts: {
  toUserId: string;
  fromUserId: string;
  fromName: string;
  kind: StudyNudgeKind;
  chapter?: string;
}): Promise<{ ok: boolean; pushSent: number | null }> {
  if (!opts.toUserId || !opts.fromUserId) return { ok: false, pushSent: null };
  const [ok, pushSent] = await Promise.all([
    sendOneShotBroadcast(inboxTopic(opts.toUserId), 'wb_nudge', {
      fromUserId: opts.fromUserId,
      fromName: (opts.fromName || 'Friend').slice(0, 24),
      kind: opts.kind,
      chapter: opts.chapter ? String(opts.chapter).slice(0, 48) : undefined,
      ts: Date.now(),
    }),
    triggerFriendWebPush({
      toUserId: opts.toUserId,
      title: `${(opts.fromName || 'Friend').slice(0, 24)} nudged you`,
      body: opts.chapter ? `Keep your streak going on ${opts.chapter}.` : 'Keep your streak going!',
      tag: `cgl-nudge-${opts.fromUserId}-${Date.now()}`,
      url: opts.chapter
        ? `https://immortalchandan.github.io/CGL-Buddy/#/practice?subject=Quant&topic=${encodeURIComponent(opts.chapter)}&book=pyq2526`
        : 'https://immortalchandan.github.io/CGL-Buddy/#/quant-plan',
    }),
  ]);
  return { ok, pushSent };
}

export async function sendFriendRequest(opts: {
  toUserId: string;
  fromUserId: string;
  fromName: string;
}): Promise<boolean> {
  if (!opts.toUserId || !opts.fromUserId || opts.toUserId === opts.fromUserId) return false;
  const payload: FriendRequestPayload = {
    reqId: makeInviteId(),
    fromUserId: opts.fromUserId,
    fromName: (opts.fromName || 'Aspirant').slice(0, 24),
    sentAt: Date.now(),
  };
  const ok = await sendOneShotBroadcast(inboxTopic(opts.toUserId), 'friend_req', payload);
  void triggerFriendWebPush({
    toUserId: opts.toUserId,
    title: 'New friend request',
    body: `${payload.fromName} wants to study with you on CGL-Buddy.`,
    tag: `cgl-freq-${opts.fromUserId}`,
    url: 'https://immortalchandan.github.io/CGL-Buddy/#/quant-plan?focus=rivals',
  });
  return ok;
}

export async function sendFriendReply(opts: {
  toUserId: string;
  fromUserId: string;
  fromName: string;
  status: 'accepted' | 'declined';
}): Promise<boolean> {
  if (!opts.toUserId || !opts.fromUserId) return false;
  return sendOneShotBroadcast(inboxTopic(opts.toUserId), 'friend_reply', {
    fromUserId: opts.fromUserId,
    fromName: (opts.fromName || 'Aspirant').slice(0, 24),
    status: opts.status,
    ts: Date.now(),
  });
}
