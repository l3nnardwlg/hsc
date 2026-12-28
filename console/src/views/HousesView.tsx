import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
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
  LayoutGrid,
  LayoutList,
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
  makeRowKeyboardProps,
  PageHeader,
  Segmented,
  SkeletonCards,
  SkeletonRows,
  Toolbar,
} from '../components/ui/Layout';

type SortField = 'updated' | 'alias' | 'chips' | 'agents';
type FilterMode = 'all' | 'conflicts' | 'active-agents';
type ViewMode = 'table' | 'cards';

const HOUSES_VIEW_STORAGE_KEY = 'hsc.console.housesViewMode';

export function HousesView() {
  const { api } = useHscApi();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortField>('updated');
  const [filterMode, setFilterMode] = useState<FilterMode>(() =>
    searchParams.get('filter') === 'conflicts' ? 'conflicts' : 'all',
  );
  const [viewMode, setViewModeState] = useState<ViewMode>(() => {
    if (typeof window === 'undefined') return 'table';
    return window.localStorage.getItem(HOUSES_VIEW_STORAGE_KEY) === 'cards' ? 'cards' : 'table';
  });
  const [createOpen, setCreateOpen] = useState(() => searchParams.get('create') === '1');

  const [newAlias, setNewAlias] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [initialStack, setInitialStack] = useState('Core.v1');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (searchParams.get('create') === '1') {
      setCreateOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('create');
      setSearchParams(next, { replace: true });
    }
    if (searchParams.get('filter') === 'conflicts') {
      setFilterMode('conflicts');
    }
  }, [searchParams, setSearchParams]);

  const setViewMode = (next: ViewMode) => {
    setViewModeState(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(HOUSES_VIEW_STORAGE_KEY, next);
    }
  };

  const {
    data: houses = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['houses'],
    queryFn: () => api.listHouses(),
  });

  const aliasValidation = useMemo(() => validateHouseAlias(newAlias), [newAlias]);
  const stackValidation = useMemo(() => validateStackAlias(initialStack), [initialStack]);

  const createMutation = useMutation({
    mutationFn: () =>
      api.createHouse({
        alias: aliasValidation.normalized,
        description: newDescription.trim(),
        initialStackAlias: stackValidation.normalized,
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['houses'] });
      void queryClient.invalidateQueries({ queryKey: ['instance-status'] });
      setCreateOpen(false);
      setNewAlias('');
      setNewDescription('');
      setInitialStack('Core.v1');
      setFormError(null);
      navigate(
        `/houses/${encodeURIComponent(created.alias)}/stacks/${encodeURIComponent(created.defaultStack)}`,
      );
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'Failed to create House.');
    },
  });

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
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            <span>Houses</span>
            {!isLoading && houses.length > 0 && (
              <Badge variant="mono">{houses.length}</Badge>
            )}
          </span>
        }
        description={
          <>
            Top-level HSCI knowledge namespaces (
            <code className="font-mono text-fg">/H&#123;house&#125;</code>) containing versioned
            Stacks (<code className="font-mono text-fg">/S&#123;stack&#125;</code>) and Chips (
            <code className="font-mono text-fg">/C&#123;chip&#125;/I</code>) synchronized across
            clients and AI agents.
          </>
        }
        actions={
          isLoading || houses.length > 0 ? (
            <Button variant="primary" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              New House
            </Button>
          ) : undefined
        }
      />

      <Toolbar>
        <div className="flex min-w-[240px] flex-1 flex-wrap items-center gap-2.5">
          <SearchInput
            enableSlashShortcut
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onClear={() => setSearch('')}
            placeholder="Filter by alias, stack, or description…"
            aria-label="Filter Houses"
          />
          <Segmented<FilterMode>
            label="Filter Houses by status"
            value={filterMode}
            onChange={setFilterMode}
            options={[
              { value: 'all', label: 'All' },
              { value: 'conflicts', label: 'Conflicts' },
              { value: 'active-agents', label: 'Active agents' },
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <ArrowUpDown className="h-3.5 w-3.5 text-fg-secondary" aria-hidden />
            <label htmlFor="house-sort" className="sr-only sm:not-sr-only sm:text-fg-secondary">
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

          <Segmented<ViewMode>
            label="Houses layout view"
            value={viewMode}
            onChange={setViewMode}
            options={[
              {
                value: 'table',
                label: (
                  <>
                    <LayoutList className="h-3.5 w-3.5" />
                    <span>Table</span>
                  </>
                ),
                title: 'Dense table view',
              },
              {
                value: 'cards',
                label: (
                  <>
                    <LayoutGrid className="h-3.5 w-3.5" />
                    <span>Cards</span>
                  </>
                ),
                title: 'Spatial card view',
              },
            ]}
          />
        </div>
      </Toolbar>

      {error ? (
        <ApiErrorBanner error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        viewMode === 'cards' ? (
          <SkeletonCards count={6} columnsClass="grid-cols-1 md:grid-cols-2 lg:grid-cols-3" />
        ) : (
          <SkeletonRows rows={4} />
        )
      ) : filteredHouses.length === 0 ? (
        <EmptyState
          icon={Building2}
          title={
            houses.length === 0 ? 'No Houses initialized on this instance' : 'No matching Houses'
          }
          description={
            houses.length === 0
              ? 'A House (/H{alias}) is the top-level container in HSC—similar to a repository. Each House holds one or more versioned Stacks (/S{stack}) containing addressable Knowledge Chips (/C{name}/I).'
              : 'No Houses match your active search query or status filter.'
          }
          actions={
            houses.length === 0 ? (
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                Create first House
              </Button>
            ) : (
              <Button
                variant="secondary"
                onClick={() => {
                  setSearch('');
                  setFilterMode('all');
                }}
              >
                Reset filters
              </Button>
            )
          }
        >
          {houses.length === 0 && (
            <div className="rounded border border-border bg-bg-surface p-3 font-mono text-2xs text-fg-secondary">
              <div className="font-sans font-medium text-fg">Example HSCI hierarchy</div>
              <div className="mt-1 text-fg">
                /H&#123;zeitgeist&#125;/S&#123;Core.v1&#125;/C&#123;&quot;Architecture Decisions&quot;&#125;/I
              </div>
              <div className="mt-0.5">
                House (project) → Stack (versioned branch) → Chip (knowledge unit) → Index (content)
              </div>
            </div>
          )}
        </EmptyState>
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
          {filteredHouses.map((house) => {
            const hsciAddr = formatHouseAddress(house.alias);
            const explorerUrl = `/houses/${encodeURIComponent(house.alias)}/stacks/${encodeURIComponent(house.defaultStack)}`;
            return (
              <article
                key={house.alias}
                {...makeRowKeyboardProps(() => navigate(explorerUrl))}
                className="group flex flex-col justify-between rounded-md border border-border bg-bg-elevated p-4 transition-colors hover:border-border-strong hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          to={explorerUrl}
                          onClick={(e) => e.stopPropagation()}
                          className="text-sm font-semibold text-fg group-hover:text-accent"
                        >
                          {house.alias}
                        </Link>
                        {!house.rfcAliasCompliant && (
                          <Badge
                            variant="neutral"
                            title="RFC-0001 §2 specifies lowercase [a-z0-9]+ for House aliases; legacy hyphens tracked in §7."
                          >
                            §7 legacy
                          </Badge>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 font-mono text-2xs text-fg-secondary">
                        <span>{hsciAddr}</span>
                        <CopyButton value={hsciAddr} />
                      </div>
                    </div>

                    {house.openConflictsCount > 0 ? (
                      <Badge variant="warning">
                        <AlertTriangle className="h-3 w-3" />
                        {house.openConflictsCount} conflict
                      </Badge>
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0 text-fg-muted transition-transform group-hover:translate-x-0.5 group-hover:text-fg" />
                    )}
                  </div>

                  <p className="line-clamp-2 min-h-[2.25rem] text-xs text-fg-secondary">
                    {house.description || 'No House description set.'}
                  </p>
                </div>

                <div className="mt-4 space-y-2.5 border-t border-border pt-3 text-2xs">
                  <div className="flex items-center justify-between font-mono text-fg-secondary">
                    <span className="inline-flex items-center gap-3 tabular-nums">
                      <span className="inline-flex items-center gap-1 text-fg" title="Stacks">
                        <Layers className="h-3.5 w-3.5 text-fg-muted" />
                        {house.stackCount}
                      </span>
                      <span className="inline-flex items-center gap-1 text-fg" title="Chips">
                        <Cpu className="h-3.5 w-3.5 text-fg-muted" />
                        {house.chipCount}
                      </span>
                      <span
                        className="inline-flex items-center gap-1 text-fg"
                        title="Connected agents"
                      >
                        <Bot className="h-3.5 w-3.5 text-fg-muted" />
                        {house.connectedAgentsCount}
                      </span>
                    </span>
                    <Badge variant="mono">S&#123;{house.defaultStack}&#125;</Badge>
                  </div>

                  <div className="flex items-center justify-between text-fg-muted">
                    <span>Updated {formatRelativeTime(house.updatedAt)}</span>
                    <span className="font-mono">@{house.updatedBy.handle}</span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="hsc-table">
              <thead>
                <tr>
                  <th>House &amp; HSCI address</th>
                  <th>Default Stack</th>
                  <th>Stacks</th>
                  <th>Chips</th>
                  <th>Active Fleet</th>
                  <th>Last modified</th>
                  <th className="w-8" aria-label="Open" />
                </tr>
              </thead>
              <tbody>
                {filteredHouses.map((house) => {
                  const hsciAddr = formatHouseAddress(house.alias);
                  const explorerUrl = `/houses/${encodeURIComponent(house.alias)}/stacks/${encodeURIComponent(house.defaultStack)}`;
                  return (
                    <tr
                      key={house.alias}
                      {...makeRowKeyboardProps(() => navigate(explorerUrl))}
                      className="group"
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
                              {house.openConflictsCount === 1 ? '' : 's'}
                            </Badge>
                          )}
                        </div>
                        {house.description && (
                          <p className="mt-0.5 line-clamp-1 max-w-xl text-xs text-fg-secondary">
                            {house.description}
                          </p>
                        )}
                      </td>

                      <td className="whitespace-nowrap font-mono text-xs text-fg">
                        S&#123;{house.defaultStack}&#125;
                      </td>

                      <td className="whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 font-mono tabular-nums text-fg">
                          <Layers className="h-3.5 w-3.5 text-fg-muted" />
                          <span>{house.stackCount}</span>
                        </div>
                      </td>

                      <td className="whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 font-mono tabular-nums text-fg">
                          <Cpu className="h-3.5 w-3.5 text-fg-muted" />
                          <span>{house.chipCount}</span>
                        </div>
                      </td>

                      <td className="whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 font-mono tabular-nums text-fg">
                          <Bot className="h-3.5 w-3.5 text-fg-muted" />
                          <span>{house.connectedAgentsCount}</span>
                          <span className="font-sans text-2xs text-fg-secondary">
                            ({house.activeClientsCount} client
                            {house.activeClientsCount === 1 ? '' : 's'})
                          </span>
                        </div>
                      </td>

                      <td className="whitespace-nowrap">
                        <div className="text-fg">{formatRelativeTime(house.updatedAt)}</div>
                        <div className="mt-0.5 text-2xs text-fg-secondary">
                          by <span className="font-mono">@{house.updatedBy.handle}</span>
                        </div>
                      </td>

                      <td className="text-right align-middle">
                        <ChevronRight className="inline h-4 w-4 text-fg-muted transition-transform group-hover:translate-x-0.5 group-hover:text-fg" />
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
        subtitle="Initialize a new top-level HSCI knowledge namespace (/H{alias}) and its initial versioned Stack."
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
          <Field
            label="House alias"
            htmlFor="new-house-alias"
            hint={
              newAlias.trim() ? (
                <span className="font-mono">
                  Canonical address: {formatHouseAddress(newAlias)}
                </span>
              ) : (
                'Lowercase ASCII letters and digits only ([a-z0-9]+, RFC-0001 §2).'
              )
            }
            error={newAlias.trim() && !aliasValidation.valid ? aliasValidation.error : undefined}
          >
            <Input
              id="new-house-alias"
              required
              autoFocus
              mono
              value={newAlias}
              onChange={(e) => setNewAlias(e.target.value)}
              placeholder="e.g. zeitgeist or coreplatform2"
              aria-invalid={Boolean(newAlias.trim() && !aliasValidation.valid)}
            />
          </Field>

          <Field
            label="Description"
            htmlFor="new-house-desc"
            hint="Explain what architectural domain, product, or agent context lives in this House."
          >
            <Input
              id="new-house-desc"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Core authentication architecture and shared service contracts"
            />
          </Field>

          <Field
            label="Initial Stack alias"
            htmlFor="new-house-stack"
            hint="Stacks represent versioned knowledge branches (letters, digits, dots, underscores)."
            error={
              initialStack.trim() && !stackValidation.valid ? stackValidation.error : undefined
            }
          >
            <Input
              id="new-house-stack"
              required
              mono
              value={initialStack}
              onChange={(e) => setInitialStack(e.target.value)}
              placeholder="Core.v1"
              aria-invalid={Boolean(initialStack.trim() && !stackValidation.valid)}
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
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={
                createMutation.isPending || !aliasValidation.valid || !stackValidation.valid
              }
            >
              {createMutation.isPending ? 'Creating…' : 'Create House'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
