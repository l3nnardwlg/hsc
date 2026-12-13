import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Plus,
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
import { Field, Input, SearchInput, Select } from '../components/ui/Field';
import {
  Card,
  EmptyState,
  PageHeader,
  Segmented,
  SkeletonRows,
  Toolbar,
} from '../components/ui/Layout';

type SortField = 'updated' | 'alias' | 'chips' | 'agents';
type FilterMode = 'all' | 'conflicts' | 'active-agents';

export function HousesView() {
  const { api } = useHscApi();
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
    queryKey: ['houses'],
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
      <PageHeader
        title="Houses"
        description={
          <>
            Top-level HSCI knowledge namespaces (
            <code className="font-mono">/H&#123;house&#125;</code>) containing versioned Stacks and
            Chips synchronized across clients and agents.
          </>
        }
        actions={
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            New House
          </Button>
        }
      />

      <Toolbar>
        <div className="flex min-w-[240px] flex-1 flex-wrap items-center gap-3">
          <SearchInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by alias, stack or description"
            aria-label="Filter Houses"
          />
          <Segmented<FilterMode>
            label="Filter Houses by status"
            value={filterMode}
            onChange={setFilterMode}
            options={[
              { value: 'all', label: 'All' },
              { value: 'conflicts', label: 'Open conflicts' },
              { value: 'active-agents', label: 'Active agents' },
            ]}
          />
        </div>

        <div className="flex items-center gap-2 text-xs">
          <ArrowUpDown className="h-3.5 w-3.5 text-fg-secondary" aria-hidden />
          <label htmlFor="house-sort" className="text-fg-secondary">
            Sort
          </label>
          <Select
            id="house-sort"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortField)}
          >
            <option value="updated">Last modified</option>
            <option value="alias">Alias (a–z)</option>
            <option value="chips">Chip count</option>
            <option value="agents">Connected agents</option>
          </Select>
        </div>
      </Toolbar>

      {error ? (
        <ApiErrorBanner error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <SkeletonRows rows={4} />
      ) : filteredHouses.length === 0 ? (
        <EmptyState
          icon={Building2}
          title={
            houses.length === 0 ? 'No Houses initialized on this instance' : 'No matching Houses'
          }
          description={
            houses.length === 0
              ? 'Create your first House to organize versioned Stacks and Chips for your team and AI agents.'
              : 'Adjust your search query or status filter to view available Houses.'
          }
          actions={
            houses.length === 0 ? (
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                Create first House
              </Button>
            ) : (
              <Button
                onClick={() => {
                  setSearch('');
                  setFilterMode('all');
                }}
              >
                Reset filters
              </Button>
            )
          }
        />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="hsc-table">
              <thead>
                <tr>
                  <th>House &amp; address</th>
                  <th>Stacks</th>
                  <th>Chips</th>
                  <th>Connected agents</th>
                  <th>Last modified</th>
                  <th className="text-right">Explorer</th>
                </tr>
              </thead>
              <tbody>
                {filteredHouses.map((house) => {
                  const hsciAddr = formatHouseAddress(house.alias);
                  const explorerUrl = `/houses/${encodeURIComponent(house.alias)}/stacks/${encodeURIComponent(house.defaultStack)}`;
                  return (
                    <tr
                      key={house.alias}
                      onClick={() => navigate(explorerUrl)}
                      className="group cursor-pointer transition-colors hover:bg-bg-subtle"
                    >
                      <td>
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={explorerUrl}
                            onClick={(e) => e.stopPropagation()}
                            className="text-sm font-semibold text-fg group-hover:text-accent"
                          >
                            {house.alias}
                          </Link>
                          <span className="inline-flex items-center gap-1 whitespace-nowrap">
                            <span className="font-mono text-2xs text-fg-secondary">{hsciAddr}</span>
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
                        <p className="mt-1 line-clamp-1 max-w-xl text-xs text-fg-secondary">
                          {house.description}
                        </p>
                      </td>

                      <td className="whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 tabular-nums text-fg">
                          <Layers className="h-3.5 w-3.5 text-fg-muted" />
                          <span>{house.stackCount}</span>
                        </div>
                        <div className="mt-0.5 text-2xs text-fg-secondary">
                          default: <span className="font-mono">{house.defaultStack}</span>
                        </div>
                      </td>

                      <td className="whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 tabular-nums text-fg">
                          <Cpu className="h-3.5 w-3.5 text-fg-muted" />
                          <span>{house.chipCount}</span>
                        </div>
                      </td>

                      <td className="whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 tabular-nums text-fg">
                          <Bot className="h-3.5 w-3.5 text-fg-muted" />
                          <span>{house.connectedAgentsCount}</span>
                          <span className="text-fg-secondary text-2xs">
                            ({house.activeClientsCount} client
                            {house.activeClientsCount === 1 ? '' : 's'})
                          </span>
                        </div>
                      </td>

                      <td className="whitespace-nowrap">
                        <div className="text-fg">{formatRelativeTime(house.updatedAt)}</div>
                        <div className="mt-0.5 text-2xs text-fg-secondary">
                          by <span className="font-mono">{house.updatedBy.handle}</span>
                        </div>
                      </td>

                      <td
                        className="px-4 py-3 align-top text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Link
                          to={explorerUrl}
                          className="inline-flex h-8 items-center gap-1 rounded border border-border-strong bg-bg-elevated px-3 text-xs font-medium text-fg hover:bg-bg-hover"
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
        </Card>
      )}

      {/* Create House Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create House"
        subtitle="Initialize a new top-level HSCI knowledge container (/H{alias})."
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
          <Field
            label="House alias"
            htmlFor="new-house-alias"
            hint={
              newAlias.trim() ? (
                <span className="font-mono">Resolved address: {formatHouseAddress(newAlias)}</span>
              ) : (
                'Lowercase ASCII letters and digits (RFC-0001 §2).'
              )
            }
            error={newAlias.trim() && !aliasValidation.valid ? aliasValidation.error : undefined}
          >
            <Input
              id="new-house-alias"
              required
              mono
              value={newAlias}
              onChange={(e) => setNewAlias(e.target.value)}
              placeholder="e.g. zeitgeist or coreplatform2"
              aria-invalid={Boolean(newAlias.trim() && !aliasValidation.valid)}
            />
          </Field>

          <Field label="Description" htmlFor="new-house-desc">
            <Input
              id="new-house-desc"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Purpose, system boundary or engineering domain"
            />
          </Field>

          <Field
            label="Initial Stack alias"
            htmlFor="new-house-stack"
            hint="Stacks represent versioned knowledge contexts (letters, digits, dots, underscores)."
          >
            <Input
              id="new-house-stack"
              required
              mono
              value={initialStack}
              onChange={(e) => setInitialStack(e.target.value)}
              placeholder="Core.v1"
            />
          </Field>

          {formError && (
            <div
              role="alert"
              className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error"
            >
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button
              type="submit"
              variant="primary"
              disabled={createMutation.isPending || !aliasValidation.valid}
            >
              {createMutation.isPending ? 'Creating…' : 'Create House'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
