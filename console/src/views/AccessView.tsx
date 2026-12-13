import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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
import { Field, Input, Select } from '../components/ui/Field';
import { Card, PageHeader, SkeletonRows } from '../components/ui/Layout';

type AccessTab = 'permissions' | 'users-groups' | 'agents-services' | 'keys-tokens' | 'audit';

const VALID_TABS: readonly AccessTab[] = [
  'permissions',
  'users-groups',
  'agents-services',
  'keys-tokens',
  'audit',
];

export function AccessView() {
  const { api } = useHscApi();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTabParam = searchParams.get('tab') as AccessTab | null;
  const [tab, setTab] = useState<AccessTab>(
    initialTabParam && VALID_TABS.includes(initialTabParam) ? initialTabParam : 'permissions',
  );

  useEffect(() => {
    const param = searchParams.get('tab') as AccessTab | null;
    if (param && VALID_TABS.includes(param)) {
      setTab(param);
    }
  }, [searchParams]);

  // Registration key modal state
  const [createKeyOpen, setCreateKeyOpen] = useState(false);
  const [keyLabel, setKeyLabel] = useState('');
  const [keyReusable, setKeyReusable] = useState(true);
  const [keyEphemeral, setKeyEphemeral] = useState(true);
  const [keyScope, setKeyScope] = useState('/H{*}/*:read');
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);

  // API token modal state
  const [createTokenOpen, setCreateTokenOpen] = useState(false);
  const [tokenName, setTokenName] = useState('');
  const [tokenScope, setTokenScope] = useState('/H{*}/*');
  const [tokenAccess, setTokenAccess] = useState<'read' | 'read-write' | 'admin'>('read');
  const [tokenExpiryDays, setTokenExpiryDays] = useState(90);
  const [createdTokenSecret, setCreatedTokenSecret] = useState<string | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);

  // Create ACL Rule modal state (wired to POST /api/v1/access/permissions)
  const [createRuleOpen, setCreateRuleOpen] = useState(false);
  const [ruleTargetType, setRuleTargetType] = useState<'house' | 'stack'>('house');
  const [ruleHouseAlias, setRuleHouseAlias] = useState('');
  const [ruleStackAlias, setRuleStackAlias] = useState('');
  const [ruleSubjectType, setRuleSubjectType] = useState<
    'user' | 'group' | 'service-account' | 'agent-role'
  >('user');
  const [ruleSubjectName, setRuleSubjectName] = useState('');
  const [ruleAccess, setRuleAccess] = useState<'read' | 'write-proposal' | 'read-write' | 'admin'>(
    'read-write',
  );
  const [ruleError, setRuleError] = useState<string | null>(null);

  // Create User modal state (wired to POST /api/v1/access/users)
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [newUserDisplayName, setNewUserDisplayName] = useState('');
  const [newUserHandle, setNewUserHandle] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<'admin' | 'member' | 'auditor'>('member');
  const [userError, setUserError] = useState<string | null>(null);

  const {
    data: access,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['access'],
    queryFn: () => api.getAccessOverview(),
  });

  const { data: houses = [] } = useQuery({
    queryKey: ['houses'],
    queryFn: async () => {
      try {
        return await api.listHouses();
      } catch {
        return [];
      }
    },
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

  const createApiTokenMutation = useMutation({
    mutationFn: () =>
      api.createApiToken({
        name: tokenName,
        scopes: [{ scope: tokenScope, access: tokenAccess }],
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

  const revokeApiTokenMutation = useMutation({
    mutationFn: (id: string) => api.revokeApiToken(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['access'] });
    },
  });

  const createRuleMutation = useMutation({
    mutationFn: () =>
      api.createPermissionRule({
        targetType: ruleTargetType,
        houseAlias: ruleHouseAlias.trim(),
        stackAlias: ruleTargetType === 'stack' ? ruleStackAlias.trim() : undefined,
        subjectType: ruleSubjectType,
        subjectName: ruleSubjectName.trim(),
        access: ruleAccess,
      }),
    onSuccess: () => {
      setCreateRuleOpen(false);
      setRuleSubjectName('');
      setRuleStackAlias('');
      setRuleError(null);
      void queryClient.invalidateQueries({ queryKey: ['access'] });
    },
    onError: (err) => {
      setRuleError(err instanceof Error ? err.message : 'Failed to create ACL rule.');
    },
  });

  const deletePermissionRuleMutation = useMutation({
    mutationFn: (id: string) => api.deletePermissionRule(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['access'] });
    },
  });

  const createUserMutation = useMutation({
    mutationFn: () =>
      api.createUser({
        displayName: newUserDisplayName.trim(),
        handle: newUserHandle.trim(),
        email: newUserEmail.trim(),
        password: newUserPassword,
        role: newUserRole,
        groups: [],
      }),
    onSuccess: () => {
      setCreateUserOpen(false);
      setNewUserDisplayName('');
      setNewUserHandle('');
      setNewUserEmail('');
      setNewUserPassword('');
      setUserError(null);
      void queryClient.invalidateQueries({ queryKey: ['access'] });
    },
    onError: (err) => {
      setUserError(err instanceof Error ? err.message : 'Failed to create user.');
    },
  });

  if (error) {
    return <ApiErrorBanner error={error} onRetry={() => void refetch()} />;
  }

  if (isLoading || !access) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Access"
          description="Identity management, registration keys, agent write ceilings, and House/Stack permission boundaries."
        />
        <SkeletonRows rows={5} />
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
    { id: 'agents-services', label: 'Service Accounts & Agent Policies', icon: Bot },
    { id: 'keys-tokens', label: 'Registration Keys & API Tokens', icon: KeyRound },
    { id: 'audit', label: 'Audit Log', icon: FileSpreadsheet },
  ];

  const openAddRule = (target: 'house' | 'stack') => {
    setRuleTargetType(target);
    setRuleHouseAlias(houses[0]?.alias ?? '');
    setRuleStackAlias(target === 'stack' ? (houses[0]?.defaultStack ?? '') : '');
    setRuleError(null);
    setCreateRuleOpen(true);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Access"
        description="Identity management, registration keys, agent write ceilings, and House/Stack permission boundaries."
      />

      {!access.capabilities.permissionsWrite && (
        <div className="flex items-start gap-2.5 rounded-md border border-border bg-bg-surface px-3.5 py-2.5 text-xs">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-fg-secondary" />
          <div>
            <span className="font-semibold text-fg">Read-only access inspection: </span>
            <span className="text-fg-secondary">
              {access.capabilities.reasonIfReadOnly ??
                'Your account role does not include administrator privileges to modify users or ACL rules.'}
            </span>
          </div>
        </div>
      )}

      {/* Sub-navigation */}
      <div role="tablist" aria-label="Access sections" className="flex flex-wrap items-center gap-1 border-b border-border">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(t.id);
                setSearchParams({ tab: t.id }, { replace: true });
              }}
              className={clsx(
                '-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors',
                active
                  ? 'border-accent text-fg'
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
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-bg-surface px-4 py-2.5">
              <div>
                <h2 className="text-xs font-semibold text-fg">House Permissions</h2>
                <p className="text-2xs text-fg-secondary">
                  Coarse namespace grants across{' '}
                  <code className="font-mono">/H&#123;house&#125;/*</code>
                </p>
              </div>
              {access.capabilities.permissionsWrite && (
                <Button size="xs" variant="primary" onClick={() => openAddRule('house')}>
                  <Plus className="h-3 w-3" />
                  Add House Rule
                </Button>
              )}
            </div>
            <div className="overflow-x-auto">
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
                  {access.housePermissions.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-fg-secondary">
                        No explicit House ACL rules configured (owners and admins retain full
                        instance access).
                      </td>
                    </tr>
                  ) : (
                    access.housePermissions.map((rule) => (
                      <tr key={rule.id}>
                        <td className="font-mono text-fg">{rule.hsciPattern}</td>
                        <td>
                          <Badge variant="neutral">{rule.subjectType}</Badge>{' '}
                          <span className="ml-1 font-mono text-fg">{rule.subjectName}</span>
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
                                aria-label={`Delete ACL rule for ${rule.subjectName}`}
                                onClick={() => deletePermissionRuleMutation.mutate(rule.id)}
                                disabled={deletePermissionRuleMutation.isPending}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-status-error" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-bg-surface px-4 py-2.5">
              <div>
                <h2 className="text-xs font-semibold text-fg">Stack Permissions (RFC-0001 §5)</h2>
                <p className="text-2xs text-fg-secondary">
                  Fine-grained read/write/proposal isolation per versioned Stack context
                </p>
              </div>
              {access.capabilities.permissionsWrite && (
                <Button size="xs" variant="secondary" onClick={() => openAddRule('stack')}>
                  <Plus className="h-3 w-3" />
                  Add Stack Rule
                </Button>
              )}
            </div>
            <div className="overflow-x-auto">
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
                  {access.stackPermissions.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-fg-secondary">
                        No Stack-specific overrides configured.
                      </td>
                    </tr>
                  ) : (
                    access.stackPermissions.map((rule) => (
                      <tr key={rule.id}>
                        <td className="font-mono text-fg">{rule.hsciPattern}</td>
                        <td>
                          <Badge variant="neutral">{rule.subjectType}</Badge>{' '}
                          <span className="ml-1 font-mono text-fg">{rule.subjectName}</span>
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
                                aria-label={`Delete Stack ACL rule for ${rule.subjectName}`}
                                onClick={() => deletePermissionRuleMutation.mutate(rule.id)}
                                disabled={deletePermissionRuleMutation.isPending}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-status-error" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Tab: Users & Groups */}
      {tab === 'users-groups' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-7">
            <div className="flex items-center justify-between border-b border-border bg-bg-surface px-4 py-2.5">
              <span className="text-xs font-semibold text-fg">Users ({access.users.length})</span>
              {access.capabilities.usersWrite && (
                <Button
                  size="xs"
                  variant="primary"
                  onClick={() => {
                    setUserError(null);
                    setCreateUserOpen(true);
                  }}
                >
                  <Plus className="h-3 w-3" />
                  Add User
                </Button>
              )}
            </div>
            <div className="overflow-x-auto">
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
          </Card>

          <Card className="lg:col-span-5">
            <div className="border-b border-border bg-bg-surface px-4 py-2.5 text-xs font-semibold text-fg">
              Groups ({access.groups.length})
            </div>
            <div className="divide-y divide-border">
              {access.groups.length === 0 ? (
                <div className="p-5 text-center text-xs text-fg-secondary">
                  No groups configured.
                </div>
              ) : (
                access.groups.map((g) => (
                  <div key={g.id} className="space-y-1.5 p-3.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-fg">{g.name}</span>
                      <Badge variant="mono">
                        {g.memberCount} {g.memberCount === 1 ? 'member' : 'members'}
                      </Badge>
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
                ))
              )}
            </div>
          </Card>
        </div>
      )}

      {/* Tab: Service Accounts & Agent Policies */}
      {tab === 'agents-services' && (
        <div className="space-y-4">
          <Card>
            <div className="border-b border-border bg-bg-surface px-4 py-2.5 text-xs font-semibold text-fg">
              Agent Identity Policies (RFC-0001 §5 Approval &amp; Provenance)
            </div>
            <div className="divide-y divide-border">
              {access.agentIdentities.map((pol) => (
                <div key={pol.id} className="space-y-1.5 p-4 text-xs">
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
          </Card>

          <Card>
            <div className="border-b border-border bg-bg-surface px-4 py-2.5 text-xs font-semibold text-fg">
              Service Accounts ({access.serviceAccounts.length})
            </div>
            <div className="overflow-x-auto">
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
                  {access.serviceAccounts.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-fg-secondary">
                        No dedicated service accounts configured.
                      </td>
                    </tr>
                  ) : (
                    access.serviceAccounts.map((sa) => (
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
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Tab: Registration Keys & API Tokens */}
      {tab === 'keys-tokens' && (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-bg-surface px-4 py-2.5">
              <div>
                <h2 className="text-xs font-semibold text-fg">Client Registration Keys</h2>
                <p className="text-2xs text-fg-secondary">
                  Pre-authorized keys for unattended headless servers and CI/CD{' '}
                  <code className="font-mono">hsc connect --auth-key</code> pairing
                </p>
              </div>
              {access.capabilities.registrationKeysWrite && (
                <Button
                  size="xs"
                  variant="primary"
                  onClick={() => {
                    setCreatedSecret(null);
                    setKeyError(null);
                    setCreateKeyOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Generate Key
                </Button>
              )}
            </div>
            <div className="overflow-x-auto">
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
                  {access.registrationKeys.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-fg-secondary">
                        No registration keys created yet.
                      </td>
                    </tr>
                  ) : (
                    access.registrationKeys.map((rk) => (
                      <tr key={rk.id} className={rk.revoked ? 'opacity-60' : ''}>
                        <td>
                          <div className="font-medium text-fg">{rk.label}</div>
                          <div className="font-mono text-2xs text-fg-secondary">
                            {rk.keyPreview}
                          </div>
                        </td>
                        <td className="space-x-1">
                          <Badge variant="neutral">{rk.reusable ? 'Reusable' : 'One-off'}</Badge>
                          {rk.ephemeral && <Badge variant="neutral">Ephemeral</Badge>}
                        </td>
                        <td className="font-mono text-2xs">
                          {rk.preAuthorizedScopes.join(', ')}
                        </td>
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
                                  aria-label={`Revoke registration key ${rk.label}`}
                                  onClick={() => revokeKeyMutation.mutate(rk.id)}
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-status-error" />
                                </Button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-bg-surface px-4 py-2.5">
              <div>
                <h2 className="text-xs font-semibold text-fg">
                  Personal &amp; Automation API Tokens ({access.apiTokens.length})
                </h2>
                <p className="text-2xs text-fg-secondary">
                  Bearer tokens for scripting and direct HTTP agent automation
                </p>
              </div>
              {access.capabilities.tokensWrite && (
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => {
                    setCreatedTokenSecret(null);
                    setTokenError(null);
                    setCreateTokenOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Token
                </Button>
              )}
            </div>
            <div className="overflow-x-auto">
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
                  {access.apiTokens.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-fg-secondary">
                        No API tokens created yet.
                      </td>
                    </tr>
                  ) : (
                    access.apiTokens.map((t) => (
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
                              aria-label={`Revoke API token ${t.name}`}
                              onClick={() => revokeApiTokenMutation.mutate(t.id)}
                              disabled={revokeApiTokenMutation.isPending}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-status-error" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Tab: Security Audit Logs */}
      {tab === 'audit' && (
        <Card>
          <div className="overflow-x-auto">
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
                {access.auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-fg-secondary">
                      No security audit log entries recorded yet.
                    </td>
                  </tr>
                ) : (
                  access.auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="whitespace-nowrap font-mono text-2xs text-fg-secondary">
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
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Add ACL Rule Modal */}
      <Modal
        open={createRuleOpen}
        onClose={() => setCreateRuleOpen(false)}
        title={`Add ${ruleTargetType === 'house' ? 'House' : 'Stack'} Permission Rule`}
        subtitle="Grant scoped HSCI access to a user handle, group, service account, or agent role."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createRuleMutation.mutate();
          }}
          className="space-y-3.5 text-xs"
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Scope level" htmlFor="acl-target-type">
              <Select
                id="acl-target-type"
                value={ruleTargetType}
                onChange={(e) => setRuleTargetType(e.target.value as 'house' | 'stack')}
                className="w-full"
              >
                <option value="house">House (/H&#123;house&#125;/*)</option>
                <option value="stack">Stack (/H&#123;house&#125;/S&#123;stack&#125;)</option>
              </Select>
            </Field>

            <Field label="House alias" htmlFor="acl-house">
              <Input
                id="acl-house"
                required
                mono
                value={ruleHouseAlias}
                onChange={(e) => setRuleHouseAlias(e.target.value)}
                placeholder="zeitgeist"
              />
            </Field>
          </div>

          {ruleTargetType === 'stack' && (
            <Field label="Stack alias" htmlFor="acl-stack">
              <Input
                id="acl-stack"
                required
                mono
                value={ruleStackAlias}
                onChange={(e) => setRuleStackAlias(e.target.value)}
                placeholder="Core.v1"
              />
            </Field>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label="Subject type" htmlFor="acl-subj-type">
              <Select
                id="acl-subj-type"
                value={ruleSubjectType}
                onChange={(e) =>
                  setRuleSubjectType(
                    e.target.value as 'user' | 'group' | 'service-account' | 'agent-role',
                  )
                }
                className="w-full"
              >
                <option value="user">user</option>
                <option value="group">group</option>
                <option value="service-account">service-account</option>
                <option value="agent-role">agent-role</option>
              </Select>
            </Field>

            <Field label="Subject handle / name" htmlFor="acl-subj-name">
              <Input
                id="acl-subj-name"
                required
                autoFocus
                mono
                value={ruleSubjectName}
                onChange={(e) => setRuleSubjectName(e.target.value)}
                placeholder="jane"
              />
            </Field>
          </div>

          <Field label="Access level" htmlFor="acl-access">
            <Select
              id="acl-access"
              value={ruleAccess}
              onChange={(e) =>
                setRuleAccess(
                  e.target.value as 'read' | 'write-proposal' | 'read-write' | 'admin',
                )
              }
              className="w-full"
            >
              <option value="read">read</option>
              <option value="write-proposal">write-proposal</option>
              <option value="read-write">read-write</option>
              <option value="admin">admin</option>
            </Select>
          </Field>

          {ruleError && (
            <div
              role="alert"
              className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error"
            >
              {ruleError}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button variant="secondary" onClick={() => setCreateRuleOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={createRuleMutation.isPending || !ruleHouseAlias.trim() || !ruleSubjectName.trim()}
            >
              {createRuleMutation.isPending ? 'Saving…' : 'Create Rule'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add User Modal */}
      <Modal
        open={createUserOpen}
        onClose={() => setCreateUserOpen(false)}
        title="Add User Account"
        subtitle="Create a local Argon2id-authenticated operator or team member on this HSC server."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createUserMutation.mutate();
          }}
          className="space-y-3.5 text-xs"
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Display name" htmlFor="new-user-name">
              <Input
                id="new-user-name"
                required
                autoFocus
                value={newUserDisplayName}
                onChange={(e) => setNewUserDisplayName(e.target.value)}
                placeholder="Alex Rivera"
              />
            </Field>
            <Field label="Handle" htmlFor="new-user-handle">
              <Input
                id="new-user-handle"
                required
                mono
                value={newUserHandle}
                onChange={(e) => setNewUserHandle(e.target.value)}
                placeholder="alex"
              />
            </Field>
          </div>

          <Field label="E-mail (optional)" htmlFor="new-user-email">
            <Input
              id="new-user-email"
              type="email"
              value={newUserEmail}
              onChange={(e) => setNewUserEmail(e.target.value)}
              placeholder="alex@example.com"
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Password (min 8 chars)" htmlFor="new-user-password">
              <Input
                id="new-user-password"
                type="password"
                required
                minLength={8}
                value={newUserPassword}
                onChange={(e) => setNewUserPassword(e.target.value)}
              />
            </Field>
            <Field label="Role" htmlFor="new-user-role">
              <Select
                id="new-user-role"
                value={newUserRole}
                onChange={(e) => setNewUserRole(e.target.value as 'admin' | 'member' | 'auditor')}
                className="w-full"
              >
                <option value="member">member</option>
                <option value="admin">admin</option>
                <option value="auditor">auditor (read-only)</option>
              </Select>
            </Field>
          </div>

          {userError && (
            <div
              role="alert"
              className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error"
            >
              {userError}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button variant="secondary" onClick={() => setCreateUserOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={
                createUserMutation.isPending ||
                !newUserDisplayName.trim() ||
                !newUserHandle.trim() ||
                newUserPassword.length < 8
              }
            >
              {createUserMutation.isPending ? 'Creating…' : 'Create User'}
            </Button>
          </div>
        </form>
      </Modal>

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
            className="space-y-3.5 text-xs"
          >
            <Field label="Description / Label" htmlFor="rk-label">
              <Input
                id="rk-label"
                required
                autoFocus
                mono
                value={keyLabel}
                onChange={(e) => setKeyLabel(e.target.value)}
                placeholder="e.g. prod-ci-readers"
              />
            </Field>
            <Field label="Pre-authorized HSCI Scope" htmlFor="rk-scope">
              <Input
                id="rk-scope"
                required
                mono
                value={keyScope}
                onChange={(e) => setKeyScope(e.target.value)}
              />
            </Field>
            <div className="flex flex-wrap items-center gap-4">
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
              <div
                role="alert"
                className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error"
              >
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
            className="space-y-3.5 text-xs"
            onSubmit={(e) => {
              e.preventDefault();
              createApiTokenMutation.mutate();
            }}
          >
            <Field label="Token Name" htmlFor="tok-name">
              <Input
                id="tok-name"
                required
                autoFocus
                mono
                value={tokenName}
                onChange={(e) => setTokenName(e.target.value)}
                placeholder="e.g. deploy-automation"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="HSCI Scope" htmlFor="tok-scope">
                <Input
                  id="tok-scope"
                  required
                  mono
                  value={tokenScope}
                  onChange={(e) => setTokenScope(e.target.value)}
                />
              </Field>
              <Field label="Access" htmlFor="tok-access">
                <Select
                  id="tok-access"
                  value={tokenAccess}
                  onChange={(e) =>
                    setTokenAccess(e.target.value as 'read' | 'read-write' | 'admin')
                  }
                  className="w-full"
                >
                  <option value="read">read</option>
                  <option value="read-write">read-write</option>
                  <option value="admin">admin</option>
                </Select>
              </Field>
            </div>
            <Field label="Expires in (days)" htmlFor="tok-expiry">
              <Input
                id="tok-expiry"
                type="number"
                mono
                min={1}
                max={365}
                value={tokenExpiryDays}
                onChange={(e) => setTokenExpiryDays(Number(e.target.value))}
                className="w-28"
              />
            </Field>
            {tokenError && (
              <div
                role="alert"
                className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error"
              >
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
