import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import {
  Monitor,
  MonitorSmartphone,
  Terminal,
  Server,
  GitBranch,
  KeyRound,
  Pencil,
  Trash2,
  Plus,
  Bot,
  ArrowUpDown,
  Smartphone,
  ChevronRight,
} from 'lucide-react';
import type { ClientKind, HscClient } from '../domain/types';
import { useHscApi } from '../state/ApiContext';
import { useShellActions } from '../components/shell/AppShell';
import { formatRelativeTime, formatShortDate } from '../lib/format';
import { Badge, StatusDot } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { CopyButton } from '../components/ui/CopyButton';
import { Modal } from '../components/ui/Modal';
import { Drawer } from '../components/ui/Drawer';
import { ApiErrorBanner } from '../components/ui/ApiErrorBanner';
import { Field, Input, SearchInput, Select } from '../components/ui/Field';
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

const KIND_LABELS: Record<ClientKind, string> = {
  desktop: 'Desktop',
  cli: 'CLI',
  'headless-server': 'Headless Server',
  cicd: 'CI/CD',
  'service-account': 'Service Account',
};

function ClientKindIcon({ kind }: { kind: ClientKind }) {
  switch (kind) {
    case 'desktop':
      return <Monitor className="h-3.5 w-3.5 shrink-0 text-fg-secondary" />;
    case 'cli':
      return <Terminal className="h-3.5 w-3.5 shrink-0 text-fg-secondary" />;
    case 'headless-server':
      return <Server className="h-3.5 w-3.5 shrink-0 text-fg-secondary" />;
    case 'cicd':
      return <GitBranch className="h-3.5 w-3.5 shrink-0 text-fg-secondary" />;
    case 'service-account':
      return <KeyRound className="h-3.5 w-3.5 shrink-0 text-fg-secondary" />;
  }
}

function SyncStateBadge({ client }: { client: HscClient }) {
  switch (client.syncState) {
    case 'synced':
      return <Badge variant="success">Synced (3s)</Badge>;
    case 'syncing':
      return <Badge variant="accent">Delta syncing</Badge>;
    case 'conflict-pending':
      return <Badge variant="warning">Conflict pending</Badge>;
    case 'offline-queued':
      return <Badge variant="warning">Offline queue ({client.queuedOfflineChanges})</Badge>;
    case 'idle':
    default:
      return <Badge variant="neutral">Idle</Badge>;
  }
}

const columnHelper = createColumnHelper<HscClient>();

export function ClientsView() {
  const { api } = useHscApi();
  const { openConnectModal } = useShellActions();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useState(searchParams.get('q') ?? '');
  const [kindFilter, setKindFilter] = useState<ClientKind | 'all'>('all');
  const [connFilter, setConnFilter] = useState<'all' | 'connected' | 'disconnected'>('all');
  const [sorting, setSorting] = useState<SortingState>([]);

  const [selectedClientId, setSelectedClientId] = useState<string | null>(
    searchParams.get('client'),
  );
  const [renameTarget, setRenameTarget] = useState<HscClient | null>(null);
  const [newName, setNewName] = useState('');
  const [revokeTarget, setRevokeTarget] = useState<HscClient | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const paramId = searchParams.get('client');
    if (paramId) setSelectedClientId(paramId);
    const paramQ = searchParams.get('q');
    if (paramQ !== null) setSearch(paramQ);
  }, [searchParams]);

  const {
    data: clients = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['clients'],
    queryFn: () => api.listClients(),
  });

  const { data: agentSessions = [] } = useQuery({
    queryKey: ['agents'],
    queryFn: async () => {
      try {
        return await api.listAgentSessions();
      } catch {
        return [];
      }
    },
  });

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) ?? null,
    [clients, selectedClientId],
  );

  const attachedAgentsForSelected = useMemo(() => {
    if (!selectedClient) return [];
    return agentSessions.filter(
      (a) =>
        a.parentClientId === selectedClient.id ||
        a.parentClientHash === selectedClient.clientHash,
    );
  }, [agentSessions, selectedClient]);

  const closeDetailDrawer = () => {
    setSelectedClientId(null);
    if (searchParams.has('client')) {
      const next = new URLSearchParams(searchParams);
      next.delete('client');
      setSearchParams(next, { replace: true });
    }
  };

  const openDetailDrawer = (client: HscClient) => {
    setSelectedClientId(client.id);
    const next = new URLSearchParams(searchParams);
    next.set('client', client.id);
    setSearchParams(next, { replace: true });
  };

  const renameMutation = useMutation({
    mutationFn: () => {
      if (!renameTarget) throw new Error('No client selected');
      return api.renameClient(renameTarget.id, newName.trim());
    },
    onSuccess: () => {
      setRenameTarget(null);
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['clients'] });
      void queryClient.invalidateQueries({ queryKey: ['agents'] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Rename failed.'),
  });

  const revokeMutation = useMutation({
    mutationFn: () => {
      if (!revokeTarget) throw new Error('No client selected');
      return api.revokeClient(revokeTarget.id);
    },
    onSuccess: () => {
      if (selectedClientId === revokeTarget?.id) {
        closeDetailDrawer();
      }
      setRevokeTarget(null);
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['clients'] });
      void queryClient.invalidateQueries({ queryKey: ['agents'] });
      void queryClient.invalidateQueries({ queryKey: ['instance-status'] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Revocation failed.'),
  });

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (kindFilter !== 'all' && c.kind !== kindFilter) return false;
      if (connFilter === 'connected' && c.connectionState !== 'connected') return false;
      if (connFilter === 'disconnected' && c.connectionState === 'connected') return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.clientHash.toLowerCase().includes(q) ||
        c.identity.toLowerCase().includes(q) ||
        c.os.toLowerCase().includes(q) ||
        c.arch.toLowerCase().includes(q) ||
        c.clientVersion.toLowerCase().includes(q) ||
        c.endpointAddress.toLowerCase().includes(q)
      );
    });
  }, [clients, search, kindFilter, connFilter]);

  const stats = useMemo(() => {
    const connected = clients.filter((c) => c.connectionState === 'connected').length;
    const synced = clients.filter((c) => c.syncState === 'synced').length;
    const attention = clients.filter(
      (c) =>
        c.syncState === 'offline-queued' ||
        c.syncState === 'conflict-pending' ||
        c.connectionState === 'reconnecting',
    ).length;
    const totalAgents = clients.reduce((acc, c) => acc + c.connectedAgentsCount, 0);
    return { connected, synced, attention, totalAgents };
  }, [clients]);

  const columns = useMemo(
    () => [
      columnHelper.accessor('name', {
        header: 'Client & #ClientHash',
        cell: (info) => {
          const c = info.row.original;
          return (
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <ClientKindIcon kind={c.kind} />
                <span className="font-mono font-semibold text-fg group-hover:text-accent">
                  {c.name}
                </span>
                <Badge variant="mono" title="RFC-0001 §4 ClientHash for conflict attribution">
                  #{c.clientHash}
                </Badge>
                <CopyButton value={c.clientHash} />
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-2xs text-fg-secondary">
                <span>{KIND_LABELS[c.kind]}</span>
                <span>·</span>
                <span>{c.endpointAddress || '—'}</span>
                <span>·</span>
                <span>@{c.identity}</span>
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor('os', {
        header: 'Platform & Version',
        cell: (info) => {
          const c = info.row.original;
          return (
            <div>
              <div className="font-medium text-fg">
                {c.os || 'Unknown'} {c.arch ? `(${c.arch})` : ''}
              </div>
              <div className="font-mono text-2xs text-fg-secondary">
                hsc {c.clientVersion || '—'}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor('connectionState', {
        header: 'Connection & Last Seen',
        cell: (info) => {
          const c = info.row.original;
          const tone =
            c.connectionState === 'connected'
              ? 'success'
              : c.connectionState === 'reconnecting'
                ? 'warning'
                : 'neutral';
          const label =
            c.connectionState === 'connected'
              ? 'Connected'
              : c.connectionState === 'reconnecting'
                ? 'Reconnecting'
                : 'Disconnected';
          return (
            <div>
              <StatusDot tone={tone} pulse={c.connectionState === 'connected'} label={label} />
              <div
                className="mt-0.5 font-mono text-2xs text-fg-muted"
                title={formatShortDate(c.lastSeenAt)}
              >
                {c.connectionState === 'connected' ? 'seen ' : 'last seen '}
                {formatRelativeTime(c.lastSeenAt)}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor('syncState', {
        header: 'Brain Sync Context',
        cell: (info) => {
          const c = info.row.original;
          return (
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <SyncStateBadge client={c} />
                {c.connectionState === 'connected' && c.lastSyncLatencyMs !== null && (
                  <span className="font-mono text-2xs text-fg-muted">{c.lastSyncLatencyMs}ms</span>
                )}
              </div>
              {c.activeContext ? (
                <Link
                  to={`/houses/${encodeURIComponent(c.activeContext.houseAlias)}/stacks/${encodeURIComponent(c.activeContext.stackAlias)}`}
                  onClick={(e) => e.stopPropagation()}
                  className="block font-mono text-2xs text-fg-secondary hover:text-accent"
                >
                  /H&#123;{c.activeContext.houseAlias}&#125;/S&#123;
                  {c.activeContext.stackAlias}&#125;
                </Link>
              ) : (
                <span className="block font-mono text-2xs text-fg-muted">no active watch</span>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor('connectedAgentsCount', {
        header: 'Agents',
        cell: (info) => {
          const c = info.row.original;
          return c.connectedAgentsCount > 0 ? (
            <Link
              to={`/agents?q=${encodeURIComponent(c.name)}`}
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1 rounded border border-border bg-bg-surface px-2 py-0.5 font-mono text-2xs text-fg hover:border-accent hover:text-accent"
            >
              <Bot className="h-3 w-3 text-accent" />
              {c.connectedAgentsCount}
            </Link>
          ) : (
            <span className="font-mono text-2xs text-fg-muted">0</span>
          );
        },
      }),
      columnHelper.display({
        id: 'actions',
        header: '',
        cell: (info) => {
          const c = info.row.original;
          return (
            <div
              className="flex items-center justify-end gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              <Button
                size="xs"
                variant="ghost"
                title={`Rename ${c.name}`}
                aria-label={`Rename ${c.name}`}
                onClick={() => {
                  setActionError(null);
                  setRenameTarget(c);
                  setNewName(c.name);
                }}
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="xs"
                variant="ghost"
                title={`Revoke ${c.name}`}
                aria-label={`Revoke ${c.name}`}
                onClick={() => {
                  setActionError(null);
                  setRevokeTarget(c);
                }}
              >
                <Trash2 className="h-3.5 w-3.5 text-status-error" />
              </Button>
              <ChevronRight className="h-4 w-4 text-fg-muted" aria-hidden />
            </div>
          );
        },
      }),
    ],
    [],
  );

  const table = useReactTable({
    data: filteredClients,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            <span>Clients</span>
            {!isLoading && clients.length > 0 && (
              <Badge variant="neutral">
                {stats.connected} connected / {clients.length} registered
              </Badge>
            )}
          </span>
        }
        description="Enrolled workstations, Windows desktop services, CLI hosts, headless servers, and CI runners paired with this HSC instance."
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate('/device')}>
              <Smartphone className="h-3.5 w-3.5 text-fg-secondary" />
              Approve device code
            </Button>
            {(isLoading || clients.length > 0) && (
              <Button variant="primary" onClick={() => openConnectModal()}>
                <Plus className="h-3.5 w-3.5" />
                Connect client
              </Button>
            )}
          </>
        }
      />

      {/* Fleet Summary Strip (only shown when clients exist) */}
      {!isLoading && clients.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricTile
            label="Connected Now"
            value={`${stats.connected} / ${clients.length}`}
            tone={stats.connected > 0 ? 'success' : 'default'}
            detail="Active transport leases"
          />
          <MetricTile
            label="Synced (3s Cadence)"
            value={stats.synced}
            detail="Up-to-date with Stack HEAD"
          />
          <MetricTile
            label="Sync Attention"
            value={stats.attention}
            tone={stats.attention > 0 ? 'warning' : 'default'}
            detail="Offline queue or conflict pending"
          />
          <MetricTile
            label="Attached Agents"
            value={stats.totalAgents}
            to="/agents"
            detail="Concurrent sessions across clients"
          />
        </div>
      )}

      {clients.length > 0 && (
        <Toolbar>
          <div className="flex min-w-[240px] flex-1 flex-wrap items-center gap-2.5">
            <SearchInput
              enableSlashShortcut
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onClear={() => setSearch('')}
              placeholder="Filter name, #ClientHash, identity, OS, IP…"
              aria-label="Search clients"
            />

            <Select
              aria-label="Filter by client type"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as ClientKind | 'all')}
            >
              <option value="all">All client types</option>
              <option value="desktop">Desktop clients</option>
              <option value="cli">CLI clients</option>
              <option value="headless-server">Headless servers</option>
              <option value="cicd">CI/CD systems</option>
              <option value="service-account">Service accounts</option>
            </Select>

            <Segmented<'all' | 'connected' | 'disconnected'>
              label="Filter clients by connection state"
              value={connFilter}
              onChange={setConnFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'connected', label: 'Connected' },
                { value: 'disconnected', label: 'Offline / Reconnecting' },
              ]}
            />
          </div>
        </Toolbar>
      )}

      {error ? (
        <ApiErrorBanner error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <SkeletonRows rows={4} />
      ) : clients.length === 0 ? (
        <EmptyState
          icon={MonitorSmartphone}
          title="No HSC clients registered yet"
          description="Clients are enrolled developer workstations (Windows Desktop / CLI) or headless servers that maintain a local SQLite knowledge cache, synchronize deltas over 3-second Brain Sync WebSockets, and bridge local AI agents."
          actions={
            <>
              <Button variant="secondary" onClick={() => navigate('/device')}>
                <Smartphone className="h-3.5 w-3.5" />
                Enter terminal device code
              </Button>
              <Button variant="primary" onClick={() => openConnectModal()}>
                <Plus className="h-3.5 w-3.5" />
                Connect first client
              </Button>
            </>
          }
        >
          <div className="rounded border border-border bg-bg-surface p-3 font-mono text-2xs text-fg-secondary">
            <div className="font-sans font-medium text-fg">How enrollment works</div>
            <div className="mt-1">
              1. Run <span className="text-fg">hsc connect --server {typeof window !== 'undefined' ? window.location.origin : '<server-url>'}</span> or open HSC Desktop Setup.
            </div>
            <div className="mt-0.5">
              2. Approve the 8-character <span className="text-fg">XXXX-XXXX</span> device code in this console.
            </div>
            <div className="mt-0.5">
              3. The machine receives its permanent <span className="text-fg">#ClientHash</span> for conflict-safe Brain Sync.
            </div>
          </div>
        </EmptyState>
      ) : filteredClients.length === 0 ? (
        <EmptyState
          icon={Monitor}
          title="No clients match the active filters"
          description="Clear or adjust your search query, client type, or connection filter."
          actions={
            <Button
              variant="secondary"
              onClick={() => {
                setSearch('');
                setKindFilter('all');
                setConnFilter('all');
              }}
            >
              Reset filters
            </Button>
          }
        />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="hsc-table">
              <thead>
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    {hg.headers.map((header) => {
                      const canSort = header.column.getCanSort();
                      return (
                        <th
                          key={header.id}
                          onClick={canSort ? header.column.getToggleSortingHandler() : undefined}
                          className={
                            canSort
                              ? 'cursor-pointer select-none whitespace-nowrap hover:text-fg'
                              : 'whitespace-nowrap'
                          }
                        >
                          {header.isPlaceholder ? null : (
                            <span className="inline-flex items-center gap-1">
                              {flexRender(header.column.columnDef.header, header.getContext())}
                              {canSort && <ArrowUpDown className="h-2.5 w-2.5 opacity-45" />}
                            </span>
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    {...makeRowKeyboardProps(() => openDetailDrawer(row.original))}
                    className={`group ${
                      row.original.connectionState === 'disconnected' ? 'opacity-80' : ''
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
      )}

      {/* Client Detail Drawer */}
      <Drawer
        open={Boolean(selectedClient)}
        onClose={closeDetailDrawer}
        title={
          selectedClient ? (
            <span className="font-mono">{selectedClient.name}</span>
          ) : (
            'Client Details'
          )
        }
        badge={
          selectedClient ? (
            <Badge variant="mono">#{selectedClient.clientHash}</Badge>
          ) : undefined
        }
        subtitle={
          selectedClient
            ? `${KIND_LABELS[selectedClient.kind]} · ${selectedClient.os || 'Unknown OS'} ${selectedClient.arch ? `(${selectedClient.arch})` : ''}`
            : undefined
        }
        footer={
          selectedClient ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setActionError(null);
                  setRenameTarget(selectedClient);
                  setNewName(selectedClient.name);
                }}
              >
                <Pencil className="h-3.5 w-3.5" />
                Rename client
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setActionError(null);
                  setRevokeTarget(selectedClient);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Revoke access
              </Button>
            </>
          ) : undefined
        }
      >
        {selectedClient && (
          <div className="space-y-5 text-xs">
            {/* Connection & Brain Sync State */}
            <div className="space-y-2">
              <h3 className="text-2xs font-semibold uppercase tracking-wider text-fg-secondary">
                Connection &amp; Synchronization
              </h3>
              <dl className="grid grid-cols-2 gap-3 rounded border border-border bg-bg-surface p-3.5">
                <div>
                  <dt className="text-2xs text-fg-secondary">Transport State</dt>
                  <dd className="mt-1">
                    <StatusDot
                      tone={
                        selectedClient.connectionState === 'connected'
                          ? 'success'
                          : selectedClient.connectionState === 'reconnecting'
                            ? 'warning'
                            : 'neutral'
                      }
                      pulse={selectedClient.connectionState === 'connected'}
                      label={selectedClient.connectionState}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-2xs text-fg-secondary">Brain Sync Status</dt>
                  <dd className="mt-1">
                    <SyncStateBadge client={selectedClient} />
                  </dd>
                </div>
                <div>
                  <dt className="text-2xs text-fg-secondary">Last Seen</dt>
                  <dd className="mt-0.5 font-mono text-fg">
                    {formatRelativeTime(selectedClient.lastSeenAt)}
                    <span className="block text-2xs text-fg-muted">
                      {formatShortDate(selectedClient.lastSeenAt)}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="text-2xs text-fg-secondary">Sync Latency / Queue</dt>
                  <dd className="mt-0.5 font-mono text-fg">
                    {selectedClient.lastSyncLatencyMs !== null
                      ? `${selectedClient.lastSyncLatencyMs} ms`
                      : '—'}
                    <span className="block text-2xs text-fg-muted">
                      {selectedClient.queuedOfflineChanges} offline queued
                    </span>
                  </dd>
                </div>
                <div className="col-span-2 border-t border-border pt-2">
                  <dt className="text-2xs text-fg-secondary">Subscribed Context &amp; Revision</dt>
                  <dd className="mt-1 flex flex-wrap items-center justify-between gap-2 font-mono">
                    {selectedClient.activeContext ? (
                      <Link
                        to={`/houses/${encodeURIComponent(selectedClient.activeContext.houseAlias)}/stacks/${encodeURIComponent(selectedClient.activeContext.stackAlias)}`}
                        onClick={closeDetailDrawer}
                        className="text-accent hover:underline"
                      >
                        /H&#123;{selectedClient.activeContext.houseAlias}&#125;/S&#123;
                        {selectedClient.activeContext.stackAlias}&#125;
                      </Link>
                    ) : (
                      <span className="text-fg-muted">No active Stack subscription</span>
                    )}
                    <span className="text-2xs text-fg-secondary">
                      rev: {selectedClient.lastSyncedRevisionId ?? '—'}
                    </span>
                  </dd>
                </div>
              </dl>
            </div>

            {/* Platform, Version & Registration Metadata */}
            <div className="space-y-2">
              <h3 className="text-2xs font-semibold uppercase tracking-wider text-fg-secondary">
                Platform &amp; Identity
              </h3>
              <dl className="divide-y divide-border rounded border border-border bg-bg-elevated px-3.5 py-1 font-mono text-2xs">
                <div className="flex items-center justify-between py-2">
                  <dt className="font-sans text-fg-secondary">Client ID</dt>
                  <dd className="flex items-center gap-1 text-fg">
                    <span>{selectedClient.id}</span>
                    <CopyButton value={selectedClient.id} />
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="font-sans text-fg-secondary">Conflict Attribution Hash</dt>
                  <dd className="flex items-center gap-1 text-fg">
                    <span>#{selectedClient.clientHash}</span>
                    <CopyButton value={selectedClient.clientHash} />
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="font-sans text-fg-secondary">Authenticated Principal</dt>
                  <dd className="text-fg">@{selectedClient.identity}</dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="font-sans text-fg-secondary">OS / Architecture</dt>
                  <dd className="text-fg">
                    {selectedClient.os || 'Unknown'} / {selectedClient.arch || '—'}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="font-sans text-fg-secondary">Client Version</dt>
                  <dd className="text-fg">hsc {selectedClient.clientVersion || '—'}</dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="font-sans text-fg-secondary">Endpoint Address</dt>
                  <dd className="text-fg">{selectedClient.endpointAddress || '—'}</dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="font-sans text-fg-secondary">Registered</dt>
                  <dd className="text-fg">{formatShortDate(selectedClient.registeredAt)}</dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="font-sans text-fg-secondary">Credential Expiry</dt>
                  <dd className="text-fg">
                    {selectedClient.keyExpiresAt
                      ? formatShortDate(selectedClient.keyExpiresAt)
                      : 'Permanent (device grant)'}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Attached AI Agent Sessions (Agent-to-Client Relationship) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-2xs font-semibold uppercase tracking-wider text-fg-secondary">
                  Attached AI Agent Sessions ({attachedAgentsForSelected.length})
                </h3>
                <Link
                  to={`/agents?q=${encodeURIComponent(selectedClient.name)}`}
                  onClick={closeDetailDrawer}
                  className="text-2xs text-accent hover:underline"
                >
                  Open in Agents →
                </Link>
              </div>

              {attachedAgentsForSelected.length === 0 ? (
                <div className="rounded border border-border bg-bg-subtle p-3 text-2xs text-fg-secondary">
                  No AI agent sessions are currently attached to{' '}
                  <code className="font-mono text-fg">{selectedClient.name}</code>. Local tools
                  (Claude Code, OpenCode, Cursor, custom runtimes) attach through this client via{' '}
                  <code className="font-mono text-fg">hsc mcp serve</code>.
                </div>
              ) : (
                <div className="divide-y divide-border rounded border border-border bg-bg-elevated">
                  {attachedAgentsForSelected.map((ag) => (
                    <Link
                      key={ag.id}
                      to={`/agents?agent=${encodeURIComponent(ag.id)}`}
                      onClick={closeDetailDrawer}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-bg-hover"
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
                          <span className="truncate font-semibold text-fg">{ag.agentName}</span>
                          <Badge variant="neutral">{ag.permissionMode}</Badge>
                        </div>
                        <div className="mt-0.5 truncate font-mono text-2xs text-fg-secondary">
                          {ag.model ?? 'custom'} ·{' '}
                          {ag.currentHouse && ag.currentStack
                            ? `/H{${ag.currentHouse}}/S{${ag.currentStack}}`
                            : 'unsubscribed'}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-2xs tabular-nums text-fg-secondary">
                        {ag.readsDelivered}R / {ag.writesCommitted}W
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {/* Assigned Scope Permissions */}
            <div className="space-y-2">
              <h3 className="text-2xs font-semibold uppercase tracking-wider text-fg-secondary">
                Assigned HSCI Scope Permissions
              </h3>
              {selectedClient.assignedPermissions.length === 0 ? (
                <p className="text-2xs text-fg-muted">
                  Inherits permissions from authenticated principal @{selectedClient.identity}.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {selectedClient.assignedPermissions.map((p) => (
                    <Badge key={`${p.scope}:${p.access}`} variant="mono">
                      {p.scope}:{p.access}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {/* Rename Modal */}
      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title={`Rename Client ${renameTarget?.name ?? ''}`}
        subtitle="Update the administrative workstation or server alias for this registered HSC client."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newName.trim()) return;
            renameMutation.mutate();
          }}
          className="space-y-4 text-xs"
        >
          <Field label="Client display name" htmlFor="rename-client-input">
            <Input
              id="rename-client-input"
              required
              autoFocus
              mono
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
          </Field>
          {actionError && (
            <div
              role="alert"
              className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error"
            >
              {actionError}
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button variant="secondary" onClick={() => setRenameTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={renameMutation.isPending || !newName.trim()}
            >
              {renameMutation.isPending ? 'Saving…' : 'Save Name'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Revoke Confirmation Modal */}
      <Modal
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        title={`Revoke Client ${revokeTarget?.name ?? ''}?`}
        subtitle="Immediately terminates active Brain Sync WebSocket connections and invalidates this client's credentials."
      >
        <div className="space-y-4 text-xs">
          <div className="space-y-1.5 rounded border border-border bg-bg-surface p-3 text-fg-secondary">
            <p>
              Client <code className="font-mono font-semibold text-fg">{revokeTarget?.name}</code>{' '}
              (hash <code className="font-mono text-fg">#{revokeTarget?.clientHash}</code>) and any
              attached local agent sessions will lose server access immediately.
            </p>
            <p>
              <strong className="text-fg">Non-destructive ledger guarantee:</strong> All committed
              HSCI revisions and preserved conflict variants authored from this client remain intact.
            </p>
          </div>
          {actionError && (
            <div
              role="alert"
              className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error"
            >
              {actionError}
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button variant="secondary" onClick={() => setRevokeTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={revokeMutation.isPending}
              onClick={() => revokeMutation.mutate()}
            >
              {revokeMutation.isPending ? 'Revoking…' : 'Revoke Client Access'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
