import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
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
  Terminal,
  Server,
  GitBranch,
  KeyRound,
  Search,
  Pencil,
  Trash2,
  Plus,
} from 'lucide-react';
import type { ClientKind, HscClient } from '../domain/types';
import { useHscApi } from '../state/ApiContext';
import { formatRelativeTime, formatShortDate } from '../lib/format';
import { Badge, StatusDot } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { CopyButton } from '../components/ui/CopyButton';
import { Modal } from '../components/ui/Modal';
import { ApiErrorBanner } from '../components/ui/ApiErrorBanner';
import { ConnectClientModal } from '../components/shell/ConnectClientModal';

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
      return <Monitor className="h-3.5 w-3.5 text-fg-secondary" />;
    case 'cli':
      return <Terminal className="h-3.5 w-3.5 text-fg-secondary" />;
    case 'headless-server':
      return <Server className="h-3.5 w-3.5 text-fg-secondary" />;
    case 'cicd':
      return <GitBranch className="h-3.5 w-3.5 text-fg-secondary" />;
    case 'service-account':
      return <KeyRound className="h-3.5 w-3.5 text-fg-secondary" />;
  }
}

const columnHelper = createColumnHelper<HscClient>();

export function ClientsView() {
  const { api, mode } = useHscApi();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const [search, setSearch] = useState(searchParams.get('q') ?? '');
  const [kindFilter, setKindFilter] = useState<ClientKind | 'all'>('all');
  const [connFilter, setConnFilter] = useState<'all' | 'connected' | 'disconnected'>('all');
  const [sorting, setSorting] = useState<SortingState>([]);

  const [connectOpen, setConnectOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<HscClient | null>(null);
  const [newName, setNewName] = useState('');
  const [revokeTarget, setRevokeTarget] = useState<HscClient | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const {
    data: clients = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['clients', mode],
    queryFn: () => api.listClients(),
  });

  const renameMutation = useMutation({
    mutationFn: () => {
      if (!renameTarget) throw new Error('No client selected');
      return api.renameClient(renameTarget.id, newName);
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
        c.endpointAddress.toLowerCase().includes(q)
      );
    });
  }, [clients, search, kindFilter, connFilter]);

  const columns = useMemo(
    () => [
      columnHelper.accessor('name', {
        header: 'Client & Hash',
        cell: (info) => {
          const c = info.row.original;
          return (
            <div>
              <div className="flex items-center gap-2">
                <ClientKindIcon kind={c.kind} />
                <span className="font-mono font-semibold text-fg">{c.name}</span>
                <Badge variant="mono" title="RFC-0001 §4 ClientHash for conflict attribution">
                  #{c.clientHash}
                </Badge>
                <CopyButton value={c.clientHash} />
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-2xs text-fg-secondary font-mono">
                <span>{KIND_LABELS[c.kind]}</span>
                <span>·</span>
                <span>{c.endpointAddress}</span>
                {c.connectedAgentsCount > 0 && (
                  <>
                    <span>·</span>
                    <Link
                      to={`/agents?q=${encodeURIComponent(c.name)}`}
                      className="text-accent hover:underline"
                    >
                      {c.connectedAgentsCount} active agent{c.connectedAgentsCount === 1 ? '' : 's'}
                    </Link>
                  </>
                )}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor('identity', {
        header: 'Identity & Permissions',
        cell: (info) => {
          const c = info.row.original;
          return (
            <div className="space-y-1">
              <div className="font-mono text-xs text-fg">{c.identity}</div>
              <div className="flex flex-wrap gap-1">
                {c.assignedPermissions.slice(0, 2).map((p) => (
                  <Badge key={`${p.scope}:${p.access}`} variant="neutral">
                    <span className="font-mono text-2xs">
                      {p.scope}:{p.access}
                    </span>
                  </Badge>
                ))}
                {c.assignedPermissions.length > 2 && (
                  <Badge variant="neutral">+{c.assignedPermissions.length - 2}</Badge>
                )}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor('os', {
        header: 'OS & Version',
        cell: (info) => {
          const c = info.row.original;
          return (
            <div>
              <div className="text-fg">{c.os}</div>
              <div className="font-mono text-2xs text-fg-secondary">
                {c.arch} · hsc {c.clientVersion}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor('connectionState', {
        header: 'Connection',
        cell: (info) => {
          const c = info.row.original;
          if (c.connectionState === 'connected') {
            return (
              <div>
                <StatusDot tone="success" pulse label="Connected" />
                <div className="mt-0.5 font-mono text-2xs text-fg-muted">
                  seen {formatRelativeTime(c.lastSeenAt)}
                </div>
              </div>
            );
          }
          if (c.connectionState === 'reconnecting') {
            return (
              <div>
                <StatusDot tone="warning" label="Reconnecting" />
                <div className="mt-0.5 font-mono text-2xs text-fg-muted">
                  seen {formatRelativeTime(c.lastSeenAt)}
                </div>
              </div>
            );
          }
          return (
            <div>
              <StatusDot tone="neutral" label="Disconnected" />
              <div className="mt-0.5 font-mono text-2xs text-fg-muted">
                last seen {formatRelativeTime(c.lastSeenAt)}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor('syncState', {
        header: 'Brain Sync Status',
        cell: (info) => {
          const c = info.row.original;
          return (
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                {c.syncState === 'synced' && <Badge variant="success">Synced (3s)</Badge>}
                {c.syncState === 'syncing' && <Badge variant="accent">Delta syncing</Badge>}
                {c.syncState === 'conflict-pending' && (
                  <Badge variant="warning">Conflict pending</Badge>
                )}
                {c.syncState === 'offline-queued' && (
                  <Badge variant="warning">Offline queue ({c.queuedOfflineChanges})</Badge>
                )}
                {c.syncState === 'idle' && <Badge variant="neutral">Idle</Badge>}
                {c.connectionState === 'connected' && c.lastSyncLatencyMs !== null && (
                  <span className="font-mono text-2xs text-fg-muted">{c.lastSyncLatencyMs}ms</span>
                )}
              </div>
              {c.activeContext ? (
                <Link
                  to={`/houses/${encodeURIComponent(c.activeContext.houseAlias)}/stacks/${encodeURIComponent(c.activeContext.stackAlias)}`}
                  className="block font-mono text-2xs text-fg-secondary hover:text-accent"
                >
                  /H&#123;{c.activeContext.houseAlias}&#125;/S&#123;{c.activeContext.stackAlias}
                  &#125;
                </Link>
              ) : (
                <span className="block font-mono text-2xs text-fg-muted">no active context</span>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor('registeredAt', {
        header: 'Registered',
        cell: (info) => (
          <div className="font-mono text-2xs text-fg-secondary">
            <div>{formatShortDate(info.getValue()).slice(0, 10)}</div>
            {info.row.original.keyExpiresAt ? (
              <div className="text-fg-muted">
                exp {formatShortDate(info.row.original.keyExpiresAt).slice(0, 10)}
              </div>
            ) : (
              <div className="text-fg-muted">no expiry</div>
            )}
          </div>
        ),
      }),
      columnHelper.display({
        id: 'actions',
        header: '',
        cell: (info) => {
          const c = info.row.original;
          return (
            <div className="flex items-center justify-end gap-1">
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

  const connectedCount = clients.filter((c) => c.connectionState === 'connected').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-semibold tracking-tight text-fg">Clients</h1>
            <Badge variant="mono">
              {connectedCount} connected / {clients.length} registered
            </Badge>
          </div>
          <p className="mt-0.5 text-xs text-fg-secondary">
            Workstations, CLI installations, headless servers, CI/CD runners, and service accounts
            authenticated with this HSC server.
          </p>
        </div>

        <Button size="sm" variant="primary" onClick={() => setConnectOpen(true)}>
          <Plus className="h-3.5 w-3.5" />
          Connect Client
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-fg-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, #ClientHash, identity, OS, IP..."
              aria-label="Search clients"
              className="h-8 w-full rounded border border-border bg-bg-elevated pl-8 pr-3 text-xs text-fg placeholder:text-fg-muted focus:border-accent focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by client type"
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as ClientKind | 'all')}
            className="h-8 rounded border border-border bg-bg-elevated px-2.5 text-xs text-fg"
          >
            <option value="all">All client types</option>
            <option value="desktop">Desktop clients</option>
            <option value="cli">CLI clients</option>
            <option value="headless-server">Headless servers</option>
            <option value="cicd">CI/CD systems</option>
            <option value="service-account">Service accounts</option>
          </select>

          <div className="inline-flex rounded border border-border bg-bg-surface p-0.5 text-xs">
            {(
              [
                ['all', 'All'],
                ['connected', 'Connected'],
                ['disconnected', 'Offline / Reconnecting'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setConnFilter(val)}
                className={`rounded px-2.5 py-1 ${
                  connFilter === val
                    ? 'bg-bg-elevated font-medium text-fg shadow-sm'
                    : 'text-fg-secondary hover:text-fg'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error ? (
        <ApiErrorBanner error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="rounded-md border border-border bg-bg-elevated p-6 text-center text-xs text-fg-secondary">
          Loading registered clients...
        </div>
      ) : (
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
                      <th key={header.id} className="px-3.5 py-2.5 whitespace-nowrap">
                        {header.isPlaceholder
                          ? null
                          : flexRender(header.column.columnDef.header, header.getContext())}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody className="divide-y divide-border">
                {table.getRowModel().rows.length === 0 ? (
                  <tr>
                    <td colSpan={columns.length} className="px-4 py-10 text-center text-fg-secondary">
                      No clients match the current filter.
                    </td>
                  </tr>
                ) : (
                  table.getRowModel().rows.map((row) => (
                    <tr
                      key={row.id}
                      className={`hover:bg-bg-subtle transition-colors ${
                        row.original.connectionState === 'disconnected' ? 'opacity-80' : ''
                      }`}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="px-3.5 py-2.5 align-top">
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
      )}

      {/* Rename Modal */}
      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title={`Rename Client ${renameTarget?.name ?? ''}`}
        subtitle="Update the administrative hostname alias for this registered HSC client."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            renameMutation.mutate();
          }}
          className="space-y-3 text-xs"
        >
          <input
            type="text"
            required
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            aria-label="New client name"
            className="h-8 w-full rounded border border-border bg-bg px-2.5 font-mono text-xs text-fg"
          />
          {actionError && (
            <div className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error">
              {actionError}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setRenameTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={renameMutation.isPending}>
              Save Name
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
        <div className="space-y-3 text-xs">
          <p className="text-fg-secondary">
            Client <code className="font-mono text-fg">{revokeTarget?.name}</code> (hash{' '}
            <code className="font-mono text-fg">#{revokeTarget?.clientHash}</code>) will be
            disconnected. Existing committed revisions and preserved conflict variants remain intact
            in the HSCI ledger.
          </p>
          {actionError && (
            <div className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error">
              {actionError}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setRevokeTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={revokeMutation.isPending}
              onClick={() => revokeMutation.mutate()}
            >
              Revoke Client Access
            </Button>
          </div>
        </div>
      </Modal>

      <ConnectClientModal
        open={connectOpen}
        onClose={() => setConnectOpen(false)}
        serverUrl={typeof window !== 'undefined' ? window.location.origin : 'https://hsc.example.com'}
      />
    </div>
  );
}
