import React from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';

/** Standard page title block with primary action on the right. One primary CTA per page. */
export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx('flex flex-wrap items-start justify-between gap-4', className)}>
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-2xs font-medium text-fg-secondary">{eyebrow}</div>}
        <h1 className="text-xl font-semibold tracking-tight text-fg">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-xs text-fg-secondary">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Sub-section title bar used inside Overview and detail views. */
export function SectionHeader({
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
    <div className={clsx('flex flex-wrap items-center justify-between gap-2', className)}>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold tracking-tight text-fg">{title}</h2>
        {description && <p className="mt-0.5 text-2xs text-fg-secondary">{description}</p>}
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
        padded && 'p-4 sm:p-5',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Compact operational KPI tile backed strictly by real server counters. */
export function MetricTile({
  label,
  value,
  detail,
  icon: Icon,
  tone = 'default',
  to,
}: {
  label: string;
  value: React.ReactNode;
  detail?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: 'default' | 'success' | 'warning' | 'error';
  to?: string;
}) {
  const inner = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-2xs font-medium uppercase tracking-wider text-fg-secondary">
          {label}
        </span>
        {Icon && <Icon className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden />}
      </div>
      <div
        className={clsx(
          'mt-1.5 font-mono text-xl font-semibold tabular-nums leading-tight',
          tone === 'default' && 'text-fg',
          tone === 'success' && 'text-status-success',
          tone === 'warning' && 'text-status-warning',
          tone === 'error' && 'text-status-error',
        )}
      >
        {value}
      </div>
      {detail && <div className="mt-1 text-2xs text-fg-secondary">{detail}</div>}
    </>
  );

  if (to) {
    return (
      <Link
        to={to}
        className="block rounded-md border border-border bg-bg-elevated px-4 py-3.5 transition-colors hover:border-border-strong hover:bg-bg-hover/40"
      >
        {inner}
      </Link>
    );
  }

  return (
    <div className="rounded-md border border-border bg-bg-elevated px-4 py-3.5">{inner}</div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actions,
  children,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <Card className="px-6 py-12 text-center">
      {Icon && (
        <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-md border border-border bg-bg-surface text-fg-secondary">
          <Icon className="h-5 w-5" />
        </span>
      )}
      <h2 className="mt-3 text-sm font-semibold text-fg">{title}</h2>
      {description && (
        <p className="mx-auto mt-1 max-w-lg text-xs leading-relaxed text-fg-secondary">
          {description}
        </p>
      )}
      {children && <div className="mx-auto mt-4 max-w-lg text-left">{children}</div>}
      {actions && <div className="mt-5 flex flex-wrap justify-center gap-2">{actions}</div>}
    </Card>
  );
}

/** Loading placeholder rows for lists/tables. */
export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <Card className="divide-y divide-border" aria-busy="true" aria-live="polite">
      {Array.from({ length: rows }, (_, n) => (
        <div key={n} className="flex animate-pulse items-center justify-between gap-4 px-4 py-3.5">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3.5 w-36 rounded bg-bg-surface" />
            <div className="h-3 w-72 max-w-full rounded bg-bg-surface" />
          </div>
          <div className="h-3.5 w-20 shrink-0 rounded bg-bg-surface" />
        </div>
      ))}
    </Card>
  );
}

/** Loading placeholder grid for card layouts and Overview tiles. */
export function SkeletonCards({
  count = 4,
  columnsClass = 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
}: {
  count?: number;
  columnsClass?: string;
}) {
  return (
    <div className={clsx('grid gap-3', columnsClass)} aria-busy="true">
      {Array.from({ length: count }, (_, n) => (
        <div
          key={n}
          className="animate-pulse space-y-2.5 rounded-md border border-border bg-bg-elevated p-4"
        >
          <div className="h-3 w-24 rounded bg-bg-surface" />
          <div className="h-6 w-16 rounded bg-bg-surface" />
          <div className="h-3 w-36 max-w-full rounded bg-bg-surface" />
        </div>
      ))}
    </div>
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

/** Grouped toggle (Law of Common Region). Used for filters, view modes, and theme selection. */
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
            'inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-[5px] px-2.5 text-xs transition-colors',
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

/** Helper to make table rows or cards keyboard-activatable via Enter / Space. */
export function makeRowKeyboardProps(onActivate: () => void) {
  return {
    tabIndex: 0,
    'data-clickable': 'true' as const,
    onClick: onActivate,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onActivate();
      }
    },
  };
}
