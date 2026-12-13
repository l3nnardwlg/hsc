import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Search,
  Sun,
  Moon,
  Laptop,
  Terminal,
  User,
  ChevronDown,
  Database,
  Radio,
  ExternalLink,
  BookOpen,
  Compass,
  LogOut,
} from 'lucide-react';
import clsx from 'clsx';
import { useHscApi } from '../../state/ApiContext';
import { useTheme, type ThemePreference } from '../../state/ThemeContext';
import { Badge, StatusDot } from '../ui/Badge';
import { Button } from '../ui/Button';
import { GlobalSearchModal } from './GlobalSearchModal';
import { ConnectClientModal } from './ConnectClientModal';

const GITHUB_REPO_URL = 'https://github.com/l3nnardwlg/hsc';

export function AppShell({ children }: { children: React.ReactNode }) {
  const { api, mode, fixturesPermitted, setMode, wsStreamState, lastSyncTickAt } = useHscApi();
  const { theme, setTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [searchOpen, setSearchOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const { data: status } = useQuery({
    queryKey: ['instance-status', mode],
    queryFn: () => api.getInstanceStatus(),
    refetchInterval: 10_000,
  });

  // Redirect to /login when the backend reports the session is not authenticated
  // (only in live mode — dev-fixtures are always "authenticated")
  useEffect(() => {
    if (mode !== 'live' || !status) return;
    if (status.onboardingRequired) return; // OnboardingView handles this path
    if (status.authenticated === false && !location.pathname.startsWith('/login')) {
      void navigate('/login', { replace: true });
    }
  }, [status, mode, location.pathname, navigate]);

  const logoutMutation = useMutation({
    mutationFn: () => api.logout(),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['instance-status'] });
      void navigate('/login', { replace: true });
    },
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    setUserMenuOpen(false);
  }, [location.pathname]);

  const serverOnline = status?.serverConnectivity === 'online';
  const effectiveWs =
    serverOnline && (wsStreamState === 'connected' || status?.wsSyncConnectivity === 'connected');

  const serverUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://hsc.example.com';

  const navItems = [
    {
      to: '/houses',
      label: 'Houses',
      count: status?.counts.houses,
      alertCount: status?.counts.openConflicts,
    },
    {
      to: '/clients',
      label: 'Clients',
      count:
        status && status.counts.totalClients > 0
          ? `${status.counts.connectedClients}/${status.counts.totalClients}`
          : undefined,
    },
    {
      to: '/agents',
      label: 'Agents',
      count: status?.counts.activeAgents,
    },
    { to: '/activity', label: 'Activity' },
    { to: '/access', label: 'Access' },
    { to: '/settings', label: 'Settings' },
  ];

  const cycleTheme = (): ThemePreference => {
    if (theme === 'system') return 'light';
    if (theme === 'light') return 'dark';
    return 'system';
  };

  return (
    <div className="min-h-screen flex flex-col bg-bg text-fg">
      {/* Explicit Development Fixture Isolation Bar */}
      {mode === 'dev-fixtures' && (
        <div className="border-b border-border bg-bg-surface px-4 py-1 text-2xs text-fg-secondary">
          <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge variant="warning">DEV FIXTURES</Badge>
              <span>
                Viewing isolated RFC-0001 development fixture store (5 Houses · 10 Clients · 34
                Agent Sessions). Production HTTP endpoints are separated.
              </span>
            </div>
            <div className="flex items-center gap-3">
              <Link
                to="/onboarding"
                className="text-fg hover:text-accent underline underline-offset-2"
              >
                Preview First-Run Onboarding
              </Link>
              <button
                type="button"
                onClick={() => setMode('live')}
                className="font-mono text-fg hover:text-accent underline underline-offset-2"
              >
                Switch to Live API (/api/v1)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top Header & Primary Horizontal Navigation */}
      <header className="sticky top-0 z-30 border-b border-border bg-bg">
        <div className="mx-auto max-w-[1360px] px-4">
          <div className="flex h-12 items-center justify-between gap-3">
            {/* Left: Brand Wordmark + Instance Identity + Status */}
            <div className="flex items-center gap-3 min-w-0">
              <Link
                to="/houses"
                className="flex items-center gap-2 text-fg hover:opacity-85 shrink-0"
                aria-label="AGF HSC Console Home"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded bg-fg text-fg-inverse">
                  <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none">
                    <path
                      d="M3.5 5h13M3.5 10h13M3.5 15h8"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="square"
                    />
                    <rect x="14" y="13.5" width="2.8" height="2.8" className="fill-accent" />
                  </svg>
                </span>
                <span className="text-sm font-semibold tracking-tight">HSC</span>
              </Link>

              <span className="text-border-strong select-none">/</span>

              <div className="flex items-center gap-2 min-w-0">
                <span className="truncate font-mono text-xs font-medium text-fg">
                  {status?.instanceName ?? 'self-hosted'}
                </span>
                <div
                  className="hidden sm:inline-flex items-center gap-1.5 rounded border border-border bg-bg-surface px-2 py-0.5 text-2xs"
                  title={
                    lastSyncTickAt
                      ? `Brain Sync 3s cadence · Last tick ${lastSyncTickAt}`
                      : 'Server & Brain Sync WebSocket state'
                  }
                >
                  <StatusDot
                    tone={serverOnline ? (effectiveWs ? 'success' : 'warning') : 'error'}
                    pulse={Boolean(effectiveWs)}
                  />
                  <span className="font-mono text-fg-secondary">
                    {!serverOnline
                      ? 'Server Offline'
                      : effectiveWs
                        ? 'Sync 3s WS'
                        : 'WS Disconnected'}
                  </span>
                </div>
              </div>
            </div>

            {/* Right: Global Search, Connect Client, Theme, Account */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="flex h-8 items-center gap-2 rounded border border-border bg-bg-surface px-2.5 text-xs text-fg-secondary hover:border-border-strong hover:text-fg transition-colors"
                aria-label="Global search"
              >
                <Search className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Search knowledge or /H&#123;...&#125;</span>
                <kbd className="hidden sm:inline-block rounded border border-border bg-bg px-1.5 py-0.2 font-mono text-2xs text-fg-muted">
                  Ctrl K
                </kbd>
              </button>

              <Button
                size="sm"
                variant="secondary"
                onClick={() => setConnectOpen(true)}
                className="hidden sm:inline-flex"
              >
                <Terminal className="h-3.5 w-3.5" />
                <span>Connect client</span>
              </Button>

              {/* Theme Switcher */}
              <div
                className="hidden md:inline-flex items-center rounded border border-border bg-bg-surface p-0.5"
                role="group"
                aria-label="Theme selection"
              >
                {(
                  [
                    ['light', Sun, 'Light theme'],
                    ['dark', Moon, 'Dark theme'],
                    ['system', Laptop, 'System theme'],
                  ] as const
                ).map(([val, Icon, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setTheme(val)}
                    title={label}
                    aria-label={label}
                    aria-pressed={theme === val}
                    className={clsx(
                      'rounded p-1 transition-colors',
                      theme === val
                        ? 'bg-bg-elevated text-fg shadow-sm'
                        : 'text-fg-secondary hover:text-fg',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setTheme(cycleTheme())}
                aria-label="Cycle color theme"
                className="md:hidden rounded border border-border bg-bg-surface p-1.5 text-fg-secondary hover:text-fg"
              >
                {theme === 'dark' ? (
                  <Moon className="h-3.5 w-3.5" />
                ) : theme === 'light' ? (
                  <Sun className="h-3.5 w-3.5" />
                ) : (
                  <Laptop className="h-3.5 w-3.5" />
                )}
              </button>

              {/* User Account Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setUserMenuOpen((o) => !o)}
                  aria-expanded={userMenuOpen}
                  aria-label="User account menu"
                  className="flex h-8 items-center gap-1.5 rounded border border-border bg-bg-elevated px-2 text-xs text-fg hover:bg-bg-hover"
                >
                  <User className="h-3.5 w-3.5 text-fg-secondary" />
                  <span className="hidden sm:inline font-mono">
                    {status?.currentUser.handle ?? 'admin'}
                  </span>
                  <ChevronDown className="h-3 w-3 text-fg-muted" />
                </button>

                {userMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-60 rounded-md border border-border bg-bg-elevated py-1.5 text-xs shadow-lg z-40">
                    <div className="border-b border-border px-3 py-2">
                      <div className="font-medium text-fg">
                        {status?.currentUser.displayName ?? 'Instance Administrator'}
                      </div>
                      <div className="font-mono text-2xs text-fg-secondary">
                        @{status?.currentUser.handle ?? 'admin'} · role:{' '}
                        {status?.currentUser.role ?? 'owner'}
                      </div>
                    </div>

                    <div className="py-1">
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          setConnectOpen(true);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-fg hover:bg-bg-hover"
                      >
                        <Terminal className="h-3.5 w-3.5 text-fg-secondary" />
                        Connect HSC Client...
                      </button>
                      <Link
                        to="/onboarding"
                        className="flex w-full items-center gap-2 px-3 py-1.5 text-fg hover:bg-bg-hover"
                      >
                        <Compass className="h-3.5 w-3.5 text-fg-secondary" />
                        First-Run Onboarding Flow
                      </Link>
                      <Link
                        to="/access"
                        className="flex w-full items-center gap-2 px-3 py-1.5 text-fg hover:bg-bg-hover"
                      >
                        <Radio className="h-3.5 w-3.5 text-fg-secondary" />
                        Registration Keys &amp; Tokens
                      </Link>
                    </div>

                    {/* Logout — only shown in live mode (fixture mode has no session) */}
                    {mode === 'live' && (
                      <div className="border-t border-border pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setUserMenuOpen(false);
                            logoutMutation.mutate();
                          }}
                          disabled={logoutMutation.isPending}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-fg hover:bg-bg-hover disabled:opacity-50"
                        >
                          <LogOut className="h-3.5 w-3.5 text-fg-secondary" />
                          {logoutMutation.isPending ? 'Signing out…' : 'Sign out'}
                        </button>
                      </div>
                    )}

                    {fixturesPermitted && (
                      <div className="border-t border-border pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setMode(mode === 'dev-fixtures' ? 'live' : 'dev-fixtures');
                            setUserMenuOpen(false);
                          }}
                          className="flex w-full items-center justify-between px-3 py-1.5 text-left text-fg hover:bg-bg-hover"
                        >
                          <span className="inline-flex items-center gap-2">
                            <Database className="h-3.5 w-3.5 text-fg-secondary" />
                            Adapter Mode
                          </span>
                          <Badge variant={mode === 'dev-fixtures' ? 'warning' : 'mono'}>
                            {mode === 'dev-fixtures' ? 'Fixtures' : 'Live'}
                          </Badge>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Primary Horizontal Navigation Bar (Tailscale-inspired) */}
          <nav
            aria-label="Primary navigation"
            className="-mb-px flex items-center gap-1 overflow-x-auto"
          >
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  clsx(
                    'inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors',
                    isActive
                      ? 'border-fg text-fg'
                      : 'border-transparent text-fg-secondary hover:text-fg hover:border-border-strong',
                  )
                }
              >
                <span>{item.label}</span>
                {item.count !== undefined && (
                  <span className="rounded bg-bg-surface px-1.5 py-0.2 font-mono text-2xs text-fg-secondary border border-border">
                    {item.count}
                  </span>
                )}
                {item.alertCount !== undefined && item.alertCount > 0 && (
                  <span
                    title={`${item.alertCount} open conflict(s)`}
                    className="rounded bg-status-warning-bg px-1.5 py-0.2 font-mono text-2xs text-status-warning border border-status-warning-border"
                  >
                    {item.alertCount} conflict
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 mx-auto w-full max-w-[1360px] px-4 py-6">{children}</main>

      {/* Footer */}
      <footer className="border-t border-border bg-bg-subtle">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-3 px-4 py-3 text-2xs text-fg-secondary">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-fg">AGF HSC</span>
            <span className="font-mono">
              hsc {status?.version ?? 'v0.1.0'} · {status?.protocolVersion ?? 'RFC-0001'}
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-border bg-bg-surface px-1.5 py-0.5">
              Self-hosted instance ({status?.hostname ?? 'local'})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <span className="hidden sm:inline text-fg-muted">
              Git for code. HSC for knowledge.
            </span>
            <Link
              to="/settings?section=about"
              className="inline-flex items-center gap-1 hover:text-fg"
            >
              <BookOpen className="h-3 w-3" />
              Documentation &amp; RFC-0001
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
      </footer>

      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
      <ConnectClientModal
        open={connectOpen}
        onClose={() => setConnectOpen(false)}
        serverUrl={serverUrl}
      />
    </div>
  );
}
