import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Search,
  Sun,
  Moon,
  Laptop,
  Terminal,
  ChevronDown,
  KeyRound,
  ExternalLink,
  BookOpen,
  LogOut,
  LayoutDashboard,
  Building2,
  MonitorSmartphone,
  Bot,
  Activity,
  ShieldCheck,
  Settings,
  Smartphone,
  Menu,
  X,
} from 'lucide-react';
import clsx from 'clsx';
import type { InstanceStatus } from '../../domain/types';
import { useHscApi } from '../../state/ApiContext';
import { useTheme } from '../../state/ThemeContext';
import { StatusDot } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { Segmented } from '../ui/Layout';
import { GlobalSearchModal } from './GlobalSearchModal';
import { ConnectClientModal } from './ConnectClientModal';
import { ShortcutsModal } from './ShortcutsModal';

const GITHUB_REPO_URL = 'https://github.com/l3nnardwlg/hsc';

export interface ShellActionsContextValue {
  openConnectModal: (context?: { house?: string; stack?: string }) => void;
  openSearchModal: () => void;
}

const ShellActionsContext = createContext<ShellActionsContextValue>({
  openConnectModal: () => {},
  openSearchModal: () => {},
});

export function useShellActions(): ShellActionsContextValue {
  return useContext(ShellActionsContext);
}

interface NavEntry {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  count?: string | number;
  alertCount?: number;
}

interface NavGroup {
  heading: string;
  items: NavEntry[];
}

function BrandMark({ className }: { className?: string }) {
  return (
    <span
      className={clsx(
        'flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent-solid text-accent-fg shadow-sm',
        className,
      )}
    >
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" aria-hidden>
        <path
          d="M3.5 5h13M3.5 10h13M3.5 15h8"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="square"
        />
        <rect x="14" y="13.5" width="2.8" height="2.8" fill="currentColor" />
      </svg>
    </span>
  );
}

/**
 * First-run / session gate. Returns the path the user must be on, or null if the
 * current path is fine.
 *   fresh instance (no users)  -> /onboarding
 *   signed out                 -> /login
 *   signed in on login/setup   -> /overview (or ?next=)
 * An unreachable server yields a synthetic status without `authenticated`, so no
 * redirect happens and views show their own offline banner.
 */
function resolveGateRedirect(
  status: InstanceStatus,
  pathname: string,
  search: string,
): string | null {
  const onOnboarding = pathname.startsWith('/onboarding');
  const onLogin = pathname.startsWith('/login');

  if (status.onboardingRequired) return onOnboarding ? null : '/onboarding';
  if (status.authenticated === false) {
    if (onLogin) return null;
    const target = pathname + search;
    return target === '/' || target === '/overview'
      ? '/login'
      : `/login?next=${encodeURIComponent(target)}`;
  }
  if (status.authenticated === true && (onLogin || onOnboarding)) {
    return safeNextPath(new URLSearchParams(search).get('next')) ?? '/overview';
  }
  return null;
}

/** Accepts only same-origin app paths, so `?next=` can never become an open redirect. */
export function safeNextPath(next: string | null): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\'))
    return null;
  if (next.startsWith('/login') || next.startsWith('/onboarding')) return null;
  return next;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { api, wsStreamState, lastSyncTickAt } = useHscApi();
  const { theme, setTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [searchOpen, setSearchOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [connectContext, setConnectContext] = useState<{ house?: string; stack?: string }>({});
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);

  const openConnectModal = useCallback((ctx?: { house?: string; stack?: string }) => {
    setConnectContext(ctx ?? {});
    setConnectOpen(true);
  }, []);

  const openSearchModal = useCallback(() => {
    setSearchOpen(true);
  }, []);

  const shellActions = useMemo(
    () => ({ openConnectModal, openSearchModal }),
    [openConnectModal, openSearchModal],
  );

  const { data: status, isLoading: statusLoading } = useQuery({
    queryKey: ['instance-status'],
    queryFn: () => api.getInstanceStatus(),
    refetchInterval: 10_000,
  });

  const gateRedirect = status
    ? resolveGateRedirect(status, location.pathname, location.search)
    : null;

  const logoutMutation = useMutation({
    mutationFn: () => api.logout(),
    onMutate: async () => {
      await queryClient.cancelQueries();
      queryClient.setQueryData<InstanceStatus | undefined>(['instance-status'], (prev) =>
        prev ? { ...prev, authenticated: false } : prev,
      );
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['instance-status'] });
      void navigate('/login', { replace: true });
    },
  });

  useEffect(() => {
    let chordPrefix = '';
    let chordTimer: number | null = null;
    const clearChord = () => {
      chordPrefix = '';
      if (chordTimer !== null) {
        window.clearTimeout(chordTimer);
        chordTimer = null;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        clearChord();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape') {
        clearChord();
        setNavOpen(false);
        setUserMenuOpen(false);
        setShortcutsOpen(false);
        return;
      }

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const typing =
        tag === 'input' || tag === 'textarea' || tag === 'select' || Boolean(target?.isContentEditable);
      if (typing || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        clearChord();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      const lower = e.key.toLowerCase();
      if (chordPrefix === 'g') {
        clearChord();
        const dest: Record<string, string> = {
          o: '/overview',
          h: '/houses',
          c: '/clients',
          a: '/agents',
          s: '/settings',
        };
        if (dest[lower]) {
          e.preventDefault();
          void navigate(dest[lower]);
        }
        return;
      }

      if (lower === 'g') {
        chordPrefix = 'g';
        chordTimer = window.setTimeout(clearChord, 800);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearChord();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [navigate]);

  useEffect(() => {
    setUserMenuOpen(false);
    setNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    document.body.style.overflow = navOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [navOpen]);

  const serverOnline = status?.serverConnectivity === 'online';
  const effectiveWs =
    serverOnline && (wsStreamState === 'connected' || status?.wsSyncConnectivity === 'connected');

  const serverUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://hsc.example.com';

  const navGroups: NavGroup[] = [
    {
      heading: 'Workspace',
      items: [
        {
          to: '/overview',
          label: 'Overview',
          icon: LayoutDashboard,
          alertCount: status?.counts.openConflicts,
        },
        {
          to: '/houses',
          label: 'Houses',
          icon: Building2,
          count: status?.counts.houses,
        },
      ],
    },
    {
      heading: 'Fleet',
      items: [
        {
          to: '/clients',
          label: 'Clients',
          icon: MonitorSmartphone,
          count:
            status && status.counts.totalClients > 0
              ? `${status.counts.connectedClients}/${status.counts.totalClients}`
              : undefined,
        },
        {
          to: '/agents',
          label: 'Agents',
          icon: Bot,
          count: status?.counts.activeAgents,
        },
      ],
    },
    {
      heading: 'Monitor',
      items: [{ to: '/activity', label: 'Activity', icon: Activity }],
    },
    {
      heading: 'Administration',
      items: [
        { to: '/access', label: 'Access', icon: ShieldCheck },
        { to: '/settings', label: 'Settings', icon: Settings },
      ],
    },
  ];

  const syncLabel = !serverOnline
    ? 'Server offline'
    : effectiveWs
      ? 'Brain Sync 3s'
      : 'Sync paused';
  const syncTone = serverOnline ? (effectiveWs ? 'success' : 'warning') : 'error';

  const currentSection =
    navGroups.flatMap((g) => g.items).find((i) => location.pathname.startsWith(i.to))?.label ??
    'Console';

  const bare =
    location.pathname.startsWith('/login') ||
    location.pathname.startsWith('/onboarding') ||
    location.pathname.startsWith('/device');

  const sidebar = (
    <div className="flex h-full flex-col bg-bg-subtle">
      {/* Brand + instance identity */}
      <div className="flex h-topbar shrink-0 items-center justify-between gap-2 border-b border-border px-4">
        <Link
          to="/overview"
          className="flex min-w-0 items-center gap-2.5 text-fg"
          aria-label="AGF HSC Console Home"
        >
          <BrandMark />
          <span className="min-w-0">
            <span className="block text-sm font-semibold leading-tight tracking-tight">HSC</span>
            <span className="block truncate font-mono text-2xs leading-tight text-fg-secondary">
              {status?.instanceName ?? 'self-hosted'}
            </span>
          </span>
        </Link>
        <button
          type="button"
          onClick={() => setNavOpen(false)}
          aria-label="Close navigation"
          className="inline-flex h-11 w-11 items-center justify-center rounded text-fg-secondary hover:bg-bg-hover hover:text-fg md:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary navigation */}
      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-4">
        {navGroups.map((group) => (
          <div key={group.heading} className="mb-5 last:mb-0">
            <div className="px-2 pb-1.5 text-2xs font-medium uppercase tracking-wider text-fg-muted">
              {group.heading}
            </div>
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    className={({ isActive }) =>
                      clsx(
                        'group flex min-h-[44px] items-center gap-2.5 rounded px-2.5 text-xs font-medium transition-colors md:min-h-[34px]',
                        isActive
                          ? 'bg-accent-subtle text-accent'
                          : 'text-fg-secondary hover:bg-bg-hover hover:text-fg',
                      )
                    }
                  >
                    <item.icon className="h-4 w-4 shrink-0" />
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.alertCount !== undefined && item.alertCount > 0 && (
                      <span
                        title={`${item.alertCount} open conflict(s)`}
                        className="rounded border border-status-warning-border bg-status-warning-bg px-1.5 font-mono text-2xs font-medium tabular-nums text-status-warning"
                      >
                        {item.alertCount}
                      </span>
                    )}
                    {item.count !== undefined && (
                      <span className="font-mono text-2xs tabular-nums text-fg-secondary">
                        {item.count}
                      </span>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      {/* Sidebar footer: theme, version, docs */}
      <div className="shrink-0 space-y-2.5 border-t border-border px-4 py-3">
        <Segmented
          label="Theme selection"
          value={theme}
          onChange={setTheme}
          className="w-full [&>button]:flex-1"
          options={[
            {
              value: 'light',
              label: <Sun className="h-3.5 w-3.5" />,
              title: 'Light theme',
            },
            {
              value: 'dark',
              label: <Moon className="h-3.5 w-3.5" />,
              title: 'Dark theme',
            },
            {
              value: 'system',
              label: <Laptop className="h-3.5 w-3.5" />,
              title: 'System theme',
            },
          ]}
        />
        <div className="flex items-center justify-between text-2xs text-fg-secondary">
          <span className="truncate font-mono">
            {status?.version ?? 'v0.2.0'} · {status?.protocolVersion ?? 'RFC-0001'}
          </span>
        </div>
        <div className="flex items-center gap-4 text-2xs text-fg-secondary">
          <Link
            to="/settings?section=about"
            className="inline-flex items-center gap-1 hover:text-fg"
          >
            <BookOpen className="h-3 w-3" />
            Architecture
          </Link>
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 hover:text-fg"
          >
            GitHub
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
    </div>
  );

  if (gateRedirect) {
    return <Navigate to={gateRedirect} replace />;
  }

  if (statusLoading) {
    return (
      <div
        className="flex min-h-screen items-center justify-center bg-bg-subtle text-xs text-fg-secondary"
        role="status"
      >
        Connecting to HSC server…
      </div>
    );
  }

  if (bare) {
    return (
      <ShellActionsContext.Provider value={shellActions}>
        <div className="min-h-screen bg-bg-subtle text-fg">{children}</div>
      </ShellActionsContext.Provider>
    );
  }

  return (
    <ShellActionsContext.Provider value={shellActions}>
      <div className="min-h-screen bg-bg text-fg">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-accent-solid focus:px-3 focus:py-1.5 focus:text-xs focus:font-medium focus:text-accent-fg"
        >
          Skip to main content
        </a>

        {/* Desktop sidebar */}
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-sidebar border-r border-border md:block">
          {sidebar}
        </aside>

        {/* Mobile drawer */}
        {navOpen && (
          <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true">
            <div
              className="absolute inset-0 bg-bg-backdrop backdrop-blur-sm"
              onClick={() => setNavOpen(false)}
              aria-hidden
            />
            <aside className="relative h-full w-[min(18rem,85vw)] border-r border-border shadow-lg">
              {sidebar}
            </aside>
          </div>
        )}

        <div className="flex min-h-screen flex-col md:pl-sidebar">
          {/* Top bar */}
          <header className="sticky top-0 z-20 border-b border-border bg-bg backdrop-blur">
            <div className="flex h-topbar items-center gap-3 px-4 lg:px-6">
              <button
                type="button"
                onClick={() => setNavOpen(true)}
                aria-label="Open navigation"
                className="-ml-2 inline-flex h-11 w-11 items-center justify-center rounded text-fg-secondary hover:bg-bg-hover hover:text-fg md:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>

              <div className="flex min-w-0 items-center gap-2 text-xs">
                <span className="hidden truncate font-mono text-fg-secondary sm:inline">
                  {status?.instanceName ?? 'self-hosted'}
                </span>
                <span className="hidden select-none text-border-strong sm:inline">/</span>
                <span className="truncate font-medium text-fg">{currentSection}</span>
              </div>

              <div
                className="ml-1 hidden shrink-0 items-center gap-2 whitespace-nowrap rounded border border-border bg-bg-surface px-2 py-1 text-2xs text-fg-secondary sm:inline-flex"
                title={
                  lastSyncTickAt
                    ? `Brain Sync 3s cadence · Last tick ${lastSyncTickAt}`
                    : 'Server & Brain Sync WebSocket state'
                }
              >
                <StatusDot tone={syncTone} pulse={Boolean(effectiveWs)} />
                <span>{syncLabel}</span>
              </div>

              <div className="ml-auto flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSearchOpen(true)}
                  className="flex h-9 items-center gap-2 whitespace-nowrap rounded border border-border-strong bg-bg-elevated px-3 text-xs text-fg-secondary transition-colors hover:border-fg-muted hover:text-fg max-md:w-9 max-md:justify-center max-md:px-0"
                  aria-label="Global search"
                >
                  <Search className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden md:inline xl:hidden">Search…</span>
                  <span className="hidden xl:inline">Search or jump to /H&#123;…&#125;</span>
                  <kbd className="hidden whitespace-nowrap rounded border border-border bg-bg-surface px-1.5 font-mono text-2xs text-fg-muted md:inline-block">
                    Ctrl K
                  </kbd>
                </button>

                {/* Secondary variant so the active page's primary CTA retains Von Restorff focus */}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => openConnectModal()}
                  className="hidden sm:inline-flex"
                >
                  <Terminal className="h-3.5 w-3.5 text-fg-secondary" />
                  <span>Connect client</span>
                </Button>

                {/* User Account Dropdown */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setUserMenuOpen((o) => !o)}
                    aria-expanded={userMenuOpen}
                    aria-haspopup="menu"
                    aria-label="User account menu"
                    className="flex h-9 items-center gap-2 rounded border border-border-strong bg-bg-elevated pl-1.5 pr-2 text-xs text-fg hover:bg-bg-hover"
                  >
                    <span className="flex h-6 w-6 items-center justify-center rounded bg-accent-subtle font-mono text-2xs font-semibold uppercase text-accent">
                      {(status?.currentUser.handle ?? 'admin').slice(0, 1)}
                    </span>
                    <span className="hidden font-mono sm:inline">
                      {status?.currentUser.handle ?? 'admin'}
                    </span>
                    <ChevronDown className="h-3 w-3 text-fg-secondary" />
                  </button>

                  {userMenuOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 z-40 mt-1.5 w-64 rounded-md border border-border-strong bg-bg-elevated py-1.5 text-xs shadow-lg"
                    >
                      <div className="border-b border-border px-3 py-2">
                        <div className="font-medium text-fg">
                          {status?.currentUser.displayName ?? 'Instance Administrator'}
                        </div>
                        <div className="text-2xs text-fg-secondary">
                          <span className="font-mono">
                            @{status?.currentUser.handle ?? 'admin'}
                          </span>{' '}
                          · {status?.currentUser.role ?? 'owner'}
                        </div>
                      </div>

                      <div className="py-1">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setUserMenuOpen(false);
                            openConnectModal();
                          }}
                          className="flex min-h-[36px] w-full items-center gap-2 px-3 text-left text-fg hover:bg-bg-hover"
                        >
                          <Terminal className="h-3.5 w-3.5 text-fg-secondary" />
                          Connect HSC client…
                        </button>
                        <Link
                          to="/device"
                          role="menuitem"
                          className="flex min-h-[36px] w-full items-center gap-2 px-3 text-fg hover:bg-bg-hover"
                        >
                          <Smartphone className="h-3.5 w-3.5 text-fg-secondary" />
                          Approve device code
                        </Link>
                        <Link
                          to="/access?tab=keys-tokens"
                          role="menuitem"
                          className="flex min-h-[36px] w-full items-center gap-2 px-3 text-fg hover:bg-bg-hover"
                        >
                          <KeyRound className="h-3.5 w-3.5 text-fg-secondary" />
                          Registration keys &amp; tokens
                        </Link>
                      </div>

                      <div className="border-t border-border pt-1">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setUserMenuOpen(false);
                            logoutMutation.mutate();
                          }}
                          disabled={logoutMutation.isPending}
                          className="flex min-h-[36px] w-full items-center gap-2 px-3 text-left text-fg hover:bg-bg-hover disabled:opacity-50"
                        >
                          <LogOut className="h-3.5 w-3.5 text-fg-secondary" />
                          {logoutMutation.isPending ? 'Signing out…' : 'Sign out'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </header>

          {/* Main Content Container */}
          <main
            id="main-content"
            tabIndex={-1}
            className="mx-auto w-full max-w-page flex-1 px-4 py-6 focus:outline-none lg:px-8 lg:py-7"
          >
            <ErrorBoundary key={location.pathname}>{children}</ErrorBoundary>
          </main>
        </div>

        <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
        <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
        <ConnectClientModal
          open={connectOpen}
          onClose={() => setConnectOpen(false)}
          serverUrl={serverUrl}
          defaultHouse={connectContext.house}
          defaultStack={connectContext.stack}
        />
      </div>
    </ShellActionsContext.Provider>
  );
}
