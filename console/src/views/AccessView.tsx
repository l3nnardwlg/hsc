import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Shield, Users, KeyRound, Bot, Lock, FileSpreadsheet, Plus, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { useHscApi } from '../state/ApiContext';
import { formatRelativeTime, formatShortDate } from '../lib/format';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { CopyCodeRow } from '../components/ui/CopyButton';
import { Modal } from '../components/ui/Modal';
import { ApiErrorBanner } from '../components/ui/ApiErrorBanner';
import { inputBase } from '../components/ui/Field';
import { PageHeader } from '../components/ui/Layout';

type AccessTab = 'users-groups' | 'agents-services' | 'keys-tokens' | 'permissions' | 'audit';

export function AccessView() {
  const { api } = useHscApi();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<AccessTab>('permissions');
  const [createKeyOpen, setCreateKeyOpen] = useState(false);
  const [keyLabel, setKeyLabel] = useState('');
  const [keyReusable, setKeyReusable] = useState(true);
  const [keyEphemeral, setKeyEphemeral] = useState(true);
  const [keyScope, setKeyScope] = useState('/H{*}/*:read');
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);

  const {
    data: access,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['access'],
    queryFn: () => api.getAccessOverview(),
  });

  const createKeyMutation = useMutation({
    mutationFn: () =>
      api.createRegistrationKey({
        label: keyLabel,
        reusable: keyReusable,
        ephemeral: keyEphemeral,
        expiresInDays: 30,
        preAuthorizedScopes: [keyScope],
      }),
    onSuccess: (res) => {
      setCreatedSecret(res.plainTextSecret);
      setKeyLabel('');
      setKeyError(null);
      void queryClient.invalidateQueries({ queryKey: ['access'] });
    },
    onError: (err) => {
      setKeyError(err instanceof Error ? err.message : 'Failed to create registration key.');
    },
  });

  const revokeKeyMutation = useMutation({
    mutationFn: (id: string) => api.revokeRegistrationKey(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['access'] });
    },
  });

  const revokeApiTokenMutation = useMutation({
    mutationFn: (id: string) => api.revokeApiToken(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['access'] });
    },
  });

  const deletePermissionRuleMutation = useMutation({
    mutationFn: (id: string) => api.deletePermissionRule(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['access'] });
    },
  });

  // Create API token modal state
  const [createTokenOpen, setCreateTokenOpen] = useState(false);
  const [tokenName, setTokenName] = useState('');
  const [tokenScope, setTokenScope] = useState('/H{*}/*:read');
  const [tokenExpiryDays, setTokenExpiryDays] = useState(90);
  const [createdTokenSecret, setCreatedTokenSecret] = useState<string | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);

  const createApiTokenMutation = useMutation({
    mutationFn: () =>
      api.createApiToken({
        name: tokenName,
        scopes: [{ scope: tokenScope, access: 'read' }],
        expiresInDays: tokenExpiryDays,
      }),
    onSuccess: (res) => {
      setCreatedTokenSecret(res.plainTextSecret);
      setTokenName('');
      setTokenError(null);
      void queryClient.invalidateQueries({ queryKey: ['access'] });
    },
    onError: (err) => {
      setTokenError(err instanceof Error ? err.message : 'Failed to create API token.');
    },
  });

  if (error) {
    return <ApiErrorBanner error={error} onRetry={() => void refetch()} />;
  }

  if (isLoading || !access) {
    return (
      <div className="rounded-md border border-border bg-bg-elevated p-6 text-center text-xs text-fg-secondary">
        Loading access policies and identities...
      </div>
    );
  }

  const tabs: Array<{
    id: AccessTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'permissions', label: 'House & Stack ACLs', icon: Shield },
    { id: 'users-groups', label: 'Users & Groups', icon: Users },
    {
      id: 'agents-services',
      label: 'Service Accounts & Agent Policies',
      icon: Bot,
    },
    {
      id: 'keys-tokens',
      label: 'Registration Keys & API Tokens',
      icon: KeyRound,
    },
    { id: 'audit', label: 'Audit Log', icon: FileSpreadsheet },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Access"
        description="Identity management, registration keys, agent write ceilings and House/Stack permission boundaries."
      />

      {/* Truthful Capability Enforcement Notice (§8.7: Never simulate permission changes) */}
      {!access.capabilities.permissionsWrite && (
        <div className="flex items-start gap-2.5 rounded-md border border-border bg-bg-surface px-3.5 py-2.5 text-xs">
          <Lock className="h-4 w-4 shrink-0 text-fg-secondary mt-0.5" />
          <div>
            <span className="font-semibold text-fg">Read-only ACL inspection mode: </span>
            <span className="text-fg-secondary">
              {access.capabilities.reasonIfReadOnly ??
                'Backend ACL write endpoints are not enabled on this server. Permission editing controls are disabled rather than simulated.'}
            </span>
          </div>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-1 border-b border-border">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={clsx(
                '-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors',
                tab === t.id
                  ? 'border-fg text-fg'
                  : 'border-transparent text-fg-secondary hover:text-fg',
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Tab: House & Stack Permissions */}
      {tab === 'permissions' && (
        <div className="space-y-4">
          <div className="rounded-md border border-border bg-bg-elevated overflow-hidden">
            <div className="flex items-center justify-between border-b border-border bg-bg-surface px-4 py-2.5">
              <div>
                <h2 className="text-xs font-semibold text-fg">House Permissions</h2>
                <p className="text-2xs text-fg-secondary">
                  Coarse namespace grants across{' '}
                  <code className="font-mono">/H&#123;house&#125;/*</code>
                </p>
              </div>
              <Button
                size="xs"
                variant="secondary"
                disabled={!access.capabilities.permissionsWrite}
                title="Requires Brain Core ACL write endpoint"
              >
                <Lock className="h-3 w-3" />
                Edit House ACLs
              </Button>
            </div>
            <table className="hsc-table">
              <thead>
                <tr>
                  <th>HSCI Pattern</th>
                  <th>Subject</th>
                  <th>Access Level</th>
                  <th className="text-right">Updated</th>
                </tr>
              </thead>
              <tbody>
                {access.housePermissions.map((rule) => (
                  <tr key={rule.id}>
                    <td className="font-mono text-fg">{rule.hsciPattern}</td>
                    <td>
                      <Badge variant="neutral">{rule.subjectType}</Badge>{' '}
                      <span className="font-mono text-fg ml-1">{rule.subjectName}</span>
                    </td>
                    <td>
                      <Badge variant={rule.access === 'admin' ? 'accent' : 'mono'}>
                        {rule.access}
                      </Badge>
                    </td>
                    <td className="text-right">
                      <div className="inline-flex items-center gap-2">
                        <span className="font-mono text-2xs text-fg-muted">
                          {formatShortDate(rule.updatedAt).slice(0, 10)}
                        </span>
                        {access.capabilities.permissionsWrite && (
                          <Button
                            size="xs"
                            variant="ghost"
                            title="Delete rule"
                            onClick={() => deletePermissionRuleMutation.mutate(rule.id)}
                            disabled={deletePermissionRuleMutation.isPending}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-status-error" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-md border border-border bg-bg-elevated overflow-hidden">
            <div className="flex items-center justify-between border-b border-border bg-bg-surface px-4 py-2.5">
              <div>
                <h2 className="text-xs font-semibold text-fg">Stack Permissions (RFC-0001 §5)</h2>
                <p className="text-2xs text-fg-secondary">
                  Fine-grained read/write/proposal isolation per versioned Stack context
                </p>
              </div>
              <Button
                size="xs"
                variant="secondary"
                disabled={!access.capabilities.permissionsWrite}
                title="Requires Brain Core ACL write endpoint"
              >
                <Lock className="h-3 w-3" />
                Edit Stack ACLs
              </Button>
            </div>
            <table className="hsc-table">
              <thead>
                <tr>
                  <th>Stack Scope</th>
                  <th>Subject</th>
                  <th>Access Level</th>
                  <th className="text-right">Updated</th>
                </tr>
              </thead>
              <tbody>
                {access.stackPermissions.map((rule) => (
                  <tr key={rule.id}>
                    <td className="font-mono text-fg">{rule.hsciPattern}</td>
                    <td>
                      <Badge variant="neutral">{rule.subjectType}</Badge>{' '}
                      <span className="font-mono text-fg ml-1">{rule.subjectName}</span>
                    </td>
                    <td>
                      <Badge variant="mono">{rule.access}</Badge>
                    </td>
                    <td className="text-right">
                      <div className="inline-flex items-center gap-2">
                        <span className="font-mono text-2xs text-fg-muted">
                          {formatShortDate(rule.updatedAt).slice(0, 10)}
                        </span>
                        {access.capabilities.permissionsWrite && (
                          <Button
                            size="xs"
                            variant="ghost"
                            title="Delete rule"
                            onClick={() => deletePermissionRuleMutation.mutate(rule.id)}
                            disabled={deletePermissionRuleMutation.isPending}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-status-error" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab: Users & Groups */}
      {tab === 'users-groups' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 rounded-md border border-border bg-bg-elevated overflow-hidden">
            <div className="border-b border-border bg-bg-surface px-4 py-2.5 font-semibold text-xs text-fg">
              Users ({access.users.length})
            </div>
            <table className="hsc-table">
              <thead>
                <tr>
                  <th>Identity</th>
                  <th>Role</th>
                  <th>Groups</th>
                  <th className="text-right">Last Auth</th>
                </tr>
              </thead>
              <tbody>
                {access.users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div className="font-medium text-fg">{u.displayName}</div>
                      <div className="font-mono text-2xs text-fg-secondary">{u.email}</div>
                    </td>
                    <td>
                      <Badge variant={u.role === 'owner' ? 'accent' : 'mono'}>{u.role}</Badge>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {u.groups.map((g) => (
                          <Badge key={g} variant="neutral">
                            {g}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="text-right font-mono text-2xs text-fg-muted">
                      {formatRelativeTime(u.lastAuthenticatedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="lg:col-span-5 rounded-md border border-border bg-bg-elevated overflow-hidden">
            <div className="border-b border-border bg-bg-surface px-4 py-2.5 font-semibold text-xs text-fg">
              Groups ({access.groups.length})
            </div>
            <div className="divide-y divide-border">
              {access.groups.map((g) => (
                <div key={g.id} className="p-3.5 text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-fg">{g.name}</span>
                    <Badge variant="mono">{g.memberCount} members</Badge>
                  </div>
                  <p className="text-fg-secondary">{g.description}</p>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {g.scopes.map((s) => (
                      <Badge key={`${s.scope}:${s.access}`} variant="mono">
                        {s.scope}:{s.access}
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab: Service Accounts & Agent Policies */}
      {tab === 'agents-services' && (
        <div className="space-y-4">
          <div className="rounded-md border border-border bg-bg-elevated overflow-hidden">
            <div className="border-b border-border bg-bg-surface px-4 py-2.5 font-semibold text-xs text-fg">
              Agent Identity Policies (RFC-0001 §5 Approval &amp; Provenance)
            </div>
            <div className="divide-y divide-border">
              {access.agentIdentities.map((pol) => (
                <div key={pol.id} className="p-4 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-fg">{pol.identityPrefix}</span>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="accent">mode: {pol.defaultPermissionMode}</Badge>
                      <Badge
                        variant={pol.requiresHumanApprovalForCanonical ? 'success' : 'warning'}
                      >
                        {pol.requiresHumanApprovalForCanonical
                          ? 'Human approval required'
                          : 'Direct canonical write'}
                      </Badge>
                    </div>
                  </div>
                  <p className="text-fg-secondary">{pol.description}</p>
                  <div className="font-mono text-2xs text-fg-muted">
                    Allowed Houses: {pol.allowedHouses.join(', ')}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-md border border-border bg-bg-elevated overflow-hidden">
            <div className="border-b border-border bg-bg-surface px-4 py-2.5 font-semibold text-xs text-fg">
              Service Accounts ({access.serviceAccounts.length})
            </div>
            <table className="hsc-table">
              <thead>
                <tr>
                  <th>Principal</th>
                  <th>Purpose</th>
                  <th>Assigned Scopes</th>
                  <th className="text-right">Last Used</th>
                </tr>
              </thead>
              <tbody>
                {access.serviceAccounts.map((sa) => (
                  <tr key={sa.id}>
                    <td className="font-mono font-semibold text-fg">{sa.principal}</td>
                    <td className="text-fg-secondary">{sa.purpose}</td>
                    <td>
                      {sa.scopes.map((s) => (
                        <Badge key={`${s.scope}:${s.access}`} variant="mono">
                          {s.scope}:{s.access}
                        </Badge>
                      ))}
                    </td>
                    <td className="text-right font-mono text-2xs text-fg-muted">
                      {formatRelativeTime(sa.lastUsedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab: Registration Keys & API Tokens */}
      {tab === 'keys-tokens' && (
        <div className="space-y-4">
          <div className="rounded-md border border-border bg-bg-elevated overflow-hidden">
            <div className="flex items-center justify-between border-b border-border bg-bg-surface px-4 py-2.5">
              <div>
                <h2 className="text-xs font-semibold text-fg">Client Registration Keys</h2>
                <p className="text-2xs text-fg-secondary">
                  Pre-authorized keys for unattended headless servers and CI/CD{' '}
                  <code className="font-mono">hsc connect --auth-key</code> pairing
                </p>
              </div>
              <Button
                size="xs"
                variant="primary"
                disabled={!access.capabilities.registrationKeysWrite}
                onClick={() => {
                  setCreatedSecret(null);
                  setKeyError(null);
                  setCreateKeyOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Generate Key
              </Button>
            </div>
            <table className="hsc-table">
              <thead>
                <tr>
                  <th>Label &amp; Key Preview</th>
                  <th>Properties</th>
                  <th>Scopes</th>
                  <th>Uses</th>
                  <th className="text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {access.registrationKeys.map((rk) => (
                  <tr key={rk.id} className={rk.revoked ? 'opacity-60' : ''}>
                    <td>
                      <div className="font-medium text-fg">{rk.label}</div>
                      <div className="font-mono text-2xs text-fg-secondary">{rk.keyPreview}</div>
                    </td>
                    <td className="space-x-1">
                      <Badge variant="neutral">{rk.reusable ? 'Reusable' : 'One-off'}</Badge>
                      {rk.ephemeral && <Badge variant="neutral">Ephemeral</Badge>}
                    </td>
                    <td className="font-mono text-2xs">{rk.preAuthorizedScopes.join(', ')}</td>
                    <td className="font-mono">{rk.usedCount}</td>
                    <td className="text-right">
                      {rk.revoked ? (
                        <Badge variant="error">Revoked</Badge>
                      ) : (
                        <div className="inline-flex items-center gap-2">
                          <Badge variant="success">Active</Badge>
                          {access.capabilities.registrationKeysWrite && (
                            <Button
                              size="xs"
                              variant="ghost"
                              title="Revoke registration key"
                              onClick={() => revokeKeyMutation.mutate(rk.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-status-error" />
                            </Button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-md border border-border bg-bg-elevated overflow-hidden">
            <div className="flex items-center justify-between border-b border-border bg-bg-surface px-4 py-2.5">
              <div>
                <h2 className="text-xs font-semibold text-fg">
                  Personal &amp; Automation API Tokens ({access.apiTokens.length})
                </h2>
                <p className="text-2xs text-fg-secondary">
                  Bearer tokens for scripting and agent automation
                </p>
              </div>
              <Button
                size="xs"
                variant="primary"
                onClick={() => {
                  setCreatedTokenSecret(null);
                  setTokenError(null);
                  setCreateTokenOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                New Token
              </Button>
            </div>
            <table className="hsc-table">
              <thead>
                <tr>
                  <th>Token Name</th>
                  <th>Prefix</th>
                  <th>Owner</th>
                  <th>Scopes</th>
                  <th className="text-right">Last Used</th>
                </tr>
              </thead>
              <tbody>
                {access.apiTokens.map((t) => (
                  <tr key={t.id}>
                    <td className="font-medium text-fg">{t.name}</td>
                    <td className="font-mono text-fg-secondary">{t.tokenPrefix}</td>
                    <td className="font-mono">{t.owner}</td>
                    <td>
                      {t.scopes.map((s) => (
                        <Badge key={`${s.scope}:${s.access}`} variant="mono">
                          {s.scope}:{s.access}
                        </Badge>
                      ))}
                    </td>
                    <td className="text-right">
                      <div className="inline-flex items-center gap-2">
                        <span className="font-mono text-2xs text-fg-muted">
                          {formatRelativeTime(t.lastUsedAt)}
                        </span>
                        <Button
                          size="xs"
                          variant="ghost"
                          title="Revoke token"
                          onClick={() => revokeApiTokenMutation.mutate(t.id)}
                          disabled={revokeApiTokenMutation.isPending}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-status-error" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab: Security Audit Logs */}
      {tab === 'audit' && (
        <div className="rounded-md border border-border bg-bg-elevated overflow-hidden">
          <table className="hsc-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Outcome</th>
                <th>Target &amp; Detail</th>
              </tr>
            </thead>
            <tbody>
              {access.auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="font-mono text-2xs text-fg-secondary whitespace-nowrap">
                    {formatShortDate(log.timestamp)}
                  </td>
                  <td className="font-mono text-xs text-fg">
                    <div>{log.actor}</div>
                    <div className="text-2xs text-fg-muted">{log.ipAddress}</div>
                  </td>
                  <td className="font-mono text-xs">{log.action}</td>
                  <td>
                    <Badge variant={log.outcome === 'allowed' ? 'success' : 'error'}>
                      {log.outcome}
                    </Badge>
                  </td>
                  <td>
                    <div className="font-mono text-2xs text-fg">{log.target}</div>
                    <div className="text-2xs text-fg-secondary">{log.detail}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Generate Registration Key Modal */}
      <Modal
        open={createKeyOpen}
        onClose={() => setCreateKeyOpen(false)}
        title="Generate Client Registration Key"
        subtitle="Pre-authorize headless HSC clients or CI runners without interactive browser login."
      >
        {createdSecret ? (
          <div className="space-y-3 text-xs">
            <p className="text-fg-secondary">
              Copy this registration key now. It will only be displayed once:
            </p>
            <CopyCodeRow code={createdSecret} />
            <div className="flex justify-end pt-2">
              <Button variant="primary" onClick={() => setCreateKeyOpen(false)}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createKeyMutation.mutate();
            }}
            className="space-y-3 text-xs"
          >
            <div>
              <label htmlFor="rk-label" className="block font-medium text-fg mb-1">
                Description / Label
              </label>
              <input
                id="rk-label"
                type="text"
                required
                value={keyLabel}
                onChange={(e) => setKeyLabel(e.target.value)}
                placeholder="e.g. prod-ci-readers"
                className={`${inputBase} w-full font-mono`}
              />
            </div>
            <div>
              <label htmlFor="rk-scope" className="block font-medium text-fg mb-1">
                Pre-authorized HSCI Scope
              </label>
              <input
                id="rk-scope"
                type="text"
                required
                value={keyScope}
                onChange={(e) => setKeyScope(e.target.value)}
                className={`${inputBase} w-full font-mono`}
              />
            </div>
            <div className="flex items-center gap-4">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={keyReusable}
                  onChange={(e) => setKeyReusable(e.target.checked)}
                />
                <span>Reusable</span>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={keyEphemeral}
                  onChange={(e) => setKeyEphemeral(e.target.checked)}
                />
                <span>Ephemeral clients (auto-prune on disconnect)</span>
              </label>
            </div>
            {keyError && (
              <div className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error">
                {keyError}
              </div>
            )}
            <div className="flex justify-end gap-2 border-t border-border pt-3">
              <Button variant="secondary" onClick={() => setCreateKeyOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={createKeyMutation.isPending}>
                Generate Key
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Create API Token Modal */}
      <Modal
        open={createTokenOpen}
        onClose={() => {
          setCreateTokenOpen(false);
          setCreatedTokenSecret(null);
        }}
        title="Create API Token"
      >
        {createdTokenSecret ? (
          <div className="space-y-4 text-xs">
            <p className="text-fg-secondary">Copy this token now — it will not be shown again.</p>
            <CopyCodeRow code={createdTokenSecret} prefix="Bearer" />
            <div className="flex justify-end">
              <Button
                variant="primary"
                onClick={() => {
                  setCreateTokenOpen(false);
                  setCreatedTokenSecret(null);
                }}
              >
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form
            className="space-y-4 text-xs"
            onSubmit={(e) => {
              e.preventDefault();
              createApiTokenMutation.mutate();
            }}
          >
            <div>
              <label htmlFor="tok-name" className="block font-medium text-fg mb-1">
                Token Name
              </label>
              <input
                id="tok-name"
                type="text"
                required
                value={tokenName}
                onChange={(e) => setTokenName(e.target.value)}
                placeholder="e.g. deploy-automation"
                className={`${inputBase} w-full font-mono`}
              />
            </div>
            <div>
              <label htmlFor="tok-scope" className="block font-medium text-fg mb-1">
                HSCI Scope
              </label>
              <input
                id="tok-scope"
                type="text"
                required
                value={tokenScope}
                onChange={(e) => setTokenScope(e.target.value)}
                className={`${inputBase} w-full font-mono`}
              />
            </div>
            <div>
              <label htmlFor="tok-expiry" className="block font-medium text-fg mb-1">
                Expires in (days)
              </label>
              <input
                id="tok-expiry"
                type="number"
                min={1}
                max={365}
                value={tokenExpiryDays}
                onChange={(e) => setTokenExpiryDays(Number(e.target.value))}
                className={`${inputBase} w-24 font-mono`}
              />
            </div>
            {tokenError && (
              <div className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error">
                {tokenError}
              </div>
            )}
            <div className="flex justify-end gap-2 border-t border-border pt-3">
              <Button variant="secondary" onClick={() => setCreateTokenOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={createApiTokenMutation.isPending}>
                Create Token
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
