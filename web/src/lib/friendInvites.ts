import { create } from 'zustand';
import { supabase } from '@/lib/supabase';
import { sanitizeRoomCode } from '@/lib/whiteboardSync';

export interface OnlineFriendEntry {
  userId: string;
  name: string;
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

interface OnlineFriendsStore {
  onlineById: Record<string, OnlineFriendEntry>;
  setOnlineMap: (map: Record<string, OnlineFriendEntry>) => void;
}

export const useOnlineFriendsStore = create<OnlineFriendsStore>((set) => ({
  onlineById: {},
  setOnlineMap: (onlineById) => set({ onlineById }),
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
    const chName = `${topic}:tx_${Math.random().toString(36).slice(2, 6)}`;
    // Note: Supabase Broadcast scopes events by channel topic, so we must subscribe to exact topic
    // Reuse existing subscribed channel if present to avoid StrictMode / duplicate teardown conflict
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
    const timer = window.setTimeout(() => finish(false), 4000);
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        window.clearTimeout(timer);
        void ch.send({ type: 'broadcast', event, payload });
        finish(true);
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        window.clearTimeout(timer);
        finish(false);
      }
    });
    void chName;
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
  return sendOneShotBroadcast(inboxTopic(opts.toUserId), 'wb_invite', payload);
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
