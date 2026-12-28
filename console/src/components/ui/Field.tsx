import React, { useEffect, useRef } from 'react';
import clsx from 'clsx';
import { ChevronDown, Search, X } from 'lucide-react';

/** Shared single-line input look: default, hover, focus, error, and disabled states. */
export const inputBase =
  'h-9 rounded border border-border-strong bg-bg-elevated px-3 text-xs text-fg placeholder:text-fg-muted transition-colors hover:border-fg-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-border disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-status-error';

export const textareaBase =
  'rounded border border-border-strong bg-bg-elevated p-3 text-xs leading-5 text-fg placeholder:text-fg-muted transition-colors hover:border-fg-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-border disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-status-error';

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

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  mono?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { className, mono, ...rest },
  ref,
) {
  return (
    <textarea
      ref={ref}
      className={clsx(textareaBase, 'w-full', mono && 'font-mono', className)}
      {...rest}
    />
  );
});

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement> & { mono?: boolean }
>(function Select({ className, mono, children, ...rest }, ref) {
  return (
    <div className={clsx('relative inline-flex items-center', className?.includes('w-full') && 'w-full')}>
      <select
        ref={ref}
        className={clsx(
          inputBase,
          'appearance-none py-1.5 pr-8 leading-5',
          mono && 'font-mono',
          className,
        )}
        {...rest}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-secondary"
      />
    </div>
  );
});

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  return (el as HTMLElement).isContentEditable;
}

export function SearchInput({
  className,
  wrapperClassName,
  enableSlashShortcut = false,
  onClear,
  value,
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement> & {
  wrapperClassName?: string;
  /** Focus this filter input when pressing `/` outside editable fields and modals. */
  enableSlashShortcut?: boolean;
  onClear?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!enableSlashShortcut) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableElement(document.activeElement)) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enableSlashShortcut]);

  const hasValue = typeof value === 'string' && value.length > 0;

  return (
    <div className={clsx('relative min-w-[200px] max-w-sm flex-1', wrapperClassName)}>
      <Search
        aria-hidden
        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-muted"
      />
      <input
        ref={inputRef}
        type="search"
        value={value}
        className={clsx(
          inputBase,
          'w-full pl-9',
          (hasValue && onClear) || enableSlashShortcut ? 'pr-8' : '',
          className,
        )}
        {...rest}
      />
      {hasValue && onClear ? (
        <button
          type="button"
          onClick={() => {
            onClear();
            inputRef.current?.focus();
          }}
          aria-label="Clear filter"
          className="absolute right-2 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-fg-muted hover:bg-bg-hover hover:text-fg"
        >
          <X className="h-3 w-3" />
        </button>
      ) : enableSlashShortcut ? (
        <kbd
          aria-hidden
          className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-border bg-bg-surface px-1.5 font-mono text-2xs text-fg-muted sm:inline-block"
        >
          /
        </kbd>
      ) : null}
    </div>
  );
}

/** Label + control + hint/error, with consistent spacing between fields. */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  action,
  children,
  className,
}: {
  label: React.ReactNode;
  htmlFor: string;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx('space-y-1.5', className)}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={htmlFor} className="block text-xs font-medium text-fg">
          {label}
        </label>
        {action}
      </div>
      {children}
      {error ? (
        <p role="alert" className="text-2xs text-status-error">
          {error}
        </p>
      ) : hint ? (
        <p className="text-2xs text-fg-secondary">{hint}</p>
      ) : null}
    </div>
  );
}
