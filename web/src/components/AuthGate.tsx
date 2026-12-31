import { useShallow } from 'zustand/react/shallow';
import { type ReactNode, useEffect, useState } from 'react';
import { Eye, EyeOff, RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { pullCloudProgress, pushCloudProgress, resetCloudSyncGuard } from '@/lib/cloudSync';
import { forceRefreshApp, formatBuildLabel } from '@/lib/appRefresh';
import { registerCloudPushHandler, useAppStore } from '@/store/useAppStore';

interface AuthGateProps {
  children: ReactNode;
}

function BrandMark() {
  return (
    <span
      className="brand-logo inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-md"
      aria-hidden="true"
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16.5 7.5A6.5 6.5 0 1 0 16.5 16.5" />
        <circle cx="15" cy="12" r="2.2" fill="currentColor" stroke="none" />
      </svg>
    </span>
  );
}

/**
 * Hard authentication gate wrapping ALL routes (including #/board, #/practice, #/mocks, etc.).
 * Nothing inside `children` mounts until Supabase confirms an active user session.
 * No close button, no guest mode, no Escape bypass, no URL backdoor.
 */
export function AuthGate({ children }: AuthGateProps) {
  const {
    session,
    authChecked,
    setSession,
    setAuthChecked,
    setUsername,
    setUsernamePromptOpen,
    setAuthOpen,
    theme,
    setTheme,
  } = useAppStore(
    useShallow((s) => ({ session: s.session, authChecked: s.authChecked, setSession: s.setSession, setAuthChecked: s.setAuthChecked, setUsername: s.setUsername, setUsernamePromptOpen: s.setUsernamePromptOpen, setAuthOpen: s.setAuthOpen, theme: s.theme, setTheme: s.setTheme })),
  );

  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [nameInput, setNameInput] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [status, setStatus] = useState<{ text: string; kind: 'info' | 'error' | 'success' } | null>(null);
  const [busy, setBusy] = useState(false);

  // Single source of truth for Supabase auth session & server-side JWT verification
  useEffect(() => {
    let mounted = true;
    registerCloudPushHandler(() => {
      void pushCloudProgress(true);
    });

    const applyAuthenticatedUser = (u: { id: string; email?: string; user_metadata?: Record<string, unknown> }) => {
      if (!u.email) {
        resetCloudSyncGuard();
        setSession(null);
        return;
      }
      setSession({ userId: u.id, email: u.email });
      void pullCloudProgress();
      const metaName = String(u.user_metadata?.display_name ?? '').trim();
      const curName = useAppStore.getState().hunterName;
      if (metaName.length >= 2) {
        if (metaName !== curName) setUsername(metaName);
      } else if (!curName || curName === 'Aspirant') {
        if (sessionStorage.getItem('cgl_v2_uname_prompted') !== '1') {
          sessionStorage.setItem('cgl_v2_uname_prompted', '1');
          setUsernamePromptOpen(true);
        }
      }
    };

    async function hydrateAndVerify() {
      try {
        const { data } = await supabase.auth.getSession();
        if (!mounted) return;
        const cached = data.session;
        if (!cached?.user?.email) {
          resetCloudSyncGuard();
          setSession(null);
          return;
        }

        // Verify JWT live against Supabase Auth when online (prevents spoofed localStorage tokens)
        if (navigator.onLine) {
          const { data: userRes, error: userErr } = await supabase.auth.getUser();
          if (!mounted) return;
          const isAuthReject =
            Boolean(userErr) &&
            (userErr?.status === 401 || userErr?.status === 403 || /invalid|expired|jwt|session|not found/i.test(userErr?.message ?? ''));
          if (isAuthReject || (!userErr && !userRes.user?.email)) {
            await supabase.auth.signOut().catch(() => {});
            resetCloudSyncGuard();
            setSession(null);
            return;
          }
          if (userRes.user?.email) {
            applyAuthenticatedUser(userRes.user);
            return;
          }
        }

        // Offline fallback: only accept non-expired Supabase session
        const expiresMs = (cached.expires_at ?? 0) * 1000;
        if (expiresMs > Date.now() && cached.user.id && cached.user.email) {
          applyAuthenticatedUser(cached.user);
        } else {
          resetCloudSyncGuard();
          setSession(null);
        }
      } catch {
        if (!mounted) return;
        resetCloudSyncGuard();
        setSession(null);
      } finally {
        if (mounted) setAuthChecked(true);
      }
    }

    void hydrateAndVerify();

    const { data: sub } = supabase.auth.onAuthStateChange((ev, next) => {
      // Let hydrateAndVerify() own initial session check + server JWT validation (blocks spoofed localStorage tokens)
      if (ev === 'INITIAL_SESSION') return;
      const u = next?.user;
      if (u?.email) {
        setSession({ userId: u.id, email: u.email });
        const metaName = String(u.user_metadata?.display_name ?? '').trim();
        if (metaName.length >= 2 && metaName !== useAppStore.getState().hunterName) {
          setUsername(metaName);
        }
        if (ev === 'SIGNED_IN') void pullCloudProgress();
      } else {
        resetCloudSyncGuard();
        setSession(null);
        setAuthOpen(false);
        setUsernamePromptOpen(false);
      }
      setAuthChecked(true);
    });

    const onVis = () => {
      if (!useAppStore.getState().session) return;
      if (document.visibilityState === 'visible') {
        void pullCloudProgress();
      } else {
        void pushCloudProgress(true, { keepalive: true });
      }
    };
    const onFocus = () => {
      if (!useAppStore.getState().session || !navigator.onLine) return;
      void pullCloudProgress({ minGapMs: 15_000 });
    };
    const onOnline = () => {
      if (!useAppStore.getState().session) return;
      void pullCloudProgress();
    };
    const onPageHide = () => {
      if (useAppStore.getState().session) void pushCloudProgress(true, { keepalive: true });
    };
    const syncTimer = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        navigator.onLine &&
        useAppStore.getState().session
      ) {
        void pullCloudProgress({ minGapMs: 45_000 });
      }
    }, 60_000);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      mounted = false;
      window.clearInterval(syncTimer);
      sub.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [setSession, setAuthChecked, setUsername, setUsernamePromptOpen, setAuthOpen]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = nameInput.trim().slice(0, 24);
    const cleanEmail = email.trim();
    if (mode === 'signup' && cleanName.length < 2) {
      setStatus({ text: 'Enter your name (2–24 characters).', kind: 'error' });
      return;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setStatus({ text: 'Enter a valid email address.', kind: 'error' });
      return;
    }
    if (mode === 'reset') {
      setBusy(true);
      setStatus(null);
      const redirectTo = `${window.location.origin}${window.location.pathname}`;
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
      setBusy(false);
      if (error) {
        setStatus({ text: error.message, kind: 'error' });
        return;
      }
      setStatus({
        text: 'Password reset link sent! Check your email inbox (and spam folder).',
        kind: 'success',
      });
      return;
    }
    if (mode === 'signin' && !password) {
      setStatus({ text: 'Enter your password.', kind: 'error' });
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setStatus({ text: 'Password must be at least 6 characters.', kind: 'error' });
      return;
    }

    setBusy(true);
    setStatus(null);

    if (mode === 'signup') {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: { data: { display_name: cleanName } },
      });
      setBusy(false);
      if (error) {
        setStatus({ text: error.message, kind: 'error' });
        return;
      }
      setUsername(cleanName);
      if (data.session?.user?.email) {
        setSession({ userId: data.session.user.id, email: data.session.user.email });
        void pullCloudProgress();
        setStatus({ text: 'Account created! Opening CGL-Buddy…', kind: 'success' });
      } else {
        setStatus({
          text: 'Account created! Check your email to confirm, then sign in above.',
          kind: 'success',
        });
        setMode('signin');
      }
      return;
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    setBusy(false);
    if (error) {
      setStatus({ text: error.message, kind: 'error' });
      return;
    }
    if (data.user?.email) {
      const metaName = String(data.user.user_metadata?.display_name ?? '').trim();
      if (metaName.length >= 2) {
        setUsername(metaName);
      } else {
        sessionStorage.setItem('cgl_v2_uname_prompted', '1');
        setUsernamePromptOpen(true);
      }
      setSession({ userId: data.user.id, email: data.user.email });
      void pullCloudProgress();
    }
  }

  // 1) Verifying session — mount ZERO app routes
  if (!authChecked) {
    return (
      <div
        className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 px-4"
        style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
        aria-busy="true"
        aria-label="Verifying session"
      >
        <BrandMark />
        <div className="text-sm font-semibold tracking-tight">Checking your session…</div>
      </div>
    );
  }

  // 2) Authenticated — render the real app
  if (session) {
    return <>{children}</>;
  }

  // 3) Unauthenticated — hard full-screen Sign In / Create Account gate
  return (
    <main
      className="flex min-h-[100dvh] flex-col items-center justify-center px-4 py-8 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
    >
      <div className="studio-card hero-surface w-full max-w-md space-y-5 p-6 shadow-2xl sm:p-7">
        {/* Brand Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandMark />
            <div>
              <h1 className="text-lg font-semibold tracking-tight leading-tight">CGL-Buddy</h1>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                SSC CGL Prep Workspace
              </p>
            </div>
          </div>

        </div>

        {/* Copy */}
        <div>
          <h2 className="text-base font-semibold tracking-tight">
            {mode === 'signin' ? 'Sign in to continue' : mode === 'reset' ? 'Reset your password' : 'Create your aspirant account'}
          </h2>
          <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            All progress, roadmaps, GS quizzes, mocks, and live whiteboards sync securely to your account.
          </p>
        </div>

        {/* Mode Switcher */}
        {mode !== 'reset' && (
        <div
          className="grid grid-cols-2 gap-1 rounded-xl border p-1"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--seg-track-bg, var(--surface-2))' }}
          role="tablist"
          aria-label="Authentication mode"
        >
          {(['signin', 'signup'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => {
                setMode(m);
                setStatus(null);
              }}
              className="min-h-[40px] rounded-lg py-2 text-xs font-semibold transition-colors"
              style={{
                backgroundColor: mode === m ? 'var(--seg-active-bg, var(--surface))' : 'transparent',
                color: mode === m ? 'var(--seg-active-ink, var(--text))' : 'var(--text-secondary)',
                boxShadow: mode === m ? 'var(--seg-active-shadow, var(--shadow-sm))' : 'none',
              }}
            >
              {m === 'signin' ? 'Sign In' : 'Create Account'}
            </button>
          ))}
        </div>
        )}

        {/* Auth Form */}
        <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
          {mode === 'signup' && (
            <div>
              <label htmlFor="gate-auth-name" className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                Name
              </label>
              <input
                id="gate-auth-name"
                type="text"
                autoComplete="name"
                required
                maxLength={24}
                className="input-studio w-full px-3 py-2.5 text-base sm:text-sm"
                placeholder="Enter your name"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
              />
            </div>
          )}

          <div>
            <label htmlFor="gate-auth-email" className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
              Email
            </label>
            <input
              id="gate-auth-email"
              type="email"
              autoComplete="email"
              required
              className="input-studio w-full px-3 py-2.5 text-base sm:text-sm"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          {mode !== 'reset' ? (
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label htmlFor="gate-auth-pass" className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Password
                </label>
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setStatus(null);
                    }}
                    className="-my-2 inline-flex min-h-[40px] items-center px-1 text-xs font-semibold hover:underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="gate-auth-pass"
                  type={showPass ? 'text' : 'password'}
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  required
                  minLength={mode === 'signup' ? 6 : undefined}
                  className="input-studio w-full py-2.5 pl-3 pr-12 text-base sm:text-sm"
                  placeholder={mode === 'signin' ? 'Enter your password' : 'Minimum 6 characters'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  aria-label={showPass ? 'Hide password' : 'Show password'}
                  className="absolute right-0.5 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {showPass ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <span>We&apos;ll email you a link to set a new password.</span>
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setStatus(null);
                }}
                className="shrink-0 font-semibold hover:underline"
                style={{ color: 'var(--accent)' }}
              >
                Back to Sign In
              </button>
            </div>
          )}

          {status && (
            <div
              role="alert"
              className="rounded-lg border px-3 py-2 text-xs leading-relaxed"
              style={{
                borderColor:
                  status.kind === 'error'
                    ? 'var(--danger)'
                    : status.kind === 'success'
                      ? 'var(--success-border)'
                      : 'var(--border)',
                backgroundColor:
                  status.kind === 'error'
                    ? 'var(--danger-bg)'
                    : status.kind === 'success'
                      ? 'var(--success-bg)'
                      : 'var(--surface-2)',
                color:
                  status.kind === 'error'
                    ? 'var(--danger)'
                    : status.kind === 'success'
                      ? 'var(--success)'
                      : 'var(--text-secondary)',
              }}
            >
              {status.text}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="btn-cta flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold"
          >
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            {busy ? 'Please wait…' : mode === 'signin' ? 'Sign In' : mode === 'signup' ? 'Create Account' : 'Send Reset Link'}
          </button>
        </form>

        {/* Subtle Footer: Theme + Update Check */}
        <div className="space-y-3 border-t pt-3.5" style={{ borderColor: 'var(--border)' }}>
          <div className="grid grid-cols-3 gap-1.5">
            {([
              ['dark', 'Dark', '#334155', '#94a3b8'],
              ['light', 'Paper', '#f3f5f8', '#0f172a'],
              ['sepia', 'Sepia', '#f3ede0', '#271f16'],
            ] as const).map(([val, lbl, swatchBg, swatchInk]) => {
              const active = theme === val;
              return (
                <button
                  key={val}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTheme(val)}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border py-2 text-[11px] font-semibold transition-colors hover:border-[var(--border-strong)]"
                  style={{
                    borderColor: active ? 'var(--accent)' : 'var(--border)',
                    backgroundColor: active ? 'var(--accent-bg)' : 'transparent',
                    color: active ? 'var(--text)' : 'var(--text-secondary)',
                  }}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full border"
                    style={{ backgroundColor: swatchBg, borderColor: swatchInk }}
                    aria-hidden="true"
                  />
                  {lbl}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
            <span className="font-mono tabular-nums">{formatBuildLabel()}</span>
            <button
              type="button"
              onClick={() => void forceRefreshApp()}
              className="-my-2 inline-flex min-h-[40px] items-center gap-1 px-1 font-semibold hover:underline"
              style={{ color: 'var(--text-secondary)' }}
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Refresh app
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
