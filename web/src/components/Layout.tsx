import { Suspense, lazy, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Layers,
  FileCheck2,
  Zap,
  BookOpen,
  RotateCcw,
  BookMarked,
  GraduationCap,
  Search,
  Settings,
  Sun,
  Moon,
  BookText,
  User,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Compass,
  WifiOff,
} from 'lucide-react';
import { FocusTimer } from '@/components/FocusTimer';
import { NotificationInboxButton } from '@/components/NotificationInboxButton';
const CommandPalette = lazy(() => import('@/components/CommandPalette').then((m) => ({ default: m.CommandPalette })));
const ShortcutModal = lazy(() => import('@/components/ShortcutModal').then((m) => ({ default: m.ShortcutModal })));
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { hapticTap } from '@/lib/appRefresh';
import { loadMockIndex } from '@/lib/mockBuilder';
import { getIstDateStr } from '@/lib/types';
import { useShallow } from 'zustand/react/shallow';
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
  { to: '/quant-plan', label: 'Roadmap', mob: 'Roadmap', icon: Compass },
  { to: '/maths-revision', label: 'Concepts', mob: 'Concepts', icon: GraduationCap },
  { to: '/practice', label: 'Topic Practice', mob: 'Practice', icon: Layers },
  { to: '/mocks', label: 'Mock Tests', mob: 'Mocks', icon: FileCheck2 },
];

const BUILD_NAV: NavItem[] = [
  { to: '/speed', label: 'Speed & Skills', mob: 'Speed', icon: Zap },
  { to: '/vault', label: 'PYQs & Formulas', mob: 'Vault', icon: BookOpen },
  { to: '/mistakes', label: 'Mistake Vault', mob: 'Mistakes', icon: RotateCcw },
  { to: '/ows', label: 'Blackbook OWS', mob: 'OWS', icon: BookMarked },
];

// Keep mobile bottom dock strictly at 7 icons (Roadmap & Concepts live in topbar on mobile, sidebar on desktop)
const MOBILE_NAV: NavItem[] = [
  ...STUDY_NAV.filter((i) => i.to !== '/quant-plan' && i.to !== '/maths-revision'),
  ...BUILD_NAV,
];

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/practice': 'Topic Practice',
  '/mocks': 'Mock Tests',
  '/speed': 'Speed & Skills',
  '/vault': 'PYQs & Formulas',
  '/mistakes': 'Mistake Vault',
  '/ows': 'Blackbook OWS',
  '/quant-plan': 'Quant Roadmap',
  '/gs-plan': 'GS Roadmap',
  '/maths-revision': 'Concepts',
};

const prefetchedRoutes = new Set<string>();
function prefetchRoute(to: string) {
  if (prefetchedRoutes.has(to)) return;
  prefetchedRoutes.add(to);
  if (to === '/mocks') void import('@/pages/Mocks');
  else if (to === '/practice') void import('@/pages/Practice');
  else if (to === '/speed') void import('@/pages/Speed');
  else if (to === '/vault') void import('@/pages/Vault');
  else if (to === '/mistakes') void import('@/pages/Mistakes');
  else if (to === '/ows') void import('@/pages/Ows');
  else if (to === '/quant-plan' || to === '/gs-plan') void import('@/pages/QuantPlan');
  else if (to === '/maths-revision') void import('@/pages/MathsRevision');
  else if (to === '/board') void import('@/pages/Whiteboard');
}

function BrandLogo() {
  return (
    <span
      className="brand-logo inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px]"
      aria-hidden="true"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16.5 7.5A6.5 6.5 0 1 0 16.5 16.5" />
        <circle cx="15" cy="12" r="2" fill="currentColor" stroke="none" />
      </svg>
    </span>
  );
}

export function Layout() {
  const { pathname, search } = useLocation();
  const {
    theme,
    setTheme,
    cycleTheme,
    hunterName,
    session,
    syncStatus,
    shadows,
    owsProgress,
    setAuthOpen,
  } = useAppStore(
    useShallow((s) => ({
      theme: s.theme,
      setTheme: s.setTheme,
      cycleTheme: s.cycleTheme,
      hunterName: s.hunterName,
      session: s.session,
      syncStatus: s.syncStatus,
      shadows: s.shadows,
      owsProgress: s.owsProgress ?? {},
      setAuthOpen: s.setAuthOpen,
    }))
  );
  const [cmdOpen, setCmdOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [mockCount, setMockCount] = useState<number | null>(null);
  const isOnline = useOnlineStatus();

  useEffect(() => {
    let alive = true;
    loadMockIndex()
      .then((list) => {
        if (alive) setMockCount(list.length);
      })
      .catch(() => {
        // leave null when offline before cache warm
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('cgl_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    document.documentElement.dataset.sidebarCollapsed = collapsed ? '1' : '0';
    return () => {
      delete document.documentElement.dataset.sidebarCollapsed;
    };
  }, [collapsed]);
  const toggleCollapsed = () => {
    setCollapsed((v) => {
      const next = !v;
      try {
        localStorage.setItem('cgl_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };
  const todayStr = getIstDateStr();
  const dueMistakes = shadows.filter((s) => s.level < 4 && Date.now() >= (s.nextReviewTs ?? 0)).length;
  const dueOws = Object.values(owsProgress).filter((r) => r?.due && r.due <= todayStr).length;
  const badgeFor = (to: string) => (to === '/mistakes' ? dueMistakes : to === '/ows' ? dueOws : 0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[data-cbt-active]')) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.key === '?' && tag !== 'input' && tag !== 'textarea' && tag !== 'select' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setKeysOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const syncDotColor =
    syncStatus === 'synced' ? 'var(--success)' : syncStatus === 'syncing' ? 'var(--warning)' : syncStatus === 'error' ? 'var(--danger)' : 'var(--text-muted)';

  const pageTitle =
    pathname === '/gs-plan' ||
    (pathname === '/quant-plan' && new URLSearchParams(search).get('tab') === 'gs')
      ? 'GS Roadmap'
      : (ROUTE_TITLES[pathname] ?? 'Dashboard');

  // Always start cleanly at the top when switching routes (incl. query tabs & lazy Suspense mounts)
  useEffect(() => {
    const resetScroll = () => {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };
    resetScroll();
    const rafId = requestAnimationFrame(resetScroll);
    return () => cancelAnimationFrame(rafId);
  }, [pathname, search]);

  // Automatic iOS sheet-style Stack Recede when any modal/dialog/drawer mounts
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return;
    const syncModalFlag = () => {
      const hasDialog = Boolean(document.querySelector('[role="dialog"]:not([data-no-stack-recede])'));
      document.documentElement.dataset.modalOpen = hasDialog ? '1' : '0';
    };
    syncModalFlag();
    const mo = new MutationObserver(syncModalFlag);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      delete document.documentElement.dataset.modalOpen;
    };
  }, []);

  useEffect(() => {
    const syncAutoTheme = () => {
      try {
        if (localStorage.getItem('cgl_auto_theme_ist') !== '1') return;
        const hr = new Date(Date.now() + 5.5 * 3600_000).getUTCHours();
        const target = hr >= 6 && hr < 18 ? 'light' : 'dark';
        if (useAppStore.getState().theme !== target) setTheme(target);
      } catch {
        // ignore
      }
    };
    syncAutoTheme();
    const id = window.setInterval(syncAutoTheme, 5 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [setTheme]);

  useEffect(() => {
    document.title = `${pageTitle} — CGL-Buddy`;
  }, [pageTitle]);
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : BookText;
  const themeLabel = theme === 'dark' ? 'Dark' : theme === 'light' ? 'Paper' : 'Sepia';

  return (
    <div className="min-h-[100dvh]" style={{ color: 'var(--text)' }}>
      <a
        href="#main-content"
        className="fixed -top-16 left-3 z-50 rounded-lg px-3 py-2 text-xs font-semibold focus:top-3"
        style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-ink)' }}
      >
        Skip to main content
      </a>

      {/* Desktop & Landscape Tablet Left Sidebar (collapsible icon rail for OnePlus Pad focus mode!) */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r p-3 transition-[width] duration-200 lg:flex ${
          collapsed ? 'w-[68px]' : 'w-[232px] xl:w-[244px]'
        }`}
        style={{ backgroundColor: 'var(--sidebar-bg, var(--surface))', borderColor: 'var(--border)' }}
        aria-label="Sidebar Navigation"
      >
        <div className={`mb-5 flex items-center pt-1 ${collapsed ? 'justify-center' : 'justify-between gap-2 px-2'}`}>
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandLogo />
            {!collapsed && (
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold tracking-tight">CGL-Buddy</div>
                <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  SSC CGL Prep
                </div>
              </div>
            )}
          </div>
          {!collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              className="btn-ghost inline-flex h-7 w-7 shrink-0 items-center justify-center"
              aria-label="Collapse sidebar"
              title="Collapse sidebar (focus mode)"
            >
              <PanelLeftClose className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto no-scrollbar" aria-label="Main Modules">
          {!collapsed && (
            <div
              className="px-2.5 pb-1 pt-2 text-[11px] font-medium"
              style={{ color: 'var(--text-muted)' }}
            >
              Study
            </div>
          )}
          {STUDY_NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onMouseEnter={() => prefetchRoute(item.to)}
              onPointerDown={() => prefetchRoute(item.to)}
              onClick={(e) => {
                if (e.detail > 0) e.currentTarget.blur();
              }}
              aria-label={collapsed ? item.label : undefined}
              className={({ isActive }) =>
                `group touch-target relative flex items-center rounded-[10px] py-2 text-[13.5px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)] ${
                  collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                } ${isActive ? 'nav-item-active' : 'nav-item-idle font-medium'}`
              }
            >
              <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {!collapsed && <span className="truncate">{item.label}</span>}
              {collapsed && (
                <span
                  className="pointer-events-none absolute left-[calc(100%+10px)] top-1/2 z-50 -translate-y-1/2 whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-semibold opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                  style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                  aria-hidden="true"
                >
                  {item.label}
                </span>
              )}
            </NavLink>
          ))}

          {!collapsed && (
            <div
              className="mt-4 border-t border-[var(--border)] px-2.5 pb-1 pt-3.5 text-[11px] font-medium"
              style={{ color: 'var(--text-muted)' }}
            >
              Build &amp; revise
            </div>
          )}
          {collapsed && <div className="my-2 border-t" style={{ borderColor: 'var(--border)' }} />}
          {BUILD_NAV.map((item) => {
            const count = badgeFor(item.to);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onMouseEnter={() => prefetchRoute(item.to)}
                onPointerDown={() => prefetchRoute(item.to)}
                onClick={(e) => {
                  if (e.detail > 0) e.currentTarget.blur();
                }}
                aria-label={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `group touch-target relative flex items-center rounded-[10px] py-2 text-[13.5px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)] ${
                    collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                  } ${isActive ? 'nav-item-active' : 'nav-item-idle font-medium'}`
                }
              >
                <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
                {count > 0 && !collapsed && (
                  <span
                    className="tabular-nums rounded-full px-1.5 py-0.5 text-[11px] font-semibold"
                    style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                    title={item.to === '/mistakes' ? `${count} due · ${shadows.length} total saved` : `${count} due today`}
                  >
                    {count > 99 ? '99+' : count}
                  </span>
                )}
                {count > 0 && collapsed && (
                  <span
                    className="absolute right-2 top-2 h-2 w-2 rounded-full"
                    style={{ backgroundColor: 'var(--accent)' }}
                    aria-hidden="true"
                  />
                )}
                {collapsed && (
                  <span
                    className="pointer-events-none absolute left-[calc(100%+10px)] top-1/2 z-50 -translate-y-1/2 whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-semibold opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                    style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                    aria-hidden="true"
                  >
                    {item.label}
                    {count > 0 ? ` (${count})` : ''}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        {collapsed && (
          <button
            type="button"
            onClick={toggleCollapsed}
            className="btn-ghost mb-2 inline-flex h-9 w-full items-center justify-center"
            aria-label="Expand sidebar"
            title="Expand sidebar"
          >
            <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
          </button>
        )}

        <NavLink
          to="/board"
          onMouseEnter={() => prefetchRoute('/board')}
          onPointerDown={() => prefetchRoute('/board')}
          aria-label={collapsed ? 'Live Whiteboard' : undefined}
          title={collapsed ? 'Live Whiteboard (Stylus & Collab)' : 'Open collaborative phone/friend whiteboard'}
          className={({ isActive }) =>
            `group touch-target mb-1.5 flex items-center rounded-[10px] py-2 text-[13px] transition-colors ${
              collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
            } ${isActive ? 'nav-item-active' : 'nav-item-idle font-medium'}`
          }
        >
          <PenTool className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          {!collapsed && <span className="min-w-0 flex-1 truncate">Live Whiteboard</span>}
          {!collapsed && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: 'var(--accent)' }}
              aria-hidden="true"
            />
          )}
        </NavLink>

        <button
          type="button"
          onClick={() => setAuthOpen(true)}
          title={collapsed ? hunterName : undefined}
          aria-label={collapsed ? 'Account' : undefined}
          className={`btn-subtle flex items-center rounded-xl py-2.5 text-left text-xs ${
            collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
          }`}
        >
          <User className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{hunterName}</div>
              <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }} title={session ? session.email : undefined}>
                {session ? session.email : 'Sign in to sync'}
              </div>
            </div>
          )}
        </button>
        {!collapsed && (
          <div
            className="mt-2 flex items-center justify-between px-1.5 text-xs tabular-nums"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>
              {mockCount !== null ? `v2 · ${mockCount} ${mockCount === 1 ? 'mock' : 'mocks'}` : 'v2 · CGL 2027'}
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: isOnline ? 'var(--success)' : 'var(--warning)' }}
                aria-hidden="true"
              />
              {isOnline ? 'Offline-ready' : 'Offline'}
            </span>
          </div>
        )}
      </aside>

      {/* Main Content Area (no padding transition so fixed sidebar never overlaps on breakpoint switch) */}
      <div data-app-stack className={collapsed ? 'lg:pl-[68px]' : 'lg:pl-[232px] xl:pl-[244px]'}>
        {/* Frosted Sticky Topbar (safe-area aware for iPhone Dynamic Island & landscape) */}
        <header
          className="topbar-glass sticky top-0 z-20 flex min-h-[calc(3.5rem+env(safe-area-inset-top))] items-center justify-between gap-2 pb-1.5 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.375rem,env(safe-area-inset-top))] transition-[border-color,box-shadow] duration-150 sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))]"
          style={
            scrolled
              ? {
                  borderBottomColor: 'var(--border)',
                  boxShadow: 'var(--topbar-shadow)',
                }
              : undefined
          }
        >
          <span
            key={pathname}
            aria-hidden="true"
            className="route-progress pointer-events-none absolute inset-x-0 top-0 h-[2px]"
            style={{ backgroundColor: 'var(--accent)' }}
          />
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex items-center gap-2 lg:hidden">
              <BrandLogo />
              <span className="hidden whitespace-nowrap text-sm font-medium tracking-tight sm:inline">CGL-Buddy</span>
            </div>
            <span className="hidden text-[12.5px] font-medium tracking-tight lg:inline" style={{ color: 'var(--text-secondary)' }}>{pageTitle}</span>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            {!isOnline && (
              <span
                className="hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold sm:inline-flex lg:hidden"
                style={{ borderColor: 'var(--warning-border)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                title="Working offline — progress saves locally and syncs automatically when reconnected"
              >
                <WifiOff className="h-3 w-3" aria-hidden="true" />
                <span className="hidden sm:inline">Offline</span>
              </span>
            )}
            <NavLink
              to="/quant-plan"
              onPointerDown={() => prefetchRoute('/quant-plan')}
              className="btn-subtle inline-flex h-9 w-9 items-center justify-center rounded-lg sm:h-10 sm:w-10 lg:hidden"
              aria-label="Open Roadmap (Quant & GS)"
              title="Roadmap (Quant & GS)"
            >
              <Compass className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            </NavLink>
            <NavLink
              to="/maths-revision"
              onPointerDown={() => prefetchRoute('/maths-revision')}
              className="btn-subtle inline-flex h-9 w-9 items-center justify-center rounded-lg sm:h-10 sm:w-10 lg:hidden"
              aria-label="Open Concepts (Maths Revision)"
              title="Concepts (17 Chapters)"
            >
              <GraduationCap className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            </NavLink>
            <NavLink
              to="/board"
              onPointerDown={() => prefetchRoute('/board')}
              className="btn-subtle inline-flex h-9 w-9 items-center justify-center rounded-lg sm:h-10 sm:w-10 lg:hidden"
              aria-label="Open Live Whiteboard"
              title="Live Whiteboard (Stylus & Collab)"
            >
              <PenTool className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            </NavLink>

            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="btn-subtle inline-flex h-9 w-9 items-center justify-center gap-2 rounded-lg text-xs font-medium sm:h-10 sm:w-10 md:w-[196px] md:justify-between md:px-2.5 lg:h-8"
              aria-label="Search or jump (Ctrl+K)"
              title="Search or jump (Ctrl+K)"
            >
              <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
                <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden md:inline">Search</span>
              </span>
              <kbd
                className="hidden rounded border px-1.5 py-0.5 font-sans text-[11px] font-medium md:inline"
                style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
              >
                ⌘K
              </kbd>
            </button>

            <FocusTimer />

            <NotificationInboxButton />

            <button
              type="button"
              onClick={cycleTheme}
              className="btn-ghost inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-medium tabular-nums sm:h-10 sm:w-10 lg:h-8 lg:w-8 xl:w-auto xl:min-w-[78px] xl:justify-start xl:gap-1.5 xl:px-2.5"
              aria-label={`Switch theme (current: ${themeLabel}, cycles Dark → Paper → Sepia)`}
              title={`Theme: ${themeLabel} · next: ${theme === 'dark' ? 'Paper' : theme === 'light' ? 'Sepia' : 'Dark'}`}
            >
              <ThemeIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden xl:inline">{themeLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className={`${session ? 'btn-subtle' : 'btn-cta'} inline-flex h-9 shrink-0 items-center justify-center gap-1.5 px-2.5 text-xs font-semibold sm:h-10 lg:h-8`}
              aria-label={session ? 'Account & settings' : 'Sign in'}
              title={session ? `Account, theme & accent · Cloud sync: ${syncStatus}` : 'Sign in to sync'}
            >
              {session && (
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: syncDotColor }}
                  aria-hidden="true"
                />
              )}
              <span className={session ? 'hidden sm:inline' : undefined}>{session ? 'Account' : 'Sign in'}</span>
              {session && <Settings className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />}
            </button>
          </div>
        </header>

        <main
          id="main-content"
          className={`mx-auto w-full ${
            pathname === '/maths-revision' || pathname === '/algebra-revision' ? 'max-w-[1440px]' : 'max-w-[1200px]'
          } pb-[calc(6.5rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-4 sm:px-6 md:px-7 lg:pb-10 lg:pt-5`}
        >
          <Outlet />
        </main>
      </div>

      {/* Floating Apple Liquid Glass Capsule Dock (iOS 26 style) */}
      <nav
        className="bottom-dock-glass fixed inset-x-2.5 bottom-[max(0.6rem,env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-[560px] items-center justify-around rounded-[28px] px-1.5 py-1.5 sm:inset-x-4 md:px-2.5 md:py-2 lg:hidden"
        aria-label="Mobile Navigation"
      >
        {MOBILE_NAV.map((item) => {
          const count = badgeFor(item.to);
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onPointerDown={() => {
                hapticTap(6);
                prefetchRoute(item.to);
              }}
              className={({ isActive }) =>
                `detent-press touch-target relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[22px] px-1 py-1.5 text-[11px] transition-[background-color,color,transform] duration-200 md:gap-1 md:py-2 md:text-[11px] ${
                  isActive ? 'liquid-dock-pill font-semibold' : 'font-medium'
                }`
              }
              style={({ isActive }) => ({
                color: isActive ? 'var(--text)' : 'var(--text-secondary)',
              })}
            >
              {() => (
                <>
                  <item.icon className="h-4 w-4 shrink-0 md:h-[18px] md:w-[18px]" aria-hidden="true" />
                  {count > 0 && (
                    <span
                      className="badge-pop tabular-nums absolute right-1.5 top-0.5 h-3.5 min-w-[14px] rounded-full px-1 text-center text-[11px] font-semibold leading-[14px]"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--cta-ink)' }}
                    >
                      {count > 9 ? '9+' : count}
                    </span>
                  )}
                  <span className="truncate">{item.mob}</span>
                </>
              )}
            </NavLink>
          );
        })}
      </nav>
      {cmdOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            open={cmdOpen}
            onClose={() => setCmdOpen(false)}
            onOpenShortcuts={() => setKeysOpen(true)}
          />
        </Suspense>
      )}
      {keysOpen && (
        <Suspense fallback={null}>
          <ShortcutModal open={keysOpen} onClose={() => setKeysOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
