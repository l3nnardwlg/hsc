import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Terminal, ShieldCheck, Globe, KeyRound, Smartphone, ArrowRight } from 'lucide-react';
import { useHscApi } from '../../state/ApiContext';
import { Modal } from '../ui/Modal';
import { CopyCodeRow, CopyButton } from '../ui/CopyButton';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Input } from '../ui/Field';
import { Segmented } from '../ui/Layout';

type PlatformTab = 'windows' | 'linux-macos' | 'headless';

function detectDefaultPlatform(): PlatformTab {
  if (typeof navigator !== 'undefined' && /win/i.test(navigator.userAgent)) {
    return 'windows';
  }
  return 'windows';
}

export function ConnectClientModal({
  open,
  onClose,
  serverUrl,
  defaultHouse,
  defaultStack,
}: {
  open: boolean;
  onClose: () => void;
  serverUrl: string;
  defaultHouse?: string;
  defaultStack?: string;
}) {
  const { api } = useHscApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [platform, setPlatform] = useState<PlatformTab>(detectDefaultPlatform);
  const [deviceCodeDraft, setDeviceCodeDraft] = useState('');
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);

  const { data: houses = [] } = useQuery({
    queryKey: ['houses'],
    queryFn: () => api.listHouses(),
    enabled: open,
  });

  const { data: status } = useQuery({
    queryKey: ['instance-status'],
    queryFn: () => api.getInstanceStatus(),
    enabled: open,
  });

  useEffect(() => {
    if (!open) {
      setDeviceCodeDraft('');
      setGeneratedKey(null);
      setKeyError(null);
    }
  }, [open]);

  const resolvedHouse = defaultHouse || houses[0]?.alias || 'workspace';
  const resolvedStack = defaultStack || houses[0]?.defaultStack || 'Core.v1';
  const normalizedUrl = serverUrl.replace(/\/+$/, '');
  const isAdmin =
    status?.currentUser.role === 'owner' || status?.currentUser.role === 'admin';

  const generateKeyMutation = useMutation({
    mutationFn: () =>
      api.createRegistrationKey({
        label: `console-pairing-${new Date().toISOString().slice(0, 10)}`,
        reusable: false,
        ephemeral: false,
        expiresInDays: 7,
        preAuthorizedScopes: [`/H{${resolvedHouse}}/*:read-write`],
      }),
    onSuccess: (res) => {
      setGeneratedKey(res.plainTextSecret);
      setKeyError(null);
      void queryClient.invalidateQueries({ queryKey: ['access'] });
    },
    onError: (err) => {
      setKeyError(
        err instanceof Error ? err.message : 'Unable to generate registration key.',
      );
    },
  });

  const handleOpenDeviceApproval = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = deviceCodeDraft.trim();
    onClose();
    if (trimmed) {
      navigate(`/device?code=${encodeURIComponent(trimmed)}`);
    } else {
      navigate('/device');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Connect an HSC Client"
      subtitle="Enroll a developer workstation, Windows desktop client, CLI host, or headless server with this self-hosted HSC instance."
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4 text-xs">
        {/* Target Server Identity */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-border bg-bg-surface px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <Globe className="h-3.5 w-3.5 shrink-0 text-fg-secondary" />
            <span className="text-fg-secondary">Instance URL:</span>
            <code className="truncate font-mono font-medium text-fg">{normalizedUrl}</code>
            <CopyButton value={normalizedUrl} />
          </div>
          <Badge variant="neutral">Direct self-hosted</Badge>
        </div>

        {/* Platform Switcher */}
        <Segmented<PlatformTab>
          label="Client platform"
          value={platform}
          onChange={setPlatform}
          className="w-full [&>button]:flex-1"
          options={[
            { value: 'windows', label: 'Windows (Desktop / CLI)' },
            { value: 'linux-macos', label: 'Linux / macOS' },
            { value: 'headless', label: 'Headless / CI' },
          ]}
        />

        {platform === 'windows' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="font-medium text-fg">
                1. Start pairing from HSC Desktop Setup or PowerShell
              </div>
              <p className="text-fg-secondary">
                Enter <code className="font-mono text-fg">{normalizedUrl}</code> in the Windows
                Setup Assistant, or run the CLI directly:
              </p>
              <CopyCodeRow prefix="PS>" code={`hsc.exe connect --server ${normalizedUrl}`} />
            </div>

            <div className="space-y-2 rounded border border-border bg-bg-subtle p-3">
              <div className="flex items-center gap-1.5 font-medium text-fg">
                <Smartphone className="h-3.5 w-3.5 text-accent" />
                2. Approve the 8-character device code
              </div>
              <p className="text-2xs text-fg-secondary">
                The client displays a short code (such as <code className="font-mono">BCDF-GHJK</code>)
                and opens <code className="font-mono">/device</code>. Paste it below if you are
                approving from another browser session:
              </p>
              <form onSubmit={handleOpenDeviceApproval} className="flex items-center gap-2">
                <Input
                  mono
                  value={deviceCodeDraft}
                  onChange={(e) => setDeviceCodeDraft(e.target.value.toUpperCase())}
                  placeholder="XXXX-XXXX"
                  aria-label="8-character device pairing code"
                  className="max-w-[180px]"
                />
                <Button type="submit" size="sm" variant="primary">
                  <span>{deviceCodeDraft.trim() ? 'Review & approve' : 'Open approval page'}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </form>
            </div>
          </div>
        )}

        {platform === 'linux-macos' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="font-medium text-fg">
                1. Request a browser device authorization code
              </div>
              <CopyCodeRow prefix="$" code={`hsc connect --server ${normalizedUrl}`} />
              <p className="text-2xs text-fg-secondary">
                Prints a short <code className="font-mono">XXXX-XXXX</code> code and waits while you
                approve it in this console, then assigns a 6-hex Brain Sync{' '}
                <code className="font-mono">#ClientHash</code>.
              </p>
            </div>

            <form
              onSubmit={handleOpenDeviceApproval}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-border bg-bg-subtle px-3 py-2"
            >
              <span className="text-2xs text-fg-secondary">Already have a terminal code?</span>
              <div className="flex items-center gap-2">
                <Input
                  mono
                  value={deviceCodeDraft}
                  onChange={(e) => setDeviceCodeDraft(e.target.value.toUpperCase())}
                  placeholder="XXXX-XXXX"
                  aria-label="Terminal device code"
                  className="h-8 w-32"
                />
                <Button type="submit" size="xs" variant="primary">
                  Approve
                </Button>
              </div>
            </form>
          </div>
        )}

        {platform === 'headless' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-fg">
                  1. Pair unattended host with a registration key
                </span>
                {isAdmin && !generatedKey && (
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={generateKeyMutation.isPending}
                    onClick={() => generateKeyMutation.mutate()}
                  >
                    <KeyRound className="h-3 w-3" />
                    {generateKeyMutation.isPending ? 'Generating…' : 'Generate one-off key'}
                  </Button>
                )}
              </div>

              <CopyCodeRow
                prefix="$"
                wrap
                code={`hsc connect --server ${normalizedUrl} --auth-key ${generatedKey ?? '<HSC_REGKEY>'}`}
              />

              {generatedKey ? (
                <p className="text-2xs text-status-success">
                  One-time key generated and pre-filled above (valid 7 days, scoped to{' '}
                  <code className="font-mono">/H&#123;{resolvedHouse}&#125;/*</code>). Copy the
                  command now—this secret will not be shown again.
                </p>
              ) : (
                <p className="text-2xs text-fg-secondary">
                  Manage reusable or ephemeral CI keys under{' '}
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate('/access?tab=keys-tokens');
                    }}
                    className="font-medium text-accent hover:underline"
                  >
                    Access → Registration Keys
                  </button>
                  .
                </p>
              )}

              {keyError && (
                <div
                  role="alert"
                  className="rounded border border-status-error-border bg-status-error-bg px-2.5 py-1.5 text-2xs text-status-error"
                >
                  {keyError}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Verification & Live Sync Next Steps */}
        <div className="space-y-1.5 border-t border-border pt-3">
          <div className="font-medium text-fg">
            Next: verify sync &amp; subscribe to <code className="font-mono">{resolvedHouse}/{resolvedStack}</code>
          </div>
          <CopyCodeRow prefix="$" code="hsc status" />
          <CopyCodeRow prefix="$" code={`hsc watch ${resolvedHouse}/${resolvedStack}`} />
        </div>

        <div className="flex items-start gap-2 rounded border border-border bg-bg-subtle p-2.5 text-2xs text-fg-secondary">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-status-success" />
          <div>
            <span className="font-medium text-fg">Stack-isolated WebSocket sync:</span> Paired
            clients cache knowledge locally in SQLite and only receive Brain Sync deltas for
            subscribed <code className="font-mono text-fg">House/Stack</code> contexts (RFC-0001 §3.1).
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-border pt-3 text-2xs text-fg-muted">
          <span className="inline-flex items-center gap-1 font-mono">
            <Terminal className="h-3 w-3" /> Client binary: hsc / hsc.exe
          </span>
          <Button size="sm" variant="secondary" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Modal>
  );
}
