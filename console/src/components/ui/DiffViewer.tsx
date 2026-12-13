import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { computeLineDiff } from '../../lib/diff';

export function DiffViewer({
  beforeText,
  afterText,
  beforeLabel = 'Previous',
  afterLabel = 'Current',
}: {
  beforeText: string | null;
  afterText: string;
  beforeLabel?: string;
  afterLabel?: string;
}) {
  const [viewMode, setViewMode] = useState<'unified' | 'split'>('unified');
  const diff = useMemo(() => computeLineDiff(beforeText, afterText), [beforeText, afterText]);

  return (
    <div className="rounded border border-border bg-bg-elevated overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-bg-surface px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2 font-mono">
          <span className="text-fg-secondary">{beforeLabel}</span>
          <span className="text-fg-muted">→</span>
          <span className="text-fg font-medium">{afterLabel}</span>
          <span className="ml-2 text-status-success">+{diff.stats.additions}</span>
          <span className="text-status-error">-{diff.stats.deletions}</span>
        </div>
        <div className="inline-flex rounded border border-border bg-bg p-0.5">
          <button
            type="button"
            onClick={() => setViewMode('unified')}
            className={clsx(
              'rounded px-2 py-0.5 text-xs transition-colors',
              viewMode === 'unified'
                ? 'bg-bg-surface font-medium text-fg'
                : 'text-fg-secondary hover:text-fg',
            )}
          >
            Unified
          </button>
          <button
            type="button"
            onClick={() => setViewMode('split')}
            className={clsx(
              'rounded px-2 py-0.5 text-xs transition-colors',
              viewMode === 'split'
                ? 'bg-bg-surface font-medium text-fg'
                : 'text-fg-secondary hover:text-fg',
            )}
          >
            Split
          </button>
        </div>
      </div>

      {diff.identical ? (
        <div className="px-4 py-6 text-center text-xs text-fg-secondary font-mono">
          No content differences between {beforeLabel} and {afterLabel}.
        </div>
      ) : viewMode === 'unified' ? (
        <div className="overflow-x-auto font-mono text-xs">
          <table className="w-full border-collapse">
            <tbody>
              {diff.lines.map((line, idx) => (
                <tr
                  key={idx}
                  className={clsx(
                    line.kind === 'added' && 'bg-status-success-bg',
                    line.kind === 'removed' && 'bg-status-error-bg',
                  )}
                >
                  <td className="w-10 select-none border-r border-border px-2 py-0.5 text-right text-fg-muted">
                    {line.oldLineNumber ?? ''}
                  </td>
                  <td className="w-10 select-none border-r border-border px-2 py-0.5 text-right text-fg-muted">
                    {line.newLineNumber ?? ''}
                  </td>
                  <td
                    className={clsx(
                      'w-6 select-none px-1.5 py-0.5 text-center',
                      line.kind === 'added' && 'text-status-success font-semibold',
                      line.kind === 'removed' && 'text-status-error font-semibold',
                      line.kind === 'context' && 'text-fg-muted',
                    )}
                  >
                    {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}
                  </td>
                  <td className="whitespace-pre-wrap break-all px-2 py-0.5 text-fg">
                    {line.text || ' '}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border font-mono text-xs">
          <div className="overflow-x-auto">
            <div className="border-b border-border bg-bg-subtle px-2.5 py-1 text-2xs text-fg-secondary">
              {beforeLabel}
            </div>
            {diff.lines
              .filter((l) => l.kind !== 'added')
              .map((line, idx) => (
                <div
                  key={idx}
                  className={clsx(
                    'flex',
                    line.kind === 'removed' && 'bg-status-error-bg',
                  )}
                >
                  <span className="w-9 shrink-0 select-none border-r border-border px-1.5 py-0.5 text-right text-fg-muted">
                    {line.oldLineNumber ?? ''}
                  </span>
                  <span className="whitespace-pre-wrap break-all px-2 py-0.5 text-fg">
                    {line.text || ' '}
                  </span>
                </div>
              ))}
          </div>
          <div className="overflow-x-auto">
            <div className="border-b border-border bg-bg-subtle px-2.5 py-1 text-2xs text-fg-secondary">
              {afterLabel}
            </div>
            {diff.lines
              .filter((l) => l.kind !== 'removed')
              .map((line, idx) => (
                <div
                  key={idx}
                  className={clsx(
                    'flex',
                    line.kind === 'added' && 'bg-status-success-bg',
                  )}
                >
                  <span className="w-9 shrink-0 select-none border-r border-border px-1.5 py-0.5 text-right text-fg-muted">
                    {line.newLineNumber ?? ''}
                  </span>
                  <span className="whitespace-pre-wrap break-all px-2 py-0.5 text-fg">
                    {line.text || ' '}
                  </span>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
