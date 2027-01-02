// Supabase Edge Function: `send-push`
// Sends closed-app Web Push notifications (iOS 16.4+ PWA, Android Chrome, Desktop).
//
// Required Edge Function Secrets:
//   VAPID_PUBLIC_KEY   (public P-256 base64url key matching web/src/lib/webPush.ts)
//   VAPID_PRIVATE_KEY  (private P-256 base64url key — NEVER commit to git)
//   VAPID_SUBJECT      (e.g. mailto:you@example.com)
//   CRON_SECRET        (random secret string for scheduled reminder calls)
// Provided automatically by Supabase runtime:
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY

import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface PushSubRow {
  endpoint: string;
  user_id: string;
  p256dh: string;
  auth: string;
  daily_reminder: boolean;
  reminder_time: string;
  streak_guard: boolean;
  friend_alerts: boolean;
  last_daily_sent_date: string | null;
  last_streak_sent_date: string | null;
}

function getIstNow() {
  const ist = new Date(Date.now() + 5.5 * 3600_000);
  const date = ist.toISOString().slice(0, 10);
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  return { date, hhmm: `${hh}:${mm}` };
}

function jsonResp(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return jsonResp({ error: 'Method not allowed' }, 405);

  const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
  const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
  const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:cglbuddy@example.com';
  const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
  const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? '';

  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return jsonResp({ error: 'Missing server push secrets (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).' }, 500);
  }

  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  let payload: Record<string, unknown> = {};
  try {
    payload = await req.json();
  } catch {
    return jsonResp({ error: 'Invalid JSON body' }, 400);
  }

  const mode = String(payload.mode ?? 'test');
  const sendToSub = async (sub: PushSubRow, notif: { title: string; body: string; tag?: string; url?: string }) => {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        JSON.stringify({
          title: notif.title,
          body: notif.body,
          tag: notif.tag ?? 'cgl-buddy',
          url: notif.url ?? 'https://immortalchandan.github.io/CGL-Buddy/',
        }),
        { TTL: 3600 }
      );
      return true;
    } catch (err) {
      const code = (err as { statusCode?: number })?.statusCode;
      if (code === 404 || code === 410) {
        await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
      } else {
        console.error('send-push failed', { code, endpoint: sub.endpoint.slice(0, 64) });
      }
      return false;
    }
  };

  // Mode 1: scheduled daily reminder + 8 PM IST streak guard (run every 15 min via pg_cron / cron job)
  if (mode === 'cron_reminders') {
    const providedSecret = req.headers.get('x-cron-secret') ?? '';
    const authHeader = req.headers.get('authorization') ?? '';
    const isServiceRole = authHeader === `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`;
    if (!isServiceRole && (!CRON_SECRET || providedSecret !== CRON_SECRET)) {
      return jsonResp({ error: 'Unauthorized' }, 401);
    }

    const { date: today, hhmm } = getIstNow();
    const { data: subs, error } = await admin.from('push_subscriptions').select('*');
    if (error || !subs) return jsonResp({ error: error?.message ?? 'Query failed' }, 500);

    // Cache each user's todaySolved / streak from `hunter_saves` so we never spam users who already studied.
    const userIds = Array.from(new Set((subs as PushSubRow[]).map((s) => s.user_id)));
    const saveMap = new Map<string, { solvedToday: number; streak: number }>();
    if (userIds.length > 0) {
      const { data: saves } = await admin
        .from('hunter_saves')
        .select('user_id, state')
        .in('user_id', userIds);
      for (const row of saves ?? []) {
        const st = (row as { user_id: string; state?: { todaySolvedDate?: string; todaySolvedCount?: number; streak?: number } }).state ?? {};
        const solvedToday = st.todaySolvedDate === today ? Number(st.todaySolvedCount) || 0 : 0;
        const streak = Number(st.streak) || 0;
        saveMap.set((row as { user_id: string }).user_id, { solvedToday, streak });
      }
    }

    let sentDaily = 0;
    let sentStreak = 0;
    for (const sub of subs as PushSubRow[]) {
      const info = saveMap.get(sub.user_id) ?? { solvedToday: 0, streak: 0 };
      if (info.solvedToday > 0) continue;

      if (sub.streak_guard && info.streak >= 1 && hhmm >= '20:00' && sub.last_streak_sent_date !== today) {
        const ok = await sendToSub(sub, {
          title: `Protect your ${info.streak}-day streak`,
          body: 'Solve 1 quick 25–26 PYQ question before midnight IST.',
          tag: `cgl-streak-${today}`,
        });
        if (ok) {
          sentStreak++;
          await admin.from('push_subscriptions').update({ last_streak_sent_date: today }).eq('endpoint', sub.endpoint);
        }
        continue;
      }

      if (sub.daily_reminder && hhmm >= sub.reminder_time && sub.last_daily_sent_date !== today) {
        const ok = await sendToSub(sub, {
          title: 'CGL-Buddy study reminder',
          body: 'Time for a calm session on your 25–26 PYQ roadmap.',
          tag: `cgl-daily-${today}`,
        });
        if (ok) {
          sentDaily++;
          await admin.from('push_subscriptions').update({ last_daily_sent_date: today }).eq('endpoint', sub.endpoint);
        }
      }
    }

    return jsonResp({ ok: true, today, hhmm, sentDaily, sentStreak });
  }

  // Modes 2 & 3 require a valid signed-in user JWT.
  const authHeader = req.headers.get('authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return jsonResp({ error: 'Missing Authorization header' }, 401);
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) return jsonResp({ error: 'Invalid session' }, 401);
  const callerId = userData.user.id;

  if (mode === 'test') {
    const { data: subs } = await admin.from('push_subscriptions').select('*').eq('user_id', callerId);
    if (!subs?.length) return jsonResp({ ok: false, error: 'No subscribed device found' }, 404);
    const results = await Promise.allSettled(
      (subs as PushSubRow[]).map((s) =>
        sendToSub(s, {
          title: 'CGL-Buddy push is working',
          body: 'Closed-app notifications are now active on this device.',
          tag: 'cgl-test-push',
        })
      )
    );
    const sent = results.filter((r) => r.status === 'fulfilled' && r.value).length;
    return jsonResp({ ok: sent > 0, sent });
  }

  if (mode === 'friend_event') {
    const toUserId = String(payload.to_user_id ?? '').trim();
    const title = String(payload.title ?? 'CGL-Buddy').slice(0, 80);
    const body = String(payload.body ?? 'Open CGL-Buddy to reply.').slice(0, 200);
    const tag = String(payload.tag ?? 'cgl-friend').slice(0, 64);
    const url = typeof payload.url === 'string' && payload.url.startsWith('https://immortalchandan.github.io/CGL-Buddy/')
      ? payload.url
      : 'https://immortalchandan.github.io/CGL-Buddy/';
    if (!toUserId || toUserId === callerId) return jsonResp({ ok: false, skipped: true });

    const { data: subs } = await admin
      .from('push_subscriptions')
      .select('*')
      .eq('user_id', toUserId)
      .eq('friend_alerts', true);
    const results = await Promise.allSettled(
      ((subs ?? []) as PushSubRow[]).map((s) => sendToSub(s, { title, body, tag, url }))
    );
    const sent = results.filter((r) => r.status === 'fulfilled' && r.value).length;
    return jsonResp({ ok: true, sent });
  }

  return jsonResp({ error: `Unknown mode: ${mode}` }, 400);
});
