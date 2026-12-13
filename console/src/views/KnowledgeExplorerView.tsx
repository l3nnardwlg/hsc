import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Layers,
  Cpu,
  ChevronRight,
  ChevronDown,
  Plus,
  Search,
  AlertTriangle,
  FileText,
  Code2,
  Pencil,
  History,
  GitMerge,
  Bot,
  User,
  Terminal,
  Lock,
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
import { RevisionHistoryPanel } from './RevisionHistoryPanel';

type ChipTab = 'rendered' | 'raw' | 'edit' | 'revisions' | 'conflicts';

export function KnowledgeExplorerView({
  initialTab = 'rendered',
}: {
  initialTab?: ChipTab;
}) {
  const { houseAlias = '', stackAlias, chipAlias } = useParams<{
    houseAlias: string;
    stackAlias?: string;
    chipAlias?: string;
  }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { api, mode } = useHscApi();

  const [treeFilter, setTreeFilter] = useState('');
  const [expandedStacks, setExpandedStacks] = useState<Record<string, boolean>>({});
  const [activeTab, setActiveTab] = useState<ChipTab>(initialTab);

  // Edit Index state
  const [draftContent, setDraftContent] = useState('');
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
  const [newChipSummary, setNewChipSummary] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);

  const { data: houses = [] } = useQuery({
    queryKey: ['houses', mode],
    queryFn: () => api.listHouses(),
  });

  const {
    data: house,
    error: houseError,
    refetch: refetchHouse,
  } = useQuery({
    queryKey: ['house', mode, houseAlias],
    queryFn: () => api.getHouse(houseAlias),
    enabled: Boolean(houseAlias),
  });

  const { data: stacks = [] } = useQuery({
    queryKey: ['stacks', mode, houseAlias],
    queryFn: () => api.listStacks(houseAlias),
    enabled: Boolean(houseAlias),
  });

  const activeStackAlias = stackAlias || house?.defaultStack || stacks[0]?.alias || '';

  useEffect(() => {
    if (activeStackAlias) {
      setExpandedStacks((prev) => ({ ...prev, [activeStackAlias]: true }));
    }
  }, [activeStackAlias]);

  const { data: chipsInActiveStack = [] } = useQuery({
    queryKey: ['chips', mode, houseAlias, activeStackAlias],
    queryFn: () => api.listChips(houseAlias, activeStackAlias),
    enabled: Boolean(houseAlias && activeStackAlias),
  });

  const selectedChip = useMemo(() => {
    if (!chipsInActiveStack.length) return null;
    if (chipAlias) {
      return chipsInActiveStack.find((c) => c.alias === chipAlias) ?? null;
    }
    return chipsInActiveStack[0] ?? null;
  }, [chipsInActiveStack, chipAlias]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, houseAlias, activeStackAlias, chipAlias]);

  useEffect(() => {
    if (selectedChip) {
      setDraftContent(selectedChip.indexContent);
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

  const saveEditMutation = useMutation({
    mutationFn: () => {
      if (!selectedChip) throw new Error('No Chip selected');
      return api.updateChipIndex({
        houseAlias: selectedChip.houseAlias,
        stackAlias: selectedChip.stackAlias,
        chipAlias: selectedChip.alias,
        expectedRevisionId: selectedChip.currentRevisionId,
        indexContent: draftContent,
        summary: commitSummary || `Update ${selectedChip.alias}`,
        approvalState: 'human-approved',
      });
    },
    onSuccess: () => {
      setEditError(null);
      setActiveTab('rendered');
      void queryClient.invalidateQueries({
        queryKey: ['chips', mode, houseAlias, activeStackAlias],
      });
      void queryClient.invalidateQueries({
        queryKey: ['revisions', mode, houseAlias, activeStackAlias],
      });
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
        resolutionSummary,
        resolvedVariantIds: selectedChip.conflictVariants.map((v) => v.id),
      });
    },
    onSuccess: () => {
      setConflictError(null);
      setActiveTab('rendered');
      void queryClient.invalidateQueries({
        queryKey: ['chips', mode, houseAlias, activeStackAlias],
      });
      void queryClient.invalidateQueries({ queryKey: ['houses', mode] });
      void queryClient.invalidateQueries({ queryKey: ['instance-status', mode] });
    },
    onError: (err) => {
      setConflictError(err instanceof Error ? err.message : 'Conflict resolution failed.');
    },
  });

  const createStackMutation = useMutation({
    mutationFn: () =>
      api.createStack({
        houseAlias,
        alias: newStackAlias,
        description: newStackDesc,
        parentStackAlias: newStackParent || null,
      }),
    onSuccess: (created) => {
      setNewStackModalOpen(false);
      setNewStackAlias('');
      setNewStackDesc('');
      setModalError(null);
      void queryClient.invalidateQueries({ queryKey: ['stacks', mode, houseAlias] });
      void queryClient.invalidateQueries({ queryKey: ['houses', mode] });
      navigate(
        `/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(created.alias)}`,
      );
    },
    onError: (err) => setModalError(err instanceof Error ? err.message : 'Failed to create Stack.'),
  });

  const createChipMutation = useMutation({
    mutationFn: () =>
      api.createChip({
        houseAlias,
        stackAlias: activeStackAlias,
        alias: newChipAlias,
        indexContent: newChipContent,
        summary: newChipSummary || `Initialize ${newChipAlias}`,
      }),
    onSuccess: (created) => {
      setNewChipModalOpen(false);
      setNewChipAlias('');
      setNewChipContent('# Specification\n\n');
      setNewChipSummary('');
      setModalError(null);
      void queryClient.invalidateQueries({
        queryKey: ['chips', mode, houseAlias, activeStackAlias],
      });
      void queryClient.invalidateQueries({ queryKey: ['stacks', mode, houseAlias] });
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
  const filteredChips = chipsInActiveStack.filter((c) =>
    treeFilter.trim()
      ? c.alias.toLowerCase().includes(treeFilter.trim().toLowerCase()) ||
        c.tags.some((t) => t.toLowerCase().includes(treeFilter.trim().toLowerCase()))
      : true,
  );

  const selectedVariant =
    selectedChip?.conflictVariants.find((v) => v.id === selectedVariantId) ??
    selectedChip?.conflictVariants[0] ??
    null;

  return (
    <div className="space-y-4">
      {/* Top Breadcrumb & HSCI Address Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-bg-elevated px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono">
          <Link to="/houses" className="text-fg-secondary hover:text-fg font-sans font-medium">
            Houses
          </Link>
          <ChevronRight className="h-3.5 w-3.5 text-fg-muted" />

          {/* House switcher */}
          <select
            aria-label="Switch House"
            value={houseAlias}
            onChange={(e) => navigate(`/houses/${encodeURIComponent(e.target.value)}`)}
            className="rounded border border-border bg-bg-surface px-2 py-0.5 font-mono text-xs font-semibold text-fg"
          >
            {houses.map((h) => (
              <option key={h.alias} value={h.alias}>
                H&#123;{h.alias}&#125;
              </option>
            ))}
          </select>

          {activeStackAlias && (
            <>
              <ChevronRight className="h-3.5 w-3.5 text-fg-muted" />
              <select
                aria-label="Switch Stack"
                value={activeStackAlias}
                onChange={(e) =>
                  navigate(
                    `/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(e.target.value)}`,
                  )
                }
                className="rounded border border-border bg-bg-surface px-2 py-0.5 font-mono text-xs text-fg"
              >
                {stacks.map((s) => (
                  <option key={s.alias} value={s.alias}>
                    S&#123;{s.alias}&#125;
                  </option>
                ))}
              </select>
            </>
          )}

          {selectedChip && (
            <>
              <ChevronRight className="h-3.5 w-3.5 text-fg-muted" />
              <span className="rounded border border-border bg-bg-subtle px-2 py-0.5 font-semibold text-fg">
                C&#123;
                {/\s/.test(selectedChip.alias) ? `"${selectedChip.alias}"` : selectedChip.alias}
                &#125;
              </span>
              <ChevronRight className="h-3.5 w-3.5 text-fg-muted" />
              <span className="text-accent font-semibold" title="Chip Index Payload (RFC-0001 §2)">
                I
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedChip ? (
            <div className="flex items-center gap-1 rounded border border-border bg-bg-surface px-2 py-1 font-mono text-2xs text-fg">
              <span className="truncate max-w-[300px] sm:max-w-none select-all">
                {selectedChip.canonicalAddress}
              </span>
              <CopyButton value={selectedChip.canonicalAddress} label="HSCI" />
            </div>
          ) : activeStackAlias ? (
            <div className="flex items-center gap-1 rounded border border-border bg-bg-surface px-2 py-1 font-mono text-2xs text-fg">
              <span>{formatStackAddress(houseAlias, activeStackAlias)}</span>
              <CopyButton value={formatStackAddress(houseAlias, activeStackAlias)} />
            </div>
          ) : (
            <div className="flex items-center gap-1 rounded border border-border bg-bg-surface px-2 py-1 font-mono text-2xs text-fg">
              <span>{formatHouseAddress(houseAlias)}</span>
              <CopyButton value={formatHouseAddress(houseAlias)} />
            </div>
          )}
        </div>
      </div>

      {/* Main Split Layout: Compact Left Tree + Right Content Explorer */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
        {/* Left Navigation Tree */}
        <aside
          aria-label="HSCI hierarchy tree"
          className="md:col-span-4 lg:col-span-3 rounded-md border border-border bg-bg-elevated overflow-hidden"
        >
          <div className="border-b border-border bg-bg-surface px-3 py-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-fg">
              <Building2 className="h-3.5 w-3.5 text-fg-secondary" />
              <span>{houseAlias}</span>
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
              {activeStackAlias && (
                <Button
                  size="xs"
                  variant="ghost"
                  title="Create new Chip in current Stack"
                  onClick={() => {
                    setModalError(null);
                    setNewChipModalOpen(true);
                  }}
                >
                  <Plus className="h-3 w-3" />
                  Chip
                </Button>
              )}
            </div>
          </div>

          <div className="p-2 border-b border-border">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-fg-muted" />
              <input
                type="text"
                value={treeFilter}
                onChange={(e) => setTreeFilter(e.target.value)}
                placeholder="Filter Chips in Stack..."
                aria-label="Filter Chips in Stack"
                className="h-7 w-full rounded border border-border bg-bg pl-7 pr-2 text-xs text-fg placeholder:text-fg-muted focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          <div className="max-h-[600px] overflow-y-auto py-1.5 text-xs">
            {stacks.map((stack) => {
              const isCurrentStack = stack.alias === activeStackAlias;
              const isExpanded = Boolean(expandedStacks[stack.alias] || isCurrentStack);
              return (
                <div key={stack.alias}>
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedStacks((prev) => ({
                        ...prev,
                        [stack.alias]: !isExpanded,
                      }));
                      if (!isCurrentStack) {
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
                    <span className="flex items-center gap-1.5 truncate">
                      {isExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
                      )}
                      <Layers className="h-3.5 w-3.5 shrink-0 text-fg-secondary" />
                      <span className="truncate">{stack.alias}</span>
                    </span>
                    <span className="flex items-center gap-1">
                      {stack.openConflictsCount > 0 && (
                        <span
                          className="h-2 w-2 rounded-full bg-status-warning"
                          title={`${stack.openConflictsCount} conflict(s)`}
                        />
                      )}
                      <span className="text-2xs text-fg-muted">{stack.chipCount}</span>
                    </span>
                  </button>

                  {isCurrentStack && isExpanded && (
                    <div className="pl-5 pr-1.5 py-1 space-y-0.5">
                      {filteredChips.length === 0 ? (
                        <div className="px-2.5 py-2 text-2xs text-fg-muted">
                          No Chips match filter.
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
                                  ? 'bg-accent-subtle text-accent font-medium'
                                  : 'text-fg hover:bg-bg-hover',
                              )}
                            >
                              <span className="flex items-center gap-1.5 truncate">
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
            })}
          </div>

          {activeStackObj && (
            <div className="border-t border-border bg-bg-subtle p-2.5 space-y-1.5 text-2xs text-fg-secondary">
              <div className="flex items-center justify-between font-mono">
                <span>Brain Sync context</span>
                <span className="text-fg">{activeStackObj.subscribedClientsCount} clients · {activeStackObj.activeAgentsCount} agents</span>
              </div>
              <CopyCodeRow
                prefix="$"
                code={`hsc watch ${formatCliReference(houseAlias, activeStackAlias)}`}
              />
            </div>
          )}
        </aside>

        {/* Right Main Content Panel */}
        <section className="md:col-span-8 lg:col-span-9 space-y-4">
          {!selectedChip ? (
            <div className="rounded-md border border-border bg-bg-elevated p-8 text-center">
              <Cpu className="mx-auto h-7 w-7 text-fg-muted" />
              <h2 className="mt-2 text-sm font-semibold text-fg">
                No Chips in Stack {activeStackAlias || '—'}
              </h2>
              <p className="mt-1 text-xs text-fg-secondary">
                Create the first Chip in this Stack to store shared specifications, architectural
                decisions, or agent context.
              </p>
              {activeStackAlias && (
                <div className="mt-4">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => setNewChipModalOpen(true)}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Create Chip
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-md border border-border bg-bg-elevated overflow-hidden">
              {/* Chip Metadata & Action Toolbar */}
              <div className="border-b border-border bg-bg-surface px-4 py-3 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-base font-semibold text-fg">{selectedChip.alias}</h1>
                      <Badge variant="mono">{selectedChip.currentRevisionId}</Badge>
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
                      {selectedChip.conflictStatus === 'conflicted' && (
                        <Badge variant="warning">
                          <AlertTriangle className="h-3 w-3" />
                          {selectedChip.conflictVariants.length} conflict variants
                        </Badge>
                      )}
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-fg-secondary font-mono">
                      <span className="inline-flex items-center gap-1">
                        {selectedChip.author.kind === 'agent' ? (
                          <Bot className="h-3 w-3 text-accent" />
                        ) : (
                          <User className="h-3 w-3" />
                        )}
                        {selectedChip.author.displayName}
                        {selectedChip.author.clientHash && ` (${selectedChip.author.clientHash})`}
                      </span>
                      <span>Updated {formatRelativeTime(selectedChip.updatedAt)}</span>
                      <span>{formatBytes(selectedChip.sizeBytes)}</span>
                      {selectedChip.parentRevisionId && (
                        <span>parent: {selectedChip.parentRevisionId}</span>
                      )}
                    </div>
                  </div>

                  {/* Mode Switcher Tabs */}
                  <div className="flex flex-wrap items-center gap-1">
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
                        onClick={() => setActiveTab(tabKey)}
                        className={clsx(
                          'inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium transition-colors',
                          activeTab === tabKey
                            ? 'border-border-strong bg-bg-elevated text-fg shadow-sm'
                            : 'border-transparent text-fg-secondary hover:text-fg hover:bg-bg-hover',
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {label}
                      </button>
                    ))}
                    {selectedChip.conflictStatus === 'conflicted' && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('conflicts')}
                        className={clsx(
                          'inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium transition-colors',
                          activeTab === 'conflicts'
                            ? 'border-status-warning bg-status-warning-bg text-status-warning'
                            : 'border-status-warning-border bg-status-warning-bg/60 text-status-warning hover:bg-status-warning-bg',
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
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={() => setActiveTab('conflicts')}
                    >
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
                    <div className="flex items-center justify-between text-2xs font-mono text-fg-secondary">
                      <span>Raw HSCI Index payload ({selectedChip.canonicalAddress})</span>
                      <CopyButton value={selectedChip.indexContent} label="Copy raw content" />
                    </div>
                    <pre className="overflow-x-auto rounded border border-border bg-bg-surface p-4 font-mono text-xs leading-5 text-fg whitespace-pre-wrap">
                      {selectedChip.indexContent}
                    </pre>
                  </div>
                )}

                {activeTab === 'edit' && (
                  <div className="space-y-3">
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
                        <div className="flex items-center justify-between text-xs text-fg-secondary">
                          <span>
                            Editing against base revision{' '}
                            <code className="font-mono text-fg">
                              {selectedChip.currentRevisionId}
                            </code>
                          </span>
                          <span className="font-mono text-2xs">Markdown / UTF-8 text</span>
                        </div>
                        <textarea
                          value={draftContent}
                          onChange={(e) => setDraftContent(e.target.value)}
                          rows={14}
                          aria-label="Chip Index content editor"
                          className="w-full rounded border border-border bg-bg p-3 font-mono text-xs leading-5 text-fg focus:border-accent focus:outline-none"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={commitSummary}
                            onChange={(e) => setCommitSummary(e.target.value)}
                            placeholder="Describe knowledge change (revision summary)..."
                            aria-label="Revision summary"
                            className="h-8 flex-1 min-w-[220px] rounded border border-border bg-bg px-2.5 text-xs text-fg focus:border-accent focus:outline-none"
                          />
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setDraftContent(selectedChip.indexContent);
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
                            {saveEditMutation.isPending ? 'Committing...' : 'Commit Revision'}
                          </Button>
                        </div>
                        {editError && (
                          <div className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-xs text-status-error">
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
                    <div className="rounded border border-border bg-bg-surface p-3 text-xs space-y-1">
                      <div className="font-semibold text-fg">
                        RFC-0001 §4 Conflict Variant Resolution
                      </div>
                      <p className="text-fg-secondary">
                        Canonical address{' '}
                        <code className="font-mono text-fg">{selectedChip.canonicalAddress}</code>{' '}
                        remained pinned at <code className="font-mono">{selectedChip.currentRevisionId}</code>{' '}
                        while competing edits were preserved under client-attributed addresses.
                      </p>
                    </div>

                    {/* Variant Selector Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {selectedChip.conflictVariants.map((variant) => {
                        const active = selectedVariant?.id === variant.id;
                        return (
                          <div
                            key={variant.id}
                            onClick={() => setSelectedVariantId(variant.id)}
                            className={clsx(
                              'cursor-pointer rounded border p-3 text-xs transition-colors space-y-1.5',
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
                            <div className="font-mono text-2xs text-fg break-all">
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
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-fg">
                          Merged Canonical Index Content
                        </span>
                        <button
                          type="button"
                          onClick={() => setResolutionContent(selectedChip.indexContent)}
                          className="text-2xs text-accent hover:underline"
                        >
                          Reset to current canonical baseline
                        </button>
                      </div>
                      <textarea
                        value={resolutionContent}
                        onChange={(e) => setResolutionContent(e.target.value)}
                        rows={10}
                        aria-label="Conflict resolution content"
                        className="w-full rounded border border-border bg-bg p-3 font-mono text-xs leading-5 text-fg focus:border-accent focus:outline-none"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={resolutionSummary}
                          onChange={(e) => setResolutionSummary(e.target.value)}
                          placeholder="Resolution summary..."
                          aria-label="Conflict resolution summary"
                          className="h-8 flex-1 rounded border border-border bg-bg px-2.5 text-xs text-fg"
                        />
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={resolveConflictMutation.isPending}
                          onClick={() => resolveConflictMutation.mutate()}
                        >
                          <GitMerge className="h-3.5 w-3.5" />
                          {resolveConflictMutation.isPending
                            ? 'Committing resolution...'
                            : 'Commit Resolved Canonical Revision'}
                        </Button>
                      </div>
                      {conflictError && (
                        <div className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-xs text-status-error">
                          {conflictError}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Footer Bar: CLI Access, Tags & Related Chips */}
              <div className="border-t border-border bg-bg-subtle px-4 py-3 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-mono text-2xs text-fg-secondary">
                    <Terminal className="h-3.5 w-3.5" />
                    <span>hsc read {selectedChip.cliReference}</span>
                    <CopyButton value={`hsc read ${selectedChip.cliReference}`} />
                  </div>
                  {selectedChip.tags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      {selectedChip.tags.map((tag) => (
                        <Badge key={tag} variant="mono">
                          #{tag}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>

                {selectedChip.relatedAddresses.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2 text-2xs">
                    <span className="text-fg-secondary font-medium">Related Chips:</span>
                    {selectedChip.relatedAddresses.map((addr) => {
                      const parsed = parseHsciAddress(addr);
                      const route =
                        parsed?.house && parsed?.stack && parsed?.chip
                          ? `/houses/${encodeURIComponent(parsed.house)}/stacks/${encodeURIComponent(parsed.stack)}/chips/${encodeURIComponent(parsed.chip)}`
                          : null;
                      return route ? (
                        <Link
                          key={addr}
                          to={route}
                          className="rounded border border-border bg-bg-elevated px-2 py-0.5 font-mono text-fg hover:border-accent hover:text-accent"
                        >
                          {addr}
                        </Link>
                      ) : (
                        <code key={addr} className="font-mono text-fg-secondary">
                          {addr}
                        </code>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Create Stack Modal */}
      <Modal
        open={newStackModalOpen}
        onClose={() => setNewStackModalOpen(false)}
        title={`Create Stack in /H{${houseAlias}}`}
        subtitle="Create an isolated or branched versioned knowledge context."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const v = validateStackAlias(newStackAlias);
            if (!v.valid) {
              setModalError(v.error ?? 'Invalid Stack alias.');
              return;
            }
            createStackMutation.mutate();
          }}
          className="space-y-3 text-xs"
        >
          <div>
            <label htmlFor="stack-alias" className="block font-medium text-fg mb-1">
              Stack alias (letters, digits, dots, underscores)
            </label>
            <input
              id="stack-alias"
              type="text"
              required
              value={newStackAlias}
              onChange={(e) => setNewStackAlias(e.target.value)}
              placeholder="e.g. Auth.v3 or Experiments_01"
              className="h-8 w-full rounded border border-border bg-bg px-2.5 font-mono text-xs text-fg"
            />
          </div>
          <div>
            <label htmlFor="stack-parent" className="block font-medium text-fg mb-1">
              Branch initial Chips from existing Stack (optional)
            </label>
            <select
              id="stack-parent"
              value={newStackParent}
              onChange={(e) => setNewStackParent(e.target.value)}
              className="h-8 w-full rounded border border-border bg-bg px-2 text-xs text-fg"
            >
              <option value="">Empty Stack</option>
              {stacks.map((s) => (
                <option key={s.alias} value={s.alias}>
                  {s.alias} ({s.chipCount} Chips)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="stack-desc" className="block font-medium text-fg mb-1">
              Description
            </label>
            <input
              id="stack-desc"
              type="text"
              value={newStackDesc}
              onChange={(e) => setNewStackDesc(e.target.value)}
              placeholder="Version scope and intent..."
              className="h-8 w-full rounded border border-border bg-bg px-2.5 text-xs text-fg"
            />
          </div>
          {modalError && (
            <div className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error">
              {modalError}
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button variant="secondary" onClick={() => setNewStackModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={createStackMutation.isPending}>
              Create Stack
            </Button>
          </div>
        </form>
      </Modal>

      {/* Create Chip Modal */}
      <Modal
        open={newChipModalOpen}
        onClose={() => setNewChipModalOpen(false)}
        title={`Create Chip in /H{${houseAlias}}/S{${activeStackAlias}}`}
        subtitle="Add a new addressable knowledge unit and initial Index (/I) payload."
        maxWidthClass="max-w-xl"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const v = validateChipAlias(newChipAlias);
            if (!v.valid) {
              setModalError(v.error ?? 'Invalid Chip alias.');
              return;
            }
            createChipMutation.mutate();
          }}
          className="space-y-3 text-xs"
        >
          <div>
            <label htmlFor="chip-alias" className="block font-medium text-fg mb-1">
              Chip alias
            </label>
            <input
              id="chip-alias"
              type="text"
              required
              value={newChipAlias}
              onChange={(e) => setNewChipAlias(e.target.value)}
              placeholder='e.g. Rate Limiting Policy or decision'
              className="h-8 w-full rounded border border-border bg-bg px-2.5 font-mono text-xs text-fg"
            />
            {newChipAlias.trim() && (
              <p className="mt-1 font-mono text-2xs text-fg-secondary">
                Address: {formatChipAddress(houseAlias, activeStackAlias, newChipAlias.trim())}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="chip-content" className="block font-medium text-fg mb-1">
              Index content (/I)
            </label>
            <textarea
              id="chip-content"
              rows={8}
              value={newChipContent}
              onChange={(e) => setNewChipContent(e.target.value)}
              className="w-full rounded border border-border bg-bg p-2.5 font-mono text-xs text-fg"
            />
          </div>
          <div>
            <label htmlFor="chip-summary" className="block font-medium text-fg mb-1">
              Initial revision summary
            </label>
            <input
              id="chip-summary"
              type="text"
              value={newChipSummary}
              onChange={(e) => setNewChipSummary(e.target.value)}
              placeholder="Document initial decision..."
              className="h-8 w-full rounded border border-border bg-bg px-2.5 text-xs text-fg"
            />
          </div>
          {modalError && (
            <div className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error">
              {modalError}
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button variant="secondary" onClick={() => setNewChipModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={createChipMutation.isPending}>
              Create Chip
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
