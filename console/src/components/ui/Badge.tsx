import React from 'react';
import clsx from 'clsx';

export type BadgeVariant =
  | 'neutral'
  | 'mono'
  | 'accent'
  | 'success'
  | 'warning'
  | 'error';

export function Badge({
  children,
  variant = 'neutral',
  className,
  title,
}: {
  children: React.ReactNode;
  variant?: BadgeVariant;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={clsx(
        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium leading-none border whitespace-nowrap',
        variant === 'neutral' && 'bg-bg-surface text-fg-secondary border-border',
        variant === 'mono' && 'bg-bg-surface text-fg font-mono border-border text-[11px]',
        variant === 'accent' && 'bg-accent-subtle text-accent border-accent/25',
        variant === 'success' &&
          'bg-status-success-bg text-status-success border-status-success-border',
        variant === 'warning' &&
          'bg-status-warning-bg text-status-warning border-status-warning-border',
        variant === 'error' &&
          'bg-status-error-bg text-status-error border-status-error-border',
        className,
      )}
    >
      {children}
    </span>
  );
}

export function StatusDot({
  tone,
  pulse = false,
  label,
}: {
  tone: 'success' | 'warning' | 'error' | 'neutral';
  pulse?: boolean;
  label?: string;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="relative flex h-2 w-2 shrink-0">
        {pulse && tone === 'success' && (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-status-success opacity-45" />
        )}
        <span
          className={clsx(
            'relative inline-flex h-2 w-2 rounded-full',
            tone === 'success' && 'bg-status-success',
            tone === 'warning' && 'bg-status-warning',
            tone === 'error' && 'bg-status-error',
            tone === 'neutral' && 'bg-fg-muted',
          )}
        />
      </span>
      {label && <span className="text-xs text-fg-secondary">{label}</span>}
    </span>
  );
}
