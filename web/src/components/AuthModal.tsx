import { useEffect, useRef, useState } from 'react';
import { Cloud, Download, RefreshCw, Upload, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { pullCloudProgress, pushCloudProgress, resetCloudSyncGuard } from '@/lib/cloudSync';
import { registerCloudPushHandler, useAppStore } from '@/store/useAppStore';

export function AuthModal() {
  const {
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
    exportBackupJson,
    importBackupJson,
  } = useAppStore();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [nameInput, setNameInput] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Sync Supabase auth session once + prompt existing users missing username + pull cloud save
  useEffect(() => {
    let mounted = true;
    registerCloudPushHandler(() => {
      void pushCloudProgress(true);
    });

    async function hydrateSession() {
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;
      const u = data.session?.user;
      if (u?.email) {
        setSession({ userId: u.id, email: u.email });
        void pullCloudProgress();
        const metaName = String(u.user_metadata?.display_name ?? '').trim();
        const curName = useAppStore.getState().hunterName;
        if (metaName.length >= 2) {
          setUsername(metaName);
        } else if (!curName || curName === 'Aspirant') {
          if (sessionStorage.getItem('cgl_v2_uname_prompted') !== '1') {
            sessionStorage.setItem('cgl_v2_uname_prompted', '1');
            setUsernamePromptOpen(true);
          }
        }
      }
    }
    hydrateSession();

    const { data: sub } = supabase.auth.onAuthStateChange((ev, next) => {
      const u = next?.user;
      if (u?.email) {
        setSession({ userId: u.id, email: u.email });
        if (ev === 'SIGNED_IN') void pullCloudProgress();
      } else {
        resetCloudSyncGuard();
        setSession(null);
      }
    });

    const onVis = () => {
      if (document.visibilityState === 'visible' && useAppStore.getState().session) {
        void pullCloudProgress();
      }
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [setSession, setUsername, setUsernamePromptOpen]);

  useEffect(() => {
    if (authOpen || usernamePromptOpen) {
      setNameInput(hunterName === 'Aspirant' ? '' : hunterName);
      setStatus(null);
    }
  }, [authOpen, usernamePromptOpen, hunterName]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAuthOpen(false);
        setUsernamePromptOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setAuthOpen, setUsernamePromptOpen]);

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
      setStatus('Choose a username (2–24 characters) for leaderboards.');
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
    if (cleanName.length >= 2) {
      setUsername(cleanName);
      await supabase.auth.updateUser({ data: { display_name: cleanName } });
    } else if (metaName.length >= 2) {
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
    setSession(null);
    setStatus('Signed out.');
  }

  function handleExportBackup() {
    const json = exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cgl-buddy-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus('Backup downloaded.');
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const res = importBackupJson(text);
    setStatus(res.message);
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={usernamePromptOpen && !authOpen ? 'Set Your Username' : session ? 'Account' : 'Sign In'}
      onClick={closeAll}
    >
      <div
        className="studio-card w-full max-w-md p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold tracking-tight">
            {usernamePromptOpen && !authOpen
              ? 'Set Your Username'
              : session
                ? 'Account'
                : mode === 'signin'
                  ? 'Sign In'
                  : 'Create Account'}
          </h2>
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
              Your account doesn&apos;t have a username yet. Pick one to appear cleanly on Daily Ranked Papers and leaderboards.
            </p>
            <div>
              <label htmlFor="v2-prompt-uname" className="mb-1.5 block text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                Username (2–24 characters)
              </label>
              <input
                id="v2-prompt-uname"
                type="text"
                maxLength={24}
                className="input-studio w-full px-3 py-2 text-sm"
                placeholder="e.g. Rahul_CGL27"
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
                Save Username
              </button>
            </div>
          </div>
        ) : session ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 rounded-xl border p-3.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">{session.email}</div>
                <div className="flex items-center gap-1.5 text-xs" style={{ color: syncStatus === 'error' ? 'var(--danger)' : 'var(--success)' }}>
                  <Cloud className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {syncStatus === 'syncing'
                      ? 'Syncing…'
                      : syncStatus === 'error'
                        ? 'Sync offline — local save safe'
                        : lastSyncTs
                          ? `Synced ${new Date(lastSyncTs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                          : 'Cloud sync ready'}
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
                Leaderboard Username
              </label>
              <div className="flex gap-2">
                <input
                  id="v2-signed-uname"
                  type="text"
                  maxLength={24}
                  className="input-studio min-w-0 flex-1 px-3 py-2 text-sm"
                  placeholder="Choose your username"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                />
                <button type="button" disabled={busy} onClick={saveUsernameOnly} className="btn-cta rounded-lg px-3.5 py-2 text-xs font-semibold">
                  Save
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
              <button
                type="button"
                onClick={handleExportBackup}
                className="btn-subtle inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export JSON
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn-subtle inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Import JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleImportFile}
              />
            </div>
            {status && <p className="text-xs" style={{ color: 'var(--accent)' }}>{status}</p>}
            <div className="flex justify-end">
              <button type="button" disabled={busy} onClick={handleSignOut} className="btn-subtle rounded-lg px-3.5 py-2 text-xs font-semibold" style={{ color: 'var(--danger)' }}>
                Sign Out
              </button>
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

            <div>
              <label htmlFor="v2-auth-uname" className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                Username {mode === 'signin' ? '(optional)' : '(for leaderboards)'}
              </label>
              <input
                id="v2-auth-uname"
                type="text"
                maxLength={24}
                className="input-studio w-full px-3 py-2 text-sm"
                placeholder="e.g. Rahul_CGL27"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="v2-auth-email" className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                Email
              </label>
              <input
                id="v2-auth-email"
                type="email"
                required
                className="input-studio w-full px-3 py-2 text-sm"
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
                minLength={6}
                className="input-studio w-full px-3 py-2 text-sm"
                placeholder="Minimum 6 characters"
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

            <div className="flex flex-wrap gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
              <button
                type="button"
                onClick={handleExportBackup}
                className="btn-subtle inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-semibold"
              >
                <Download className="h-3 w-3" aria-hidden="true" />
                Backup
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn-subtle inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-semibold"
              >
                <Upload className="h-3 w-3" aria-hidden="true" />
                Restore
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleImportFile}
              />
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
