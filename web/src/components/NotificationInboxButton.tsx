import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Flame, PenTool, Trash2, UserPlus } from 'lucide-react';
import { useNotifInboxStore, type InboxItemKind } from '@/lib/notifInbox';

function relTime(ts: number): string {
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 1) return 'now';
  if (diffMin < 60) return `${diffMin}m`;
  const h = Math.round(diffMin / 60);
  if (h < 24) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}

function kindIcon(kind: InboxItemKind) {
  if (kind === 'invite') return PenTool;
  if (kind === 'nudge') return Flame;
  if (kind === 'friend_req') return UserPlus;
  return Bell;
}

export function NotificationInboxButton() {
  const navigate = useNavigate();
  const items = useNotifInboxStore((s) => s.items);
  const markAllRead = useNotifInboxStore((s) => s.markAllRead);
  const markRead = useNotifInboxStore((s) => s.markRead);
  const clearAll = useNotifInboxStore((s) => s.clearAll);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);

  const unread = items.filter((x) => !x.read).length;

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={unread > 0 ? `Notifications (${unread} unread)` : 'Notifications'}
        aria-expanded={open}
        title="Notifications"
        className="btn-subtle relative inline-flex h-9 w-9 items-center justify-center rounded-lg sm:h-10 sm:w-10 lg:h-8 lg:w-8"
      >
        <Bell className="h-3.5 w-3.5" aria-hidden="true" />
        {unread > 0 && (
          <span
            className="badge-pop tabular-nums absolute -right-0.5 -top-0.5 h-3.5 min-w-[14px] rounded-full px-1 text-center text-[10px] font-semibold leading-[14px]"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--cta-ink)' }}
          >
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notification inbox"
          data-no-stack-recede="1"
          className="popover-enter origin-top-right topbar-glass fixed right-3 top-[calc(3.75rem+env(safe-area-inset-top))] z-40 w-[min(20rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border shadow-2xl sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-80"
          style={{
            backgroundColor: 'var(--overlay-glass, var(--surface-solid))',
            borderColor: 'var(--border-strong)',
            color: 'var(--text)',
          }}
        >
          <div
            className="flex items-center justify-between gap-2 border-b px-3.5 py-2.5"
            style={{ borderColor: 'var(--border)' }}
          >
            <span className="text-xs font-semibold">Notifications</span>
            {items.length > 0 && (
              <div className="flex items-center gap-1">
                {unread > 0 && (
                  <button
                    type="button"
                    onClick={markAllRead}
                    title="Mark all read"
                    aria-label="Mark all notifications read"
                    className="btn-ghost inline-flex h-7 w-7 items-center justify-center rounded-lg"
                  >
                    <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearAll}
                  title="Clear all"
                  aria-label="Clear all notifications"
                  className="btn-ghost inline-flex h-7 w-7 items-center justify-center rounded-lg"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          {items.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              All caught up. Invites, nudges, and reminders appear here.
            </div>
          ) : (
            <div className="max-h-[55dvh] divide-y divide-[var(--border)] overflow-y-auto">
              {items.map((it) => {
                const Icon = kindIcon(it.kind);
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => {
                      markRead(it.id);
                      setOpen(false);
                      if (it.route) navigate(it.route);
                    }}
                    className="flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--surface-hover)]"
                    style={
                      !it.read
                        ? { backgroundColor: 'color-mix(in srgb, var(--accent-bg) 45%, transparent)' }
                        : undefined
                    }
                  >
                    <span
                      className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"
                      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--accent)' }}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold">{it.title}</span>
                        <span className="shrink-0 text-[10.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {relTime(it.ts)}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                        {it.body}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
