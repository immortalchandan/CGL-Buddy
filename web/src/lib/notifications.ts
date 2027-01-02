import { getIstDateStr } from '@/lib/types';

export interface NotificationPrefs {
  enabled: boolean;
  dailyReminder: boolean;
  reminderTime: string; // 'HH:MM' in IST (24h)
  streakGuard: boolean;
  friendAlerts: boolean;
  lastDailySentDate?: string;
  lastStreakSentDate?: string;
}

const PREFS_KEY = 'cgl_buddy_notif_prefs_v1';
const OPTOUT_KEY = 'cgl_buddy_notif_optout_v1';

export function isNotifExplicitlyOptedOut(): boolean {
  try {
    return localStorage.getItem(OPTOUT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setNotifExplicitOptOut(off: boolean): void {
  try {
    if (off) localStorage.setItem(OPTOUT_KEY, '1');
    else localStorage.removeItem(OPTOUT_KEY);
  } catch {
    // ignore storage errors
  }
}

const DEFAULT_PREFS: NotificationPrefs = {
  enabled: false,
  dailyReminder: true,
  reminderTime: '19:30',
  streakGuard: true,
  friendAlerts: true,
};

export type NotificationSupportStatus =
  | 'granted'
  | 'default'
  | 'denied'
  | 'ios_needs_install'
  | 'unsupported';

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function getNotificationSupportStatus(): NotificationSupportStatus {
  if (typeof window === 'undefined') return 'unsupported';
  if (isIosDevice() && !isStandalonePwa()) return 'ios_needs_install';
  if (!('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export function readNotificationPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const p = JSON.parse(raw) as Partial<NotificationPrefs>;
    return {
      enabled: Boolean(p.enabled),
      dailyReminder: p.dailyReminder !== false,
      reminderTime:
        typeof p.reminderTime === 'string' && /^\d{2}:\d{2}$/.test(p.reminderTime)
          ? p.reminderTime
          : DEFAULT_PREFS.reminderTime,
      streakGuard: p.streakGuard !== false,
      friendAlerts: p.friendAlerts !== false,
      lastDailySentDate: typeof p.lastDailySentDate === 'string' ? p.lastDailySentDate : undefined,
      lastStreakSentDate: typeof p.lastStreakSentDate === 'string' ? p.lastStreakSentDate : undefined,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveNotificationPrefs(next: NotificationPrefs): NotificationPrefs {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function patchNotificationPrefs(patch: Partial<NotificationPrefs>): NotificationPrefs {
  const cur = readNotificationPrefs();
  return saveNotificationPrefs({ ...cur, ...patch });
}

/**
 * Must be called directly inside a user tap/click handler for iOS Safari 16.4+ PWAs.
 */
export async function requestPhoneNotificationPermission(): Promise<NotificationSupportStatus> {
  const status = getNotificationSupportStatus();
  if (status === 'ios_needs_install' || status === 'unsupported') return status;
  if (status === 'granted') {
    patchNotificationPrefs({ enabled: true });
    return 'granted';
  }
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') patchNotificationPrefs({ enabled: true });
    else if (result === 'denied') patchNotificationPrefs({ enabled: false });
    return result;
  } catch {
    return 'unsupported';
  }
}

/**
 * Displays a native OS notification via the active Service Worker (required on Android Chrome
 * and iOS Home Screen PWAs), with a safe fallback to `new Notification(...)` on desktop.
 */
export async function showPhoneNotification(
  title: string,
  body: string,
  opts?: { tag?: string; url?: string }
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const payload: NotificationOptions & { renotify?: boolean } = {
    body,
    icon: './icon-192.png',
    badge: './icon-192.png',
    tag: opts?.tag ?? 'cgl-buddy',
    renotify: true,
    data: { url: opts?.url ?? './' },
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, payload);
        return true;
      }
    }
  } catch {
    // fall through to window.Notification
  }

  try {
    const n = new Notification(title, payload);
    n.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore
      }
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

/** Returns current IST wall-clock time as `'HH:MM'`. */
export function getIstHHMM(nowMs = Date.now()): string {
  const ist = new Date(nowMs + 5.5 * 3600_000);
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Evaluates daily study reminder and 8 PM streak guard (at most once per IST day each).
 */
export async function checkLocalStudyReminders(ctx: {
  solvedToday: number;
  streak: number;
  activeChapter?: string;
}): Promise<void> {
  const prefs = readNotificationPrefs();
  if (!prefs.enabled || getNotificationSupportStatus() !== 'granted') return;

  const today = getIstDateStr();
  const hhmm = getIstHHMM();

  // 1) Streak guard after 20:00 IST if user has an active streak and 0 solved today.
  if (
    prefs.streakGuard &&
    ctx.streak >= 1 &&
    ctx.solvedToday === 0 &&
    hhmm >= '20:00' &&
    prefs.lastStreakSentDate !== today
  ) {
    const ok = await showPhoneNotification(
      `Protect your ${ctx.streak}-day streak`,
      'Solve even 1 quick 25–26 PYQ question before midnight IST to keep your streak alive.',
      {
        tag: `cgl-streak-${today}`,
        url: ctx.activeChapter
          ? `./#/practice?subject=Quant&topic=${encodeURIComponent(ctx.activeChapter)}&book=pyq2526`
          : './#/quant-plan',
      }
    );
    if (ok) patchNotificationPrefs({ lastStreakSentDate: today });
    return;
  }

  // 2) Daily study reminder at chosen IST time if 0 solved today.
  if (
    prefs.dailyReminder &&
    ctx.solvedToday === 0 &&
    hhmm >= prefs.reminderTime &&
    prefs.lastDailySentDate !== today
  ) {
    const target = ctx.activeChapter ? `25–26 PYQ · ${ctx.activeChapter}` : 'today’s study plan';
    const ok = await showPhoneNotification(
      'CGL-Buddy study reminder',
      `Time for a calm session on ${target}.`,
      {
        tag: `cgl-daily-${today}`,
        url: ctx.activeChapter
          ? `./#/practice?subject=Quant&topic=${encodeURIComponent(ctx.activeChapter)}&book=pyq2526`
          : './#/quant-plan',
      }
    );
    if (ok) patchNotificationPrefs({ lastDailySentDate: today });
  }
}
