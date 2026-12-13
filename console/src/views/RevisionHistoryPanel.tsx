import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GitCommitHorizontal, RotateCcw, AlertTriangle, Bot, User } from 'lucide-react';
import type { Chip } from '../domain/types';
import { useHscApi } from '../state/ApiContext';
import { formatRelativeTime, formatShortDate } from '../lib/format';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { DiffViewer } from '../components/ui/DiffViewer';
import { CopyButton } from '../components/ui/CopyButton';
import { Select } from '../components/ui/Field';
import { SkeletonRows } from '../components/ui/Layout';

export function RevisionHistoryPanel({
  chip,
  onRestored,
}: {
  chip: Chip;
  onRestored?: () => void;
}) {
  const { api } = useHscApi();
  const queryClient = useQueryClient();
  const [selectedRevisionId, setSelectedRevisionId] = useState<string>(chip.currentRevisionId);
  const [compareMode, setCompareMode] = useState<'parent' | 'head'>('parent');
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const { data: revisions = [], isLoading } = useQuery({
    queryKey: ['revisions', chip.houseAlias, chip.stackAlias, chip.alias],
    queryFn: () => api.listRevisions(chip.houseAlias, chip.stackAlias, chip.alias),
  });

  useEffect(() => {
    if (revisions.length > 0 && !revisions.some((r) => r.id === selectedRevisionId)) {
      setSelectedRevisionId(revisions[0]!.id);
    }
  }, [revisions, selectedRevisionId]);

  const selectedRevision =
    revisions.find((r) => r.id === selectedRevisionId) ?? revisions[0] ?? null;

  const restoreMutation = useMutation({
    mutationFn: (targetRevisionId: string) =>
      api.restoreRevision({
        houseAlias: chip.houseAlias,
        stackAlias: chip.stackAlias,
        chipAlias: chip.alias,
        targetRevisionId,
        expectedCurrentRevisionId: chip.currentRevisionId,
      }),
    onSuccess: () => {
      setRestoreError(null);
      void queryClient.invalidateQueries({
        queryKey: ['chips', chip.houseAlias, chip.stackAlias],
      });
      void queryClient.invalidateQueries({
        queryKey: ['revisions', chip.houseAlias, chip.stackAlias, chip.alias],
      });
      onRestored?.();
    },
    onError: (err) => {
      setRestoreError(err instanceof Error ? err.message : 'Restore failed.');
    },
  });

  if (isLoading) {
    return <SkeletonRows rows={3} />;
  }

  const beforeText =
    compareMode === 'parent' ? (selectedRevision?.previousContent ?? null) : chip.indexContent;
  const beforeLabel =
    compareMode === 'parent'
      ? selectedRevision?.parentRevisionId
        ? `Parent (${selectedRevision.parentRevisionId})`
        : 'Empty (Initial)'
      : `Canonical HEAD (${chip.currentRevisionId})`;

  return (
    <div className="space-y-4">
      {chip.conflictStatus === 'conflicted' && (
        <div className="flex items-start gap-2.5 rounded border border-status-warning-border bg-status-warning-bg p-3 text-xs">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-warning" />
          <div>
            <span className="font-semibold text-fg">Active conflict variants exist:</span> Direct
            revision restoration is locked until sibling{' '}
            <code className="font-mono">&#123;ClientHash&#125;</code> conflict variants are
            explicitly resolved, preventing silent data loss (RFC-0001 §4).
          </div>
        </div>
      )}

      {restoreError && (
        <div
          role="alert"
          className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-xs text-status-error"
        >
          {restoreError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Revision Timeline List */}
        <div
          role="listbox"
          aria-label="Revision timeline"
          className="max-h-[520px] divide-y divide-border overflow-y-auto rounded border border-border bg-bg-elevated lg:col-span-5"
        >
          {revisions.map((rev) => {
            const isSelected = rev.id === selectedRevision?.id;
            const isHead = rev.id === chip.currentRevisionId && !rev.isConflictVariant;
            return (
              <button
                key={rev.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => setSelectedRevisionId(rev.id)}
                className={`w-full px-3 py-2.5 text-left text-xs transition-colors ${
                  isSelected ? 'bg-accent-subtle/60' : 'hover:bg-bg-hover/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 font-mono">
                    <GitCommitHorizontal className="h-3.5 w-3.5 text-fg-muted" />
                    <span className="font-semibold text-fg">{rev.id}</span>
                    {isHead && <Badge variant="accent">HEAD</Badge>}
                    {rev.isConflictVariant && (
                      <Badge variant="warning">Variant &#123;{rev.conflictClientHash}&#125;</Badge>
                    )}
                  </div>
                  <span className="font-mono text-2xs text-fg-muted">
                    {formatRelativeTime(rev.timestamp)}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-fg">{rev.summary}</p>
                <div className="mt-1.5 flex items-center gap-2 font-mono text-2xs text-fg-secondary">
                  <span className="inline-flex items-center gap-1">
                    {rev.author.kind === 'agent' ? (
                      <Bot className="h-3 w-3 text-accent" />
                    ) : (
                      <User className="h-3 w-3" />
                    )}
                    @{rev.author.handle}
                  </span>
                  {rev.parentRevisionId && <span>← {rev.parentRevisionId}</span>}
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Revision Inspection & Diff */}
        <div className="space-y-3 lg:col-span-7">
          {selectedRevision && (
            <>
              <div className="space-y-2 rounded border border-border bg-bg-elevated p-3 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-fg">
                        {selectedRevision.id}
                      </span>
                      <CopyButton value={selectedRevision.id} />
                      <Badge
                        variant={
                          selectedRevision.approvalState === 'human-approved'
                            ? 'success'
                            : selectedRevision.approvalState === 'agent-proposed'
                              ? 'accent'
                              : 'neutral'
                        }
                      >
                        {selectedRevision.approvalState}
                      </Badge>
                    </div>
                    <p className="mt-1 font-medium text-fg">{selectedRevision.summary}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      aria-label="Diff comparison base"
                      value={compareMode}
                      onChange={(e) => setCompareMode(e.target.value as 'parent' | 'head')}
                    >
                      <option value="parent">Diff vs Parent revision</option>
                      <option value="head">Diff vs Canonical HEAD</option>
                    </Select>

                    {selectedRevision.id !== chip.currentRevisionId &&
                      chip.permissions.canWrite && (
                        <Button
                          size="xs"
                          variant="secondary"
                          disabled={
                            chip.conflictStatus === 'conflicted' || restoreMutation.isPending
                          }
                          title={
                            chip.conflictStatus === 'conflicted'
                              ? 'Resolve open conflicts before restoring an older revision'
                              : `Create a new canonical revision restoring ${selectedRevision.id}`
                          }
                          onClick={() => restoreMutation.mutate(selectedRevision.id)}
                        >
                          <RotateCcw className="h-3 w-3" />
                          Restore as new revision
                        </Button>
                      )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-2 font-mono text-2xs text-fg-secondary">
                  <span>Address: {selectedRevision.hsciAddress}</span>
                  <span>Author: {selectedRevision.author.displayName}</span>
                  <span>Timestamp: {formatShortDate(selectedRevision.timestamp)}</span>
                </div>
              </div>

              <DiffViewer
                beforeText={beforeText}
                afterText={selectedRevision.content}
                beforeLabel={beforeLabel}
                afterLabel={`Revision ${selectedRevision.id}`}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
