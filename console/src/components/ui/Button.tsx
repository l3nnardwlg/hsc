import React from 'react';
import clsx from 'clsx';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'xs' | 'sm' | 'md';
}

/**
 * One primary (accent), one secondary (outlined), one ghost, plus danger.
 * Heights: xs 28px (inline row actions), sm 36px (default), md 40px.
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'sm', className, children, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={clsx(
        'inline-flex items-center justify-center gap-1.5 rounded font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none select-none whitespace-nowrap shrink-0',
        size === 'xs' && 'h-7 px-2.5 text-xs',
        size === 'sm' && 'h-9 px-3.5 text-xs',
        size === 'md' && 'h-10 px-4 text-sm',
        variant === 'primary' &&
          'bg-accent-solid text-accent-fg border border-transparent hover:bg-accent-solid-hover shadow-sm',
        variant === 'secondary' &&
          'bg-bg-elevated text-fg border border-border-strong hover:bg-bg-hover',
        variant === 'ghost' && 'bg-transparent text-fg-secondary hover:text-fg hover:bg-bg-hover',
        variant === 'danger' &&
          'bg-status-error-bg text-status-error border border-status-error-border hover:bg-status-error hover:text-bg',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
});
