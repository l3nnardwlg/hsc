import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Sliders,
  KeyRound,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Archive,
  ArrowUpCircle,
  Activity,
  Info,
  ExternalLink,
} from 'lucide-react';
import clsx from 'clsx';
import { useHscApi } from '../state/ApiContext';
import { formatBytes, formatShortDate, formatUptime } from '../lib/format';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { CopyCodeRow } from '../components/ui/CopyButton';
import { ApiErrorBanner } from '../components/ui/ApiErrorBanner';
import { inputBase } from '../components/ui/Field';
import { PageHeader } from '../components/ui/Layout';
import { SettingsPasswordCard } from './SettingsPasswordCard';

type SettingsSection =
  | 'general'
  | 'authentication'
  | 'storage'
  | 'synchronization'
  | 'security'
  | 'backups'
  | 'updates'
  | 'diagnostics'
  | 'about';

const SECTIONS: Array<{
  id: SettingsSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'general', label: 'General', icon: Sliders },
  { id: 'authentication', label: 'Authentication', icon: KeyRound },
  { id: 'storage', label: 'Storage', icon: HardDrive },
  { id: 'synchronization', label: 'Synchronization', icon: RefreshCw },
  { id: 'security', label: 'Security', icon: ShieldCheck },
  { id: 'backups', label: 'Backups', icon: Archive },
  { id: 'updates', label: 'Updates', icon: ArrowUpCircle },
  { id: 'diagnostics', label: 'Diagnostics', icon: Activity },
  { id: 'about', label: 'About', icon: Info },
];

function SettingRow({
  label,
  description,
  value,
  mono = true,
}: {
  label: string;
  description?: string;
  value: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 py-3 text-xs">
      <div className="max-w-md">
        <div className="font-medium text-fg">{label}</div>
        {description && <div className="mt-0.5 text-2xs text-fg-secondary">{description}</div>}
      </div>
      <div className={clsx('text-right text-fg', mono && 'font-mono')}>{value}</div>
    </div>
  );
}

export function SettingsView() {
  const { api } = useHscApi();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialSection = (searchParams.get('section') as SettingsSection) || 'general';
  const [section, setSection] = useState<SettingsSection>(
    SECTIONS.some((s) => s.id === initialSection) ? initialSection : 'general',
  );

  const [instanceNameDraft, setInstanceNameDraft] = useState('');
  const [defaultStackDraft, setDefaultStackDraft] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const {
    data: settings,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.getSettings(),
  });

  useEffect(() => {
    const param = searchParams.get('section') as SettingsSection | null;
    if (param && SECTIONS.some((s) => s.id === param)) {
      setSection(param);
    }
  }, [searchParams]);

  useEffect(() => {
    if (settings) {
      setInstanceNameDraft(settings.general.instanceName);
      setDefaultStackDraft(settings.general.defaultStackName);
    }
  }, [settings]);

  const [backupResult, setBackupResult] = useState<{
    snapshotPath: string;
    createdAt: string;
  } | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  const { data: backups } = useQuery({
    queryKey: ['backups'],
    queryFn: () => api.listBackups(),
    enabled: section === 'backups',
    retry: false,
  });

  const { data: diagnostics } = useQuery({
    queryKey: ['diagnostics'],
    queryFn: () => api.getDiagnostics(),
    enabled: section === 'diagnostics',
    retry: false,
  });

  const createBackupMutation = useMutation({
    mutationFn: () => api.createBackup(),
    onSuccess: (res) => {
      setBackupResult(res);
      setBackupError(null);
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
      void queryClient.invalidateQueries({ queryKey: ['backups'] });
    },
    onError: (err) => {
      setBackupError(err instanceof Error ? err.message : 'Backup failed.');
    },
  });

  const updateGeneralMutation = useMutation({
    mutationFn: () =>
      api.updateGeneralSettings({
        instanceName: instanceNameDraft,
        defaultStackName: defaultStackDraft,
      }),
    onSuccess: () => {
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2000);
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
      void queryClient.invalidateQueries({ queryKey: ['instance-status'] });
    },
  });

  if (error) {
    return <ApiErrorBanner error={error} onRetry={() => void refetch()} />;
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings"
        description="Self-hosted HSC server configuration, Brain Sync transport parameters, storage diagnostics and protocol metadata."
      />

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
        {/* Left Vertical Section Navigation */}
        <nav
          aria-label="Settings sections"
          className="md:col-span-3 rounded-md border border-border bg-bg-elevated p-1.5 space-y-0.5"
        >
          {SECTIONS.map((s) => {
            const Icon = s.icon;
            const active = section === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSection(s.id);
                  setSearchParams({ section: s.id });
                }}
                className={clsx(
                  'flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-xs font-medium transition-colors',
                  active
                    ? 'bg-bg-surface text-fg'
                    : 'text-fg-secondary hover:bg-bg-subtle hover:text-fg',
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{s.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right Section Detail */}
        <div className="md:col-span-9 rounded-md border border-border bg-bg-elevated p-5">
          {isLoading || !settings ? (
            <div className="py-8 text-center text-xs text-fg-secondary">
              Loading instance configuration...
            </div>
          ) : (
            <>
              {section === 'general' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    updateGeneralMutation.mutate();
                  }}
                  className="space-y-4 text-xs"
                >
                  <div className="border-b border-border pb-2">
                    <h2 className="text-sm font-semibold text-fg">General</h2>
                    <p className="text-2xs text-fg-secondary">
                      Customer-defined instance identity. Operates on any hostname with zero AGF
                      cloud dependency.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="inst-name" className="block font-medium text-fg mb-1">
                        Instance Name
                      </label>
                      <input
                        id="inst-name"
                        type="text"
                        value={instanceNameDraft}
                        onChange={(e) => setInstanceNameDraft(e.target.value)}
                        className={`${inputBase} w-full font-mono`}
                      />
                    </div>
                    <div>
                      <label htmlFor="def-stack" className="block font-medium text-fg mb-1">
                        Default Initial Stack Alias
                      </label>
                      <input
                        id="def-stack"
                        type="text"
                        value={defaultStackDraft}
                        onChange={(e) => setDefaultStackDraft(e.target.value)}
                        className={`${inputBase} w-full font-mono`}
                      />
                    </div>
                  </div>

                  <div className="divide-y divide-border border-t border-border">
                    <SettingRow
                      label="Detected Console Origin"
                      description="Clients pair directly against this self-hosted URL."
                      value={settings.general.publicUrl}
                    />
                    <SettingRow
                      label="Environment Label"
                      value={<Badge variant="mono">{settings.general.environmentLabel}</Badge>}
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
                    {savedNotice && (
                      <span className="text-status-success text-xs">Configuration updated.</span>
                    )}
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      disabled={updateGeneralMutation.isPending}
                    >
                      Save General Settings
                    </Button>
                  </div>
                </form>
              )}

              {section === 'authentication' && (
                <div className="divide-y divide-border">
                  <div className="pb-3">
                    <h2 className="text-sm font-semibold text-fg">Authentication</h2>
                    <p className="text-2xs text-fg-secondary">
                      Workstation and agent authentication parameters.
                    </p>
                  </div>
                  <SettingRow label="Primary Method" value={settings.authentication.method} />
                  <SettingRow
                    label="Browser-Assisted CLI Pairing"
                    description="Enables `hsc connect --server <url>` interactive approval."
                    value={
                      <Badge
                        variant={
                          settings.authentication.browserAuthFlowEnabled ? 'success' : 'neutral'
                        }
                      >
                        {settings.authentication.browserAuthFlowEnabled ? 'Enabled' : 'Disabled'}
                      </Badge>
                    }
                  />
                  <SettingRow
                    label="Session Lease TTL"
                    value={`${settings.authentication.sessionTtlHours} hours`}
                  />
                  <SettingRow
                    label="Require Scoped Client Key on WebSocket"
                    value={settings.authentication.requireClientCertOrKey ? 'Enforced' : 'Optional'}
                  />
                  <SettingRow
                    label="External OIDC Issuer"
                    value={settings.authentication.oidcIssuer ?? 'None (100% local auth)'}
                  />
                </div>
              )}

              {section === 'storage' && (
                <div className="divide-y divide-border">
                  <div className="pb-3">
                    <h2 className="text-sm font-semibold text-fg">Storage (HSCI Engine)</h2>
                    <p className="text-2xs text-fg-secondary">
                      Transactional persistence for Houses, Stacks, Chips, and conflict variants.
                    </p>
                  </div>
                  <SettingRow label="Storage Engine" value={settings.storage.engine} />
                  <SettingRow label="Data Directory" value={settings.storage.dataDirectory} />
                  <SettingRow
                    label="Write-Ahead Logging (WAL)"
                    value={
                      <Badge variant="success">
                        {settings.storage.walModeEnabled ? 'Active' : 'Off'}
                      </Badge>
                    }
                  />
                  <SettingRow
                    label="Max Chip Index (/I) Payload"
                    value={`${settings.storage.indexSizeLimitKiB} KiB`}
                  />
                  <SettingRow
                    label="Ledger Footprint"
                    value={`${formatBytes(settings.storage.usedBytes)} (${settings.storage.totalChipsStored} Chips · ${settings.storage.totalRevisionsStored} Revisions)`}
                  />
                </div>
              )}

              {section === 'synchronization' && (
                <div className="divide-y divide-border">
                  <div className="pb-3">
                    <h2 className="text-sm font-semibold text-fg">
                      Synchronization (Brain Sync Protocol)
                    </h2>
                    <p className="text-2xs text-fg-secondary">
                      RFC-0001 §3 persistent WebSocket delta synchronization.
                    </p>
                  </div>
                  <SettingRow label="Protocol" value={settings.synchronization.protocol} />
                  <SettingRow
                    label="WebSocket Endpoint"
                    value={settings.synchronization.wsEndpoint}
                  />
                  <SettingRow
                    label="Brain Sync Cadence"
                    description="Active clients in the same House/Stack exchange deltas on a 3-second tick."
                    value={`${settings.synchronization.syncCadenceMs} ms (3.0s)`}
                  />
                  <SettingRow
                    label="Delta Sync + Initial Snapshot"
                    value={settings.synchronization.deltaSyncEnabled ? 'Enabled' : 'Disabled'}
                  />
                  <SettingRow
                    label="Client Offline Mutation Queue"
                    value={settings.synchronization.offlineQueueEnabled ? 'Enabled' : 'Disabled'}
                  />
                  <SettingRow
                    label="Conflict Strategy (RFC-0001 §4)"
                    value={settings.synchronization.conflictStrategy}
                    mono={false}
                  />
                </div>
              )}

              {section === 'security' && (
                <div className="divide-y divide-border">
                  <div className="pb-3">
                    <h2 className="text-sm font-semibold text-fg">Security &amp; Sovereignty</h2>
                    <p className="text-2xs text-fg-secondary">
                      Secure-by-default guarantees for self-hosted deployments.
                    </p>
                  </div>
                  <SettingRow label="Transport Security" value={settings.security.tlsMode} />
                  <SettingRow
                    label="Human Sign-Off on Agent Conflicts"
                    value={
                      settings.security.requireHumanApprovalOnAgentConflict
                        ? 'Required'
                        : 'Optional'
                    }
                  />
                  <SettingRow
                    label="Strict House Alias Lowercasing (RFC-0001 §2)"
                    value={settings.security.strictHouseLowercaseValidation ? 'Enforced' : 'Lax'}
                  />
                  <SettingRow
                    label="Audit Log Retention"
                    value={`${settings.security.auditRetentionDays} days`}
                  />
                  <SettingRow
                    label="Outbound Telemetry / Phone-Home"
                    description="HSC never transmits knowledge, analytics, or heartbeats to AGF Studios."
                    value={<Badge variant="success">Disabled (0 external requests)</Badge>}
                  />
                  <SettingsPasswordCard />
                </div>
              )}

              {section === 'backups' && (
                <div className="divide-y divide-border">
                  <div className="pb-3">
                    <h2 className="text-sm font-semibold text-fg">Backups</h2>
                    <p className="text-2xs text-fg-secondary">
                      Local atomic HSCI database snapshot status.
                    </p>
                  </div>
                  <SettingRow
                    label="Automated Snapshots"
                    value={settings.backups.automatedSnapshots ? 'Enabled' : 'Disabled'}
                  />
                  <SettingRow label="Cron Schedule" value={settings.backups.scheduleCron} />
                  <SettingRow label="Target Snapshot Path" value={settings.backups.targetPath} />
                  <SettingRow
                    label="Last Snapshot"
                    value={`${formatShortDate(settings.backups.lastBackupAt)} (${settings.backups.lastBackupStatus})`}
                  />
                  <div className="py-3 flex flex-wrap items-center gap-3">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setBackupResult(null);
                        createBackupMutation.mutate();
                      }}
                      disabled={createBackupMutation.isPending}
                    >
                      <Archive className="h-3.5 w-3.5" />
                      {createBackupMutation.isPending ? 'Creating snapshot…' : 'Create Backup Now'}
                    </Button>
                    {backupResult && (
                      <span className="font-mono text-2xs text-status-success">
                        Snapshot saved: {backupResult.snapshotPath}
                      </span>
                    )}
                    {backupError && (
                      <span className="text-2xs text-status-error">{backupError}</span>
                    )}
                  </div>
                  {backups && backups.length > 0 && (
                    <div className="pt-3 space-y-2">
                      <div className="text-2xs font-medium uppercase tracking-wider text-fg-muted">
                        Stored Snapshots ({backups.length})
                      </div>
                      <ul className="divide-y divide-border rounded border border-border bg-bg-subtle">
                        {backups.map((snap) => (
                          <li
                            key={snap.filename}
                            className="flex items-center justify-between gap-3 px-3 py-2 text-2xs"
                          >
                            <span className="truncate font-mono text-fg">{snap.filename}</span>
                            <span className="shrink-0 font-mono text-fg-secondary">
                              {formatBytes(snap.sizeBytes)} · {formatShortDate(snap.createdAt)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {section === 'updates' && (
                <div className="divide-y divide-border">
                  <div className="pb-3">
                    <h2 className="text-sm font-semibold text-fg">Updates</h2>
                    <p className="text-2xs text-fg-secondary">
                      Container and binary versioning without background network polling.
                    </p>
                  </div>
                  <SettingRow
                    label="Installed HSC Version"
                    value={settings.updates.installedVersion}
                  />
                  <SettingRow label="Protocol Revision" value={settings.updates.protocolRevision} />
                  <SettingRow label="Release Channel" value={settings.updates.releaseChannel} />
                  <SettingRow
                    label="Automatic External Update Checks"
                    description="Upgrade intentionally via `docker compose pull && docker compose up -d`."
                    value={<Badge variant="mono">Disabled (Airgap-safe)</Badge>}
                  />
                </div>
              )}

              {section === 'diagnostics' && (
                <div className="space-y-4 text-xs">
                  <div className="border-b border-border pb-2">
                    <h2 className="text-sm font-semibold text-fg">Diagnostics</h2>
                    <p className="text-2xs text-fg-secondary">
                      Live runtime telemetry and future native tray/daemon profile descriptor.
                    </p>
                  </div>
                  <div className="divide-y divide-border">
                    <SettingRow
                      label="WebSocket Transport"
                      value={settings.diagnostics.wsTransportState}
                    />
                    <SettingRow
                      label="Active WebSocket Subscribers"
                      value={settings.diagnostics.activeWebSocketSubscribers}
                    />
                    <SettingRow
                      label="Open Unresolved Conflicts"
                      value={settings.diagnostics.openConflictsTotal}
                    />
                    <SettingRow
                      label="Daemon Memory RSS"
                      value={
                        settings.diagnostics.memoryRssMiB !== null
                          ? `${settings.diagnostics.memoryRssMiB} MiB`
                          : '—'
                      }
                    />
                    <SettingRow
                      label="Instance Uptime"
                      value={formatUptime(settings.diagnostics.uptimeSeconds)}
                    />
                    {diagnostics && (
                      <SettingRow
                        label="SQLite Integrity Check"
                        value={
                          <Badge variant={diagnostics.dbIntegrityOk ? 'success' : 'error'}>
                            {diagnostics.dbIntegrityOk ? 'ok' : diagnostics.dbIntegrity || 'failed'}
                          </Badge>
                        }
                      />
                    )}
                  </div>

                  <div className="border-t border-border pt-3 space-y-1.5">
                    <div className="font-medium text-fg">
                      Client Daemon Profile Descriptor (macOS / Windows / Linux CLI compatibility)
                    </div>
                    <CopyCodeRow
                      code={JSON.stringify({
                        profile: settings.general.instanceName,
                        server: settings.general.publicUrl,
                        ws: `${settings.general.publicUrl.replace(/^http/, 'ws')}${settings.synchronization.wsEndpoint}`,
                        protocol: 'hsci-brainsync/0.1',
                      })}
                    />
                  </div>
                </div>
              )}

              {section === 'about' && (
                <div className="space-y-4 text-xs">
                  <div className="border-b border-border pb-3">
                    <div className="text-base font-semibold text-fg">AGF HSC</div>
                    <p className="mt-0.5 font-medium text-fg">Git for code. HSC for knowledge.</p>
                    <p className="text-fg-secondary">
                      Your infrastructure. Your agents. Your knowledge.
                    </p>
                  </div>

                  <div className="space-y-2 text-fg-secondary leading-relaxed">
                    <p>
                      AGF HSC is open-source, model-agnostic shared knowledge infrastructure by AGF
                      Studios, implementing the{' '}
                      <strong className="text-fg">HSCI Storage Architecture</strong> (House · Stack
                      · Chip · Index) and <strong className="text-fg">Brain Sync Protocol</strong>{' '}
                      (RFC-0001).
                    </p>
                    <p>
                      This web console runs independently on any self-hosted server without external
                      CDN assets, telemetry, or AGF cloud accounts.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <div className="font-semibold text-fg">CLI Quick Reference</div>
                    <CopyCodeRow prefix="$" code="docker compose up -d" />
                    <CopyCodeRow
                      prefix="$"
                      code={`hsc connect --server ${settings.general.publicUrl}`}
                    />
                    <CopyCodeRow prefix="$" code="hsc read zeitgeist/auth.v1/decision" />
                    <CopyCodeRow prefix="$" code="hsc watch zeitgeist/Auth.v1" />
                  </div>

                  <div className="flex flex-wrap items-center gap-4 border-t border-border pt-3">
                    <a
                      href="https://github.com/l3nnardwlg/hsc"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                    >
                      GitHub Repository (l3nnardwlg/hsc)
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <a
                      href="https://hsc.agf-studios.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-fg-secondary hover:text-fg"
                    >
                      Project Website (hsc.agf-studios.com)
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
