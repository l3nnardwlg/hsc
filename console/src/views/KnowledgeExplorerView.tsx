import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Layers,
  Cpu,
  ChevronRight,
  ChevronDown,
  Plus,
  AlertTriangle,
  FileText,
  Code2,
  Pencil,
  History,
  GitMerge,
  GitBranch,
  Bot,
  User,
  Terminal,
  Lock,
  Link2,
  Tag,
} from 'lucide-react';
import clsx from 'clsx';
import { useHscApi } from '../state/ApiContext';
import {
  formatChipAddress,
  formatCliReference,
  formatHouseAddress,
  formatStackAddress,
  parseHsciAddress,
  validateChipAlias,
  validateStackAlias,
} from '../lib/hsci';
import { formatBytes, formatRelativeTime, formatShortDate } from '../lib/format';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { CopyButton, CopyCodeRow } from '../components/ui/CopyButton';
import { MarkdownView } from '../components/ui/MarkdownView';
import { DiffViewer } from '../components/ui/DiffViewer';
import { Modal } from '../components/ui/Modal';
import { ApiErrorBanner } from '../components/ui/ApiErrorBanner';
import { Field, Input, SearchInput, Select, Textarea } from '../components/ui/Field';
import { Card, EmptyState, SkeletonRows } from '../components/ui/Layout';
import { RevisionHistoryPanel } from './RevisionHistoryPanel';

type ChipTab = 'rendered' | 'raw' | 'edit' | 'revisions' | 'conflicts';

function parseTagList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((t) => t.trim().replace(/^#/, ''))
        .filter(Boolean),
    ),
  );
}

function parseAddressLines(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\n,]/)
        .map((a) => a.trim())
        .filter(Boolean),
    ),
  );
}

export function KnowledgeExplorerView({ initialTab = 'rendered' }: { initialTab?: ChipTab }) {
  const {
    houseAlias = '',
    stackAlias,
    chipAlias,
  } = useParams<{
    houseAlias: string;
    stackAlias?: string;
    chipAlias?: string;
  }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { api } = useHscApi();

  const [treeFilter, setTreeFilter] = useState('');
  const [chipStatusFilter, setChipStatusFilter] = useState<'all' | 'conflicts'>('all');
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const [expandedStacks, setExpandedStacks] = useState<Record<string, boolean>>({});
  const [activeTab, setActiveTab] = useState<ChipTab>(() => {
    const qTab = searchParams.get('tab') as ChipTab | null;
    if (
      qTab &&
      (['rendered', 'raw', 'edit', 'revisions', 'conflicts'] as const).includes(qTab)
    ) {
      return qTab;
    }
    return initialTab;
  });

  // Edit Index state
  const [draftContent, setDraftContent] = useState('');
  const [draftTags, setDraftTags] = useState('');
  const [draftRelated, setDraftRelated] = useState('');
  const [commitSummary, setCommitSummary] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  // Conflict resolution state
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [resolutionContent, setResolutionContent] = useState('');
  const [resolutionSummary, setResolutionSummary] = useState('');
  const [conflictError, setConflictError] = useState<string | null>(null);

  // Create Stack / Chip modals
  const [newStackModalOpen, setNewStackModalOpen] = useState(false);
  const [newStackAlias, setNewStackAlias] = useState('');
  const [newStackDesc, setNewStackDesc] = useState('');
  const [newStackParent, setNewStackParent] = useState<string>('');

  const [newChipModalOpen, setNewChipModalOpen] = useState(false);
  const [newChipAlias, setNewChipAlias] = useState('');
  const [newChipContent, setNewChipContent] = useState('# Specification\n\n');
  const [newChipTags, setNewChipTags] = useState('');
  const [newChipRelated, setNewChipRelated] = useState('');
  const [newChipSummary, setNewChipSummary] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);

  const { data: houses = [] } = useQuery({
    queryKey: ['houses'],
    queryFn: () => api.listHouses(),
  });

  const {
    data: house,
    isLoading: houseLoading,
    error: houseError,
    refetch: refetchHouse,
  } = useQuery({
    queryKey: ['house', houseAlias],
    queryFn: () => api.getHouse(houseAlias),
    enabled: Boolean(houseAlias),
  });

  const { data: stacks = [], isLoading: stacksLoading } = useQuery({
    queryKey: ['stacks', houseAlias],
    queryFn: () => api.listStacks(houseAlias),
    enabled: Boolean(houseAlias),
  });

  const activeStackAlias = stackAlias || house?.defaultStack || stacks[0]?.alias || '';

  useEffect(() => {
    if (activeStackAlias) {
      setExpandedStacks((prev) => ({ ...prev, [activeStackAlias]: true }));
    }
  }, [activeStackAlias]);

  useEffect(() => {
    if (searchParams.get('createChip') === '1') {
      setModalError(null);
      setNewChipModalOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('createChip');
      setSearchParams(next, { replace: true });
    }
    if (searchParams.get('createStack') === '1') {
      setModalError(null);
      setNewStackParent(activeStackAlias);
      setNewStackModalOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('createStack');
      setSearchParams(next, { replace: true });
    }
    const qTab = searchParams.get('tab') as ChipTab | null;
    if (
      qTab &&
      (['rendered', 'raw', 'edit', 'revisions', 'conflicts'] as const).includes(qTab)
    ) {
      setActiveTab(qTab);
    }
  }, [searchParams, setSearchParams, activeStackAlias]);

  const { data: chipsInActiveStack = [], isLoading: chipsLoading } = useQuery({
    queryKey: ['chips', houseAlias, activeStackAlias],
    queryFn: () => api.listChips(houseAlias, activeStackAlias),
    enabled: Boolean(houseAlias && activeStackAlias),
  });

  const requestedChipMissing = Boolean(
    chipAlias && !chipsLoading && !chipsInActiveStack.some((c) => c.alias === chipAlias),
  );

  const selectedChip = useMemo(() => {
    if (!chipsInActiveStack.length) return null;
    if (chipAlias) {
      return chipsInActiveStack.find((c) => c.alias === chipAlias) ?? null;
    }
    return chipsInActiveStack[0] ?? null;
  }, [chipsInActiveStack, chipAlias]);

  useEffect(() => {
    const qTab = searchParams.get('tab') as ChipTab | null;
    if (
      qTab &&
      (['rendered', 'raw', 'edit', 'revisions', 'conflicts'] as const).includes(qTab)
    ) {
      setActiveTab(qTab);
      return;
    }
    setActiveTab(initialTab);
  }, [initialTab, houseAlias, activeStackAlias, chipAlias, searchParams]);

  useEffect(() => {
    if (selectedChip) {
      setDraftContent(selectedChip.indexContent);
      setDraftTags(selectedChip.tags.join(', '));
      setDraftRelated(selectedChip.relatedAddresses.join('\n'));
      setCommitSummary('');
      setEditError(null);
      const firstVar = selectedChip.conflictVariants[0];
      if (firstVar) {
        setSelectedVariantId(firstVar.id);
        setResolutionContent(firstVar.indexContent);
        setResolutionSummary(
          `Resolve conflict variants {${selectedChip.conflictVariants.map((v) => v.clientHash).join('}, {')}}`,
        );
      } else {
        setSelectedVariantId('');
        setResolutionContent(selectedChip.indexContent);
      }
    }
  }, [selectedChip?.canonicalAddress, selectedChip?.currentRevisionId]);

  // Incoming backlinks within the active Stack (Chips referencing selectedChip)
  const incomingBacklinks = useMemo(() => {
    if (!selectedChip) return [];
    return chipsInActiveStack.filter(
      (c) =>
        c.alias !== selectedChip.alias &&
        c.relatedAddresses.some((addr) => addr.trim() === selectedChip.canonicalAddress),
    );
  }, [chipsInActiveStack, selectedChip]);

  // Sibling chips available for quick relationship linking (Recognition over Recall)
  const linkableSiblingChips = useMemo(() => {
    return chipsInActiveStack.filter((c) => c.alias !== selectedChip?.alias);
  }, [chipsInActiveStack, selectedChip?.alias]);

  const allTagsInStack = useMemo(() => {
    const s = new Set<string>();
    for (const c of chipsInActiveStack) {
      for (const t of c.tags) s.add(t);
    }
    return Array.from(s).sort();
  }, [chipsInActiveStack]);

  const saveEditMutation = useMutation({
    mutationFn: () => {
      if (!selectedChip) throw new Error('No Chip selected');
      return api.updateChipIndex({
        houseAlias: selectedChip.houseAlias,
        stackAlias: selectedChip.stackAlias,
        chipAlias: selectedChip.alias,
        expectedRevisionId: selectedChip.currentRevisionId,
        indexContent: draftContent,
        summary: commitSummary.trim() || `Update ${selectedChip.alias}`,
        approvalState: 'human-approved',
        tags: parseTagList(draftTags),
        relatedAddresses: parseAddressLines(draftRelated),
      });
    },
    onSuccess: () => {
      setEditError(null);
      setActiveTab('rendered');
      void queryClient.invalidateQueries({
        queryKey: ['chips', houseAlias, activeStackAlias],
      });
      void queryClient.invalidateQueries({
        queryKey: ['revisions', houseAlias, activeStackAlias],
      });
      void queryClient.invalidateQueries({ queryKey: ['activity'] });
    },
    onError: (err) => {
      setEditError(err instanceof Error ? err.message : 'Failed to commit revision.');
    },
  });

  const resolveConflictMutation = useMutation({
    mutationFn: () => {
      if (!selectedChip) throw new Error('No Chip selected');
      return api.resolveChipConflict({
        houseAlias: selectedChip.houseAlias,
        stackAlias: selectedChip.stackAlias,
        chipAlias: selectedChip.alias,
        expectedCanonicalRevisionId: selectedChip.currentRevisionId,
        chosenContent: resolutionContent,
        resolutionSummary: resolutionSummary.trim() || `Resolve ${selectedChip.alias} conflicts`,
        resolvedVariantIds: selectedChip.conflictVariants.map((v) => v.id),
      });
    },
    onSuccess: () => {
      setConflictError(null);
      setActiveTab('rendered');
      if (searchParams.has('tab')) {
        const next = new URLSearchParams(searchParams);
        next.delete('tab');
        setSearchParams(next, { replace: true });
      }
      void queryClient.invalidateQueries({
        queryKey: ['chips', houseAlias, activeStackAlias],
      });
      void queryClient.invalidateQueries({ queryKey: ['conflicts'] });
      void queryClient.invalidateQueries({ queryKey: ['houses'] });
      void queryClient.invalidateQueries({ queryKey: ['instance-status'] });
    },
    onError: (err) => {
      setConflictError(err instanceof Error ? err.message : 'Conflict resolution failed.');
    },
  });

  const createStackMutation = useMutation({
    mutationFn: () =>
      api.createStack({
        houseAlias,
        alias: newStackAlias.trim(),
        description: newStackDesc.trim(),
        parentStackAlias: newStackParent || null,
      }),
    onSuccess: (created) => {
      setNewStackModalOpen(false);
      setNewStackAlias('');
      setNewStackDesc('');
      setModalError(null);
      void queryClient.invalidateQueries({
        queryKey: ['stacks', houseAlias],
      });
      void queryClient.invalidateQueries({ queryKey: ['houses'] });
      navigate(
        `/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(created.alias)}`,
      );
    },
    onError: (err) =>
      setModalError(err instanceof Error ? err.message : 'Failed to create Stack.'),
  });

  const createChipMutation = useMutation({
    mutationFn: () =>
      api.createChip({
        houseAlias,
        stackAlias: activeStackAlias,
        alias: newChipAlias.trim(),
        indexContent: newChipContent,
        summary: newChipSummary.trim() || `Initialize ${newChipAlias.trim()}`,
        tags: parseTagList(newChipTags),
        relatedAddresses: parseAddressLines(newChipRelated),
      }),
    onSuccess: (created) => {
      setNewChipModalOpen(false);
      setNewChipAlias('');
      setNewChipContent('# Specification\n\n');
      setNewChipTags('');
      setNewChipRelated('');
      setNewChipSummary('');
      setModalError(null);
      void queryClient.invalidateQueries({
        queryKey: ['chips', houseAlias, activeStackAlias],
      });
      void queryClient.invalidateQueries({
        queryKey: ['stacks', houseAlias],
      });
      void queryClient.invalidateQueries({ queryKey: ['houses'] });
      navigate(
        `/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(activeStackAlias)}/chips/${encodeURIComponent(created.alias)}`,
      );
    },
    onError: (err) => setModalError(err instanceof Error ? err.message : 'Failed to create Chip.'),
  });

  if (houseError) {
    return <ApiErrorBanner error={houseError} onRetry={() => void refetchHouse()} />;
  }

  const activeStackObj = stacks.find((s) => s.alias === activeStackAlias);
  const filteredChips = chipsInActiveStack.filter((c) => {
    if (chipStatusFilter === 'conflicts' && c.conflictStatus !== 'conflicted') return false;
    if (activeTagFilter && !c.tags.includes(activeTagFilter)) return false;
    if (!treeFilter.trim()) return true;
    const q = treeFilter.trim().toLowerCase();
    const qTag = q.replace(/^#/, '');
    return (
      c.alias.toLowerCase().includes(q) ||
      (qTag.length > 0 && c.tags.some((t) => t.toLowerCase().includes(qTag))) ||
      c.indexContent.toLowerCase().includes(q)
    );
  });

  const selectedVariant =
    selectedChip?.conflictVariants.find((v) => v.id === selectedVariantId) ??
    selectedChip?.conflictVariants[0] ??
    null;

  const currentCanonicalAddress = selectedChip
    ? selectedChip.canonicalAddress
    : chipAlias && activeStackAlias
      ? formatChipAddress(houseAlias, activeStackAlias, chipAlias)
      : activeStackAlias
        ? formatStackAddress(houseAlias, activeStackAlias)
        : formatHouseAddress(houseAlias);

  const currentCliCommand = selectedChip
    ? `hsc read ${selectedChip.cliReference}`
    : activeStackAlias
      ? `hsc watch ${formatCliReference(houseAlias, activeStackAlias)}`
      : `hsc houses`;

  const stackAliasCheck = validateStackAlias(newStackAlias);
  const chipAliasCheck = validateChipAlias(newChipAlias);

  return (
    <div className="space-y-4">
      {/* Breadcrumb & Address Copy Header */}
      <Card className="px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav
            aria-label="HSCI hierarchy breadcrumb"
            className="flex flex-wrap items-center gap-1.5 text-xs"
          >
            <Link to="/houses" className="font-medium text-fg-secondary hover:text-fg">
              Houses
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-fg-muted" aria-hidden />

            {/* House Switcher */}
            <select
              aria-label="Switch House"
              value={houseAlias}
              onChange={(e) => navigate(`/houses/${encodeURIComponent(e.target.value)}`)}
              className="h-7 rounded border border-border-strong bg-bg-surface px-2 font-mono text-xs font-semibold text-fg focus:border-accent focus:outline-none"
            >
              {houses.length === 0 && <option value={houseAlias}>H&#123;{houseAlias}&#125;</option>}
              {houses.map((h) => (
                <option key={h.alias} value={h.alias}>
                  H&#123;{h.alias}&#125;
                </option>
              ))}
            </select>

            {activeStackAlias && (
              <>
                <ChevronRight className="h-3.5 w-3.5 text-fg-muted" aria-hidden />
                <select
                  aria-label="Switch Stack"
                  value={activeStackAlias}
                  onChange={(e) =>
                    navigate(
                      `/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(e.target.value)}`,
                    )
                  }
                  className="h-7 rounded border border-border-strong bg-bg-surface px-2 font-mono text-xs text-fg focus:border-accent focus:outline-none"
                >
                  {stacks.map((s) => (
                    <option key={s.alias} value={s.alias}>
                      S&#123;{s.alias}&#125;
                    </option>
                  ))}
                </select>
              </>
            )}

            {(selectedChip || chipAlias) && (
              <>
                <ChevronRight className="h-3.5 w-3.5 text-fg-muted" aria-hidden />
                <span className="inline-flex h-7 items-center rounded border border-border bg-bg-subtle px-2 font-mono font-semibold text-fg">
                  C&#123;
                  {/\s/.test(selectedChip?.alias ?? chipAlias ?? '')
                    ? `"${selectedChip?.alias ?? chipAlias}"`
                    : (selectedChip?.alias ?? chipAlias)}
                  &#125;
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-fg-muted" aria-hidden />
                <span
                  className="rounded bg-accent-subtle px-1.5 py-0.5 font-mono text-2xs font-semibold text-accent"
                  title="Chip Index Payload (RFC-0001 §2)"
                >
                  /I
                </span>
              </>
            )}
          </nav>

          {/* Dual Copy Controls: Canonical HSCI Address + CLI Command */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-1.5 rounded border border-border bg-bg-surface px-2 py-1 font-mono text-2xs text-fg">
              <span className="max-w-[260px] select-all truncate sm:max-w-[380px]">
                {currentCanonicalAddress}
              </span>
              <CopyButton value={currentCanonicalAddress} label="HSCI" />
            </div>
            <CopyButton
              value={currentCliCommand}
              label="CLI"
              className="border-border bg-bg-surface px-2 py-1 font-mono"
            />
          </div>
        </div>

        {/* Stack Context & Lineage Bar */}
        {activeStackObj && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2 text-2xs text-fg-secondary">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 font-mono text-fg">
                <Layers className="h-3 w-3 text-fg-muted" />
                S&#123;{activeStackObj.alias}&#125;
              </span>
              {activeStackObj.parentStackAlias && (
                <Link
                  to={`/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(activeStackObj.parentStackAlias)}`}
                  className="inline-flex items-center gap-1 rounded border border-border bg-bg-surface px-1.5 py-0.5 font-mono text-fg-secondary hover:border-accent hover:text-accent"
                  title="Parent Stack lineage"
                >
                  <GitBranch className="h-3 w-3" />
                  branched from S&#123;{activeStackObj.parentStackAlias}&#125;
                </Link>
              )}
              {activeStackObj.description && (
                <span className="truncate">{activeStackObj.description}</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono">
              <span>
                {activeStackObj.chipCount} Chip{activeStackObj.chipCount === 1 ? '' : 's'} ·{' '}
                {activeStackObj.subscribedClientsCount} clients · {activeStackObj.activeAgentsCount}{' '}
                agents
              </span>
              <Button
                size="xs"
                variant="secondary"
                onClick={() => {
                  setModalError(null);
                  setNewStackParent(activeStackAlias);
                  setNewStackModalOpen(true);
                }}
              >
                <GitBranch className="h-3 w-3" />
                Branch Stack
              </Button>
              {activeStackAlias && (
                <Button
                  size="xs"
                  variant="primary"
                  onClick={() => {
                    setModalError(null);
                    setNewChipModalOpen(true);
                  }}
                >
                  <Plus className="h-3 w-3" />
                  New Chip
                </Button>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* Main Split Layout: Hierarchy Tree + Chip Workspace */}
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-12">
        {/* Left Navigation Tree */}
        <aside
          aria-label="HSCI hierarchy tree"
          className="overflow-hidden rounded-md border border-border bg-bg-elevated md:col-span-4 lg:col-span-3"
        >
          <div className="flex items-center justify-between border-b border-border bg-bg-surface px-3 py-2">
            <div className="flex min-w-0 items-center gap-1.5 font-mono text-xs font-semibold text-fg">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-fg-secondary" />
              <span className="truncate">{houseAlias}</span>
            </div>
            <div className="flex items-center gap-1">
              <Button
                size="xs"
                variant="ghost"
                title="Create new Stack"
                onClick={() => {
                  setModalError(null);
                  setNewStackParent(activeStackAlias);
                  setNewStackModalOpen(true);
                }}
              >
                <Plus className="h-3 w-3" />
                Stack
              </Button>
            </div>
          </div>

          <div className="space-y-2 border-b border-border p-2">
            <SearchInput
              enableSlashShortcut
              wrapperClassName="max-w-none min-w-0"
              value={treeFilter}
              onChange={(e) => setTreeFilter(e.target.value)}
              onClear={() => setTreeFilter('')}
              placeholder="Filter Chips or #tags…"
              aria-label="Filter Chips in Stack"
            />
            {(chipsInActiveStack.some((c) => c.conflictStatus === 'conflicted') ||
              allTagsInStack.length > 0) && (
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  aria-pressed={chipStatusFilter === 'all' && !activeTagFilter}
                  onClick={() => {
                    setChipStatusFilter('all');
                    setActiveTagFilter(null);
                  }}
                  className={clsx(
                    'rounded border px-1.5 py-0.5 text-2xs transition-colors',
                    chipStatusFilter === 'all' && !activeTagFilter
                      ? 'border-border-strong bg-bg-surface font-medium text-fg'
                      : 'border-transparent text-fg-secondary hover:text-fg',
                  )}
                >
                  All ({chipsInActiveStack.length})
                </button>
                {chipsInActiveStack.some((c) => c.conflictStatus === 'conflicted') && (
                  <button
                    type="button"
                    aria-pressed={chipStatusFilter === 'conflicts'}
                    onClick={() =>
                      setChipStatusFilter((prev) => (prev === 'conflicts' ? 'all' : 'conflicts'))
                    }
                    className={clsx(
                      'rounded border px-1.5 py-0.5 text-2xs transition-colors',
                      chipStatusFilter === 'conflicts'
                        ? 'border-status-warning-border bg-status-warning-bg font-medium text-status-warning'
                        : 'border-transparent text-status-warning hover:bg-status-warning-bg',
                    )}
                  >
                    Conflicts
                  </button>
                )}
                {allTagsInStack.slice(0, 4).map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={activeTagFilter === tag}
                    onClick={() => setActiveTagFilter((prev) => (prev === tag ? null : tag))}
                    className={clsx(
                      'rounded border px-1.5 py-0.5 font-mono text-2xs transition-colors',
                      activeTagFilter === tag
                        ? 'border-accent bg-accent-subtle text-accent'
                        : 'border-transparent text-fg-secondary hover:bg-bg-surface hover:text-fg',
                    )}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="max-h-[560px] overflow-y-auto py-1.5 text-xs">
            {stacksLoading ? (
              <div className="space-y-2 p-3">
                <div className="h-4 w-28 animate-pulse rounded bg-bg-surface" />
                <div className="h-4 w-36 animate-pulse rounded bg-bg-surface" />
              </div>
            ) : stacks.length === 0 ? (
              <div className="px-3 py-6 text-center text-2xs text-fg-secondary">
                No Stacks in this House yet.
              </div>
            ) : (
              stacks.map((stack) => {
                const isCurrentStack = stack.alias === activeStackAlias;
                const isExpanded = Boolean(expandedStacks[stack.alias] ?? isCurrentStack);
                return (
                  <div key={stack.alias}>
                    <button
                      type="button"
                      onClick={() => {
                        if (isCurrentStack) {
                          setExpandedStacks((prev) => ({
                            ...prev,
                            [stack.alias]: !isExpanded,
                          }));
                        } else {
                          setExpandedStacks((prev) => ({
                            ...prev,
                            [stack.alias]: true,
                          }));
                          navigate(
                            `/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(stack.alias)}`,
                          );
                        }
                      }}
                      className={clsx(
                        'flex w-full items-center justify-between px-2.5 py-1.5 text-left font-mono transition-colors',
                        isCurrentStack
                          ? 'bg-bg-surface font-semibold text-fg'
                          : 'text-fg-secondary hover:bg-bg-subtle hover:text-fg',
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        {isCurrentStack && isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
                        )}
                        <Layers className="h-3.5 w-3.5 shrink-0 text-fg-secondary" />
                        <span className="truncate">{stack.alias}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {stack.openConflictsCount > 0 && (
                          <span
                            className="h-2 w-2 rounded-full bg-status-warning"
                            title={`${stack.openConflictsCount} conflict(s)`}
                          />
                        )}
                        <span className="text-2xs tabular-nums text-fg-muted">
                          {stack.chipCount}
                        </span>
                      </span>
                    </button>

                    {isCurrentStack && isExpanded && (
                      <div className="space-y-0.5 py-1 pl-5 pr-1.5">
                        {chipsLoading ? (
                          <div className="px-2.5 py-2 text-2xs text-fg-muted">Loading Chips…</div>
                        ) : filteredChips.length === 0 ? (
                          <div className="px-2.5 py-2 text-2xs text-fg-muted">
                            {chipsInActiveStack.length === 0
                              ? 'Empty Stack'
                              : 'No Chips match filter.'}
                          </div>
                        ) : (
                          filteredChips.map((c) => {
                            const active = selectedChip?.alias === c.alias;
                            return (
                              <Link
                                key={c.alias}
                                to={`/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(stack.alias)}/chips/${encodeURIComponent(c.alias)}`}
                                className={clsx(
                                  'flex items-center justify-between gap-2 rounded px-2 py-1.5 transition-colors',
                                  active
                                    ? 'bg-accent-subtle font-medium text-accent'
                                    : 'text-fg hover:bg-bg-hover',
                                )}
                              >
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <Cpu className="h-3.5 w-3.5 shrink-0 opacity-75" />
                                  <span className="truncate">{c.alias}</span>
                                </span>
                                {c.conflictStatus === 'conflicted' && (
                                  <AlertTriangle
                                    className="h-3.5 w-3.5 shrink-0 text-status-warning"
                                    aria-label="Open conflict"
                                  />
                                )}
                              </Link>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {activeStackObj && (
            <div className="space-y-1.5 border-t border-border bg-bg-subtle p-2.5 text-2xs text-fg-secondary">
              <div className="flex items-center justify-between font-mono">
                <span>Live Brain Sync watch</span>
                <span className="text-fg">3.0s tick</span>
              </div>
              <CopyCodeRow
                prefix="$"
                code={`hsc watch ${formatCliReference(houseAlias, activeStackAlias)}`}
              />
            </div>
          )}
        </aside>

        {/* Right Main Content Panel */}
        <section className="space-y-4 md:col-span-8 lg:col-span-9">
          {houseLoading || stacksLoading || chipsLoading ? (
            <SkeletonRows rows={5} />
          ) : !activeStackAlias ? (
            <EmptyState
              icon={Layers}
              title={`No Stacks in /H{${houseAlias}}`}
              description="Create a versioned Stack (e.g. Core.v1) inside this House to begin committing Knowledge Chips."
              actions={
                <Button
                  variant="primary"
                  onClick={() => {
                    setModalError(null);
                    setNewStackParent('');
                    setNewStackModalOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create first Stack
                </Button>
              }
            />
          ) : requestedChipMissing && chipAlias ? (
            <EmptyState
              icon={Cpu}
              title={`Chip "${chipAlias}" does not exist yet`}
              description={
                <>
                  Address{' '}
                  <code className="font-mono text-fg">
                    {formatChipAddress(houseAlias, activeStackAlias, chipAlias)}
                  </code>{' '}
                  has not been created in Stack{' '}
                  <code className="font-mono text-fg">S&#123;{activeStackAlias}&#125;</code>. You
                  can initialize it right now or select an existing Chip from the left tree.
                </>
              }
              actions={
                <>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      navigate(
                        `/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(activeStackAlias)}`,
                      )
                    }
                  >
                    Back to Stack
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => {
                      setModalError(null);
                      setNewChipAlias(chipAlias);
                      setNewChipContent(`# ${chipAlias}\n\n`);
                      setNewChipModalOpen(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Initialize &ldquo;{chipAlias}&rdquo;
                  </Button>
                </>
              }
            />
          ) : !selectedChip ? (
            <EmptyState
              icon={Cpu}
              title={`No Chips in Stack ${activeStackAlias}`}
              description="Chips (/C{name}/I) are versioned units of engineering knowledge—architectural decisions, domain contracts, runbooks, or shared AI agent context."
              actions={
                <Button
                  variant="primary"
                  onClick={() => {
                    setModalError(null);
                    setNewChipModalOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create first Chip
                </Button>
              }
            />
          ) : (
            <Card>
              {/* Chip Metadata & Mode Switcher Header */}
              <div className="space-y-2.5 border-b border-border bg-bg-surface px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-base font-semibold text-fg">{selectedChip.alias}</h1>
                      <Badge variant="mono" title="Canonical HEAD revision">
                        {selectedChip.currentRevisionId}
                      </Badge>
                      <Badge
                        variant={
                          selectedChip.approvalState === 'human-approved'
                            ? 'success'
                            : selectedChip.approvalState === 'agent-proposed'
                              ? 'accent'
                              : 'neutral'
                        }
                      >
                        {selectedChip.approvalState === 'human-approved'
                          ? 'Human-approved'
                          : selectedChip.approvalState === 'agent-proposed'
                            ? 'Agent-proposed (RFC §5)'
                            : 'Unreviewed'}
                      </Badge>
                      {selectedChip.inheritedFromStack && (
                        <Badge variant="neutral" title="Inherited when Stack was branched">
                          from S&#123;{selectedChip.inheritedFromStack}&#125;
                        </Badge>
                      )}
                      {selectedChip.conflictStatus === 'conflicted' && (
                        <Badge variant="warning">
                          <AlertTriangle className="h-3 w-3" />
                          {selectedChip.conflictVariants.length} conflict variant
                          {selectedChip.conflictVariants.length === 1 ? '' : 's'}
                        </Badge>
                      )}
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 font-mono text-2xs text-fg-secondary">
                      <span className="inline-flex items-center gap-1">
                        {selectedChip.author.kind === 'agent' ? (
                          <Bot className="h-3 w-3 text-accent" />
                        ) : (
                          <User className="h-3 w-3" />
                        )}
                        {selectedChip.author.displayName}
                        {selectedChip.author.clientHash && ` (#${selectedChip.author.clientHash})`}
                      </span>
                      <span>Updated {formatRelativeTime(selectedChip.updatedAt)}</span>
                      <span>{formatBytes(selectedChip.sizeBytes)}</span>
                      {selectedChip.parentRevisionId && (
                        <span>parent: {selectedChip.parentRevisionId}</span>
                      )}
                    </div>
                  </div>

                  {/* Mode Switcher Tabs */}
                  <div
                    role="tablist"
                    aria-label="Chip view modes"
                    className="flex flex-wrap items-center gap-1"
                  >
                    {(
                      [
                        ['rendered', FileText, 'Rendered'],
                        ['raw', Code2, 'Raw /I'],
                        ['edit', Pencil, 'Edit'],
                        ['revisions', History, 'Revisions'],
                      ] as const
                    ).map(([tabKey, Icon, label]) => (
                      <button
                        key={tabKey}
                        type="button"
                        role="tab"
                        aria-selected={activeTab === tabKey}
                        onClick={() => setActiveTab(tabKey)}
                        className={clsx(
                          'inline-flex h-8 items-center gap-1.5 rounded border px-2.5 text-xs font-medium transition-colors',
                          activeTab === tabKey
                            ? 'border-border-strong bg-bg-elevated text-fg shadow-sm'
                            : 'border-transparent text-fg-secondary hover:bg-bg-hover hover:text-fg',
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {label}
                      </button>
                    ))}
                    {selectedChip.conflictStatus === 'conflicted' && (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'conflicts'}
                        onClick={() => setActiveTab('conflicts')}
                        className={clsx(
                          'inline-flex h-8 items-center gap-1.5 rounded border px-2.5 text-xs font-medium transition-colors',
                          activeTab === 'conflicts'
                            ? 'border-status-warning bg-status-warning-bg text-status-warning'
                            : 'border-status-warning-border bg-status-warning-bg text-status-warning hover:border-status-warning',
                        )}
                      >
                        <GitMerge className="h-3.5 w-3.5" />
                        Resolve ({selectedChip.conflictVariants.length})
                      </button>
                    )}
                  </div>
                </div>

                {/* Non-destructive Conflict Banner (RFC-0001 §4) */}
                {selectedChip.conflictStatus === 'conflicted' && activeTab !== 'conflicts' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-status-warning-border bg-status-warning-bg px-3 py-2 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-medium text-fg">
                        Concurrent Brain Sync edits preserved alongside canonical{' '}
                        <code className="font-mono">{selectedChip.currentRevisionId}</code>
                      </div>
                      <div className="font-mono text-2xs text-fg-secondary">
                        {selectedChip.conflictVariants.map((v) => v.variantAddress).join(' · ')}
                      </div>
                    </div>
                    <Button size="xs" variant="secondary" onClick={() => setActiveTab('conflicts')}>
                      <GitMerge className="h-3.5 w-3.5" />
                      Inspect &amp; resolve variants
                    </Button>
                  </div>
                )}
              </div>

              {/* Active View Body */}
              <div className="p-5">
                {activeTab === 'rendered' && <MarkdownView content={selectedChip.indexContent} />}

                {activeTab === 'raw' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between font-mono text-2xs text-fg-secondary">
                      <span>Raw HSCI Index payload ({selectedChip.canonicalAddress})</span>
                      <CopyButton value={selectedChip.indexContent} label="Copy raw /I" />
                    </div>
                    <pre className="overflow-x-auto whitespace-pre-wrap rounded border border-border bg-bg-surface p-4 font-mono text-xs leading-5 text-fg">
                      {selectedChip.indexContent}
                    </pre>
                  </div>
                )}

                {activeTab === 'edit' && (
                  <div className="space-y-4">
                    {!selectedChip.permissions.canWrite ? (
                      <div className="flex items-center gap-2 rounded border border-border bg-bg-surface p-3 text-xs text-fg-secondary">
                        <Lock className="h-4 w-4" />
                        You have read-only permissions on this Stack.
                      </div>
                    ) : selectedChip.conflictStatus === 'conflicted' ? (
                      <div className="space-y-2 rounded border border-status-warning-border bg-status-warning-bg p-4 text-xs">
                        <div className="font-semibold text-fg">
                          Direct overwrite blocked by open conflict (RFC-0001 §4)
                        </div>
                        <p className="text-fg-secondary">
                          HSC never silently overwrites competing revisions. Use the Conflict
                          Resolution view to compare and merge sibling{' '}
                          <code className="font-mono">&#123;ClientHash&#125;</code> variants first.
                        </p>
                        <Button
                          size="xs"
                          variant="secondary"
                          onClick={() => setActiveTab('conflicts')}
                        >
                          Open Conflict Resolution
                        </Button>
                      </div>
                    ) : (
                      <>
                        <Field
                          label="Chip Index content (/I)"
                          htmlFor="chip-editor-textarea"
                          action={
                            <span className="font-mono text-2xs text-fg-secondary">
                              Base: <strong className="text-fg">{selectedChip.currentRevisionId}</strong> · Markdown · Ctrl+Enter to commit
                            </span>
                          }
                        >
                          <Textarea
                            id="chip-editor-textarea"
                            mono
                            rows={14}
                            value={draftContent}
                            onChange={(e) => setDraftContent(e.target.value)}
                            onKeyDown={(e) => {
                              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                                e.preventDefault();
                                if (!saveEditMutation.isPending) saveEditMutation.mutate();
                              }
                            }}
                            aria-label="Chip Index content editor"
                          />
                        </Field>

                        {/* Progressive Disclosure: Metadata & Entity Relationships */}
                        <div className="grid grid-cols-1 gap-3 rounded border border-border bg-bg-subtle p-3 sm:grid-cols-2">
                          <Field
                            label="Tags (comma-separated)"
                            htmlFor="edit-chip-tags"
                            hint="Categorize Chips for fast filtering in this Stack."
                          >
                            <Input
                              id="edit-chip-tags"
                              mono
                              value={draftTags}
                              onChange={(e) => setDraftTags(e.target.value)}
                              placeholder="auth, rfc, architecture"
                            />
                          </Field>

                          <Field
                            label="Related HSCI addresses"
                            htmlFor="edit-chip-related"
                            hint={
                              linkableSiblingChips.length > 0 ? (
                                <span className="flex flex-wrap items-center gap-1">
                                  <span>Link sibling:</span>
                                  {linkableSiblingChips.slice(0, 3).map((sib) => (
                                    <button
                                      key={sib.alias}
                                      type="button"
                                      onClick={() =>
                                        setDraftRelated((prev) =>
                                          parseAddressLines(prev).includes(sib.canonicalAddress)
                                            ? prev
                                            : [prev.trim(), sib.canonicalAddress]
                                                .filter(Boolean)
                                                .join('\n'),
                                        )
                                      }
                                      className="rounded border border-border bg-bg-elevated px-1 font-mono text-fg hover:border-accent hover:text-accent"
                                    >
                                      +{sib.alias}
                                    </button>
                                  ))}
                                </span>
                              ) : (
                                'One canonical /H{...}/S{...}/C{...}/I address per line.'
                              )
                            }
                          >
                            <Textarea
                              id="edit-chip-related"
                              mono
                              rows={3}
                              value={draftRelated}
                              onChange={(e) => setDraftRelated(e.target.value)}
                              placeholder='/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I'
                            />
                          </Field>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            value={commitSummary}
                            onChange={(e) => setCommitSummary(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                if (!saveEditMutation.isPending) saveEditMutation.mutate();
                              }
                            }}
                            placeholder="Describe knowledge change (revision summary)…"
                            aria-label="Revision summary"
                            className="min-w-[220px] flex-1"
                          />
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setDraftContent(selectedChip.indexContent);
                              setDraftTags(selectedChip.tags.join(', '));
                              setDraftRelated(selectedChip.relatedAddresses.join('\n'));
                              setActiveTab('rendered');
                            }}
                          >
                            Cancel
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={saveEditMutation.isPending}
                            onClick={() => saveEditMutation.mutate()}
                          >
                            {saveEditMutation.isPending ? 'Committing…' : 'Commit Revision'}
                          </Button>
                        </div>

                        {editError && (
                          <div
                            role="alert"
                            className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-xs text-status-error"
                          >
                            {editError}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {activeTab === 'revisions' && (
                  <RevisionHistoryPanel
                    chip={selectedChip}
                    onRestored={() => setActiveTab('rendered')}
                  />
                )}

                {activeTab === 'conflicts' && (
                  <div className="space-y-4">
                    <div className="space-y-1 rounded border border-border bg-bg-surface p-3 text-xs">
                      <div className="font-semibold text-fg">
                        RFC-0001 §4 Conflict Variant Resolution
                      </div>
                      <p className="text-fg-secondary">
                        Canonical address{' '}
                        <code className="font-mono text-fg">{selectedChip.canonicalAddress}</code>{' '}
                        remained pinned at{' '}
                        <code className="font-mono">{selectedChip.currentRevisionId}</code> while
                        competing edits were preserved under client-attributed addresses.
                      </p>
                    </div>

                    {/* Variant Selector Cards */}
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {selectedChip.conflictVariants.map((variant) => {
                        const active = selectedVariant?.id === variant.id;
                        return (
                          <div
                            key={variant.id}
                            tabIndex={0}
                            role="button"
                            onClick={() => setSelectedVariantId(variant.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedVariantId(variant.id);
                              }
                            }}
                            className={clsx(
                              'cursor-pointer space-y-1.5 rounded border p-3 text-xs transition-colors',
                              active
                                ? 'border-accent bg-accent-subtle'
                                : 'border-border bg-bg hover:bg-bg-subtle',
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <Badge variant="warning">
                                ClientHash &#123;{variant.clientHash}&#125;
                              </Badge>
                              <span className="font-mono text-2xs text-fg-secondary">
                                {formatShortDate(variant.detectedAt)}
                              </span>
                            </div>
                            <div className="break-all font-mono text-2xs text-fg">
                              {variant.variantAddress}
                            </div>
                            <div className="font-medium text-fg">{variant.summary}</div>
                            <div className="flex items-center justify-between pt-1 text-2xs text-fg-secondary">
                              <span>
                                Author: {variant.author.displayName} ({variant.clientName})
                              </span>
                              <Button
                                size="xs"
                                variant="secondary"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedVariantId(variant.id);
                                  setResolutionContent(variant.indexContent);
                                }}
                              >
                                Use variant
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {selectedVariant && (
                      <DiffViewer
                        beforeText={selectedChip.indexContent}
                        afterText={selectedVariant.indexContent}
                        beforeLabel={`Canonical (${selectedChip.currentRevisionId})`}
                        afterLabel={`Variant {${selectedVariant.clientHash}}`}
                      />
                    )}

                    <div className="space-y-2 border-t border-border pt-4">
                      <Field
                        label="Merged Canonical Index Content"
                        htmlFor="conflict-resolution-textarea"
                        action={
                          <button
                            type="button"
                            onClick={() => setResolutionContent(selectedChip.indexContent)}
                            className="text-2xs text-accent hover:underline"
                          >
                            Reset to current canonical baseline
                          </button>
                        }
                      >
                        <Textarea
                          id="conflict-resolution-textarea"
                          mono
                          rows={10}
                          value={resolutionContent}
                          onChange={(e) => setResolutionContent(e.target.value)}
                          onKeyDown={(e) => {
                            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                              e.preventDefault();
                              if (!resolveConflictMutation.isPending) {
                                resolveConflictMutation.mutate();
                              }
                            }
                          }}
                          aria-label="Conflict resolution content"
                        />
                      </Field>

                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          value={resolutionSummary}
                          onChange={(e) => setResolutionSummary(e.target.value)}
                          placeholder="Resolution summary…"
                          aria-label="Conflict resolution summary"
                          className="min-w-[220px] flex-1"
                        />
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={resolveConflictMutation.isPending}
                          onClick={() => resolveConflictMutation.mutate()}
                        >
                          <GitMerge className="h-3.5 w-3.5" />
                          {resolveConflictMutation.isPending
                            ? 'Committing resolution…'
                            : 'Commit Resolved Canonical Revision'}
                        </Button>
                      </div>
                      {conflictError && (
                        <div
                          role="alert"
                          className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-xs text-status-error"
                        >
                          {conflictError}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Entity Relationships, Tags & CLI Footer */}
              <div className="space-y-2.5 border-t border-border bg-bg-subtle px-4 py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-mono text-2xs text-fg-secondary">
                    <Terminal className="h-3.5 w-3.5 shrink-0" />
                    <span className="select-all">hsc read {selectedChip.cliReference}</span>
                    <CopyButton value={`hsc read ${selectedChip.cliReference}`} />
                  </div>
                  {selectedChip.tags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <Tag className="h-3 w-3 text-fg-muted" aria-hidden />
                      {selectedChip.tags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() =>
                            setActiveTagFilter((prev) => (prev === tag ? null : tag))
                          }
                          title={`Filter Stack by #${tag}`}
                        >
                          <Badge
                            variant={activeTagFilter === tag ? 'accent' : 'mono'}
                            className="cursor-pointer hover:border-border-strong"
                          >
                            #{tag}
                          </Badge>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {(selectedChip.relatedAddresses.length > 0 || incomingBacklinks.length > 0) && (
                  <div className="space-y-1.5 border-t border-border pt-2 text-2xs">
                    {selectedChip.relatedAddresses.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 font-medium text-fg-secondary">
                          <Link2 className="h-3 w-3" />
                          References:
                        </span>
                        {selectedChip.relatedAddresses.map((addr) => {
                          const parsed = parseHsciAddress(addr);
                          const route =
                            parsed?.house && parsed?.stack && parsed?.chip
                              ? `/houses/${encodeURIComponent(parsed.house)}/stacks/${encodeURIComponent(parsed.stack)}/chips/${encodeURIComponent(parsed.chip)}`
                              : parsed?.house && parsed?.stack
                                ? `/houses/${encodeURIComponent(parsed.house)}/stacks/${encodeURIComponent(parsed.stack)}`
                                : null;
                          const label = parsed?.chip
                            ? `${parsed.house}/${parsed.stack}/${parsed.chip}`
                            : addr;
                          return route ? (
                            <Link
                              key={addr}
                              to={route}
                              title={addr}
                              className="inline-flex items-center gap-1 rounded border border-border bg-bg-elevated px-2 py-0.5 font-mono text-fg hover:border-accent hover:text-accent"
                            >
                              <Cpu className="h-3 w-3 text-fg-muted" />
                              {label}
                            </Link>
                          ) : (
                            <code key={addr} className="font-mono text-fg-secondary">
                              {addr}
                            </code>
                          );
                        })}
                      </div>
                    )}

                    {incomingBacklinks.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 font-medium text-fg-secondary">
                          <Link2 className="h-3 w-3" />
                          Referenced by:
                        </span>
                        {incomingBacklinks.map((back) => (
                          <Link
                            key={back.canonicalAddress}
                            to={`/houses/${encodeURIComponent(back.houseAlias)}/stacks/${encodeURIComponent(back.stackAlias)}/chips/${encodeURIComponent(back.alias)}`}
                            className="inline-flex items-center gap-1 rounded border border-border bg-bg-elevated px-2 py-0.5 font-mono text-fg hover:border-accent hover:text-accent"
                          >
                            <Cpu className="h-3 w-3 text-fg-muted" />
                            {back.alias}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </Card>
          )}
        </section>
      </div>

      {/* Create Stack Modal */}
      <Modal
        open={newStackModalOpen}
        onClose={() => setNewStackModalOpen(false)}
        title={`Create Stack in /H{${houseAlias}}`}
        subtitle="Create an isolated or branched versioned knowledge context (/H{house}/S{stack})."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!stackAliasCheck.valid) {
              setModalError(stackAliasCheck.error ?? 'Invalid Stack alias.');
              return;
            }
            createStackMutation.mutate();
          }}
          className="space-y-4 text-xs"
        >
          <Field
            label="Stack alias"
            htmlFor="stack-alias"
            hint={
              newStackAlias.trim()
                ? `Canonical address: ${formatStackAddress(houseAlias, newStackAlias.trim())}`
                : 'ASCII letters, digits, dots (.), and underscores (_).'
            }
            error={
              newStackAlias.trim() && !stackAliasCheck.valid ? stackAliasCheck.error : undefined
            }
          >
            <Input
              id="stack-alias"
              required
              autoFocus
              mono
              value={newStackAlias}
              onChange={(e) => setNewStackAlias(e.target.value)}
              placeholder="e.g. Auth.v2 or Experiments_01"
              aria-invalid={Boolean(newStackAlias.trim() && !stackAliasCheck.valid)}
            />
          </Field>

          <Field
            label="Branch initial Chips from existing Stack"
            htmlFor="stack-parent"
            hint="Optional: copies current HEAD Chips from a parent Stack so agents can evolve a v2 context safely."
          >
            <Select
              id="stack-parent"
              value={newStackParent}
              onChange={(e) => setNewStackParent(e.target.value)}
              className="w-full"
            >
              <option value="">Empty Stack (start clean)</option>
              {stacks.map((s) => (
                <option key={s.alias} value={s.alias}>
                  S&#123;{s.alias}&#125; ({s.chipCount} Chips)
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Description" htmlFor="stack-desc">
            <Input
              id="stack-desc"
              value={newStackDesc}
              onChange={(e) => setNewStackDesc(e.target.value)}
              placeholder="Version scope and architectural intent…"
            />
          </Field>

          {modalError && (
            <div
              role="alert"
              className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error"
            >
              {modalError}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button variant="secondary" onClick={() => setNewStackModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={createStackMutation.isPending || !stackAliasCheck.valid}
            >
              {createStackMutation.isPending ? 'Creating…' : 'Create Stack'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Create Chip Modal */}
      <Modal
        open={newChipModalOpen}
        onClose={() => setNewChipModalOpen(false)}
        title={`Create Chip in /H{${houseAlias}}/S{${activeStackAlias}}`}
        subtitle="Add an addressable knowledge unit and initial Index (/I) payload."
        maxWidthClass="max-w-xl"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!chipAliasCheck.valid) {
              setModalError(chipAliasCheck.error ?? 'Invalid Chip alias.');
              return;
            }
            createChipMutation.mutate();
          }}
          className="space-y-3.5 text-xs"
        >
          <Field
            label="Chip alias"
            htmlFor="chip-alias"
            hint={
              newChipAlias.trim() ? (
                <span className="font-mono">
                  Address: {formatChipAddress(houseAlias, activeStackAlias, newChipAlias.trim())}
                </span>
              ) : (
                'Names with spaces are automatically quoted in canonical HSCI syntax (e.g. C{"Rate Limits"}/I).'
              )
            }
            error={newChipAlias.trim() && !chipAliasCheck.valid ? chipAliasCheck.error : undefined}
          >
            <Input
              id="chip-alias"
              required
              autoFocus
              mono
              value={newChipAlias}
              onChange={(e) => setNewChipAlias(e.target.value)}
              placeholder="e.g. Rate Limiting Policy or decision"
              aria-invalid={Boolean(newChipAlias.trim() && !chipAliasCheck.valid)}
            />
          </Field>

          <Field label="Index content (/I)" htmlFor="chip-content">
            <Textarea
              id="chip-content"
              mono
              rows={8}
              value={newChipContent}
              onChange={(e) => setNewChipContent(e.target.value)}
            />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Tags (optional)" htmlFor="new-chip-tags">
              <Input
                id="new-chip-tags"
                mono
                value={newChipTags}
                onChange={(e) => setNewChipTags(e.target.value)}
                placeholder="auth, policy"
              />
            </Field>
            <Field
              label="Related Chip (optional)"
              htmlFor="new-chip-related"
              hint={
                chipsInActiveStack.length > 0 ? (
                  <span className="flex flex-wrap gap-1">
                    {chipsInActiveStack.slice(0, 2).map((sib) => (
                      <button
                        key={sib.alias}
                        type="button"
                        onClick={() => setNewChipRelated(sib.canonicalAddress)}
                        className="rounded border border-border bg-bg-surface px-1 font-mono hover:border-accent hover:text-accent"
                      >
                        +{sib.alias}
                      </button>
                    ))}
                  </span>
                ) : undefined
              }
            >
              <Input
                id="new-chip-related"
                mono
                value={newChipRelated}
                onChange={(e) => setNewChipRelated(e.target.value)}
                placeholder="/H{...}/S{...}/C{...}/I"
              />
            </Field>
          </div>

          <Field label="Initial revision summary" htmlFor="chip-summary">
            <Input
              id="chip-summary"
              value={newChipSummary}
              onChange={(e) => setNewChipSummary(e.target.value)}
              placeholder="Document initial architecture decision…"
            />
          </Field>

          {modalError && (
            <div
              role="alert"
              className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error"
            >
              {modalError}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button variant="secondary" onClick={() => setNewChipModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={createChipMutation.isPending || !chipAliasCheck.valid}
            >
              {createChipMutation.isPending ? 'Creating…' : 'Create Chip'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
