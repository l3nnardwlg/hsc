import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  Building2,
  Check,
  CheckCircle2,
  Cpu,
  GitMerge,
  HardDrive,
  Layers,
  MonitorSmartphone,
  Plus,
  Radio,
  ShieldCheck,
  Smartphone,
  Terminal,
  X,
} from 'lucide-react';
import clsx from 'clsx';
import type { ActivityEventType } from '../domain/types';
import { useHscApi } from '../state/ApiContext';
import { useShellActions } from '../components/shell/AppShell';
import { HscApiError } from '../api/contract';
import { formatHouseAddress, parseHsciAddress } from '../lib/hsci';
import { formatBytes, formatRelativeTime, formatUptime } from '../lib/format';
import { Badge, StatusDot } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { CopyButton } from '../components/ui/CopyButton';
import { ApiErrorBanner } from '../components/ui/ApiErrorBanner';
import {
  Card,
  MetricTile,
  PageHeader,
  SectionHeader,
  SkeletonCards,
  SkeletonRows,
} from '../components/ui/Layout';

const CHECKLIST_DISMISSED_KEY = 'hsc.console.checklistDismissed';

function isOptionalNotFound(err: unknown): boolean {
  return err instanceof HscApiError && err.status === 404;
}

export function OverviewView() {
  const { api, wsStreamState, lastSyncTickAt } = useHscApi();
  const { openConnectModal } = useShellActions();
  const navigate = useNavigate();

  const [checklistDismissed, setChecklistDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(CHECKLIST_DISMISSED_KEY) === '1';
  });

  const {
    data: status,
    isLoading: statusLoading,
    refetch: refetchStatus,
  } = useQuery({
    queryKey: ['instance-status'],
    queryFn: () => api.getInstanceStatus(),
  });

  const serverOffline = status?.serverConnectivity === 'offline';

  const {
    data: houses = [],
    isLoading: housesLoading,
    error: housesError,
    refetch: refetchHouses,
  } = useQuery({
    queryKey: ['houses'],
    queryFn: () => api.listHouses(),
    enabled: !serverOffline,
  });

  const { data: conflicts = [] } = useQuery({
    queryKey: ['conflicts'],
    queryFn: async () => {
      try {
        return await api.listOpenConflicts();
      } catch (err) {
        if (isOptionalNotFound(err)) return [];
        throw err;
      }
    },
    enabled: !serverOffline,
  });

  const { data: clients = [] } = useQuery({
    queryKey: ['clients'],
    queryFn: async () => {
      try {
        return await api.listClients();
      } catch (err) {
        if (isOptionalNotFound(err)) return [];
        throw err;
      }
    },
    enabled: !serverOffline,
  });

  const { data: agents = [] } = useQuery({
    queryKey: ['agents'],
    queryFn: async () => {
      try {
        return await api.listAgentSessions();
      } catch (err) {
        if (isOptionalNotFound(err)) return [];
        throw err;
      }
    },
    enabled: !serverOffline,
  });

  const { data: activityPage, isLoading: activityLoading } = useQuery({
    queryKey: ['activity', 'overview'],
    queryFn: async () => {
      try {
        return await api.listActivity({ limit: 8 });
      } catch (err) {
        if (isOptionalNotFound(err)) return { items: [], total: 0, nextCursor: null };
        throw err;
      }
    },
    enabled: !serverOffline,
  });

  const { data: settings } = useQuery({
    queryKey: ['settings'],
    queryFn: async () => {
      try {
        return await api.getSettings();
      } catch (err) {
        if (isOptionalNotFound(err)) return null;
        throw err;
      }
    },
    enabled: !serverOffline,
  });

  const totalStacks = useMemo(
    () => houses.reduce((acc, h) => acc + h.stackCount, 0),
    [houses],
  );
  const totalChipsFromHouses = useMemo(
    () => houses.reduce((acc, h) => acc + h.chipCount, 0),
    [houses],
  );
  const totalChips = settings?.storage.totalChipsStored ?? totalChipsFromHouses;
  const totalRevisions = settings?.storage.totalRevisionsStored ?? null;

  const housesCount = Math.max(status?.counts.houses ?? 0, houses.length);
  const totalClients = Math.max(status?.counts.totalClients ?? 0, clients.length);
  const connectedClients =
    clients.length > 0
      ? clients.filter((c) => c.connectionState === 'connected').length
      : (status?.counts.connectedClients ?? 0);
  const offlineQueuedClients = clients.filter(
    (c) => c.syncState === 'offline-queued' || c.queuedOfflineChanges > 0,
  ).length;

  const activeAgents =
    agents.length > 0
      ? agents.filter((a) => a.connectionState === 'active').length
      : (status?.counts.activeAgents ?? 0);
  const laggingAgents = agents.filter((a) => a.revisionLag > 0).length;

  const openConflictsCount = Math.max(
    status?.counts.openConflicts ?? 0,
    conflicts.length,
    houses.reduce((acc, h) => acc + h.openConflictsCount, 0),
  );

  const serverOnline = status?.serverConnectivity === 'online';
  const effectiveWs =
    serverOnline && (wsStreamState === 'connected' || status?.wsSyncConnectivity === 'connected');

  const firstHouse = houses[0];

  // Contextual onboarding checklist derived strictly from real server state (0 fabricated progress).
  const checklistSteps = useMemo(() => {
    const hasHouse = housesCount > 0;
    const hasChip = totalChips > 0;
    const hasClient = totalClients > 0;
    const hasAgent = agents.length > 0 || activeAgents > 0;

    return [
      {
        id: 'init',
        done: !status?.onboardingRequired,
        title: 'Initialize HSC server & owner account',
        detail: `Instance ${status?.instanceName ?? 'self-hosted'} authenticated as @${status?.currentUser.handle ?? 'owner'}.`,
        action: null,
      },
      {
        id: 'house',
        done: hasHouse,
        title: 'Create a Knowledge House & versioned Stack',
        detail: hasHouse
          ? `${housesCount} House${housesCount === 1 ? '' : 's'} and ${totalStacks} Stack${totalStacks === 1 ? '' : 's'} active.`
          : 'Houses (/H{alias}) isolate projects or engineering domains.',
        action: !hasHouse ? (
          <Button size="xs" variant="secondary" onClick={() => navigate('/houses?create=1')}>
            Create House
          </Button>
        ) : null,
      },
      {
        id: 'chip',
        done: hasChip,
        title: 'Commit your first Knowledge Chip (/I)',
        detail: hasChip
          ? `${totalChips} Chip${totalChips === 1 ? '' : 's'} stored in the HSCI ledger.`
          : 'Chips (/C{name}/I) hold versioned specifications, decisions, and shared context.',
        action:
          !hasChip && firstHouse ? (
            <Button
              size="xs"
              variant="secondary"
              onClick={() =>
                navigate(
                  `/houses/${encodeURIComponent(firstHouse.alias)}/stacks/${encodeURIComponent(firstHouse.defaultStack)}?createChip=1`,
                )
              }
            >
              Write first Chip
            </Button>
          ) : null,
      },
      {
        id: 'client',
        done: hasClient,
        title: 'Connect a workstation or headless HSC client',
        detail: hasClient ? (
          `${connectedClients} connected of ${totalClients} registered client${totalClients === 1 ? '' : 's'}.`
        ) : (
          <>
            Pair the Windows client or <code className="font-mono text-fg">hsc connect</code> CLI to
            sync knowledge locally.
          </>
        ),
        action: !hasClient ? (
          <div className="flex items-center gap-1.5">
            <Button
              size="xs"
              variant="secondary"
              onClick={() =>
                openConnectModal({
                  house: firstHouse?.alias,
                  stack: firstHouse?.defaultStack,
                })
              }
            >
              Connect client
            </Button>
            <Button size="xs" variant="ghost" onClick={() => navigate('/device')}>
              Enter code
            </Button>
          </div>
        ) : null,
      },
      {
        id: 'agent',
        done: hasAgent,
        title: 'Attach an AI Agent session',
        detail: hasAgent ? (
          `${activeAgents} active agent session${activeAgents === 1 ? '' : 's'} subscribed.`
        ) : (
          <>
            Agents attach through a paired HSC client via MCP or{' '}
            <code className="font-mono text-fg">hsc watch</code> to read and commit Chips.
          </>
        ),
        action: !hasAgent ? (
          <Button size="xs" variant="ghost" onClick={() => navigate('/agents')}>
            View agent setup
          </Button>
        ) : null,
      },
    ];
  }, [
    status,
    housesCount,
    totalStacks,
    totalChips,
    totalClients,
    connectedClients,
    agents.length,
    activeAgents,
    firstHouse,
    navigate,
    openConnectModal,
  ]);

  const completedSteps = checklistSteps.filter((s) => s.done).length;
  const allStepsComplete = completedSteps === checklistSteps.length;

  const dismissChecklist = (next: boolean) => {
    setChecklistDismissed(next);
    if (typeof window !== 'undefined') {
      if (next) {
        window.localStorage.setItem(CHECKLIST_DISMISSED_KEY, '1');
      } else {
        window.localStorage.removeItem(CHECKLIST_DISMISSED_KEY);
      }
    }
  };

  // Single contextual primary action (Von Restorff Effect)
  const renderPrimaryAction = () => {
    const firstConflict = conflicts[0];
    if (openConflictsCount > 0 && firstConflict) {
      return (
        <Button
          variant="primary"
          onClick={() =>
            navigate(
              `/houses/${encodeURIComponent(firstConflict.houseAlias)}/stacks/${encodeURIComponent(firstConflict.stackAlias)}/chips/${encodeURIComponent(firstConflict.alias)}?tab=conflicts`,
            )
          }
        >
          <GitMerge className="h-3.5 w-3.5" />
          Resolve conflicts ({openConflictsCount})
        </Button>
      );
    }
    if (housesCount === 0) {
      return (
        <Button variant="primary" onClick={() => navigate('/houses?create=1')}>
          <Plus className="h-3.5 w-3.5" />
          Create first House
        </Button>
      );
    }
    if (totalClients === 0) {
      return (
        <Button
          variant="primary"
          onClick={() =>
            openConnectModal({
              house: firstHouse?.alias,
              stack: firstHouse?.defaultStack,
            })
          }
        >
          <Terminal className="h-3.5 w-3.5" />
          Connect first client
        </Button>
      );
    }
    return (
      <Button variant="primary" onClick={() => navigate('/houses?create=1')}>
        <Plus className="h-3.5 w-3.5" />
        New House
      </Button>
    );
  };

  if (serverOffline || housesError) {
    const offlineErr =
      housesError ??
      new HscApiError({
        message:
          'Unable to reach the self-hosted HSC server at /api/v1/instance/status. Verify the HSC daemon is running.',
        status: 0,
        code: 'SERVER_UNREACHABLE',
        endpoint: '/api/v1/instance/status',
        isOffline: true,
      });
    return (
      <div className="space-y-5">
        <PageHeader
          title="Overview"
          description="Operational health, HSCI knowledge inventory, Brain Sync transport, and connected fleet."
        />
        <ApiErrorBanner
          error={offlineErr}
          onRetry={() => {
            void refetchStatus();
            void refetchHouses();
          }}
        />
      </div>
    );
  }

  const recentEvents = activityPage?.items ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            <span>Overview</span>
            <Badge variant={serverOnline ? 'success' : 'warning'}>
              {serverOnline ? 'Online' : (status?.serverConnectivity ?? 'Checking')}
            </Badge>
          </span>
        }
        description="Operational health, HSCI knowledge inventory, Brain Sync transport state, connected fleet, and unresolved conflict variants."
        actions={
          <>
            {!allStepsComplete && checklistDismissed && (
              <Button size="sm" variant="ghost" onClick={() => dismissChecklist(false)}>
                Setup checklist ({completedSteps}/{checklistSteps.length})
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => navigate('/device')}>
              <Smartphone className="h-3.5 w-3.5 text-fg-secondary" />
              Approve device
            </Button>
            {renderPrimaryAction()}
          </>
        }
      />

      {/* Contextual Onboarding Checklist for new / partially configured instances */}
      {!statusLoading && !housesLoading && !allStepsComplete && !checklistDismissed && (
        <Card className="border-border-strong">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-bg-surface px-4 py-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-semibold text-fg">Instance Readiness Checklist</h2>
                <Badge variant="accent">
                  {completedSteps} of {checklistSteps.length} complete
                </Badge>
              </div>
              <p className="text-2xs text-fg-secondary">
                How HSC fits together: <code className="font-mono text-fg">/H&#123;house&#125;</code>{' '}
                → <code className="font-mono text-fg">/S&#123;stack&#125;</code> →{' '}
                <code className="font-mono text-fg">/C&#123;chip&#125;/I</code> synchronized live
                across paired Clients and AI Agents.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div
                className="hidden h-1.5 w-28 overflow-hidden rounded bg-bg sm:block"
                aria-hidden
              >
                <div
                  className="h-full bg-accent-solid transition-all"
                  style={{ width: `${(completedSteps / checklistSteps.length) * 100}%` }}
                />
              </div>
              <button
                type="button"
                onClick={() => dismissChecklist(true)}
                aria-label="Dismiss readiness checklist"
                title="Hide checklist"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-fg-muted hover:bg-bg-hover hover:text-fg"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <ul className="divide-y divide-border text-xs">
            {checklistSteps.map((item, idx) => (
              <li
                key={item.id}
                className={clsx(
                  'flex flex-wrap items-center justify-between gap-3 px-4 py-2.5',
                  item.done ? 'bg-bg-subtle' : 'bg-bg-elevated',
                )}
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className={clsx(
                      'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border font-mono text-2xs',
                      item.done
                        ? 'border-status-success-border bg-status-success-bg text-status-success'
                        : 'border-border-strong bg-bg-surface text-fg-secondary',
                    )}
                  >
                    {item.done ? <Check className="h-3 w-3" /> : idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div
                      className={clsx(
                        'font-medium',
                        item.done ? 'text-fg-secondary' : 'text-fg',
                      )}
                    >
                      {item.title}
                    </div>
                    <div className="text-2xs text-fg-secondary">{item.detail}</div>
                  </div>
                </div>
                {item.action && <div className="shrink-0">{item.action}</div>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Top Operational KPI Strip (4 high-signal tiles) */}
      {statusLoading || housesLoading ? (
        <SkeletonCards count={4} />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MetricTile
            label="Knowledge Inventory"
            icon={Building2}
            to="/houses"
            value={`${housesCount} ${housesCount === 1 ? 'House' : 'Houses'}`}
            detail={
              <span className="font-mono">
                {totalStacks} {totalStacks === 1 ? 'Stack' : 'Stacks'} · {totalChips}{' '}
                {totalChips === 1 ? 'Chip' : 'Chips'}
                {totalRevisions !== null ? ` · ${totalRevisions} rev` : ''}
              </span>
            }
          />
          <MetricTile
            label="Connected Clients"
            icon={MonitorSmartphone}
            to="/clients"
            tone={connectedClients > 0 ? 'success' : 'default'}
            value={`${connectedClients} / ${totalClients}`}
            detail={
              totalClients === 0
                ? 'No clients paired yet'
                : offlineQueuedClients > 0
                  ? `${offlineQueuedClients} client(s) with offline queue`
                  : `${connectedClients} live · ${totalClients} registered`
            }
          />
          <MetricTile
            label="Active AI Agents"
            icon={Bot}
            to="/agents"
            tone={laggingAgents > 0 ? 'warning' : 'default'}
            value={activeAgents}
            detail={
              agents.length === 0
                ? '0 registered sessions'
                : laggingAgents > 0
                  ? `${agents.length} sessions · ${laggingAgents} with rev lag`
                  : `${agents.length} total sessions in sync`
            }
          />
          <MetricTile
            label="Unresolved Conflicts"
            icon={GitMerge}
            to={
              conflicts[0]
                ? `/houses/${encodeURIComponent(conflicts[0].houseAlias)}/stacks/${encodeURIComponent(conflicts[0].stackAlias)}/chips/${encodeURIComponent(conflicts[0].alias)}?tab=conflicts`
                : '/houses'
            }
            tone={openConflictsCount > 0 ? 'warning' : 'success'}
            value={openConflictsCount}
            detail={
              openConflictsCount === 0
                ? 'Canonical heads clean across Stacks'
                : 'Preserved {ClientHash} variants awaiting merge'
            }
          />
        </div>
      )}

      {/* Instance Health & Synchronization Status Strip */}
      <Card>
        <div className="grid grid-cols-1 divide-y divide-border text-xs sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
          <div className="space-y-1 p-4">
            <div className="flex items-center justify-between text-2xs font-medium uppercase tracking-wider text-fg-secondary">
              <span>Instance &amp; Daemon</span>
              <ShieldCheck className="h-3.5 w-3.5 text-fg-muted" />
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              <StatusDot
                tone={serverOnline ? 'success' : 'error'}
                pulse={Boolean(serverOnline)}
              />
              <span className="font-mono font-semibold text-fg">
                {status?.hostname ?? 'localhost'}
              </span>
            </div>
            <div className="font-mono text-2xs text-fg-secondary">
              {status?.version ?? '—'} · uptime{' '}
              {formatUptime(settings?.diagnostics.uptimeSeconds ?? null)}
            </div>
          </div>

          <div className="space-y-1 p-4">
            <div className="flex items-center justify-between text-2xs font-medium uppercase tracking-wider text-fg-secondary">
              <span>Brain Sync Stream</span>
              <Radio className="h-3.5 w-3.5 text-fg-muted" />
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              <StatusDot
                tone={effectiveWs ? 'success' : 'warning'}
                pulse={Boolean(effectiveWs)}
              />
              <span className="font-medium text-fg">
                {effectiveWs ? 'WebSocket Connected' : 'WebSocket Disconnected'}
              </span>
            </div>
            <div className="font-mono text-2xs text-fg-secondary">
              {((status?.syncIntervalMs ?? 3000) / 1000).toFixed(1)}s tick ·{' '}
              {lastSyncTickAt
                ? `tick ${formatRelativeTime(lastSyncTickAt)}`
                : `${settings?.diagnostics.activeWebSocketSubscribers ?? 0} WS peers`}
            </div>
          </div>

          <div className="space-y-1 p-4">
            <div className="flex items-center justify-between text-2xs font-medium uppercase tracking-wider text-fg-secondary">
              <span>HSCI Storage Engine</span>
              <HardDrive className="h-3.5 w-3.5 text-fg-muted" />
            </div>
            <div className="pt-0.5 font-medium text-fg">
              {settings?.storage.walModeEnabled ? 'SQLite 3 · WAL Active' : 'Transactional Ledger'}
            </div>
            <div className="font-mono text-2xs text-fg-secondary">
              {settings ? `${formatBytes(settings.storage.usedBytes)} used` : 'Local volume'} · max{' '}
              {settings ? `${settings.storage.indexSizeLimitKiB} KiB /I` : 'RFC-0001'}
            </div>
          </div>

          <div className="space-y-1 p-4">
            <div className="flex items-center justify-between text-2xs font-medium uppercase tracking-wider text-fg-secondary">
              <span>Backups &amp; Sovereignty</span>
              <Layers className="h-3.5 w-3.5 text-fg-muted" />
            </div>
            <div className="pt-0.5 font-medium text-fg">
              {settings?.backups.lastBackupAt
                ? `Snapshot ${formatRelativeTime(settings.backups.lastBackupAt)}`
                : 'On-demand snapshots ready'}
            </div>
            <div className="font-mono text-2xs text-fg-secondary">
              0 external telemetry ·{' '}
              <Link to="/settings?section=backups" className="text-accent hover:underline">
                Manage
              </Link>
            </div>
          </div>
        </div>
      </Card>

      {/* Main Two-Column Operational Workspace */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        {/* Left Column: Unresolved Conflicts + Knowledge Houses */}
        <div className="space-y-5 lg:col-span-7">
          {/* Unresolved Conflicts Section */}
          <div className="space-y-2.5">
            <SectionHeader
              title={
                <span className="flex items-center gap-2">
                  <span>Unresolved Conflicts</span>
                  <Badge variant={openConflictsCount > 0 ? 'warning' : 'success'}>
                    {openConflictsCount}
                  </Badge>
                </span>
              }
              description="RFC-0001 §4 preserves competing concurrent writes as sibling {ClientHash} variants—never overwriting canonical knowledge."
            />

            {conflicts.length > 0 ? (
              <Card className="divide-y divide-border border-status-warning-border">
                {conflicts.slice(0, 6).map((chip) => {
                  const resolveUrl = `/houses/${encodeURIComponent(chip.houseAlias)}/stacks/${encodeURIComponent(chip.stackAlias)}/chips/${encodeURIComponent(chip.alias)}?tab=conflicts`;
                  return (
                    <div
                      key={chip.canonicalAddress}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-status-warning" />
                          <Link
                            to={resolveUrl}
                            className="font-semibold text-fg hover:text-accent"
                          >
                            {chip.alias}
                          </Link>
                          <Badge variant="warning">
                            {chip.conflictVariants.length} variant
                            {chip.conflictVariants.length === 1 ? '' : 's'}
                          </Badge>
                          {chip.conflictVariants.slice(0, 3).map((v) => (
                            <Badge key={v.id} variant="mono">
                              &#123;{v.clientHash}&#125;
                            </Badge>
                          ))}
                        </div>
                        <div className="truncate font-mono text-2xs text-fg-secondary">
                          {chip.canonicalAddress}
                        </div>
                      </div>
                      <Button size="xs" variant="secondary" onClick={() => navigate(resolveUrl)}>
                        <GitMerge className="h-3 w-3" />
                        Resolve
                      </Button>
                    </div>
                  );
                })}
              </Card>
            ) : openConflictsCount > 0 ? (
              <Card className="flex items-center justify-between gap-3 border-status-warning-border bg-status-warning-bg px-4 py-3 text-xs">
                <div className="flex items-center gap-2 text-fg">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-status-warning" />
                  <span>
                    {openConflictsCount} unresolved conflict(s) reported across Houses.
                  </span>
                </div>
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => navigate('/houses?filter=conflicts')}
                >
                  Inspect Houses
                </Button>
              </Card>
            ) : (
              <Card className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
                <div className="flex items-center gap-2 text-fg-secondary">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-status-success" />
                  <span>
                    No unresolved conflicts. All canonical Chip heads are synchronized cleanly.
                  </span>
                </div>
                <Badge variant="mono">RFC-0001 §4</Badge>
              </Card>
            )}
          </div>

          {/* Knowledge Houses Section */}
          <div className="space-y-2.5">
            <SectionHeader
              title="Knowledge Houses"
              description="Top-level HSCI namespaces (/H{house}) containing versioned Stacks and Chips."
              actions={
                <Link
                  to="/houses"
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                >
                  All Houses ({houses.length})
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              }
            />

            {housesLoading ? (
              <SkeletonRows rows={3} />
            ) : houses.length === 0 ? (
              <Card className="px-5 py-8 text-center text-xs">
                <Building2 className="mx-auto h-6 w-6 text-fg-muted" />
                <div className="mt-2 font-semibold text-fg">No Houses created yet</div>
                <p className="mx-auto mt-1 max-w-md text-fg-secondary">
                  Initialize your first House (e.g. <code className="font-mono">/H&#123;core&#125;</code>) to organize architecture decisions, specs, and shared agent context.
                </p>
                <div className="mt-4">
                  <Button size="sm" variant="secondary" onClick={() => navigate('/houses?create=1')}>
                    <Plus className="h-3.5 w-3.5" />
                    Create House
                  </Button>
                </div>
              </Card>
            ) : (
              <Card>
                <div className="overflow-x-auto">
                  <table className="hsc-table">
                    <thead>
                      <tr>
                        <th>House</th>
                        <th>Default Stack</th>
                        <th>Inventory</th>
                        <th>Updated</th>
                      </tr>
                    </thead>
                    <tbody>
                      {houses.slice(0, 6).map((house) => {
                        const addr = formatHouseAddress(house.alias);
                        const url = `/houses/${encodeURIComponent(house.alias)}/stacks/${encodeURIComponent(house.defaultStack)}`;
                        return (
                          <tr
                            key={house.alias}
                            tabIndex={0}
                            data-clickable="true"
                            onClick={() => navigate(url)}
                            onKeyDown={(e) => {
                              if (e.target !== e.currentTarget) return;
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                navigate(url);
                              }
                            }}
                          >
                            <td>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Link
                                  to={url}
                                  onClick={(e) => e.stopPropagation()}
                                  className="font-semibold text-fg hover:text-accent"
                                >
                                  {house.alias}
                                </Link>
                                <span className="font-mono text-2xs text-fg-muted">{addr}</span>
                                <CopyButton value={addr} />
                                {house.openConflictsCount > 0 && (
                                  <Badge variant="warning">
                                    {house.openConflictsCount} conflict
                                  </Badge>
                                )}
                              </div>
                              {house.description && (
                                <p className="mt-0.5 line-clamp-1 text-2xs text-fg-secondary">
                                  {house.description}
                                </p>
                              )}
                            </td>
                            <td className="whitespace-nowrap font-mono text-2xs text-fg">
                              S&#123;{house.defaultStack}&#125;
                            </td>
                            <td className="whitespace-nowrap font-mono text-2xs text-fg-secondary tabular-nums">
                              {house.stackCount}S · {house.chipCount}C · {house.connectedAgentsCount}A
                            </td>
                            <td className="whitespace-nowrap font-mono text-2xs text-fg-muted">
                              {formatRelativeTime(house.updatedAt)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </div>
        </div>

        {/* Right Column: Fleet Summary + Recent Activity */}
        <div className="space-y-5 lg:col-span-5">
          {/* Fleet Summary (Clients & Active Agents) */}
          <div className="space-y-2.5">
            <SectionHeader
              title="Connected Fleet"
              description="Paired workstations, servers, and attached AI agent sessions."
              actions={
                <div className="flex items-center gap-3 text-xs">
                  <Link to="/clients" className="font-medium text-accent hover:underline">
                    Clients
                  </Link>
                  <Link to="/agents" className="font-medium text-accent hover:underline">
                    Agents
                  </Link>
                </div>
              }
            />

            <Card className="divide-y divide-border text-xs">
              {clients.length === 0 && agents.length === 0 ? (
                <div className="p-5 text-center">
                  <MonitorSmartphone className="mx-auto h-6 w-6 text-fg-muted" />
                  <div className="mt-2 font-semibold text-fg">No clients or agents connected</div>
                  <p className="mt-1 text-2xs text-fg-secondary">
                    Pair the native Windows client or run{' '}
                    <code className="font-mono text-fg">hsc connect</code> to enroll a workstation
                    and attach local AI agents.
                  </p>
                  <div className="mt-3 flex flex-wrap justify-center gap-2">
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={() =>
                        openConnectModal({
                          house: firstHouse?.alias,
                          stack: firstHouse?.defaultStack,
                        })
                      }
                    >
                      <Terminal className="h-3 w-3" />
                      Connect client
                    </Button>
                    <Button size="xs" variant="ghost" onClick={() => navigate('/device')}>
                      Approve code
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  {clients.slice(0, 4).map((c) => (
                    <Link
                      key={c.id}
                      to={`/clients?client=${encodeURIComponent(c.id)}`}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-bg-hover"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <StatusDot
                            tone={
                              c.connectionState === 'connected'
                                ? 'success'
                                : c.connectionState === 'reconnecting'
                                  ? 'warning'
                                  : 'neutral'
                            }
                            pulse={c.connectionState === 'connected'}
                          />
                          <span className="truncate font-mono font-medium text-fg">{c.name}</span>
                          <Badge variant="mono">#{c.clientHash}</Badge>
                        </div>
                        <div className="mt-0.5 truncate font-mono text-2xs text-fg-secondary">
                          {c.os} ({c.arch}) · {c.connectedAgentsCount} agent
                          {c.connectedAgentsCount === 1 ? '' : 's'}
                        </div>
                      </div>
                      <Badge
                        variant={
                          c.syncState === 'synced'
                            ? 'success'
                            : c.syncState === 'conflict-pending' || c.syncState === 'offline-queued'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {c.syncState}
                      </Badge>
                    </Link>
                  ))}

                  {agents.slice(0, 3).map((ag) => (
                    <Link
                      key={ag.id}
                      to={`/agents?agent=${encodeURIComponent(ag.id)}`}
                      className="flex items-center justify-between gap-3 bg-bg-subtle px-4 py-2 transition-colors hover:bg-bg-hover"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Bot className="h-3.5 w-3.5 shrink-0 text-accent" />
                        <span className="truncate font-mono text-fg">{ag.agentName}</span>
                        <span className="truncate font-mono text-2xs text-fg-muted">
                          via {ag.parentClientName}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-2xs tabular-nums text-fg-secondary">
                        {ag.readsDelivered}R / {ag.writesCommitted}W
                      </span>
                    </Link>
                  ))}
                </>
              )}
            </Card>
          </div>

          {/* Recent Activity Stream */}
          <div className="space-y-2.5">
            <SectionHeader
              title="Recent Activity"
              description="Latest HSCI mutations, client connections, and Brain Sync events."
              actions={
                <Link
                  to="/activity"
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                >
                  Full ledger
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              }
            />

            {activityLoading ? (
              <SkeletonRows rows={3} />
            ) : recentEvents.length === 0 ? (
              <Card className="px-4 py-8 text-center text-xs text-fg-secondary">
                <Activity className="mx-auto h-5 w-5 text-fg-muted" />
                <p className="mt-2">No activity recorded on this instance yet.</p>
              </Card>
            ) : (
              <Card className="divide-y divide-border text-xs">
                {recentEvents.map((evt) => {
                  const parsed = evt.hsciAddress ? parseHsciAddress(evt.hsciAddress) : null;
                  const addrLink =
                    parsed?.house && parsed?.stack && parsed?.chip
                      ? `/houses/${encodeURIComponent(parsed.house)}/stacks/${encodeURIComponent(parsed.stack)}/chips/${encodeURIComponent(parsed.chip)}`
                      : parsed?.house && parsed?.stack
                        ? `/houses/${encodeURIComponent(parsed.house)}/stacks/${encodeURIComponent(parsed.stack)}`
                        : parsed?.house
                          ? `/houses/${encodeURIComponent(parsed.house)}`
                          : null;

                  return (
                    <div key={evt.id} className="space-y-1 px-4 py-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <OverviewEventDot type={evt.type} />
                          <span className="truncate font-medium text-fg">{evt.summary}</span>
                        </div>
                        <span className="shrink-0 font-mono text-2xs text-fg-muted">
                          {formatRelativeTime(evt.timestamp)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-2xs text-fg-secondary">
                        <span>@{evt.actor.handle}</span>
                        {evt.hsciAddress &&
                          (addrLink ? (
                            <Link to={addrLink} className="truncate text-accent hover:underline">
                              {evt.hsciAddress}
                            </Link>
                          ) : (
                            <span className="truncate">{evt.hsciAddress}</span>
                          ))}
                      </div>
                    </div>
                  );
                })}
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function OverviewEventDot({ type }: { type: ActivityEventType }) {
  if (type === 'conflict.detected') {
    return <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-status-warning" />;
  }
  if (type === 'chip.created' || type === 'chip.updated') {
    return <Cpu className="h-3.5 w-3.5 shrink-0 text-accent" />;
  }
  return <Activity className="h-3.5 w-3.5 shrink-0 text-fg-muted" />;
}
