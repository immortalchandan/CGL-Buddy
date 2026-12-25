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
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-white shadow-sm"
      style={{
        background: 'linear-gradient(135deg, #312e81 0%, #4f46e5 55%, #818cf8 100%)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28), 0 4px 12px rgba(79,70,229,0.28)',
      }}
      aria-hidden="true"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16.5 7.5A6.5 6.5 0 1 0 16.5 16.5" />
        <circle cx="15" cy="12" r="2.2" fill="currentColor" stroke="none" />
      </svg>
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
    <div className="min-h-[100dvh]" style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
      <a
        href="#main-content"
        className="fixed -top-16 left-3 z-50 rounded-lg px-3 py-2 text-xs font-semibold focus:top-3"
        style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-ink)' }}
      >
        Skip to main content
      </a>

      {/* Desktop & Landscape Tablet Left Sidebar */}
      <aside
        className="fixed inset-y-0 left-0 z-30 hidden w-[216px] flex-col border-r p-3 lg:flex xl:w-[236px]"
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

        <nav className="flex flex-1 flex-col gap-0.5" aria-label="Main Modules">
          <div
            className="px-2.5 pb-1 pt-2 text-[11px] font-semibold"
            style={{ color: 'var(--text-muted)' }}
          >
            Study
          </div>
          {STUDY_NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className="touch-target flex items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-[13.5px] font-medium transition-colors"
              style={({ isActive }) => ({
                backgroundColor: isActive ? 'var(--accent-bg)' : 'transparent',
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
            className="px-2.5 pb-1 pt-5 text-[11px] font-semibold"
            style={{ color: 'var(--text-muted)' }}
          >
            Build &amp; revise
          </div>
          {BUILD_NAV.map((item) => {
            const count = badgeFor(item.to);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className="touch-target flex items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-[13.5px] font-medium transition-colors"
                style={({ isActive }) => ({
                  backgroundColor: isActive ? 'var(--accent-bg)' : 'transparent',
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
      <div className="lg:pl-[216px] xl:pl-[236px]">
        {/* Frosted Sticky Topbar */}
        <header className="topbar-glass sticky top-0 z-20 flex h-14 items-center justify-between gap-2 px-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex items-center gap-2 lg:hidden">
              <BrandLogo />
              <span className="hidden whitespace-nowrap text-sm font-bold tracking-tight min-[420px]:inline">CGL-Buddy</span>
            </div>
            <span className="hidden text-sm font-semibold tracking-tight lg:inline">{pageTitle}</span>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="btn-ghost inline-flex h-9 items-center gap-1.5 px-2 text-xs font-medium"
              aria-label="Quick search (Ctrl+K)"
              title="Quick search (Ctrl+K)"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <kbd
                className="hidden rounded border px-1.5 py-0.5 font-sans text-[10px] font-medium md:inline"
                style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
              >
                ⌘K
              </kbd>
            </button>

            <FocusTimer />

            <div
              className="hidden items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold tabular-nums sm:inline-flex"
              style={{ color: 'var(--text-secondary)' }}
              title="Daily streak"
            >
              <Flame className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
              <span>{streak}d</span>
            </div>

            <div
              className="mx-0.5 inline-flex overflow-hidden rounded-full border p-0.5"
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
              onClick={cycleTheme}
              className="btn-ghost inline-flex h-9 w-9 items-center justify-center sm:w-auto sm:gap-1.5 sm:px-2 text-xs font-medium"
              aria-label={`Switch theme (current: ${themeLabel})`}
              title={`Theme: ${themeLabel} (click to switch)`}
            >
              <ThemeIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">{themeLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className={`${session ? 'btn-subtle' : 'btn-cta'} inline-flex h-8 items-center gap-1.5 px-3 text-xs font-semibold`}
              title={session ? `Cloud sync: ${syncStatus}` : 'Sign in to sync'}
            >
              {session && (
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: syncDotColor }}
                  aria-hidden="true"
                />
              )}
              {session ? 'Account' : 'Sign in'}
            </button>
          </div>
        </header>

        <main
          id="main-content"
          className="mx-auto w-full max-w-[1160px] px-4 pb-24 pt-5 sm:px-6 md:px-7 lg:pb-10 lg:pt-6"
        >
          <Outlet />
        </main>
      </div>

      {/* Tablet Portrait & Mobile Bottom Dock */}
      <nav
        className="topbar-glass fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-b-0 border-t px-1 pb-[max(0.45rem,env(safe-area-inset-bottom))] pt-1.5 md:px-4 md:pt-2 lg:hidden"
        style={{ borderColor: 'var(--border)' }}
        aria-label="Mobile Navigation"
      >
        {ALL_NAV.map((item) => {
          const count = badgeFor(item.to);
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className="touch-target relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[10px] px-1 py-1.5 text-[10px] font-medium transition-colors md:gap-1 md:py-2 md:text-[11px]"
              style={({ isActive }) => ({
                backgroundColor: isActive ? 'var(--accent-bg)' : 'transparent',
                color: isActive ? 'var(--text)' : 'var(--text-muted)',
                fontWeight: isActive ? 600 : 500,
              })}
            >
              <item.icon className="h-4 w-4 shrink-0 md:h-[18px] md:w-[18px]" aria-hidden="true" />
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
