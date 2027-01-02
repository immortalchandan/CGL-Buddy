import { SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from '@/lib/supabase';
import type { NotificationPrefs } from '@/lib/notifications';

/**
 * Public P-256 VAPID key (safe to ship in client bundle).
 * Matching private key must be set ONLY in Supabase Edge Function secrets as `VAPID_PRIVATE_KEY`.
 */
export const VAPID_PUBLIC_KEY =
  'BCjysY-mrITa3ZPgrOSlOWDOyQZaMDExRaf5Qml3WyBI0fxePrCJmjwkgtR1No0yruxl57nFPX-iUqD6JPWnq1o';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const buf = new ArrayBuffer(raw.length);
  const arr = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

function arrayBufferToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

/**
 * Subscribes this device to closed-app Web Push via `PushManager` and upserts the
 * endpoint into `public.push_subscriptions` in Supabase.
 */
export async function subscribeToWebPush(prefs: NotificationPrefs): Promise<boolean> {
  if (!isWebPushSupported()) return false;
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const userId = data.session?.user?.id;
  if (!token || !userId) return false;

  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      });
    }
    const p256dh = arrayBufferToBase64Url(sub.getKey('p256dh'));
    const auth = arrayBufferToBase64Url(sub.getKey('auth'));
    if (!sub.endpoint || !p256dh || !auth) return false;

    const res = await fetch(`${SUPABASE_URL}/rest/v1/push_subscriptions`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        endpoint: sub.endpoint,
        user_id: userId,
        p256dh,
        auth,
        daily_reminder: prefs.dailyReminder,
        reminder_time: prefs.reminderTime,
        streak_guard: prefs.streakGuard,
        friend_alerts: prefs.friendAlerts,
        user_agent: (navigator.userAgent || '').slice(0, 180),
        updated_at: new Date().toISOString(),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Updates preference flags on the currently subscribed device endpoint in Supabase. */
export async function syncWebPushPrefs(prefs: NotificationPrefs): Promise<void> {
  if (!isWebPushSupported()) return;
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await fetch(
      `${SUPABASE_URL}/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(sub.endpoint)}`,
      {
        method: 'PATCH',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          daily_reminder: prefs.dailyReminder,
          reminder_time: prefs.reminderTime,
          streak_guard: prefs.streakGuard,
          friend_alerts: prefs.friendAlerts,
          updated_at: new Date().toISOString(),
        }),
      }
    );
  } catch {
    // ignore offline
  }
}

/** Unsubscribes this device from Web Push and removes its endpoint from Supabase. */
export async function unsubscribeFromWebPush(): Promise<void> {
  if (!isWebPushSupported()) return;
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    const endpoint = sub.endpoint;
    await sub.unsubscribe().catch(() => undefined);
    if (token) {
      await fetch(
        `${SUPABASE_URL}/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`,
        {
          method: 'DELETE',
          headers: {
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${token}`,
          },
        }
      ).catch(() => undefined);
    }
  } catch {
    // ignore
  }
}

/** Sends a real closed-app Web Push test via Supabase Edge Function `send-push` to ALL subscribed devices. */
export async function sendServerTestPush(): Promise<{ ok: boolean; sent?: number; error?: string }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { ok: false, error: 'Sign in first' };
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/send-push`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mode: 'test' }),
    });
    if (!res.ok) return { ok: false, error: `Edge function HTTP ${res.status}` };
    const json = (await res.json()) as { ok?: boolean; sent?: number; error?: string };
    return { ok: Boolean(json.ok), sent: typeof json.sent === 'number' ? json.sent : undefined, error: json.error };
  } catch {
    return { ok: false, error: 'Edge function unreachable' };
  }
}

/** Returns how many devices (PC + phone) currently have active push subscriptions for this signed-in user. */
export async function getPushDeviceCount(): Promise<number | null> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const userId = data.session?.user?.id;
  if (!token || !userId) return null;
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/push_subscriptions?user_id=eq.${encodeURIComponent(userId)}&select=endpoint`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
        },
      }
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as unknown[];
    return Array.isArray(rows) ? rows.length : null;
  } catch {
    return null;
  }
}

/** Best-effort server push for friend invites, requests, and study nudges (returns sent device count when available). */
export async function triggerFriendWebPush(opts: {
  toUserId: string;
  title: string;
  body: string;
  tag?: string;
  url?: string;
}): Promise<number | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token || !opts.toUserId) return null;
    const res = await fetch(`${SUPABASE_URL}/functions/v1/send-push`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mode: 'friend_event',
        to_user_id: opts.toUserId,
        title: opts.title,
        body: opts.body,
        tag: opts.tag,
        url: opts.url,
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { sent?: number };
    return typeof json.sent === 'number' ? json.sent : null;
  } catch {
    // silently degrade to realtime in-app toast when Edge Function isn't reachable
    return null;
  }
}
