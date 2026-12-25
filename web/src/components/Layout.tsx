import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Layers,
  FileCheck2,
  Zap,
  BookOpen,
  RotateCcw,
  BookMarked,
  Flame,
  Search,
  Sun,
  Moon,
  BookText,
  User,
} from 'lucide-react';
import { CommandPalette } from '@/components/CommandPalette';
import { FocusTimer } from '@/components/FocusTimer';
import { getIstDateStr } from '@/lib/types';
import { useAppStore } from '@/store/useAppStore';

type NavItem = {
  to: string;
  label: string;
  mob: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
};

const STUDY_NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', mob: 'Home', icon: LayoutDashboard, end: true },
  { to: '/practice', label: 'Topic Practice', mob: 'Practice', icon: Layers },
  { to: '/mocks', label: 'Mock Tests', mob: 'Mocks', icon: FileCheck2 },
];

const BUILD_NAV: NavItem[] = [
  { to: '/speed', label: 'Speed & Skills', mob: 'Speed', icon: Zap },
  { to: '/vault', label: 'PYQs & Formulas', mob: 'Vault', icon: BookOpen },
  { to: '/mistakes', label: 'Mistake Vault', mob: 'Mistakes', icon: RotateCcw },
  { to: '/ows', label: 'Blackbook OWS', mob: 'OWS', icon: BookMarked },
];

const ALL_NAV: NavItem[] = [...STUDY_NAV, ...BUILD_NAV];

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/practice': 'Topic Practice',
  '/mocks': 'Mock Tests',
  '/speed': 'Speed & Skills',
  '/vault': 'PYQs & Formulas',
  '/mistakes': 'Mistake Vault',
  '/ows': 'Blackbook OWS',
};

function BrandLogo() {
  return (
    <span
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white"
      style={{
        background: 'linear-gradient(135deg, #18181b 0%, #312e81 55%, #6366f1 100%)',
      }}
      aria-hidden="true"
    >
      A
    </span>
  );
}

export function Layout() {
  const { pathname } = useLocation();
  const {
    theme,
    cycleTheme,
    tierMode,
    setTierMode,
    streak,
    hunterName,
    session,
    syncStatus,
    shadows,
    owsProgress = {},
    setAuthOpen,
  } = useAppStore();
  const [cmdOpen, setCmdOpen] = useState(false);
  const todayStr = getIstDateStr();
  const dueMistakes = shadows.filter((s) => s.level < 4 && Date.now() >= (s.nextReviewTs ?? 0)).length;
  const dueOws = Object.values(owsProgress).filter((r) => r?.due && r.due <= todayStr).length;
  const badgeFor = (to: string) => (to === '/mistakes' ? dueMistakes : to === '/ows' ? dueOws : 0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const syncDotColor =
    syncStatus === 'synced' ? '#10b981' : syncStatus === 'syncing' ? '#f59e0b' : syncStatus === 'error' ? '#fb7185' : '#94a3b8';

  const pageTitle = ROUTE_TITLES[pathname] ?? 'Dashboard';
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : BookText;
  const themeLabel = theme === 'dark' ? 'Dark' : theme === 'light' ? 'Paper' : 'Sepia';

  return (
    <div className="min-h-screen" style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
      <a
        href="#main-content"
        className="fixed -top-16 left-3 z-50 rounded-lg px-3 py-2 text-xs font-semibold focus:top-3"
        style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-ink)' }}
      >
        Skip to main content
      </a>

      {/* Desktop Left Sidebar */}
      <aside
        className="fixed inset-y-0 left-0 z-30 hidden w-[232px] flex-col border-r p-3 lg:flex"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        aria-label="Sidebar Navigation"
      >
        <div className="mb-5 flex items-center gap-2.5 px-2 pt-1">
          <BrandLogo />
          <div className="min-w-0">
            <div className="truncate text-sm font-bold tracking-tight">CGL-Buddy</div>
            <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
              SSC CGL Prep
            </div>
          </div>
        </div>

        <nav className="flex flex-1 flex-col gap-1" aria-label="Main Modules">
          <div
            className="px-2.5 pb-1 pt-2 text-[10.5px] font-bold uppercase tracking-wider"
            style={{ color: 'var(--text-muted)' }}
          >
            Study
          </div>
          {STUDY_NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-colors"
              style={({ isActive }) => ({
                backgroundColor: isActive ? 'var(--surface-hover)' : 'transparent',
                color: isActive ? 'var(--text)' : 'var(--text-secondary)',
                fontWeight: isActive ? 600 : 500,
                boxShadow: isActive ? 'inset 3px 0 0 var(--accent)' : 'none',
              })}
            >
              <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          ))}

          <div
            className="px-2.5 pb-1 pt-5 text-[10.5px] font-bold uppercase tracking-wider"
            style={{ color: 'var(--text-muted)' }}
          >
            Build &amp; Revise
          </div>
          {BUILD_NAV.map((item) => {
            const count = badgeFor(item.to);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-colors"
                style={({ isActive }) => ({
                  backgroundColor: isActive ? 'var(--surface-hover)' : 'transparent',
                  color: isActive ? 'var(--text)' : 'var(--text-secondary)',
                  fontWeight: isActive ? 600 : 500,
                  boxShadow: isActive ? 'inset 3px 0 0 var(--accent)' : 'none',
                })}
              >
                <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {count > 0 && (
                  <span
                    className="tabular-nums rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                    style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                  >
                    {count > 99 ? '99+' : count}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={() => setAuthOpen(true)}
          className="btn-subtle flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs"
        >
          <User className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{hunterName}</div>
            <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {session ? session.email : 'Sign in to sync'}
            </div>
          </div>
        </button>
      </aside>

      {/* Main Content Area */}
      <div className="lg:pl-[232px]">
        {/* Topbar */}
        <header
          className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b px-3 sm:px-6"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex items-center gap-1.5 lg:hidden">
              <BrandLogo />
              <span className="hidden whitespace-nowrap text-sm font-bold tracking-tight min-[420px]:inline">CGL-Buddy</span>
            </div>
            <span className="hidden text-sm font-semibold lg:inline">{pageTitle}</span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="btn-subtle inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium"
              aria-label="Quick search (Ctrl+K)"
              title="Quick search (Ctrl+K)"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline" style={{ color: 'var(--text-muted)' }}>Ctrl+K</span>
            </button>

            <FocusTimer />

            <div
              className="hidden items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold tabular-nums sm:inline-flex"
              style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
              title="Daily streak"
            >
              <Flame className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
              <span>{streak}d</span>
            </div>

            <div
              className="inline-flex overflow-hidden rounded-full border p-0.5"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
              role="group"
              aria-label="Exam Tier Mode"
            >
              {(['T1', 'T2'] as const).map((t) => {
                const active = tierMode === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTierMode(t)}
                    className="rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--cta-bg)' : 'transparent',
                      color: active ? 'var(--cta-ink)' : 'var(--text-secondary)',
                    }}
                  >
                    {t === 'T1' ? 'Tier-1' : 'Tier-2'}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="btn-subtle inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
              title={session ? `Cloud sync: ${syncStatus}` : 'Sign in to sync'}
            >
              {session && (
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: syncDotColor }}
                  aria-hidden="true"
                />
              )}
              {session ? 'Account' : 'Sign In'}
            </button>

            <button
              type="button"
              onClick={cycleTheme}
              className="btn-subtle inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium"
              aria-label={`Switch theme (current: ${themeLabel})`}
              title={`Theme: ${themeLabel} (click to switch)`}
            >
              <ThemeIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{themeLabel}</span>
            </button>
          </div>
        </header>

        <main
          id="main-content"
          className="mx-auto w-full max-w-[1120px] px-4 pb-24 pt-5 sm:px-6 lg:pb-10 lg:pt-6"
        >
          <Outlet />
        </main>
      </div>

      {/* Tablet Portrait & Mobile Bottom Dock */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t px-1 pb-[max(0.45rem,env(safe-area-inset-bottom))] pt-1.5 lg:hidden"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        aria-label="Mobile Navigation"
      >
        {ALL_NAV.map((item) => {
          const count = badgeFor(item.to);
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className="relative flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-lg px-1 py-1 text-[10px] font-medium transition-colors"
              style={({ isActive }) => ({
                backgroundColor: isActive ? 'var(--surface-hover)' : 'transparent',
                color: isActive ? 'var(--text)' : 'var(--text-muted)',
                fontWeight: isActive ? 600 : 500,
              })}
            >
              <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {count > 0 && (
                <span
                  className="tabular-nums absolute right-1.5 top-0.5 h-3.5 min-w-[14px] rounded-full px-1 text-center text-[9px] font-bold leading-[14px]"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--cta-ink)' }}
                >
                  {count > 9 ? '9+' : count}
                </span>
              )}
              <span className="truncate">{item.mob}</span>
            </NavLink>
          );
        })}
      </nav>
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </div>
  );
}
