import type {
  AccessOverview,
  AccessUser,
  AgentSession,
  ApiToken,
  BackupSnapshot,
  Chip,
  DiagnosticsSummary,
  HscClient,
  House,
  HouseImportResult,
  InstanceSettings,
  InstanceStatus,
  OnboardingSetupPayload,
  RegistrationKey,
  ResourcePermissionRule,
  Revision,
  SearchResultItem,
  Stack,
} from '../domain/types';
import {
  type ActivityPage,
  type ActivityQuery,
  type CreateApiTokenInput,
  type CreateChipInput,
  type CreateHouseInput,
  type CreatePermissionRuleInput,
  type CreateRegistrationKeyInput,
  type CreateStackInput,
  type CreateUserInput,
  type DeviceRequest,
  type HscApiClient,
  HscApiError,
  type ResolveConflictInput,
  type SyncStreamListener,
  type UpdateChipIndexInput,
} from './contract';

declare global {
  interface Window {
    __HSC_RUNTIME_CONFIG__?: {
      apiBaseUrl?: string;
      wsBaseUrl?: string;
    };
  }
}

function asArray<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

function normalizeChip(chip: Chip): Chip {
  return {
    ...chip,
    tags: asArray(chip.tags),
    relatedAddresses: asArray(chip.relatedAddresses),
    conflictVariants: asArray(chip.conflictVariants),
  };
}

function normalizeClient(client: HscClient): HscClient {
  return {
    ...client,
    assignedPermissions: asArray(client.assignedPermissions),
  };
}

function normalizeAgent(agent: AgentSession): AgentSession {
  return {
    ...agent,
    subscriptions: asArray(agent.subscriptions),
    assignedScopes: asArray(agent.assignedScopes),
  };
}

function normalizeAccess(raw: AccessOverview): AccessOverview {
  return {
    ...raw,
    users: asArray(raw.users).map((u) => ({ ...u, groups: asArray(u.groups) })),
    groups: asArray(raw.groups).map((g) => ({ ...g, scopes: asArray(g.scopes) })),
    serviceAccounts: asArray(raw.serviceAccounts).map((sa) => ({
      ...sa,
      scopes: asArray(sa.scopes),
    })),
    agentIdentities: asArray(raw.agentIdentities).map((p) => ({
      ...p,
      allowedHouses: asArray(p.allowedHouses),
    })),
    registrationKeys: asArray(raw.registrationKeys).map((rk) => ({
      ...rk,
      preAuthorizedScopes: asArray(rk.preAuthorizedScopes),
    })),
    apiTokens: asArray(raw.apiTokens).map((t) => ({ ...t, scopes: asArray(t.scopes) })),
    housePermissions: asArray(raw.housePermissions),
    stackPermissions: asArray(raw.stackPermissions),
    auditLogs: asArray(raw.auditLogs),
  };
}

function resolveApiBaseUrl(): string {
  const runtime =
    typeof window !== 'undefined' ? window.__HSC_RUNTIME_CONFIG__?.apiBaseUrl : undefined;
  const envUrl = import.meta.env.VITE_HSC_API_BASE_URL as string | undefined;
  return (runtime || envUrl || '/api/v1').replace(/\/+$/, '');
}

function resolveWsUrl(): string {
  const runtime =
    typeof window !== 'undefined' ? window.__HSC_RUNTIME_CONFIG__?.wsBaseUrl : undefined;
  const envWs = import.meta.env.VITE_HSC_WS_URL as string | undefined;
  if (runtime || envWs) return (runtime || envWs)!;

  if (typeof window === 'undefined') return 'ws://localhost/api/v1/sync';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/api/v1/sync`;
}

export class HttpHscApiClient implements HscApiClient {
  private readonly baseUrl: string;

  constructor(baseUrl = resolveApiBaseUrl()) {
    this.baseUrl = baseUrl;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const endpoint = `${this.baseUrl}${path}`;
    let response: Response;
    try {
      response = await fetch(endpoint, {
        ...init,
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
          ...init?.headers,
        },
      });
    } catch {
      throw new HscApiError({
        message: `Unable to reach HSC server at ${endpoint}. Verify the self-hosted daemon is running.`,
        status: 0,
        code: 'SERVER_UNREACHABLE',
        endpoint,
        isOffline: true,
      });
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json') && response.status !== 204) {
      throw new HscApiError({
        message: `HSC backend endpoint ${endpoint} is not available on this host (HTTP ${response.status}).`,
        status: response.status || 502,
        code: 'BACKEND_NOT_IMPLEMENTED',
        endpoint,
        isOffline: response.status === 502 || response.status === 503 || response.status === 504,
      });
    }

    if (!response.ok) {
      let bodyError: { message?: string; code?: string } = {};
      try {
        bodyError = (await response.json()) as { message?: string; code?: string };
      } catch {
        // Ignore malformed JSON error payload
      }
      throw new HscApiError({
        message: bodyError.message || `Request to ${endpoint} failed with HTTP ${response.status}.`,
        status: response.status,
        code: bodyError.code || `HTTP_${response.status}`,
        endpoint,
        isConflict: response.status === 409,
      });
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return (await response.json()) as T;
  }

  async getInstanceStatus(): Promise<InstanceStatus> {
    try {
      return await this.request<InstanceStatus>('/instance/status');
    } catch (err) {
      if (err instanceof HscApiError) {
        return {
          instanceName: typeof window !== 'undefined' ? window.location.hostname : 'self-hosted',
          hostname: typeof window !== 'undefined' ? window.location.host : 'localhost',
          version: 'unavailable',
          protocolVersion: 'RFC-0001 / Brain Sync v0.1',
          serverConnectivity: 'offline',
          wsSyncConnectivity: 'disconnected',
          syncIntervalMs: 3000,
          onboardingRequired: false,
          currentUser: {
            displayName: 'Unauthenticated',
            handle: 'offline',
            role: 'member',
          },
          counts: {
            houses: 0,
            connectedClients: 0,
            totalClients: 0,
            activeAgents: 0,
            openConflicts: 0,
          },
        };
      }
      throw err;
    }
  }

  async globalSearch(query: string): Promise<SearchResultItem[]> {
    const res = await this.request<SearchResultItem[] | null>(
      `/search?q=${encodeURIComponent(query)}`,
    );
    return asArray(res);
  }

  async login(identifier: string, password: string): Promise<void> {
    await this.request<{ sessionToken: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
  }

  async logout(): Promise<void> {
    await this.request<void>('/auth/logout', { method: 'POST' });
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await this.request<void>('/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  }

  lookupDeviceRequest(userCode: string): Promise<DeviceRequest> {
    return this.request<DeviceRequest>(
      `/auth/device/lookup?code=${encodeURIComponent(userCode)}`,
    );
  }

  async decideDeviceRequest(userCode: string, approve: boolean): Promise<void> {
    await this.request<void>('/auth/device/decision', {
      method: 'POST',
      body: JSON.stringify({ userCode, approve }),
    });
  }

  async listHouses(): Promise<House[]> {
    const res = await this.request<House[] | null>('/houses');
    return asArray(res);
  }

  getHouse(houseAlias: string): Promise<House> {
    return this.request<House>(`/houses/${encodeURIComponent(houseAlias)}`);
  }

  createHouse(input: CreateHouseInput): Promise<House> {
    return this.request<House>('/houses', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  updateHouseDescription(houseAlias: string, description: string): Promise<House> {
    return this.request<House>(`/houses/${encodeURIComponent(houseAlias)}`, {
      method: 'PATCH',
      body: JSON.stringify({ description }),
    });
  }

  async deleteHouse(houseAlias: string): Promise<void> {
    await this.request<void>(`/houses/${encodeURIComponent(houseAlias)}`, {
      method: 'DELETE',
    });
  }

  exportHouse(houseAlias: string): Promise<unknown> {
    return this.request<unknown>(`/houses/${encodeURIComponent(houseAlias)}/export`);
  }

  importHouse(houseAlias: string, snapshot: unknown): Promise<HouseImportResult> {
    return this.request<HouseImportResult>(`/houses/${encodeURIComponent(houseAlias)}/import`, {
      method: 'POST',
      body: JSON.stringify(snapshot),
    });
  }

  async listStacks(houseAlias: string): Promise<Stack[]> {
    const res = await this.request<Stack[] | null>(
      `/houses/${encodeURIComponent(houseAlias)}/stacks`,
    );
    return asArray(res);
  }

  createStack(input: CreateStackInput): Promise<Stack> {
    return this.request<Stack>(`/houses/${encodeURIComponent(input.houseAlias)}/stacks`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async deleteStack(houseAlias: string, stackAlias: string): Promise<void> {
    await this.request<void>(
      `/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(stackAlias)}`,
      { method: 'DELETE' },
    );
  }

  async listChips(houseAlias: string, stackAlias: string): Promise<Chip[]> {
    const res = await this.request<Chip[] | null>(
      `/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(stackAlias)}/chips`,
    );
    return asArray(res).map(normalizeChip);
  }

  async getChip(houseAlias: string, stackAlias: string, chipAlias: string): Promise<Chip> {
    const chip = await this.request<Chip>(
      `/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(stackAlias)}/chips/${encodeURIComponent(chipAlias)}`,
    );
    return normalizeChip(chip);
  }

  async createChip(input: CreateChipInput): Promise<Chip> {
    const chip = await this.request<Chip>(
      `/houses/${encodeURIComponent(input.houseAlias)}/stacks/${encodeURIComponent(input.stackAlias)}/chips`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
    return normalizeChip(chip);
  }

  async updateChipIndex(input: UpdateChipIndexInput): Promise<Chip> {
    const chip = await this.request<Chip>(
      `/houses/${encodeURIComponent(input.houseAlias)}/stacks/${encodeURIComponent(input.stackAlias)}/chips/${encodeURIComponent(input.chipAlias)}/index`,
      {
        method: 'PUT',
        headers: {
          'If-Match': input.expectedRevisionId,
        },
        body: JSON.stringify(input),
      },
    );
    return normalizeChip(chip);
  }

  async deleteChip(
    houseAlias: string,
    stackAlias: string,
    chipAlias: string,
    summary?: string,
  ): Promise<void> {
    const query = summary ? `?summary=${encodeURIComponent(summary)}` : '';
    await this.request<void>(
      `/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(stackAlias)}/chips/${encodeURIComponent(chipAlias)}${query}`,
      { method: 'DELETE' },
    );
  }

  async resolveChipConflict(input: ResolveConflictInput): Promise<Chip> {
    const chip = await this.request<Chip>(
      `/houses/${encodeURIComponent(input.houseAlias)}/stacks/${encodeURIComponent(input.stackAlias)}/chips/${encodeURIComponent(input.chipAlias)}/conflicts/resolve`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
    return normalizeChip(chip);
  }

  async listOpenConflicts(houseAlias?: string): Promise<Chip[]> {
    const qs = houseAlias ? `?house=${encodeURIComponent(houseAlias)}` : '';
    const res = await this.request<Chip[] | null>(`/conflicts${qs}`);
    return asArray(res).map(normalizeChip);
  }

  async listRevisions(
    houseAlias: string,
    stackAlias: string,
    chipAlias?: string,
  ): Promise<Revision[]> {
    const suffix = chipAlias ? `?chip=${encodeURIComponent(chipAlias)}` : '';
    const res = await this.request<Revision[] | null>(
      `/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(stackAlias)}/revisions${suffix}`,
    );
    return asArray(res);
  }

  async restoreRevision(params: {
    houseAlias: string;
    stackAlias: string;
    chipAlias: string;
    targetRevisionId: string;
    expectedCurrentRevisionId: string;
  }): Promise<Chip> {
    const chip = await this.request<Chip>(
      `/houses/${encodeURIComponent(params.houseAlias)}/stacks/${encodeURIComponent(params.stackAlias)}/chips/${encodeURIComponent(params.chipAlias)}/restore`,
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
    );
    return normalizeChip(chip);
  }

  async listClients(): Promise<HscClient[]> {
    const res = await this.request<HscClient[] | null>('/clients');
    return asArray(res).map(normalizeClient);
  }

  async renameClient(clientId: string, newName: string): Promise<HscClient> {
    const client = await this.request<HscClient>(`/clients/${encodeURIComponent(clientId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: newName }),
    });
    return normalizeClient(client);
  }

  revokeClient(clientId: string): Promise<void> {
    return this.request<void>(`/clients/${encodeURIComponent(clientId)}`, {
      method: 'DELETE',
    });
  }

  async listAgentSessions(): Promise<AgentSession[]> {
    const res = await this.request<AgentSession[] | null>('/agents/sessions');
    return asArray(res).map(normalizeAgent);
  }

  async listActivity(query: ActivityQuery): Promise<ActivityPage> {
    const params = new URLSearchParams();
    if (query.cursor !== undefined) params.set('cursor', String(query.cursor));
    if (query.limit !== undefined) params.set('limit', String(query.limit));
    if (query.eventType && query.eventType !== 'all') params.set('type', query.eventType);
    if (query.houseAlias) params.set('house', query.houseAlias);
    if (query.search) params.set('q', query.search);
    const qs = params.toString();
    const page = await this.request<ActivityPage>(`/activity${qs ? `?${qs}` : ''}`);
    return {
      items: asArray(page?.items),
      total: page?.total ?? 0,
      nextCursor: page?.nextCursor ?? null,
    };
  }

  subscribeSyncStream(listener: SyncStreamListener): () => void {
    if (typeof WebSocket === 'undefined') return () => {};

    let ws: WebSocket | null = null;
    let disposed = false;
    let reconnectTimer: number | undefined;
    let attempt = 0;

    const connect = () => {
      if (disposed) return;
      try {
        ws = new WebSocket(resolveWsUrl());
      } catch {
        listener({
          type: 'connection.state',
          timestamp: new Date().toISOString(),
          wsState: 'disconnected',
        });
        return;
      }

      ws.onopen = () => {
        attempt = 0;
        listener({
          type: 'connection.state',
          timestamp: new Date().toISOString(),
          wsState: 'connected',
        });
      };

      ws.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as Parameters<SyncStreamListener>[0];
          listener(parsed);
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        attempt++;
        listener({
          type: 'connection.state',
          timestamp: new Date().toISOString(),
          wsState: attempt <= 3 ? 'reconnecting' : 'disconnected',
        });
        const delayMs = Math.min(3000 * Math.pow(1.6, attempt), 30000);
        reconnectTimer = window.setTimeout(connect, delayMs);
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
    };
  }

  async getAccessOverview(): Promise<AccessOverview> {
    const raw = await this.request<AccessOverview>('/access');
    return normalizeAccess(raw);
  }

  async createUser(input: CreateUserInput): Promise<AccessUser> {
    const u = await this.request<AccessUser>('/access/users', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return { ...u, groups: asArray(u.groups) };
  }

  createRegistrationKey(
    input: CreateRegistrationKeyInput,
  ): Promise<{ key: RegistrationKey; plainTextSecret: string }> {
    return this.request<{ key: RegistrationKey; plainTextSecret: string }>(
      '/access/registration-keys',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
  }

  revokeRegistrationKey(keyId: string): Promise<void> {
    return this.request<void>(`/access/registration-keys/${encodeURIComponent(keyId)}`, {
      method: 'DELETE',
    });
  }

  createApiToken(
    input: CreateApiTokenInput,
  ): Promise<{ token: ApiToken; plainTextSecret: string }> {
    return this.request<{ token: ApiToken; plainTextSecret: string }>('/access/tokens', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  revokeApiToken(tokenId: string): Promise<void> {
    return this.request<void>(`/access/tokens/${encodeURIComponent(tokenId)}`, {
      method: 'DELETE',
    });
  }

  createPermissionRule(input: CreatePermissionRuleInput): Promise<ResourcePermissionRule> {
    return this.request<ResourcePermissionRule>('/access/permissions', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  deletePermissionRule(ruleId: string): Promise<void> {
    return this.request<void>(`/access/permissions/${encodeURIComponent(ruleId)}`, {
      method: 'DELETE',
    });
  }

  getSettings(): Promise<InstanceSettings> {
    return this.request<InstanceSettings>('/settings');
  }

  updateGeneralSettings(patch: Partial<InstanceSettings['general']>): Promise<InstanceSettings> {
    return this.request<InstanceSettings>('/settings/general', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  getDiagnostics(): Promise<DiagnosticsSummary> {
    return this.request<DiagnosticsSummary>('/diagnostics');
  }

  async listBackups(): Promise<BackupSnapshot[]> {
    const res = await this.request<BackupSnapshot[] | null>('/backups');
    return asArray(res);
  }

  createBackup(): Promise<{ snapshotPath: string; createdAt: string }> {
    return this.request<{ snapshotPath: string; createdAt: string }>('/backups/create', {
      method: 'POST',
    });
  }

  completeOnboarding(payload: OnboardingSetupPayload): Promise<InstanceStatus> {
    return this.request<InstanceStatus>('/onboarding/complete', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }
}
