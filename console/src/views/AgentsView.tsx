import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import {
  Bot,
  Info,
  ArrowUpDown,
  LayoutList,
  FolderTree,
  MonitorSmartphone,
  ChevronRight,
  Terminal,
  Cpu,
} from 'lucide-react';
import type { AgentConnectionState, AgentPermissionMode, AgentSession } from '../domain/types';
import { useHscApi } from '../state/ApiContext';
import { useShellActions } from '../components/shell/AppShell';
import { parseHsciAddress } from '../lib/hsci';
import { formatRelativeTime, formatShortDate } from '../lib/format';
import { Badge, StatusDot } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { CopyButton, CopyCodeRow } from '../components/ui/CopyButton';
import { Drawer } from '../components/ui/Drawer';
import { ApiErrorBanner } from '../components/ui/ApiErrorBanner';
import { SearchInput, Select } from '../components/ui/Field';
import {
  Card,
  EmptyState,
  makeRowKeyboardProps,
  MetricTile,
  PageHeader,
  Segmented,
  SkeletonRows,
  Toolbar,
} from '../components/ui/Layout';

const columnHelper = createColumnHelper<AgentSession>();

export function AgentsView() {
  const { api } = useHscApi();
  const { openConnectModal } = useShellActions();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useState(searchParams.get('q') ?? '');
  const [stateFilter, setStateFilter] = useState<AgentConnectionState | 'all'>('all');
  const [houseFilter, setHouseFilter] = useState<string>('all');
  const [permFilter, setPermFilter] = useState<AgentPermissionMode | 'all'>('all');
  const [layoutMode, setLayoutMode] = useState<'table' | 'grouped'>('table');
  const [sorting, setSorting] = useState<SortingState>([{ id: 'readsDelivered', desc: true }]);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(
    searchParams.get('agent'),
  );

  useEffect(() => {
    const paramAgent = searchParams.get('agent');
    if (paramAgent) setSelectedAgentId(paramAgent);
    const paramQ = searchParams.get('q');
    if (paramQ !== null) setSearch(paramQ);
  }, [searchParams]);

  const {
    data: sessions = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['agents'],
    queryFn: () => api.listAgentSessions(),
  });

  const { data: clients = [] } = useQuery({
    queryKey: ['clients'],
    queryFn: async () => {
      try {
        return await api.listClients();
      } catch {
        return [];
      }
    },
  });

  const inspectedAgent = useMemo(
    () => sessions.find((s) => s.id === selectedAgentId) ?? null,
    [sessions, selectedAgentId],
  );

  const parentClientForInspected = useMemo(() => {
    if (!inspectedAgent) return null;
    return (
      clients.find(
        (c) =>
          c.id === inspectedAgent.parentClientId ||
          c.clientHash === inspectedAgent.parentClientHash,
      ) ?? null
    );
  }, [clients, inspectedAgent]);

  const openAgentDrawer = (session: AgentSession) => {
    setSelectedAgentId(session.id);
    const next = new URLSearchParams(searchParams);
    next.set('agent', session.id);
    setSearchParams(next, { replace: true });
  };

  const closeAgentDrawer = () => {
    setSelectedAgentId(null);
    if (searchParams.has('agent')) {
      const next = new URLSearchParams(searchParams);
      next.delete('agent');
      setSearchParams(next, { replace: true });
    }
  };

  const availableHouses = useMemo(() => {
    const set = new Set<string>();
    for (const s of sessions) {
      if (s.currentHouse) set.add(s.currentHouse);
    }
    return Array.from(set).sort();
  }, [sessions]);

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sessions.filter((s) => {
      if (stateFilter !== 'all' && s.connectionState !== stateFilter) return false;
      if (houseFilter !== 'all' && s.currentHouse !== houseFilter) return false;
      if (permFilter !== 'all' && s.permissionMode !== permFilter) return false;
      if (!q) return true;
      return (
        s.agentName.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        s.parentClientName.toLowerCase().includes(q) ||
        s.parentClientHash.toLowerCase().includes(q) ||
        (s.model && s.model.toLowerCase().includes(q)) ||
        (s.provider && s.provider.toLowerCase().includes(q)) ||
        (s.currentStack && s.currentStack.toLowerCase().includes(q))
      );
    });
  }, [sessions, search, stateFilter, houseFilter, permFilter]);

  const stats = useMemo(() => {
    const active = sessions.filter((s) => s.connectionState === 'active').length;
    const idle = sessions.filter((s) => s.connectionState === 'idle').length;
    const lagging = sessions.filter((s) => s.revisionLag > 0).length;
    const totalReads = sessions.reduce((acc, s) => acc + s.readsDelivered, 0);
    const totalWrites = sessions.reduce((acc, s) => acc + s.writesCommitted, 0);
    return { active, idle, lagging, totalReads, totalWrites };
  }, [sessions]);

  const columns = useMemo(
    () => [
      columnHelper.accessor('agentName', {
        header: 'Agent & Session',
        cell: (info) => {
          const s = info.row.original;
          return (
            <div>
              <div className="flex items-center gap-1.5">
                <Bot className="h-3.5 w-3.5 shrink-0 text-accent" />
                <span className="font-mono font-semibold text-fg group-hover:text-accent">
                  {s.agentName}
                </span>
              </div>
              <div className="mt-0.5 font-mono text-2xs text-fg-muted">
                {s.id} · {s.runtimeRole}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor('parentClientName', {
        header: 'Parent Client',
        cell: (info) => {
          const s = info.row.original;
          const targetUrl = s.parentClientId
            ? `/clients?client=${encodeURIComponent(s.parentClientId)}`
            : `/clients?q=${encodeURIComponent(s.parentClientName)}`;
          return (
            <div>
              <Link
                to={targetUrl}
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1 font-mono text-xs text-fg hover:text-accent"
              >
                <MonitorSmartphone className="h-3 w-3 text-fg-muted" />
                {s.parentClientName}
              </Link>
              <div className="font-mono text-2xs text-fg-muted">#{s.parentClientHash}</div>
            </div>
          );
        },
      }),
      columnHelper.accessor('model', {
        header: 'Runtime / Model',
        cell: (info) => {
          const s = info.row.original;
          return (
            <div>
              <div className="font-mono text-xs text-fg">{s.model ?? 'unspecified'}</div>
              <div className="text-2xs text-fg-secondary">
                {s.provider ?? 'Model-agnostic / Custom'}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor('currentStack', {
        header: 'Active Stack Context',
        cell: (info) => {
          const s = info.row.original;
          if (!s.currentHouse || !s.currentStack) {
            return <span className="font-mono text-2xs text-fg-muted">unsubscribed</span>;
          }
          return (
            <div>
              <Link
                to={`/houses/${encodeURIComponent(s.currentHouse)}/stacks/${encodeURIComponent(s.currentStack)}`}
                onClick={(e) => e.stopPropagation()}
                className="font-mono text-xs text-fg hover:text-accent"
              >
                /H&#123;{s.currentHouse}&#125;/S&#123;{s.currentStack}&#125;
              </Link>
              <div className="font-mono text-2xs text-fg-muted">
                {s.subscriptions.length} subscription
                {s.subscriptions.length === 1 ? '' : 's'}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor('connectionState', {
        header: 'Session & Last Seen',
        cell: (info) => {
          const s = info.row.original;
          return (
            <div>
              <StatusDot
                tone={
                  s.connectionState === 'active'
                    ? 'success'
                    : s.connectionState === 'idle'
                      ? 'warning'
                      : 'neutral'
                }
                pulse={s.connectionState === 'active'}
                label={s.connectionState}
              />
              <div
                className="mt-0.5 font-mono text-2xs text-fg-muted"
                title={formatShortDate(s.lastActivityAt)}
              >
                {formatRelativeTime(s.lastActivityAt)}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor('readsDelivered', {
        header: 'Delivered I/O',
        cell: (info) => {
          const s = info.row.original;
          return (
            <div className="font-mono text-xs tabular-nums">
              <span className="text-fg" title="Chips delivered/read by agent">
                {s.readsDelivered}R
              </span>
              <span className="mx-1 text-fg-muted">/</span>
              <span className="text-fg" title="Chip revisions/proposals written by agent">
                {s.writesCommitted}W
              </span>
              {s.conflictsTriggered > 0 && (
                <span className="ml-1.5 text-2xs text-status-warning">
                  ({s.conflictsTriggered} cf)
                </span>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor('lastSyncedRevisionId', {
        header: 'Sync State',
        cell: (info) => {
          const s = info.row.original;
          return (
            <div className="font-mono text-2xs">
              <div className="text-fg">{s.lastSyncedRevisionId ?? '—'}</div>
              {s.revisionLag === 0 ? (
                <span className="text-status-success">in sync</span>
              ) : (
                <span className="text-status-warning">-{s.revisionLag} rev lag</span>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor('permissionMode', {
        header: 'Permissions',
        cell: (info) => {
          const val = info.getValue();
          return (
            <div className="flex items-center justify-between gap-2">
              <Badge
                variant={
                  val === 'direct-write' ? 'accent' : val === 'propose-write' ? 'neutral' : 'mono'
                }
              >
                {val}
              </Badge>
              <ChevronRight className="h-4 w-4 text-fg-muted" aria-hidden />
            </div>
          );
        },
      }),
    ],
    [],
  );

  const table = useReactTable({
    data: filteredSessions,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const groupedByContext = useMemo(() => {
    const map = new Map<string, AgentSession[]>();
    for (const s of filteredSessions) {
      const key =
        s.currentHouse && s.currentStack
          ? `/H{${s.currentHouse}}/S{${s.currentStack}}`
          : 'Unassigned Context';
      const arr = map.get(key) ?? [];
      arr.push(s);
      map.set(key, arr);
    }
    return Array.from(map.entries()).sort((a, b) => b[1].length - a[1].length);
  }, [filteredSessions]);

  const parsedLastAddress = inspectedAgent?.lastAccessedAddress
    ? parseHsciAddress(inspectedAgent.lastAccessedAddress)
    : null;
  const lastAddressRoute =
    parsedLastAddress?.house && parsedLastAddress?.stack && parsedLastAddress?.chip
      ? `/houses/${encodeURIComponent(parsedLastAddress.house)}/stacks/${encodeURIComponent(parsedLastAddress.stack)}/chips/${encodeURIComponent(parsedLastAddress.chip)}`
      : null;

  return (
    <div className="space-y-5">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            <span>Agents</span>
            {!isLoading && sessions.length > 0 && (
              <Badge variant="neutral">
                {stats.active} active · {sessions.length} total sessions
              </Badge>
            )}
          </span>
        }
        description="Model-agnostic concurrent AI agent sessions attached through enrolled HSC clients and subscribed to versioned Brain Sync Stack contexts."
        actions={
          clients.length > 0 ? (
            <Button variant="secondary" onClick={() => navigate('/clients')}>
              <MonitorSmartphone className="h-3.5 w-3.5 text-fg-secondary" />
              View host clients ({clients.length})
            </Button>
          ) : sessions.length > 0 ? (
            <Button variant="primary" onClick={() => openConnectModal()}>
              <Terminal className="h-3.5 w-3.5" />
              Connect host client
            </Button>
          ) : undefined
        }
      />

      {!isLoading && sessions.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <MetricTile
              label="Active"
              value={stats.active}
              tone={stats.active > 0 ? 'success' : 'default'}
              detail="Live I/O sessions"
            />
            <MetricTile label="Idle" value={stats.idle} detail="Connected, awaiting work" />
            <MetricTile
              label="Revision Lag"
              value={stats.lagging}
              tone={stats.lagging > 0 ? 'warning' : 'default'}
              detail="Behind Stack HEAD"
            />
            <MetricTile
              label="Reads Delivered"
              value={stats.totalReads}
              detail="Index (/I) payloads read"
            />
            <MetricTile
              label="Writes Committed"
              value={stats.totalWrites}
              detail="Revisions & proposals"
            />
          </div>

          {/* Epistemic Provenance Notice */}
          <div className="flex items-center gap-2 rounded border border-border bg-bg-subtle px-3 py-2 text-2xs text-fg-secondary">
            <Info className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
            <span>
              <strong className="text-fg">Delivery vs. comprehension:</strong> Read counters record
              Index payloads delivered over Brain Sync or <code className="font-mono">hsc read</code>
              . HSC never claims semantic agent comprehension solely from payload delivery.
            </span>
          </div>

          <Toolbar>
            <div className="flex min-w-[240px] flex-1 flex-wrap items-center gap-2">
              <SearchInput
                enableSlashShortcut
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onClear={() => setSearch('')}
                placeholder="Filter by agent, model, parent client, stack…"
                aria-label="Filter agent sessions"
              />

              <Select
                aria-label="Filter by House"
                mono
                value={houseFilter}
                onChange={(e) => setHouseFilter(e.target.value)}
              >
                <option value="all">All Houses</option>
                {availableHouses.map((h) => (
                  <option key={h} value={h}>
                    /H&#123;{h}&#125;
                  </option>
                ))}
              </Select>

              <Select
                aria-label="Filter by permission mode"
                value={permFilter}
                onChange={(e) => setPermFilter(e.target.value as AgentPermissionMode | 'all')}
              >
                <option value="all">All permission modes</option>
                <option value="read-only">read-only</option>
                <option value="propose-write">propose-write</option>
                <option value="direct-write">direct-write</option>
              </Select>

              <Segmented<AgentConnectionState | 'all'>
                label="Filter agent sessions by state"
                value={stateFilter}
                onChange={setStateFilter}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'active', label: 'Active' },
                  { value: 'idle', label: 'Idle' },
                  { value: 'disconnected', label: 'Disconnected' },
                ]}
              />
            </div>

            <Segmented<'table' | 'grouped'>
              label="Agents layout mode"
              value={layoutMode}
              onChange={setLayoutMode}
              options={[
                {
                  value: 'table',
                  label: (
                    <>
                      <LayoutList className="h-3.5 w-3.5" />
                      <span>Table ({filteredSessions.length})</span>
                    </>
                  ),
                },
                {
                  value: 'grouped',
                  label: (
                    <>
                      <FolderTree className="h-3.5 w-3.5" />
                      <span>By Stack</span>
                    </>
                  ),
                },
              ]}
            />
          </Toolbar>
        </>
      )}

      {error ? (
        <ApiErrorBanner error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <SkeletonRows rows={4} />
      ) : sessions.length === 0 ? (
        <EmptyState
          icon={Bot}
          title="No AI agent sessions registered yet"
          description={
            clients.length === 0
              ? 'AI agents (Claude Code, OpenCode, Cursor, Antigravity, or custom runtimes) connect through an enrolled HSC client workstation or server. Pair your first HSC client to start bridging local agents.'
              : `${clients.length} HSC client${clients.length === 1 ? ' is' : 's are'} already registered on this instance. Start the local MCP bridge or subscribe an agent runtime from a paired machine:`
          }
          actions={
            clients.length === 0 ? (
              <Button variant="primary" onClick={() => openConnectModal()}>
                <Terminal className="h-3.5 w-3.5" />
                Connect first HSC client
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => navigate('/clients')}>
                <MonitorSmartphone className="h-3.5 w-3.5" />
                Inspect paired clients ({clients.length})
              </Button>
            )
          }
        >
          <div className="space-y-1.5 rounded border border-border bg-bg-surface p-3 text-2xs text-fg-secondary">
            <div className="font-medium text-fg">
              Client → Agent relationship in HSC
            </div>
            <p>
              One workstation client (<code className="font-mono text-fg">#ClientHash</code>) can
              multiplex 32+ concurrent local and WSL agent sessions without separate authentications:
            </p>
            <CopyCodeRow prefix="$" code="hsc mcp serve" />
          </div>
        </EmptyState>
      ) : filteredSessions.length === 0 ? (
        <EmptyState
          icon={Bot}
          title="No agent sessions match the active filters"
          description="Clear or adjust your search query, House, permission mode, or state filter."
          actions={
            <Button
              variant="secondary"
              onClick={() => {
                setSearch('');
                setStateFilter('all');
                setHouseFilter('all');
                setPermFilter('all');
              }}
            >
              Reset filters
            </Button>
          }
        />
      ) : layoutMode === 'table' ? (
        <Card>
          <div className="overflow-x-auto">
            <table className="hsc-table">
              <thead>
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    {hg.headers.map((header) => (
                      <th
                        key={header.id}
                        onClick={header.column.getToggleSortingHandler()}
                        className="cursor-pointer select-none whitespace-nowrap hover:text-fg"
                      >
                        <span className="inline-flex items-center gap-1">
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          <ArrowUpDown className="h-2.5 w-2.5 opacity-45" />
                        </span>
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    {...makeRowKeyboardProps(() => openAgentDrawer(row.original))}
                    className={`group ${
                      row.original.connectionState === 'disconnected' ? 'opacity-75' : ''
                    }`}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {groupedByContext.map(([contextAddr, groupSessions]) => (
            <Card key={contextAddr}>
              <div className="flex items-center justify-between border-b border-border bg-bg-surface px-3.5 py-2.5">
                <span className="font-mono text-xs font-semibold text-fg">{contextAddr}</span>
                <Badge variant="mono">{groupSessions.length} agents</Badge>
              </div>
              <div className="divide-y divide-border">
                {groupSessions.map((ag) => (
                  <button
                    key={ag.id}
                    type="button"
                    onClick={() => openAgentDrawer(ag)}
                    className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-bg-hover"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-mono">
                        <StatusDot
                          tone={
                            ag.connectionState === 'active'
                              ? 'success'
                              : ag.connectionState === 'idle'
                                ? 'warning'
                                : 'neutral'
                          }
                          pulse={ag.connectionState === 'active'}
                        />
                        <span className="truncate font-medium text-fg">{ag.agentName}</span>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-2xs text-fg-secondary">
                        via {ag.parentClientName} (#{ag.parentClientHash}) · {ag.model ?? 'custom'}
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono text-2xs tabular-nums text-fg-secondary">
                      <div>
                        {ag.readsDelivered}R / {ag.writesCommitted}W
                      </div>
                      <div>{ag.permissionMode}</div>
                    </div>
                  </button>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Agent Session Detail Drawer */}
      <Drawer
        open={Boolean(inspectedAgent)}
        onClose={closeAgentDrawer}
        title={
          inspectedAgent ? (
            <span className="font-mono">{inspectedAgent.agentName}</span>
          ) : (
            'Agent Session'
          )
        }
        badge={
          inspectedAgent ? (
            <Badge variant="accent">{inspectedAgent.permissionMode}</Badge>
          ) : undefined
        }
        subtitle={
          inspectedAgent
            ? `${inspectedAgent.runtimeRole} · ${inspectedAgent.provider ?? 'Model-agnostic'} (${inspectedAgent.model ?? 'unspecified'})`
            : undefined
        }
      >
        {inspectedAgent && (
          <div className="space-y-5 text-xs">
            {/* Parent Client Relationship Card */}
            <div className="space-y-2">
              <h3 className="text-2xs font-semibold uppercase tracking-wider text-fg-secondary">
                Host Client Relationship
              </h3>
              <Link
                to={
                  inspectedAgent.parentClientId
                    ? `/clients?client=${encodeURIComponent(inspectedAgent.parentClientId)}`
                    : `/clients?q=${encodeURIComponent(inspectedAgent.parentClientName)}`
                }
                onClick={closeAgentDrawer}
                className="flex items-center justify-between gap-3 rounded border border-border bg-bg-surface p-3 transition-colors hover:border-accent"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <MonitorSmartphone className="h-4 w-4 shrink-0 text-fg-secondary" />
                    <span className="truncate font-mono font-semibold text-fg">
                      {inspectedAgent.parentClientName}
                    </span>
                    <Badge variant="mono">#{inspectedAgent.parentClientHash}</Badge>
                  </div>
                  <div className="mt-0.5 font-mono text-2xs text-fg-secondary">
                    {parentClientForInspected
                      ? `${parentClientForInspected.os} (${parentClientForInspected.arch}) · ${parentClientForInspected.connectionState} · ${parentClientForInspected.syncState}`
                      : 'Inspect parent client connection and local cache state'}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-fg-muted" />
              </Link>
            </div>

            {/* Session State & Sync Counters */}
            <div className="space-y-2">
              <h3 className="text-2xs font-semibold uppercase tracking-wider text-fg-secondary">
                Delivered Knowledge I/O
              </h3>
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded border border-border bg-bg-elevated p-2.5">
                  <div className="font-mono text-base font-semibold tabular-nums text-fg">
                    {inspectedAgent.readsDelivered}
                  </div>
                  <div className="text-2xs text-fg-secondary">Index Reads</div>
                </div>
                <div className="rounded border border-border bg-bg-elevated p-2.5">
                  <div className="font-mono text-base font-semibold tabular-nums text-fg">
                    {inspectedAgent.writesCommitted}
                  </div>
                  <div className="text-2xs text-fg-secondary">Revisions Written</div>
                </div>
                <div className="rounded border border-border bg-bg-elevated p-2.5">
                  <div
                    className={`font-mono text-base font-semibold tabular-nums ${
                      inspectedAgent.conflictsTriggered > 0 ? 'text-status-warning' : 'text-fg'
                    }`}
                  >
                    {inspectedAgent.conflictsTriggered}
                  </div>
                  <div className="text-2xs text-fg-secondary">Conflicts Branched</div>
                </div>
              </div>
            </div>

            {/* Session Telemetry */}
            <div className="space-y-2">
              <h3 className="text-2xs font-semibold uppercase tracking-wider text-fg-secondary">
                Session &amp; Revision Sync
              </h3>
              <dl className="divide-y divide-border rounded border border-border bg-bg-elevated px-3.5 py-1 font-mono text-2xs">
                <div className="flex items-center justify-between py-2">
                  <dt className="font-sans text-fg-secondary">Session ID</dt>
                  <dd className="flex items-center gap-1 text-fg">
                    <span>{inspectedAgent.id}</span>
                    <CopyButton value={inspectedAgent.id} />
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="font-sans text-fg-secondary">Session State</dt>
                  <dd>
                    <StatusDot
                      tone={
                        inspectedAgent.connectionState === 'active'
                          ? 'success'
                          : inspectedAgent.connectionState === 'idle'
                            ? 'warning'
                            : 'neutral'
                      }
                      pulse={inspectedAgent.connectionState === 'active'}
                      label={inspectedAgent.connectionState}
                    />
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="font-sans text-fg-secondary">Last Synced Revision</dt>
                  <dd className="text-fg">
                    {inspectedAgent.lastSyncedRevisionId ?? '—'}{' '}
                    {inspectedAgent.revisionLag === 0 ? (
                      <span className="text-status-success">(in sync)</span>
                    ) : (
                      <span className="text-status-warning">
                        (-{inspectedAgent.revisionLag} lag)
                      </span>
                    )}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="font-sans text-fg-secondary">Last Activity</dt>
                  <dd className="text-fg">{formatShortDate(inspectedAgent.lastActivityAt)}</dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="font-sans text-fg-secondary">Started At</dt>
                  <dd className="text-fg">{formatShortDate(inspectedAgent.startedAt)}</dd>
                </div>
              </dl>
            </div>

            {inspectedAgent.lastAccessedAddress && (
              <div className="space-y-1.5">
                <h3 className="text-2xs font-semibold uppercase tracking-wider text-fg-secondary">
                  Last Accessed HSCI Address
                </h3>
                <div className="flex items-center justify-between gap-2 rounded border border-border bg-bg-surface px-3 py-2 font-mono text-2xs">
                  {lastAddressRoute ? (
                    <Link
                      to={lastAddressRoute}
                      onClick={closeAgentDrawer}
                      className="flex min-w-0 items-center gap-1.5 truncate text-accent hover:underline"
                    >
                      <Cpu className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{inspectedAgent.lastAccessedAddress}</span>
                    </Link>
                  ) : (
                    <span className="truncate text-fg">{inspectedAgent.lastAccessedAddress}</span>
                  )}
                  <CopyButton value={inspectedAgent.lastAccessedAddress} />
                </div>
              </div>
            )}

            {/* Active Brain Sync Subscriptions */}
            <div className="space-y-1.5">
              <h3 className="text-2xs font-semibold uppercase tracking-wider text-fg-secondary">
                Active Brain Sync Subscriptions ({inspectedAgent.subscriptions.length})
              </h3>
              {inspectedAgent.subscriptions.length === 0 ? (
                <p className="text-2xs text-fg-muted">No active Stack subscriptions.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {inspectedAgent.subscriptions.map((sub) => {
                    const parsed = parseHsciAddress(sub);
                    const route =
                      parsed?.house && parsed?.stack
                        ? `/houses/${encodeURIComponent(parsed.house)}/stacks/${encodeURIComponent(parsed.stack)}`
                        : null;
                    return route ? (
                      <Link
                        key={sub}
                        to={route}
                        onClick={closeAgentDrawer}
                        className="rounded border border-border bg-bg-surface px-2 py-0.5 font-mono text-2xs text-fg hover:border-accent hover:text-accent"
                      >
                        {sub}
                      </Link>
                    ) : (
                      <Badge key={sub} variant="mono">
                        {sub}
                      </Badge>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Assigned Scopes */}
            <div className="space-y-1.5">
              <h3 className="text-2xs font-semibold uppercase tracking-wider text-fg-secondary">
                Assigned Scopes
              </h3>
              {inspectedAgent.assignedScopes.length === 0 ? (
                <p className="text-2xs text-fg-muted">
                  Inherits scope ceiling from parent client #{inspectedAgent.parentClientHash}.
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  {inspectedAgent.assignedScopes.map((sc) => (
                    <Badge key={`${sc.scope}:${sc.access}`} variant="mono">
                      {sc.scope}:{sc.access}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
