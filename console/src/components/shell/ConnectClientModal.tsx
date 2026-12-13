import { useState } from 'react';
import { Terminal, ShieldCheck, Globe } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { CopyCodeRow } from '../ui/CopyButton';
import { Badge } from '../ui/Badge';

export function ConnectClientModal({
  open,
  onClose,
  serverUrl,
  defaultHouse = 'zeitgeist',
  defaultStack = 'Auth.v1',
}: {
  open: boolean;
  onClose: () => void;
  serverUrl: string;
  defaultHouse?: string;
  defaultStack?: string;
}) {
  const [platform, setPlatform] = useState<'linux-macos' | 'windows' | 'docker'>('linux-macos');
  const normalizedUrl = serverUrl.replace(/\/+$/, '');

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Connect an HSC Client"
      subtitle="Pair a developer workstation, headless server, or agent host directly with your self-hosted HSC instance."
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4 text-xs">
        <div className="flex items-center justify-between rounded border border-border bg-bg-surface px-3 py-2">
          <div className="flex items-center gap-2">
            <Globe className="h-3.5 w-3.5 text-fg-secondary" />
            <span className="text-fg-secondary">Target self-hosted server:</span>
            <code className="font-mono font-medium text-fg">{normalizedUrl}</code>
          </div>
          <Badge variant="neutral">No AGF cloud relay</Badge>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-medium text-fg">1. Authenticate client with browser flow</span>
            <div className="inline-flex rounded border border-border bg-bg p-0.5 text-2xs">
              {(
                [
                  ['linux-macos', 'Linux / macOS'],
                  ['windows', 'Windows'],
                  ['docker', 'Headless / CI'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPlatform(key)}
                  className={`rounded px-2 py-0.5 ${
                    platform === key
                      ? 'bg-bg-surface font-medium text-fg'
                      : 'text-fg-secondary hover:text-fg'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {platform === 'linux-macos' && (
            <CopyCodeRow prefix="$" code={`hsc connect --server ${normalizedUrl}`} />
          )}
          {platform === 'windows' && (
            <CopyCodeRow prefix="PS>" code={`hsc.exe connect --server ${normalizedUrl}`} />
          )}
          {platform === 'docker' && (
            <CopyCodeRow
              prefix="$"
              code={`hsc connect --server ${normalizedUrl} --auth-key <HSC_REGKEY>`}
            />
          )}
          <p className="mt-1.5 text-fg-secondary">
            {platform === 'docker'
              ? 'Generate a scoped pre-authorized registration key under Access → Registration Keys for unattended pairing.'
              : 'Opens your browser against this server to approve the client identity and assign its 6-hex Brain Sync ClientHash.'}
          </p>
        </div>

        <div className="space-y-1.5">
          <span className="font-medium text-fg">
            2. Verify connection and inspect Houses
          </span>
          <CopyCodeRow prefix="$" code="hsc status" />
          <CopyCodeRow prefix="$" code="hsc houses" />
        </div>

        <div className="space-y-1.5">
          <span className="font-medium text-fg">
            3. Read knowledge or subscribe to live 3-second Brain Sync
          </span>
          <CopyCodeRow
            prefix="$"
            code={`hsc read ${defaultHouse}/${defaultStack.toLowerCase()}/decision`}
          />
          <CopyCodeRow prefix="$" code={`hsc watch ${defaultHouse}/${defaultStack}`} />
        </div>

        <div className="flex items-start gap-2 rounded border border-border bg-bg-subtle p-2.5 text-fg-secondary">
          <ShieldCheck className="h-4 w-4 shrink-0 text-status-success mt-0.5" />
          <div>
            <span className="font-medium text-fg">Stack-isolated WebSocket sync:</span> Clients
            watching <code className="font-mono text-fg">{defaultHouse}/{defaultStack}</code>{' '}
            only receive delta updates for that Stack context (RFC-0001 §3.1).
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-border pt-3 text-2xs text-fg-muted">
          <span className="inline-flex items-center gap-1 font-mono">
            <Terminal className="h-3 w-3" /> CLI binary: hsc
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-border bg-bg-surface px-3 py-1 text-xs font-medium text-fg hover:bg-bg-hover"
          >
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}
