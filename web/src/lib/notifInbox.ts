import { create } from 'zustand';

export type InboxItemKind = 'invite' | 'nudge' | 'friend_req' | 'reminder';

export interface NotifInboxItem {
  id: string;
  kind: InboxItemKind;
  title: string;
  body: string;
  route?: string; // hash-router path, e.g. '/board?room=ABC123'
  ts: number;
  read: boolean;
}

const STORAGE_KEY = 'cgl_buddy_notif_inbox_v1';
const MAX_ITEMS = 20;

function readStored(): NotifInboxItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is NotifInboxItem => Boolean(x && typeof x === 'object' && typeof (x as NotifInboxItem).id === 'string'))
      .slice(0, MAX_ITEMS);
  } catch {
    return [];
  }
}

function saveStored(items: NotifInboxItem[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
  } catch {
    // ignore quota
  }
}

interface NotifInboxStore {
  items: NotifInboxItem[];
  pushItem: (item: Omit<NotifInboxItem, 'id' | 'ts' | 'read'> & { id?: string }) => void;
  markAllRead: () => void;
  markRead: (id: string) => void;
  clearAll: () => void;
}

export const useNotifInboxStore = create<NotifInboxStore>((set, get) => ({
  items: readStored(),
  pushItem: (incoming) => {
    const id = incoming.id ?? `ni_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const prev = get().items.filter((x) => x.id !== id);
    const next: NotifInboxItem[] = [
      {
        id,
        kind: incoming.kind,
        title: incoming.title.slice(0, 80),
        body: incoming.body.slice(0, 180),
        route: incoming.route,
        ts: Date.now(),
        read: false,
      },
      ...prev,
    ].slice(0, MAX_ITEMS);
    saveStored(next);
    set({ items: next });
  },
  markAllRead: () => {
    const next = get().items.map((x) => (x.read ? x : { ...x, read: true }));
    saveStored(next);
    set({ items: next });
  },
  markRead: (id) => {
    const next = get().items.map((x) => (x.id === id ? { ...x, read: true } : x));
    saveStored(next);
    set({ items: next });
  },
  clearAll: () => {
    saveStored([]);
    set({ items: [] });
  },
}));
