import React from 'react';
import clsx from 'clsx';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'xs' | 'sm' | 'md';
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'sm', className, children, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={clsx(
        'inline-flex items-center justify-center gap-1.5 rounded font-medium transition-colors disabled:opacity-45 disabled:pointer-events-none select-none whitespace-nowrap shrink-0',
        size === 'xs' && 'h-6 px-2 text-xs',
        size === 'sm' && 'h-8 px-2.5 text-xs',
        size === 'md' && 'h-9 px-3.5 text-sm',
        variant === 'primary' &&
          'bg-fg text-fg-inverse hover:opacity-90 border border-transparent',
        variant === 'secondary' &&
          'bg-bg-elevated text-fg border border-border hover:bg-bg-hover hover:border-border-strong',
        variant === 'ghost' && 'bg-transparent text-fg-secondary hover:text-fg hover:bg-bg-hover',
        variant === 'danger' &&
          'bg-status-error-bg text-status-error border border-status-error-border hover:bg-status-error hover:text-white',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
});
