import React from 'react';
import clsx from 'clsx';
import { Search } from 'lucide-react';

/** One input look for the whole app: default, focus, error and disabled states. */
export const inputBase =
  'h-9 rounded border border-border-strong bg-bg-elevated px-3 text-xs text-fg placeholder:text-fg-muted transition-colors hover:border-fg-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25 disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-status-error';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Render value in monospace (identifiers, addresses, tokens). */
  mono?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, mono, type = 'text', ...rest },
  ref,
) {
  return (
    <input
      ref={ref}
      type={type}
      className={clsx(inputBase, 'w-full', mono && 'font-mono', className)}
      {...rest}
    />
  );
});

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement> & { mono?: boolean }
>(function Select({ className, mono, children, ...rest }, ref) {
  return (
    <select ref={ref} className={clsx(inputBase, 'pr-8', mono && 'font-mono', className)} {...rest}>
      {children}
    </select>
  );
});

export function SearchInput({
  className,
  wrapperClassName,
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement> & {
  wrapperClassName?: string;
}) {
  return (
    <div className={clsx('relative min-w-[200px] flex-1 max-w-sm', wrapperClassName)}>
      <Search
        aria-hidden
        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-muted"
      />
      <input type="search" className={clsx(inputBase, 'w-full pl-9', className)} {...rest} />
    </div>
  );
}

/** Label + control + hint/error, with consistent spacing between fields. */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
  className,
}: {
  label: React.ReactNode;
  htmlFor: string;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx('space-y-1.5', className)}>
      <label htmlFor={htmlFor} className="block text-xs font-medium text-fg">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-2xs text-status-error">{error}</p>
      ) : hint ? (
        <p className="text-2xs text-fg-secondary">{hint}</p>
      ) : null}
    </div>
  );
}
