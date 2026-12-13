import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import clsx from 'clsx';

export function CopyButton({
  value,
  label,
  copiedLabel = 'Copied',
  className,
}: {
  value: string;
  label?: string;
  copiedLabel?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = value;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.stopPropagation();
        }
      }}
      title={copied ? copiedLabel : `Copy ${label ?? value}`}
      aria-label={copied ? `${copiedLabel} ${label ?? value}` : `Copy ${label ?? value}`}
      className={clsx(
        'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-2xs font-medium transition-colors',
        copied
          ? 'border-status-success-border bg-status-success-bg text-status-success'
          : 'border-transparent text-fg-secondary hover:border-border hover:bg-bg-hover hover:text-fg',
        className,
      )}
    >
      {copied ? (
        <Check className="h-3 w-3 text-status-success" />
      ) : (
        <Copy className="h-3 w-3" />
      )}
      {label ? <span>{copied ? copiedLabel : label}</span> : copied ? <span>{copiedLabel}</span> : null}
    </button>
  );
}

export function CopyCodeRow({
  code,
  prefix,
  label,
  wrap = false,
  className,
}: {
  code: string;
  prefix?: string;
  label?: string;
  wrap?: boolean;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        'flex items-center justify-between gap-2 rounded border border-border bg-bg-surface px-2.5 py-1.5 font-mono text-xs text-fg',
        className,
      )}
    >
      <div className={clsx('min-w-0', wrap ? 'break-all' : 'truncate')}>
        {prefix && <span className="mr-1.5 select-none text-fg-muted">{prefix}</span>}
        <span className="select-all">{code}</span>
      </div>
      <CopyButton value={code} label={label} className="shrink-0" />
    </div>
  );
}
