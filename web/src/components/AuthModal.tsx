import { useEffect, useRef, useState } from 'react';
import { Cloud, RefreshCw, X } from 'lucide-react';
import { NotificationSettingsSection } from '@/components/NotificationSettingsSection';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { supabase } from '@/lib/supabase';
import { pullCloudProgress, pushCloudProgress, resetCloudSyncGuard } from '@/lib/cloudSync';
import { forceRefreshApp, formatBuildLabel } from '@/lib/appRefresh';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';

export function AuthModal() {
  const {
    theme,
    setTheme,
    authOpen,
    setAuthOpen,
    usernamePromptOpen,
    setUsernamePromptOpen,
    session,
    setSession,
    hunterName,
    setUsername,
    syncStatus,
    lastSyncTs,
  } = useAppStore(
    useShallow((s) => ({ theme: s.theme, setTheme: s.setTheme, authOpen: s.authOpen, setAuthOpen: s.setAuthOpen, usernamePromptOpen: s.usernamePromptOpen, setUsernamePromptOpen: s.setUsernamePromptOpen, session: s.session, setSession: s.setSession, hunterName: s.hunterName, setUsername: s.setUsername, syncStatus: s.syncStatus, lastSyncTs: s.lastSyncTs })),
  );

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [nameInput, setNameInput] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { accent = 'indigo', setAccent } = useAppStore(
    useShallow((s) => ({ accent: s.accent, setAccent: s.setAccent })),
  );
  const applyAccent = (next: 'indigo' | 'emerald' | 'slate') => {
    setAccent(next);
  };
  const isOnline = useOnlineStatus();

  // Auth session hydration & server JWT verification live in AuthGate (wraps entire app).

  const wasModalOpenRef = useRef(false);
  useEffect(() => {
    const isOpen = authOpen || usernamePromptOpen;
    if (isOpen && !wasModalOpenRef.current) {
      setNameInput(hunterName === 'Aspirant' ? '' : hunterName);
      setStatus(null);
    }
    wasModalOpenRef.current = isOpen;
  }, [authOpen, usernamePromptOpen, hunterName]);

  useEffect(() => {
    if (!authOpen && !usernamePromptOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAuthOpen(false);
        setUsernamePromptOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [authOpen, usernamePromptOpen, setAuthOpen, setUsernamePromptOpen]);

  if (!authOpen && !usernamePromptOpen) return null;

  async function saveUsernameOnly() {
    const clean = nameInput.trim().slice(0, 24);
    if (clean.length < 2) {
      setStatus('Please enter at least 2 characters.');
      return;
    }
    setBusy(true);
    setStatus(null);
    setUsername(clean);
    if (session) {
      const { error } = await supabase.auth.updateUser({
        data: { display_name: clean },
      });
      if (error) {
        setStatus(error.message);
        setBusy(false);
        return;
      }
    }
    setBusy(false);
    setStatus(`Saved as ${clean}`);
    if (usernamePromptOpen) setUsernamePromptOpen(false);
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = nameInput.trim().slice(0, 24);
    if (mode === 'signup' && cleanName.length < 2) {
      setStatus('Enter your name (2–24 characters).');
      return;
    }
    if (!email.trim() || password.length < 6) {
      setStatus('Enter a valid email and password (min 6 characters).');
      return;
    }
    setBusy(true);
    setStatus(null);

    if (mode === 'signup') {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { display_name: cleanName } },
      });
      setBusy(false);
      if (error) {
        setStatus(error.message);
        return;
      }
      setUsername(cleanName);
      setStatus(
        data.session
          ? 'Account created and signed in.'
          : 'Account created! Check your email to confirm, then sign in.'
      );
      return;
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (error) {
      setStatus(error.message);
      return;
    }
    const metaName = String(data.user?.user_metadata?.display_name ?? '').trim();
    if (metaName.length >= 2) {
      setUsername(metaName);
    } else {
      setAuthOpen(false);
      setUsernamePromptOpen(true);
      return;
    }
    setStatus('Signed in.');
  }

  async function handleSignOut() {
    setBusy(true);
    await supabase.auth.signOut();
    setBusy(false);
    resetCloudSyncGuard();
    setAuthOpen(false);
    setUsernamePromptOpen(false);
    setSession(null);
  }

  async function handleManualSync() {
    setBusy(true);
    setStatus('Syncing with Supabase…');
    const ok = await pullCloudProgress();
    if (ok) {
      await pushCloudProgress(false);
      setStatus('Progress synced across devices.');
    } else {
      setStatus('Sync failed — check your connection and retry.');
    }
    setBusy(false);
  }

  const closeAll = () => {
    setAuthOpen(false);
    setUsernamePromptOpen(false);
  };

  return (
    <div
      className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={usernamePromptOpen && !authOpen ? 'Set Your Name' : session ? 'Account' : 'Sign In'}
      onClick={closeAll}
    >
      <div
        className="modal-panel studio-card hero-surface max-h-[calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full max-w-md overflow-y-auto overscroll-contain p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span
              className="brand-logo inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]"
              aria-hidden="true"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16.5 7.5A6.5 6.5 0 1 0 16.5 16.5" />
                <circle cx="15" cy="12" r="2.2" fill="currentColor" stroke="none" />
              </svg>
            </span>
            <h2 className="text-base font-semibold tracking-tight">
              {usernamePromptOpen && !authOpen
                ? 'Set Your Name'
                : session
                  ? 'Account'
                  : mode === 'signin'
                    ? 'Sign in to CGL-Buddy'
                    : 'Create Account'}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeAll}
            className="btn-subtle inline-flex h-8 w-8 items-center justify-center rounded-lg"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {usernamePromptOpen && !authOpen ? (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Your account doesn&apos;t have a name yet. Enter yours to appear on leaderboards and live whiteboards.
            </p>
            <div>
              <label htmlFor="v2-prompt-uname" className="mb-1.5 block text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                Name (2–24 characters)
              </label>
              <input
                id="v2-prompt-uname"
                type="text"
                maxLength={24}
                className="input-studio w-full px-3 py-2 text-base sm:text-sm"
                placeholder="Enter your name"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                autoFocus
              />
            </div>
            {status && <p className="text-xs" style={{ color: 'var(--accent)' }}>{status}</p>}
            <div className="flex items-center justify-end gap-2">
              <button type="button" onClick={closeAll} className="btn-subtle rounded-lg px-3 py-2 text-xs font-semibold">
                Later
              </button>
              <button type="button" disabled={busy} onClick={saveUsernameOnly} className="btn-cta rounded-lg px-4 py-2 text-xs font-semibold">
                Save Name
              </button>
            </div>
          </div>
        ) : session ? (
          <div className="space-y-4">
            <div className="studio-subcard flex items-center justify-between gap-2 p-3.5">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">{session.email}</div>
                <div
                  className="flex items-center gap-1.5 text-xs"
                  style={{ color: !isOnline ? 'var(--warning)' : syncStatus === 'error' ? 'var(--danger)' : 'var(--success)' }}
                >
                  <Cloud className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {!isOnline
                      ? 'Offline — saved locally'
                      : syncStatus === 'syncing'
                        ? 'Syncing…'
                        : syncStatus === 'error'
                          ? 'Sync offline — local save safe'
                          : lastSyncTs
                            ? `Synced ${new Date(lastSyncTs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                            : 'Online · Auto-sync ready'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={busy || syncStatus === 'syncing'}
                onClick={() => void handleManualSync()}
                className="btn-subtle inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
              >
                <RefreshCw className={`h-3 w-3 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} aria-hidden="true" />
                Sync
              </button>
            </div>
            <div>
              <label htmlFor="v2-signed-uname" className="mb-1.5 block text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                Name
              </label>
              <div className="flex gap-2">
                <input
                  id="v2-signed-uname"
                  type="text"
                  maxLength={24}
                  className="input-studio min-w-0 flex-1 px-3 py-2 text-base sm:text-sm"
                  placeholder="Enter your name"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                />
                <button type="button" disabled={busy} onClick={saveUsernameOnly} className="btn-cta rounded-lg px-3.5 py-2 text-xs font-semibold">
                  Save
                </button>
              </div>
            </div>
            {status && <p className="text-xs" style={{ color: 'var(--accent)' }}>{status}</p>}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void forceRefreshApp()}
                className="btn-subtle inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Check Update / Refresh
              </button>
              <button type="button" disabled={busy} onClick={handleSignOut} className="btn-subtle rounded-lg px-3.5 py-2 text-xs font-semibold" style={{ color: 'var(--danger)' }}>
                Sign Out
              </button>
            </div>
            <div className="text-center font-mono text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {formatBuildLabel()}
            </div>
          </div>
        ) : (
          <form onSubmit={handleAuthSubmit} className="space-y-3.5">
            <div
              className="grid grid-cols-2 gap-1 rounded-xl border p-1"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
            >
              {(['signin', 'signup'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => { setMode(m); setStatus(null); }}
                  className="rounded-lg py-1.5 text-xs font-semibold transition-colors"
                  style={{
                    backgroundColor: mode === m ? 'var(--surface)' : 'transparent',
                    color: mode === m ? 'var(--text)' : 'var(--text-secondary)',
                  }}
                >
                  {m === 'signin' ? 'Sign In' : 'Create Account'}
                </button>
              ))}
            </div>

            {mode === 'signup' && (
              <div>
                <label htmlFor="v2-auth-uname" className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Name
                </label>
                <input
                  id="v2-auth-uname"
                  type="text"
                  required
                  maxLength={24}
                  className="input-studio w-full px-3 py-2 text-base sm:text-sm"
                  placeholder="Enter your name"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                />
              </div>
            )}

            <div>
              <label htmlFor="v2-auth-email" className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                Email
              </label>
              <input
                id="v2-auth-email"
                type="email"
                required
                className="input-studio w-full px-3 py-2 text-base sm:text-sm"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="v2-auth-pass" className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                Password
              </label>
              <input
                id="v2-auth-pass"
                type="password"
                required
                minLength={mode === 'signup' ? 6 : undefined}
                className="input-studio w-full px-3 py-2 text-base sm:text-sm"
                placeholder={mode === 'signin' ? 'Enter your password' : 'Minimum 6 characters'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            {status && <p className="text-xs" style={{ color: 'var(--accent)' }}>{status}</p>}

            <button
              type="submit"
              disabled={busy}
              className="btn-cta w-full rounded-xl py-2.5 text-sm font-semibold"
            >
              {busy ? 'Please wait…' : mode === 'signin' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
        )}

        {!(usernamePromptOpen && !authOpen) && (
          <div className="mt-4 border-t pt-3.5" style={{ borderColor: 'var(--border)' }}>
            <div className="mb-2 text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
              Appearance
            </div>
            <div className="grid grid-cols-3 gap-2">
              {([
                ['dark', 'Dark', '#0b0d12', '#eef2f7'],
                ['light', 'Paper', '#e7ebf2', '#0f172a'],
                ['sepia', 'Sepia', '#efe9dc', '#271f16'],
              ] as const).map(([val, lbl, swatchBg, swatchInk]) => {
                const active = theme === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setTheme(val)}
                    aria-pressed={active}
                    className="detent-press flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors hover:border-[var(--border-strong)]"
                    style={{
                      borderColor: active ? 'var(--border-strong)' : 'var(--border)',
                      backgroundColor: active ? 'var(--surface-2)' : 'transparent',
                      color: active ? 'var(--text)' : 'var(--text-secondary)',
                      boxShadow: active ? 'var(--hairline-top)' : 'none',
                    }}
                  >
                    <span
                      className="h-3 w-3 rounded-full border"
                      style={{ backgroundColor: swatchBg, borderColor: swatchInk }}
                      aria-hidden="true"
                    />
                    {lbl}
                  </button>
                );
              })}
            </div>
            <label
              className="mt-2.5 flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[11.5px]"
              style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
            >
              <span>Auto Day / Night (Paper 6 AM–6 PM IST)</span>
              <input
                type="checkbox"
                defaultChecked={(() => {
                  try {
                    return localStorage.getItem('cgl_auto_theme_ist') === '1';
                  } catch {
                    return false;
                  }
                })()}
                onChange={(e) => {
                  const on = e.target.checked;
                  try {
                    if (on) localStorage.setItem('cgl_auto_theme_ist', '1');
                    else localStorage.removeItem('cgl_auto_theme_ist');
                  } catch {
                    // ignore
                  }
                  if (on) {
                    const hr = new Date(Date.now() + 5.5 * 3600_000).getUTCHours();
                    setTheme(hr >= 6 && hr < 18 ? 'light' : 'dark');
                  }
                }}
                className="h-4 w-4 accent-[var(--accent)]"
              />
            </label>
            <div className="mt-2.5 grid grid-cols-3 gap-2">
              {([
                ['indigo', 'Indigo', '#818cf8'],
                ['emerald', 'Emerald', '#10b981'],
                ['slate', 'Slate', '#64748b'],
              ] as const).map(([val, lbl, dot]) => {
                const active = accent === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => applyAccent(val)}
                    aria-pressed={active}
                    className="flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors"
                    style={{
                      borderColor: active ? 'var(--accent)' : 'var(--border)',
                      backgroundColor: active ? 'var(--accent-bg)' : 'var(--surface-2)',
                      color: active ? 'var(--text)' : 'var(--text-secondary)',
                    }}
                  >
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: dot }} aria-hidden="true" />
                    {lbl}
                  </button>
                );
              })}
            </div>
            <NotificationSettingsSection />
          </div>
        )}
      </div>
    </div>
  );
}
