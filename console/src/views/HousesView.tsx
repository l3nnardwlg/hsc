import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Plus,
  Search,
  Layers,
  Cpu,
  Bot,
  AlertTriangle,
  ArrowUpDown,
  ChevronRight,
} from 'lucide-react';
import { useHscApi } from '../state/ApiContext';
import { formatHouseAddress, validateHouseAlias, validateStackAlias } from '../lib/hsci';
import { formatRelativeTime } from '../lib/format';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { CopyButton } from '../components/ui/CopyButton';
import { Modal } from '../components/ui/Modal';
import { ApiErrorBanner } from '../components/ui/ApiErrorBanner';

type SortField = 'updated' | 'alias' | 'chips' | 'agents';
type FilterMode = 'all' | 'conflicts' | 'active-agents';

export function HousesView() {
  const { api, mode } = useHscApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortField>('updated');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [createOpen, setCreateOpen] = useState(false);

  const [newAlias, setNewAlias] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [initialStack, setInitialStack] = useState('Core.v1');
  const [formError, setFormError] = useState<string | null>(null);

  const {
    data: houses = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['houses', mode],
    queryFn: () => api.listHouses(),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      api.createHouse({
        alias: newAlias,
        description: newDescription,
        initialStackAlias: initialStack,
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['houses'] });
      void queryClient.invalidateQueries({ queryKey: ['instance-status'] });
      setCreateOpen(false);
      setNewAlias('');
      setNewDescription('');
      setInitialStack('Core.v1');
      setFormError(null);
      navigate(`/houses/${encodeURIComponent(created.alias)}`);
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'Failed to create House.');
    },
  });

  const aliasValidation = useMemo(() => validateHouseAlias(newAlias), [newAlias]);
  const stackValidation = useMemo(() => validateStackAlias(initialStack), [initialStack]);

  const filteredHouses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return houses
      .filter((h) => {
        if (filterMode === 'conflicts' && h.openConflictsCount === 0) return false;
        if (filterMode === 'active-agents' && h.connectedAgentsCount === 0) return false;
        if (!q) return true;
        return (
          h.alias.toLowerCase().includes(q) ||
          h.description.toLowerCase().includes(q) ||
          h.defaultStack.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'alias') return a.alias.localeCompare(b.alias);
        if (sortBy === 'chips') return b.chipCount - a.chipCount;
        if (sortBy === 'agents') return b.connectedAgentsCount - a.connectedAgentsCount;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [houses, search, sortBy, filterMode]);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!aliasValidation.valid) {
      setFormError(aliasValidation.error ?? 'Invalid House alias.');
      return;
    }
    if (!stackValidation.valid) {
      setFormError(stackValidation.error ?? 'Invalid Stack alias.');
      return;
    }
    createMutation.mutate();
  };

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-fg">Houses</h1>
          <p className="mt-0.5 text-xs text-fg-secondary">
            Top-level HSCI knowledge namespaces (<code className="font-mono">/H&#123;house&#125;</code>)
            containing versioned Stacks and Chips synchronized across clients and agents.
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="h-3.5 w-3.5" />
          New House
        </Button>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-fg-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter Houses by alias, stack, or description..."
              aria-label="Filter Houses"
              className="h-8 w-full rounded border border-border bg-bg-elevated pl-8 pr-3 text-xs text-fg placeholder:text-fg-muted focus:border-accent focus:outline-none"
            />
          </div>

          <div
            className="inline-flex rounded border border-border bg-bg-surface p-0.5 text-xs"
            role="group"
            aria-label="Filter Houses by status"
          >
            {(
              [
                ['all', 'All'],
                ['conflicts', 'Open conflicts'],
                ['active-agents', 'Active agents'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterMode(key)}
                className={`rounded px-2.5 py-1 text-xs transition-colors ${
                  filterMode === key
                    ? 'bg-bg-elevated font-medium text-fg shadow-sm'
                    : 'text-fg-secondary hover:text-fg'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <ArrowUpDown className="h-3.5 w-3.5 text-fg-muted" />
          <label htmlFor="house-sort" className="text-fg-secondary">
            Sort:
          </label>
          <select
            id="house-sort"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortField)}
            className="h-8 rounded border border-border bg-bg-elevated px-2 text-xs text-fg focus:border-accent focus:outline-none"
          >
            <option value="updated">Last modified</option>
            <option value="alias">Alias (a–z)</option>
            <option value="chips">Chip count</option>
            <option value="agents">Connected agents</option>
          </select>
        </div>
      </div>

      {error ? (
        <ApiErrorBanner error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="rounded-md border border-border bg-bg-elevated divide-y divide-border">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="px-4 py-4 animate-pulse flex justify-between">
              <div className="space-y-2">
                <div className="h-4 w-36 rounded bg-bg-surface" />
                <div className="h-3 w-80 rounded bg-bg-surface" />
              </div>
              <div className="h-4 w-24 rounded bg-bg-surface" />
            </div>
          ))}
        </div>
      ) : filteredHouses.length === 0 ? (
        <div className="rounded-md border border-border bg-bg-elevated px-6 py-12 text-center">
          <Building2 className="mx-auto h-7 w-7 text-fg-muted" />
          <h2 className="mt-2.5 text-sm font-semibold text-fg">
            {houses.length === 0 ? 'No Houses initialized on this instance' : 'No matching Houses'}
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-fg-secondary">
            {houses.length === 0
              ? 'Create your first House to organize versioned Stacks and Chips for your team and AI agents.'
              : 'Adjust your search query or status filter to view available Houses.'}
          </p>
          <div className="mt-4 flex justify-center gap-2">
            {houses.length === 0 ? (
              <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                Create first House
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setFilterMode('all');
                }}
              >
                Reset filters
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-md border border-border bg-bg-elevated">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-bg-surface text-2xs font-medium uppercase tracking-wider text-fg-secondary">
                  <th className="px-4 py-2.5">House &amp; Address</th>
                  <th className="px-3 py-2.5">Stacks</th>
                  <th className="px-3 py-2.5">Chips</th>
                  <th className="px-3 py-2.5">Connected Agents</th>
                  <th className="px-3 py-2.5">Last Modified</th>
                  <th className="px-4 py-2.5 text-right">Explorer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredHouses.map((house) => {
                  const hsciAddr = formatHouseAddress(house.alias);
                  const explorerUrl = `/houses/${encodeURIComponent(house.alias)}/stacks/${encodeURIComponent(house.defaultStack)}`;
                  return (
                    <tr
                      key={house.alias}
                      onClick={() => navigate(explorerUrl)}
                      className="cursor-pointer hover:bg-bg-subtle transition-colors group"
                    >
                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={explorerUrl}
                            onClick={(e) => e.stopPropagation()}
                            className="font-mono text-sm font-semibold text-fg group-hover:text-accent"
                          >
                            {house.alias}
                          </Link>
                          <span className="inline-flex items-center gap-1 whitespace-nowrap">
                            <span className="font-mono text-2xs text-fg-muted">{hsciAddr}</span>
                            <CopyButton value={hsciAddr} />
                          </span>
                          {!house.rfcAliasCompliant && (
                            <Badge
                              variant="neutral"
                              title="RFC-0001 §2 specifies lowercase [a-z0-9]+ for House aliases; punctuation rules are tracked in RFC-0001 §7."
                            >
                              RFC-0001 §7 legacy hyphen
                            </Badge>
                          )}
                          {house.openConflictsCount > 0 && (
                            <Badge variant="warning">
                              <AlertTriangle className="h-3 w-3" />
                              {house.openConflictsCount} conflict
                            </Badge>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-fg-secondary line-clamp-1 max-w-xl">
                          {house.description}
                        </p>
                      </td>

                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 font-mono text-fg">
                          <Layers className="h-3.5 w-3.5 text-fg-muted" />
                          <span>{house.stackCount}</span>
                        </div>
                        <div className="mt-0.5 font-mono text-2xs text-fg-muted">
                          default: {house.defaultStack}
                        </div>
                      </td>

                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 font-mono text-fg">
                          <Cpu className="h-3.5 w-3.5 text-fg-muted" />
                          <span>{house.chipCount}</span>
                        </div>
                      </td>

                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 font-mono text-fg">
                          <Bot className="h-3.5 w-3.5 text-fg-muted" />
                          <span>{house.connectedAgentsCount}</span>
                          <span className="text-fg-muted text-2xs font-sans">
                            ({house.activeClientsCount} client
                            {house.activeClientsCount === 1 ? '' : 's'})
                          </span>
                        </div>
                      </td>

                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        <div className="text-fg">{formatRelativeTime(house.updatedAt)}</div>
                        <div className="mt-0.5 font-mono text-2xs text-fg-secondary">
                          by {house.updatedBy.handle}
                        </div>
                      </td>

                      <td
                        className="px-4 py-3 align-top text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Link
                          to={explorerUrl}
                          className="inline-flex items-center gap-1 rounded border border-border bg-bg-surface px-2.5 py-1 text-xs font-medium text-fg hover:bg-bg-hover"
                        >
                          Open
                          <ChevronRight className="h-3.5 w-3.5" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create House Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create House"
        subtitle="Initialize a new top-level HSCI knowledge container (/H{alias})."
      >
        <form onSubmit={handleCreateSubmit} className="space-y-3.5 text-xs">
          <div>
            <label htmlFor="new-house-alias" className="block font-medium text-fg mb-1">
              House alias (RFC-0001 §2: lowercase ASCII letters &amp; digits)
            </label>
            <input
              id="new-house-alias"
              type="text"
              required
              value={newAlias}
              onChange={(e) => setNewAlias(e.target.value)}
              placeholder="e.g. zeitgeist or coreplatform2"
              className="h-8 w-full rounded border border-border bg-bg px-2.5 font-mono text-xs text-fg focus:border-accent focus:outline-none"
            />
            {newAlias.trim() && (
              <div className="mt-1 flex items-center justify-between text-2xs">
                <span className="font-mono text-fg-secondary">
                  Resolved address: {formatHouseAddress(newAlias)}
                </span>
                {!aliasValidation.valid && (
                  <span className="text-status-error">{aliasValidation.error}</span>
                )}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="new-house-desc" className="block font-medium text-fg mb-1">
              Description
            </label>
            <input
              id="new-house-desc"
              type="text"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Purpose, system boundary, or engineering domain..."
              className="h-8 w-full rounded border border-border bg-bg px-2.5 text-xs text-fg focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="new-house-stack" className="block font-medium text-fg mb-1">
              Initial Stack alias
            </label>
            <input
              id="new-house-stack"
              type="text"
              required
              value={initialStack}
              onChange={(e) => setInitialStack(e.target.value)}
              placeholder="Core.v1"
              className="h-8 w-full rounded border border-border bg-bg px-2.5 font-mono text-xs text-fg focus:border-accent focus:outline-none"
            />
            <p className="mt-1 text-2xs text-fg-secondary">
              Stacks represent versioned knowledge contexts (letters, digits, dots, underscores).
            </p>
          </div>

          {formError && (
            <div className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error">
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={createMutation.isPending || !aliasValidation.valid}
            >
              {createMutation.isPending ? 'Creating...' : 'Create House'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
