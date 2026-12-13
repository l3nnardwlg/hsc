import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import clsx from 'clsx';

export function CopyButton({
  value,
  label,
  className,
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Fallback for restricted contexts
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
      title={`Copy ${label ?? value}`}
      aria-label={`Copy ${label ?? value}`}
      className={clsx(
        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-fg-secondary hover:text-fg hover:bg-bg-hover border border-transparent hover:border-border transition-colors',
        className,
      )}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-status-success" />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
      {label && <span>{copied ? 'Copied' : label}</span>}
    </button>
  );
}

export function CopyCodeRow({
  code,
  prefix,
  className,
}: {
  code: string;
  prefix?: string;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        'flex items-center justify-between gap-2 rounded border border-border bg-bg-surface px-2.5 py-1.5 font-mono text-xs text-fg',
        className,
      )}
    >
      <div className="truncate">
        {prefix && <span className="text-fg-muted select-none mr-1.5">{prefix}</span>}
        <span className="select-all">{code}</span>
      </div>
      <CopyButton value={code} />
    </div>
  );
}
