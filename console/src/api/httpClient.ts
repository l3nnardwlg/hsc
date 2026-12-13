import type {
  AccessOverview,
  AccessUser,
  AgentSession,
  ApiToken,
  Chip,
  HscClient,
  House,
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

  globalSearch(query: string): Promise<SearchResultItem[]> {
    return this.request<SearchResultItem[]>(`/search?q=${encodeURIComponent(query)}`);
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

  listHouses(): Promise<House[]> {
    return this.request<House[]>('/houses');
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

  listStacks(houseAlias: string): Promise<Stack[]> {
    return this.request<Stack[]>(`/houses/${encodeURIComponent(houseAlias)}/stacks`);
  }

  createStack(input: CreateStackInput): Promise<Stack> {
    return this.request<Stack>(`/houses/${encodeURIComponent(input.houseAlias)}/stacks`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  listChips(houseAlias: string, stackAlias: string): Promise<Chip[]> {
    return this.request<Chip[]>(
      `/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(stackAlias)}/chips`,
    );
  }

  getChip(houseAlias: string, stackAlias: string, chipAlias: string): Promise<Chip> {
    return this.request<Chip>(
      `/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(stackAlias)}/chips/${encodeURIComponent(chipAlias)}`,
    );
  }

  createChip(input: CreateChipInput): Promise<Chip> {
    return this.request<Chip>(
      `/houses/${encodeURIComponent(input.houseAlias)}/stacks/${encodeURIComponent(input.stackAlias)}/chips`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
  }

  updateChipIndex(input: UpdateChipIndexInput): Promise<Chip> {
    return this.request<Chip>(
      `/houses/${encodeURIComponent(input.houseAlias)}/stacks/${encodeURIComponent(input.stackAlias)}/chips/${encodeURIComponent(input.chipAlias)}/index`,
      {
        method: 'PUT',
        headers: {
          'If-Match': input.expectedRevisionId,
        },
        body: JSON.stringify(input),
      },
    );
  }

  resolveChipConflict(input: ResolveConflictInput): Promise<Chip> {
    return this.request<Chip>(
      `/houses/${encodeURIComponent(input.houseAlias)}/stacks/${encodeURIComponent(input.stackAlias)}/chips/${encodeURIComponent(input.chipAlias)}/conflicts/resolve`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
  }

  listOpenConflicts(houseAlias?: string): Promise<Chip[]> {
    const qs = houseAlias ? `?house=${encodeURIComponent(houseAlias)}` : '';
    return this.request<Chip[]>(`/conflicts${qs}`);
  }

  listRevisions(houseAlias: string, stackAlias: string, chipAlias?: string): Promise<Revision[]> {
    const suffix = chipAlias ? `?chip=${encodeURIComponent(chipAlias)}` : '';
    return this.request<Revision[]>(
      `/houses/${encodeURIComponent(houseAlias)}/stacks/${encodeURIComponent(stackAlias)}/revisions${suffix}`,
    );
  }

  restoreRevision(params: {
    houseAlias: string;
    stackAlias: string;
    chipAlias: string;
    targetRevisionId: string;
    expectedCurrentRevisionId: string;
  }): Promise<Chip> {
    return this.request<Chip>(
      `/houses/${encodeURIComponent(params.houseAlias)}/stacks/${encodeURIComponent(params.stackAlias)}/chips/${encodeURIComponent(params.chipAlias)}/restore`,
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
    );
  }

  listClients(): Promise<HscClient[]> {
    return this.request<HscClient[]>('/clients');
  }

  renameClient(clientId: string, newName: string): Promise<HscClient> {
    return this.request<HscClient>(`/clients/${encodeURIComponent(clientId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: newName }),
    });
  }

  revokeClient(clientId: string): Promise<void> {
    return this.request<void>(`/clients/${encodeURIComponent(clientId)}`, {
      method: 'DELETE',
    });
  }

  listAgentSessions(): Promise<AgentSession[]> {
    return this.request<AgentSession[]>('/agents/sessions');
  }

  listActivity(query: ActivityQuery): Promise<ActivityPage> {
    const params = new URLSearchParams();
    if (query.cursor !== undefined) params.set('cursor', String(query.cursor));
    if (query.limit !== undefined) params.set('limit', String(query.limit));
    if (query.eventType && query.eventType !== 'all') params.set('type', query.eventType);
    if (query.houseAlias) params.set('house', query.houseAlias);
    if (query.search) params.set('q', query.search);
    const qs = params.toString();
    return this.request<ActivityPage>(`/activity${qs ? `?${qs}` : ''}`);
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

  getAccessOverview(): Promise<AccessOverview> {
    return this.request<AccessOverview>('/access');
  }

  createUser(input: CreateUserInput): Promise<AccessUser> {
    return this.request<AccessUser>('/access/users', {
      method: 'POST',
      body: JSON.stringify(input),
    });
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
