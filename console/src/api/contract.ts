import type {
  AccessOverview,
  AccessUser,
  ActivityEvent,
  ActivityEventType,
  AgentSession,
  ApiToken,
  ApprovalState,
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
  ScopePermission,
  SearchResultItem,
  Stack,
} from '../domain/types';

export class HscApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly endpoint: string;
  public readonly isOffline: boolean;
  public readonly isConflict: boolean;

  constructor(params: {
    message: string;
    status: number;
    code: string;
    endpoint: string;
    isOffline?: boolean;
    isConflict?: boolean;
  }) {
    super(params.message);
    this.name = 'HscApiError';
    this.status = params.status;
    this.code = params.code;
    this.endpoint = params.endpoint;
    this.isOffline = Boolean(params.isOffline);
    this.isConflict = Boolean(params.isConflict);
  }
}

export interface CreateHouseInput {
  alias: string;
  description: string;
  initialStackAlias?: string;
}

export interface CreateStackInput {
  houseAlias: string;
  alias: string;
  description: string;
  parentStackAlias?: string | null;
}

export interface CreateChipInput {
  houseAlias: string;
  stackAlias: string;
  alias: string;
  indexContent: string;
  summary: string;
  tags?: string[];
  relatedAddresses?: string[];
}

export interface UpdateChipIndexInput {
  houseAlias: string;
  stackAlias: string;
  chipAlias: string;
  expectedRevisionId: string;
  indexContent: string;
  summary: string;
  approvalState?: ApprovalState;
  tags?: string[];
  relatedAddresses?: string[];
}

export interface ResolveConflictInput {
  houseAlias: string;
  stackAlias: string;
  chipAlias: string;
  expectedCanonicalRevisionId: string;
  chosenContent: string;
  resolutionSummary: string;
  resolvedVariantIds: string[];
}

export interface ActivityQuery {
  cursor?: number;
  limit?: number;
  eventType?: ActivityEventType | 'all';
  houseAlias?: string;
  search?: string;
}

export interface ActivityPage {
  items: ActivityEvent[];
  total: number;
  nextCursor: number | null;
}

export interface CreateRegistrationKeyInput {
  label: string;
  reusable: boolean;
  ephemeral: boolean;
  expiresInDays: number;
  preAuthorizedScopes: string[];
}

export interface CreateUserInput {
  displayName: string;
  handle: string;
  email: string;
  password: string;
  role: 'owner' | 'admin' | 'member' | 'auditor';
  groups: string[];
}

export interface CreateApiTokenInput {
  name: string;
  scopes: ScopePermission[];
  expiresInDays: number;
}

export interface CreatePermissionRuleInput {
  targetType: 'house' | 'stack';
  houseAlias: string;
  stackAlias?: string;
  subjectType: 'user' | 'group' | 'service-account' | 'agent-role';
  subjectName: string;
  access: 'read' | 'write-proposal' | 'read-write' | 'admin';
}

export type SyncStreamListener = (event: {
  type:
    | 'sync.tick'
    | 'sync.delta'
    | 'sync.initial'
    | 'conflict.detected'
    | 'activity.event'
    | 'connection.state'
    | 'handshake.ack'
    | 'agent.registered';
  timestamp: string;
  event?: ActivityEvent;
  wsState?: 'connected' | 'reconnecting' | 'disconnected';
}) => void;

/** A client waiting for approval via `hsc connect` (device authorization grant). */
export interface DeviceRequest {
  userCode: string;
  clientName: string;
  os: string;
  arch: string;
  clientVersion: string;
  requestedFrom: string;
  status: 'pending' | 'approved' | 'denied' | 'consumed';
  expiresAt: string;
}

export interface HscApiClient {
  getInstanceStatus(): Promise<InstanceStatus>;
  lookupDeviceRequest(userCode: string): Promise<DeviceRequest>;
  decideDeviceRequest(userCode: string, approve: boolean): Promise<void>;
  login(identifier: string, password: string): Promise<void>;
  logout(): Promise<void>;
  changePassword(currentPassword: string, newPassword: string): Promise<void>;
  globalSearch(query: string): Promise<SearchResultItem[]>;

  // Houses, Stacks, Chips, Revisions & Conflicts
  listHouses(): Promise<House[]>;
  getHouse(houseAlias: string): Promise<House>;
  createHouse(input: CreateHouseInput): Promise<House>;
  updateHouseDescription(houseAlias: string, description: string): Promise<House>;
  deleteHouse(houseAlias: string): Promise<void>;
  exportHouse(houseAlias: string): Promise<unknown>;
  importHouse(houseAlias: string, snapshot: unknown): Promise<HouseImportResult>;

  listStacks(houseAlias: string): Promise<Stack[]>;
  createStack(input: CreateStackInput): Promise<Stack>;
  deleteStack(houseAlias: string, stackAlias: string): Promise<void>;

  listChips(houseAlias: string, stackAlias: string): Promise<Chip[]>;
  getChip(houseAlias: string, stackAlias: string, chipAlias: string): Promise<Chip>;
  createChip(input: CreateChipInput): Promise<Chip>;
  updateChipIndex(input: UpdateChipIndexInput): Promise<Chip>;
  deleteChip(houseAlias: string, stackAlias: string, chipAlias: string, summary?: string): Promise<void>;
  resolveChipConflict(input: ResolveConflictInput): Promise<Chip>;
  listOpenConflicts(houseAlias?: string): Promise<Chip[]>;

  listRevisions(
    houseAlias: string,
    stackAlias: string,
    chipAlias?: string,
  ): Promise<Revision[]>;
  restoreRevision(params: {
    houseAlias: string;
    stackAlias: string;
    chipAlias: string;
    targetRevisionId: string;
    expectedCurrentRevisionId: string;
  }): Promise<Chip>;

  // Clients & Agents
  listClients(): Promise<HscClient[]>;
  renameClient(clientId: string, newName: string): Promise<HscClient>;
  revokeClient(clientId: string): Promise<void>;

  listAgentSessions(): Promise<AgentSession[]>;

  // Activity & Brain Sync Stream
  listActivity(query: ActivityQuery): Promise<ActivityPage>;
  subscribeSyncStream(listener: SyncStreamListener): () => void;

  // Access & Settings & Onboarding
  getAccessOverview(): Promise<AccessOverview>;
  createUser(input: CreateUserInput): Promise<AccessUser>;
  createRegistrationKey(
    input: CreateRegistrationKeyInput,
  ): Promise<{ key: RegistrationKey; plainTextSecret: string }>;
  revokeRegistrationKey(keyId: string): Promise<void>;
  createApiToken(
    input: CreateApiTokenInput,
  ): Promise<{ token: ApiToken; plainTextSecret: string }>;
  revokeApiToken(tokenId: string): Promise<void>;
  createPermissionRule(input: CreatePermissionRuleInput): Promise<ResourcePermissionRule>;
  deletePermissionRule(ruleId: string): Promise<void>;

  getSettings(): Promise<InstanceSettings>;
  updateGeneralSettings(patch: Partial<InstanceSettings['general']>): Promise<InstanceSettings>;
  getDiagnostics(): Promise<DiagnosticsSummary>;
  listBackups(): Promise<BackupSnapshot[]>;
  createBackup(): Promise<{ snapshotPath: string; createdAt: string }>;

  completeOnboarding(payload: OnboardingSetupPayload): Promise<InstanceStatus>;
}
