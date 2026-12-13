import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import { Bot, Search, Info, ArrowUpDown, LayoutList, FolderTree } from 'lucide-react';
import type { AgentConnectionState, AgentPermissionMode, AgentSession } from '../domain/types';
import { useHscApi } from '../state/ApiContext';
import { formatRelativeTime, formatShortDate } from '../lib/format';
import { Badge, StatusDot } from '../components/ui/Badge';
import { CopyButton } from '../components/ui/CopyButton';
import { Modal } from '../components/ui/Modal';
import { ApiErrorBanner } from '../components/ui/ApiErrorBanner';

const columnHelper = createColumnHelper<AgentSession>();

export function AgentsView() {
  const { api, mode } = useHscApi();
  const [searchParams] = useSearchParams();

  const [search, setSearch] = useState(searchParams.get('q') ?? '');
  const [stateFilter, setStateFilter] = useState<AgentConnectionState | 'all'>('all');
  const [houseFilter, setHouseFilter] = useState<string>('all');
  const [permFilter, setPermFilter] = useState<AgentPermissionMode | 'all'>('all');
  const [layoutMode, setLayoutMode] = useState<'table' | 'grouped'>('table');
  const [sorting, setSorting] = useState<SortingState>([{ id: 'readsDelivered', desc: true }]);
  const [inspectedAgent, setInspectedAgent] = useState<AgentSession | null>(null);

  const {
    data: sessions = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['agents', mode],
    queryFn: () => api.listAgentSessions(),
  });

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
        (s.model && s.model.toLowerCase().includes(q)) ||
        (s.provider && s.provider.toLowerCase().includes(q)) ||
        (s.currentStack && s.currentStack.toLowerCase().includes(q))
      );
    });
  }, [sessions, search, stateFilter, houseFilter, permFilter]);

  const stats = useMemo(() => {
    const active = sessions.filter((s) => s.connectionState === 'active').length;
    const idle = sessions.filter((s) => s.connectionState === 'idle').length;
    const disconnected = sessions.filter((s) => s.connectionState === 'disconnected').length;
    const totalReads = sessions.reduce((acc, s) => acc + s.readsDelivered, 0);
    const totalWrites = sessions.reduce((acc, s) => acc + s.writesCommitted, 0);
    const lagging = sessions.filter((s) => s.revisionLag > 0).length;
    return { active, idle, disconnected, totalReads, totalWrites, lagging };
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
                <Bot className="h-3.5 w-3.5 text-fg-secondary shrink-0" />
                <span className="font-mono font-semibold text-fg">{s.agentName}</span>
              </div>
              <div className="mt-0.5 font-mono text-2xs text-fg-muted">
                {s.id} · {s.runtimeRole}
              </div>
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
      columnHelper.accessor('parentClientName', {
        header: 'Parent Client',
        cell: (info) => {
          const s = info.row.original;
          return (
            <div>
              <Link
                to={`/clients?q=${encodeURIComponent(s.parentClientName)}`}
                onClick={(e) => e.stopPropagation()}
                className="font-mono text-xs text-fg hover:text-accent"
              >
                {s.parentClientName}
              </Link>
              <div className="font-mono text-2xs text-fg-muted">#{s.parentClientHash}</div>
            </div>
          );
        },
      }),
      columnHelper.accessor('currentStack', {
        header: 'Active Context & Subscriptions',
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
                {s.subscriptions.length} subscription{s.subscriptions.length === 1 ? '' : 's'}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor('connectionState', {
        header: 'Session State',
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
              <div className="mt-0.5 font-mono text-2xs text-fg-muted">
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
            <div className="font-mono text-xs">
              <span className="text-fg" title="Chips delivered/read by agent">
                {s.readsDelivered}R
              </span>
              <span className="mx-1 text-fg-muted">/</span>
              <span className="text-fg" title="Chip revisions/proposals written by agent">
                {s.writesCommitted}W
              </span>
              {s.conflictsTriggered > 0 && (
                <span className="ml-1.5 text-status-warning text-2xs">
                  ({s.conflictsTriggered} cf)
                </span>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor('lastSyncedRevisionId', {
        header: 'Synced Rev',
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
            <Badge
              variant={
                val === 'direct-write'
                  ? 'accent'
                  : val === 'propose-write'
                    ? 'neutral'
                    : 'mono'
              }
            >
              {val}
            </Badge>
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

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-semibold tracking-tight text-fg">Agents</h1>
            <Badge variant="mono">
              {stats.active} active · {sessions.length} total sessions
            </Badge>
          </div>
          <p className="mt-0.5 text-xs text-fg-secondary">
            Model-agnostic concurrent agent sessions attached to HSC clients and subscribed to
            Brain Sync Stack contexts.
          </p>
        </div>

        {/* Compact Technical Metrics Strip */}
        <div className="flex flex-wrap items-center gap-2 font-mono text-2xs">
          <span className="rounded border border-border bg-bg-surface px-2.5 py-1">
            Active: <strong className="text-status-success">{stats.active}</strong>
          </span>
          <span className="rounded border border-border bg-bg-surface px-2.5 py-1">
            Idle: <strong className="text-fg">{stats.idle}</strong>
          </span>
          <span className="rounded border border-border bg-bg-surface px-2.5 py-1">
            Disconnected: <strong className="text-fg-secondary">{stats.disconnected}</strong>
          </span>
          <span className="rounded border border-border bg-bg-surface px-2.5 py-1">
            Reads delivered: <strong className="text-fg">{stats.totalReads}</strong>
          </span>
          <span className="rounded border border-border bg-bg-surface px-2.5 py-1">
            Writes: <strong className="text-fg">{stats.totalWrites}</strong>
          </span>
        </div>
      </div>

      {/* Epistemic Provenance Notice (§8.5 requirement) */}
      <div className="flex items-center gap-2 rounded border border-border bg-bg-subtle px-3 py-2 text-2xs text-fg-secondary">
        <Info className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
        <span>
          <strong className="text-fg">Delivery vs. comprehension:</strong> Read counters record
          Index payloads delivered over Brain Sync or <code className="font-mono">hsc read</code>.
          HSC does not assume an agent has semantically understood or applied a Chip solely from
          delivery.
        </span>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-fg-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter 30+ agents by name, model, client, stack..."
              aria-label="Filter agent sessions"
              className="h-8 w-full rounded border border-border bg-bg-elevated pl-8 pr-3 text-xs text-fg placeholder:text-fg-muted focus:border-accent focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by House"
            value={houseFilter}
            onChange={(e) => setHouseFilter(e.target.value)}
            className="h-8 rounded border border-border bg-bg-elevated px-2.5 text-xs text-fg font-mono"
          >
            <option value="all">All Houses</option>
            {availableHouses.map((h) => (
              <option key={h} value={h}>
                /H&#123;{h}&#125;
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by permission mode"
            value={permFilter}
            onChange={(e) => setPermFilter(e.target.value as AgentPermissionMode | 'all')}
            className="h-8 rounded border border-border bg-bg-elevated px-2.5 text-xs text-fg"
          >
            <option value="all">All permission modes</option>
            <option value="read-only">read-only</option>
            <option value="propose-write">propose-write</option>
            <option value="direct-write">direct-write</option>
          </select>

          <div className="inline-flex rounded border border-border bg-bg-surface p-0.5 text-xs">
            {(
              [
                ['all', 'All'],
                ['active', 'Active'],
                ['idle', 'Idle'],
                ['disconnected', 'Disconnected'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStateFilter(key)}
                className={`rounded px-2 py-1 ${
                  stateFilter === key
                    ? 'bg-bg-elevated font-medium text-fg shadow-sm'
                    : 'text-fg-secondary hover:text-fg'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="inline-flex rounded border border-border bg-bg-surface p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setLayoutMode('table')}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 ${
              layoutMode === 'table'
                ? 'bg-bg-elevated font-medium text-fg shadow-sm'
                : 'text-fg-secondary hover:text-fg'
            }`}
          >
            <LayoutList className="h-3.5 w-3.5" />
            Table ({filteredSessions.length})
          </button>
          <button
            type="button"
            onClick={() => setLayoutMode('grouped')}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 ${
              layoutMode === 'grouped'
                ? 'bg-bg-elevated font-medium text-fg shadow-sm'
                : 'text-fg-secondary hover:text-fg'
            }`}
          >
            <FolderTree className="h-3.5 w-3.5" />
            By Stack
          </button>
        </div>
      </div>

      {error ? (
        <ApiErrorBanner error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="rounded-md border border-border bg-bg-elevated p-6 text-center text-xs text-fg-secondary">
          Loading agent sessions...
        </div>
      ) : layoutMode === 'table' ? (
        <div className="overflow-hidden rounded-md border border-border bg-bg-elevated">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                {table.getHeaderGroups().map((hg) => (
                  <tr
                    key={hg.id}
                    className="border-b border-border bg-bg-surface text-2xs font-medium uppercase tracking-wider text-fg-secondary"
                  >
                    {hg.headers.map((header) => (
                      <th
                        key={header.id}
                        onClick={header.column.getToggleSortingHandler()}
                        className="px-3 py-2 whitespace-nowrap cursor-pointer select-none hover:text-fg"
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
              <tbody className="divide-y divide-border">
                {table.getRowModel().rows.length === 0 ? (
                  <tr>
                    <td colSpan={columns.length} className="px-4 py-10 text-center text-fg-secondary">
                      No agent sessions match the current filters.
                    </td>
                  </tr>
                ) : (
                  table.getRowModel().rows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => setInspectedAgent(row.original)}
                      className={`cursor-pointer hover:bg-bg-subtle transition-colors ${
                        row.original.connectionState === 'disconnected' ? 'opacity-75' : ''
                      }`}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="px-3 py-2 align-top">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {groupedByContext.map(([contextAddr, groupSessions]) => (
            <div
              key={contextAddr}
              className="rounded-md border border-border bg-bg-elevated overflow-hidden"
            >
              <div className="flex items-center justify-between border-b border-border bg-bg-surface px-3 py-2">
                <span className="font-mono text-xs font-semibold text-fg">{contextAddr}</span>
                <Badge variant="mono">{groupSessions.length} agents</Badge>
              </div>
              <div className="divide-y divide-border">
                {groupSessions.map((ag) => (
                  <button
                    key={ag.id}
                    type="button"
                    onClick={() => setInspectedAgent(ag)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-bg-subtle"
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
                        />
                        <span className="font-medium text-fg truncate">{ag.agentName}</span>
                      </div>
                      <div className="mt-0.5 text-2xs text-fg-secondary truncate font-mono">
                        {ag.parentClientName} · {ag.model ?? 'custom'}
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono text-2xs text-fg-secondary">
                      <div>
                        {ag.readsDelivered}R / {ag.writesCommitted}W
                      </div>
                      <div>{ag.permissionMode}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Detailed Session Inspection Modal */}
      <Modal
        open={Boolean(inspectedAgent)}
        onClose={() => setInspectedAgent(null)}
        title={inspectedAgent ? `Agent Session: ${inspectedAgent.agentName}` : 'Agent Session'}
        subtitle={inspectedAgent?.runtimeRole}
        maxWidthClass="max-w-xl"
      >
        {inspectedAgent && (
          <div className="space-y-3.5 text-xs">
            <div className="grid grid-cols-2 gap-2.5 rounded border border-border bg-bg-surface p-3 font-mono text-2xs">
              <div>
                <span className="text-fg-muted block">Session ID</span>
                <span className="text-fg font-semibold">{inspectedAgent.id}</span>
                <CopyButton value={inspectedAgent.id} />
              </div>
              <div>
                <span className="text-fg-muted block">Connection State</span>
                <span className="text-fg font-semibold">{inspectedAgent.connectionState}</span>
              </div>
              <div>
                <span className="text-fg-muted block">Parent Client</span>
                <span className="text-fg">
                  {inspectedAgent.parentClientName} (#{inspectedAgent.parentClientHash})
                </span>
              </div>
              <div>
                <span className="text-fg-muted block">Provider / Model</span>
                <span className="text-fg">
                  {inspectedAgent.provider ?? 'Custom'} · {inspectedAgent.model ?? 'unspecified'}
                </span>
              </div>
              <div>
                <span className="text-fg-muted block">Last Synced Revision</span>
                <span className="text-fg">
                  {inspectedAgent.lastSyncedRevisionId ?? '—'} (lag: {inspectedAgent.revisionLag})
                </span>
              </div>
              <div>
                <span className="text-fg-muted block">Session Started</span>
                <span className="text-fg">{formatShortDate(inspectedAgent.startedAt)}</span>
              </div>
            </div>

            <div>
              <div className="font-medium text-fg mb-1">Active Brain Sync Subscriptions</div>
              <div className="flex flex-wrap gap-1.5">
                {inspectedAgent.subscriptions.map((sub) => (
                  <Badge key={sub} variant="mono">
                    {sub}
                  </Badge>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded border border-border bg-bg p-2">
                <div className="font-mono text-sm font-semibold text-fg">
                  {inspectedAgent.readsDelivered}
                </div>
                <div className="text-2xs text-fg-secondary">Index Reads Delivered</div>
              </div>
              <div className="rounded border border-border bg-bg p-2">
                <div className="font-mono text-sm font-semibold text-fg">
                  {inspectedAgent.writesCommitted}
                </div>
                <div className="text-2xs text-fg-secondary">Revisions Written</div>
              </div>
              <div className="rounded border border-border bg-bg p-2">
                <div className="font-mono text-sm font-semibold text-fg">
                  {inspectedAgent.conflictsTriggered}
                </div>
                <div className="text-2xs text-fg-secondary">Conflicts Branched</div>
              </div>
            </div>

            {inspectedAgent.lastAccessedAddress && (
              <div>
                <div className="font-medium text-fg mb-1">Last Accessed HSCI Address</div>
                <div className="flex items-center justify-between rounded border border-border bg-bg-surface px-2.5 py-1.5 font-mono text-2xs">
                  <span className="truncate">{inspectedAgent.lastAccessedAddress}</span>
                  <CopyButton value={inspectedAgent.lastAccessedAddress} />
                </div>
              </div>
            )}

            <div>
              <div className="font-medium text-fg mb-1">Assigned Scopes &amp; Permission Mode</div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="accent">{inspectedAgent.permissionMode}</Badge>
                {inspectedAgent.assignedScopes.map((sc) => (
                  <Badge key={`${sc.scope}:${sc.access}`} variant="mono">
                    {sc.scope}:{sc.access}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
