import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

function sanitizeHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  const trimmed = href.trim();
  // Strip ASCII control characters before checking dangerous schemes
  const normalized = trimmed.replace(/[\u0000-\u001f\u007f]/g, '');
  if (/^(javascript|vbscript|data):/i.test(normalized)) {
    return undefined;
  }
  return trimmed;
}

export function MarkdownView({ content }: { content: string }) {
  return (
    <div className="hsc-markdown text-sm leading-relaxed text-fg space-y-3">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h2 className="text-base font-semibold tracking-tight text-fg border-b border-border pb-1.5">
              {children}
            </h2>
          ),
          h2: ({ children }) => (
            <h3 className="text-sm font-semibold tracking-tight text-fg pt-2">{children}</h3>
          ),
          h3: ({ children }) => (
            <h4 className="text-xs font-semibold uppercase tracking-wider text-fg-secondary pt-1">
              {children}
            </h4>
          ),
          p: ({ children }) => <p className="text-sm text-fg leading-6">{children}</p>,
          ul: ({ children }) => (
            <ul className="list-disc pl-5 space-y-1 text-sm text-fg">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 space-y-1 text-sm text-fg">{children}</ol>
          ),
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-accent bg-bg-surface px-3 py-2 text-xs text-fg-secondary rounded-r">
              {children}
            </blockquote>
          ),
          code: ({ className, children }) => {
            const isBlock = Boolean(className) || String(children).includes('\n');
            if (isBlock) {
              return (
                <code className="block overflow-x-auto rounded border border-border bg-bg-surface p-3 font-mono text-xs leading-5 text-fg">
                  {children}
                </code>
              );
            }
            return (
              <code className="rounded border border-border bg-bg-surface px-1 py-0.5 font-mono text-xs text-fg">
                {children}
              </code>
            );
          },
          pre: ({ children }) => <pre className="my-2">{children}</pre>,
          table: ({ children }) => (
            <div className="overflow-x-auto rounded border border-border">
              <table className="w-full border-collapse text-left text-xs">{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-bg-surface border-b border-border text-fg-secondary">
              {children}
            </thead>
          ),
          th: ({ children }) => <th className="px-3 py-2 font-medium">{children}</th>,
          td: ({ children }) => (
            <td className="px-3 py-2 border-t border-border text-fg">{children}</td>
          ),
          a: ({ href, children }) => {
            const safe = sanitizeHref(href);
            if (!safe) return <span>{children}</span>;
            return (
              <a
                href={safe}
                target="_blank"
                rel="noopener noreferrer"
                className="text-accent underline underline-offset-2 hover:text-accent-hover"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
