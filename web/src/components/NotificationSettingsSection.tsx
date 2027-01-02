import { useEffect, useState } from 'react';
import { Bell, BellOff, Send, Smartphone } from 'lucide-react';
import { emitToast } from '@/components/ToastHost';
import {
  getNotificationSupportStatus,
  patchNotificationPrefs,
  readNotificationPrefs,
  requestPhoneNotificationPermission,
  setNotifExplicitOptOut,
  showPhoneNotification,
  type NotificationPrefs,
  type NotificationSupportStatus,
} from '@/lib/notifications';
import {
  getPushDeviceCount,
  sendServerTestPush,
  subscribeToWebPush,
  syncWebPushPrefs,
  unsubscribeFromWebPush,
} from '@/lib/webPush';

/**
 * Compact phone-friendly Notification settings block rendered inside Account & Settings (`AuthModal`).
 * Keeps Dashboard completely clutter-free while supporting iOS 16.4+ PWA & Android Chrome notifications.
 */
export function NotificationSettingsSection() {
  const [status, setStatus] = useState<NotificationSupportStatus>(() =>
    getNotificationSupportStatus()
  );
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => readNotificationPrefs());
  const [busy, setBusy] = useState(false);
  const [deviceCount, setDeviceCount] = useState<number | null>(null);

  // Self-heal subscription for devices that granted permission before Web Push was deployed.
  useEffect(() => {
    let alive = true;
    const sync = async () => {
      if (prefs.enabled && status === 'granted') {
        await subscribeToWebPush(prefs);
      }
      const n = await getPushDeviceCount();
      if (alive) setDeviceCount(n);
    };
    void sync();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const update = (patch: Partial<NotificationPrefs>) => {
    const next = patchNotificationPrefs(patch);
    setPrefs(next);
    if (next.enabled && status === 'granted') {
      void syncWebPushPrefs(next);
    }
  };

  const handleToggleMaster = async () => {
    if (prefs.enabled && status === 'granted') {
      setNotifExplicitOptOut(true);
      update({ enabled: false });
      void unsubscribeFromWebPush();
      setDeviceCount((c) => (typeof c === 'number' && c > 0 ? c - 1 : 0));
      emitToast('Notifications turned off', 'info');
      return;
    }
    setBusy(true);
    try {
      const result = await requestPhoneNotificationPermission();
      setStatus(result);
      if (result === 'granted') {
        setNotifExplicitOptOut(false);
        const next = patchNotificationPrefs({ enabled: true });
        setPrefs(next);
        const pushOk = await subscribeToWebPush(next);
        const n = await getPushDeviceCount();
        setDeviceCount(n);
        emitToast(
          pushOk ? 'Closed-app push enabled on this device' : 'Phone notifications enabled',
          'success'
        );
      } else if (result === 'denied') {
        emitToast('Blocked in browser settings — allow notifications for this site', 'warning');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    await subscribeToWebPush(prefs);
    const serverRes = await sendServerTestPush();
    const n = await getPushDeviceCount();
    setDeviceCount(n);
    if (serverRes.ok) {
      const cnt = serverRes.sent ?? n;
      emitToast(
        typeof cnt === 'number'
          ? `Web Push sent to ${cnt} ${cnt === 1 ? 'device' : 'devices'}!`
          : 'Server Web Push test sent!',
        'success'
      );
      return;
    }
    const ok = await showPhoneNotification(
      'CGL-Buddy notifications active',
      'Daily reminders, streak alerts, and friend invites will appear here.',
      { tag: 'cgl-test' }
    );
    emitToast(
      ok
        ? 'Local test sent (deploy Edge Function for closed-app push)'
        : 'Could not show notification on this device',
      ok ? 'success' : 'warning'
    );
  };

  const active = prefs.enabled && status === 'granted';

  return (
    <div className="mt-4 border-t pt-3.5" style={{ borderColor: 'var(--border)' }}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          {active ? (
            <Bell className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          ) : (
            <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>Phone Notifications</span>
        </div>
        {status !== 'ios_needs_install' && status !== 'unsupported' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleToggleMaster()}
            aria-pressed={active}
            className={`${active ? 'btn-subtle' : 'btn-cta'} min-h-[32px] rounded-lg px-2.5 text-[11px] font-semibold disabled:opacity-60`}
          >
            {busy ? 'Enabling…' : active ? 'On' : 'Enable'}
          </button>
        )}
      </div>

      {status === 'ios_needs_install' && (
        <div
          className="flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px] leading-snug"
          style={{
            borderColor: 'var(--border)',
            backgroundColor: 'var(--surface-2)',
            color: 'var(--text-secondary)',
          }}
        >
          <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <span>On iPhone, tap Share → Add to Home Screen, then open CGL-Buddy from your Home Screen to enable notifications.</span>
        </div>
      )}

      {status === 'unsupported' && (
        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          This browser does not support Web Notifications.
        </p>
      )}

      {status === 'denied' && (
        <p className="text-[11px]" style={{ color: 'var(--warning)' }}>
          Notifications are blocked for this site. Re-enable them in your phone&apos;s browser / app settings.
        </p>
      )}

      {active && (
        <div className="space-y-2 pt-1 text-xs">
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={prefs.dailyReminder}
                onChange={(e) => update({ dailyReminder: e.target.checked })}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              Daily reminder (IST)
            </label>
            <input
              type="time"
              aria-label="Daily reminder time"
              value={prefs.reminderTime}
              disabled={!prefs.dailyReminder}
              onChange={(e) => update({ reminderTime: e.target.value })}
              className="input-studio h-8 rounded-lg px-2 text-base tabular-nums disabled:opacity-50 sm:text-xs"
            />
          </div>

          <label className="flex items-center gap-2 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={prefs.streakGuard}
              onChange={(e) => update({ streakGuard: e.target.checked })}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            Streak guard (8 PM IST)
          </label>

          <label className="flex items-center gap-2 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={prefs.friendAlerts}
              onChange={(e) => update({ friendAlerts: e.target.checked })}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            Friend invites &amp; nudges
          </label>

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[10.5px] leading-tight" style={{ color: 'var(--text-muted)' }}>
              {deviceCount === null
                ? 'Device subscribed for closed-app Web Push.'
                : deviceCount >= 2
                  ? `${deviceCount} devices subscribed (PC & phone both receive alerts).`
                  : deviceCount === 1
                    ? '1 device subscribed. Enable on your phone too to get alerts on both.'
                    : 'Not yet subscribed to server push on this device.'}
            </span>
            <button
              type="button"
              onClick={() => void handleTest()}
              className="btn-subtle inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold"
            >
              <Send className="h-3 w-3" aria-hidden="true" />
              Test
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
