import React from 'react';
import clsx from 'clsx';

/** Standard page title block with primary action on the right. One primary CTA per page. */
export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx('flex flex-wrap items-start justify-between gap-4', className)}>
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-fg">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-xs text-fg-secondary">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Single surface pattern. Use instead of ad-hoc bordered divs. */
export function Card({
  children,
  className,
  padded = false,
}: {
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <div
      className={clsx(
        'overflow-hidden rounded-md border border-border bg-bg-elevated',
        padded && 'p-4 sm:p-6',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actions,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <Card className="px-6 py-14 text-center">
      {Icon && (
        <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-md bg-bg-surface text-fg-secondary">
          <Icon className="h-5 w-5" />
        </span>
      )}
      <h2 className="mt-3 text-sm font-semibold text-fg">{title}</h2>
      {description && (
        <p className="mx-auto mt-1 max-w-md text-xs text-fg-secondary">{description}</p>
      )}
      {actions && <div className="mt-5 flex justify-center gap-2">{actions}</div>}
    </Card>
  );
}

/** Loading placeholder rows for lists/tables. */
export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <Card className="divide-y divide-border">
      {Array.from({ length: rows }, (_, n) => (
        <div key={n} className="flex animate-pulse justify-between px-4 py-4">
          <div className="space-y-2">
            <div className="h-4 w-36 rounded bg-bg-surface" />
            <div className="h-3 w-80 max-w-full rounded bg-bg-surface" />
          </div>
          <div className="h-4 w-24 rounded bg-bg-surface" />
        </div>
      ))}
    </Card>
  );
}

/** Toolbar row above lists: filters left, secondary controls right. */
export function Toolbar({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx('flex flex-wrap items-center justify-between gap-3', className)}>
      {children}
    </div>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  title?: string;
}

/** Grouped toggle (common region). Used for filters and theme selection. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (next: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={clsx(
        'inline-flex rounded border border-border bg-bg-surface p-0.5 text-xs',
        className,
      )}
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          title={opt.title}
          aria-pressed={value === opt.value}
          onClick={() => onChange(opt.value)}
          className={clsx(
            'inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-[5px] px-3 text-xs transition-colors',
            value === opt.value
              ? 'bg-bg-elevated font-medium text-fg shadow-sm'
              : 'text-fg-secondary hover:text-fg',
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
