export type AuthorKind = 'human' | 'agent' | 'system';

export interface AuthorAttribution {
  id: string;
  displayName: string;
  handle: string;
  kind: AuthorKind;
  clientHash?: string;
  clientName?: string;
  model?: string;
}

export type ApprovalState = 'human-approved' | 'agent-proposed' | 'unreviewed';

export interface House {
  alias: string;
  description: string;
  rfcAliasCompliant: boolean;
  stackCount: number;
  chipCount: number;
  openConflictsCount: number;
  connectedAgentsCount: number;
  activeClientsCount: number;
  defaultStack: string;
  createdAt: string;
  updatedAt: string;
  updatedBy: AuthorAttribution;
}

export interface Stack {
  houseAlias: string;
  alias: string;
  description: string;
  parentStackAlias: string | null;
  chipCount: number;
  openConflictsCount: number;
  subscribedClientsCount: number;
  activeAgentsCount: number;
  headRevisionId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConflictVariant {
  id: string;
  clientHash: string;
  clientName: string;
  variantAddress: string;
  baseRevisionId: string;
  revisionId: string;
  indexContent: string;
  author: AuthorAttribution;
  detectedAt: string;
  summary: string;
}

export interface ChipPermissions {
  canRead: boolean;
  canWrite: boolean;
  canApprove: boolean;
  canResolveConflict: boolean;
}

export interface Chip {
  houseAlias: string;
  stackAlias: string;
  alias: string;
  canonicalAddress: string;
  cliReference: string;
  indexContent: string;
  contentType: 'markdown' | 'text';
  currentRevisionId: string;
  parentRevisionId: string | null;
  inheritedFromStack?: string | null;
  author: AuthorAttribution;
  approvalState: ApprovalState;
  tags: string[];
  relatedAddresses: string[];
  conflictStatus: 'clean' | 'conflicted';
  conflictVariants: ConflictVariant[];
  sizeBytes: number;
  createdAt: string;
  updatedAt: string;
  permissions: ChipPermissions;
}

export interface Revision {
  id: string;
  houseAlias: string;
  stackAlias: string;
  chipAlias: string;
  hsciAddress: string;
  parentRevisionId: string | null;
  author: AuthorAttribution;
  timestamp: string;
  summary: string;
  previousContent: string | null;
  content: string;
  approvalState: ApprovalState;
  isConflictVariant: boolean;
  conflictClientHash?: string;
  hasUnresolvedConflict?: boolean;
  restoredFromRevisionId?: string;
}

export type ClientKind =
  | 'desktop'
  | 'cli'
  | 'headless-server'
  | 'cicd'
  | 'service-account';

export type ClientConnectionState = 'connected' | 'reconnecting' | 'disconnected';

export type ClientSyncState =
  | 'synced'
  | 'syncing'
  | 'offline-queued'
  | 'conflict-pending'
  | 'idle';

export interface ScopePermission {
  scope: string; // e.g. /H{zeitgeist}/* or /H{zeitgeist}/S{Auth.v1}
  access: 'read' | 'read-write' | 'admin';
}

export interface HscClient {
  id: string;
  clientHash: string;
  name: string;
  kind: ClientKind;
  os: string;
  arch: string;
  clientVersion: string;
  identity: string;
  endpointAddress: string;
  connectionState: ClientConnectionState;
  syncState: ClientSyncState;
  activeContext: {
    houseAlias: string;
    stackAlias: string;
  } | null;
  queuedOfflineChanges: number;
  lastSyncLatencyMs: number | null;
  lastSyncedRevisionId: string | null;
  lastSeenAt: string;
  registeredAt: string;
  keyExpiresAt: string | null;
  connectedAgentsCount: number;
  assignedPermissions: ScopePermission[];
}

export type AgentConnectionState = 'active' | 'idle' | 'disconnected';

export type AgentPermissionMode = 'read-only' | 'propose-write' | 'direct-write';

export interface AgentSession {
  id: string;
  agentName: string;
  runtimeRole: string;
  provider: string | null;
  model: string | null;
  parentClientId: string;
  parentClientName: string;
  parentClientHash: string;
  currentHouse: string | null;
  currentStack: string | null;
  connectionState: AgentConnectionState;
  lastActivityAt: string;
  startedAt: string;
  readsDelivered: number;
  writesCommitted: number;
  conflictsTriggered: number;
  lastAccessedAddress: string | null;
  subscriptions: string[];
  lastSyncedRevisionId: string | null;
  revisionLag: number;
  permissionMode: AgentPermissionMode;
  assignedScopes: ScopePermission[];
}

export type ActivityEventType =
  | 'house.created'
  | 'stack.created'
  | 'chip.created'
  | 'chip.updated'
  | 'revision.created'
  | 'client.connected'
  | 'client.disconnected'
  | 'agent.registered'
  | 'permission.changed'
  | 'conflict.detected'
  | 'conflict.resolved';

export interface ActivityEvent {
  id: string;
  type: ActivityEventType;
  timestamp: string;
  actor: AuthorAttribution;
  houseAlias?: string;
  stackAlias?: string;
  chipAlias?: string;
  hsciAddress?: string;
  revisionId?: string;
  summary: string;
  metadata?: Record<string, string>;
}

export interface AccessUser {
  id: string;
  displayName: string;
  email: string;
  role: 'owner' | 'admin' | 'member' | 'auditor';
  groups: string[];
  activeClients: number;
  lastAuthenticatedAt: string;
  status: 'active' | 'suspended';
}

export interface AccessGroup {
  id: string;
  name: string;
  description: string;
  memberCount: number;
  scopes: ScopePermission[];
}

export interface ServiceAccount {
  id: string;
  name: string;
  principal: string;
  purpose: string;
  createdBy: string;
  createdAt: string;
  lastUsedAt: string | null;
  scopes: ScopePermission[];
  active: boolean;
}

export interface AgentIdentityPolicy {
  id: string;
  identityPrefix: string;
  description: string;
  requireParentClientAuth: boolean;
  defaultPermissionMode: AgentPermissionMode;
  requiresHumanApprovalForCanonical: boolean;
  allowedHouses: string[];
}

export interface RegistrationKey {
  id: string;
  label: string;
  keyPreview: string;
  reusable: boolean;
  ephemeral: boolean;
  preAuthorizedScopes: string[];
  usedCount: number;
  createdAt: string;
  expiresAt: string;
  revoked: boolean;
}

export interface ApiToken {
  id: string;
  name: string;
  tokenPrefix: string;
  owner: string;
  scopes: ScopePermission[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

export interface ResourcePermissionRule {
  id: string;
  targetType: 'house' | 'stack';
  houseAlias: string;
  stackAlias?: string;
  hsciPattern: string;
  subjectType: 'user' | 'group' | 'service-account' | 'agent-role';
  subjectName: string;
  access: 'read' | 'write-proposal' | 'read-write' | 'admin';
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
  ipAddress: string;
  outcome: 'allowed' | 'denied';
  detail: string;
}

export interface AccessOverview {
  capabilities: {
    usersWrite: boolean;
    registrationKeysWrite: boolean;
    tokensWrite: boolean;
    permissionsWrite: boolean;
    reasonIfReadOnly?: string;
  };
  users: AccessUser[];
  groups: AccessGroup[];
  serviceAccounts: ServiceAccount[];
  agentIdentities: AgentIdentityPolicy[];
  registrationKeys: RegistrationKey[];
  apiTokens: ApiToken[];
  housePermissions: ResourcePermissionRule[];
  stackPermissions: ResourcePermissionRule[];
  auditLogs: AuditLogEntry[];
}

export interface InstanceSettings {
  general: {
    instanceName: string;
    publicUrl: string;
    defaultStackName: string;
    environmentLabel: string;
  };
  authentication: {
    method: string;
    browserAuthFlowEnabled: boolean;
    sessionTtlHours: number;
    requireClientCertOrKey: boolean;
    oidcIssuer: string | null;
  };
  storage: {
    engine: string;
    dataDirectory: string;
    walModeEnabled: boolean;
    indexSizeLimitKiB: number;
    usedBytes: number;
    totalChipsStored: number;
    totalRevisionsStored: number;
  };
  synchronization: {
    protocol: string;
    wsEndpoint: string;
    syncCadenceMs: number;
    deltaSyncEnabled: boolean;
    offlineQueueEnabled: boolean;
    conflictStrategy: string;
  };
  security: {
    tlsMode: string;
    requireHumanApprovalOnAgentConflict: boolean;
    strictHouseLowercaseValidation: boolean;
    auditRetentionDays: number;
    telemetryEnabled: false;
  };
  backups: {
    automatedSnapshots: boolean;
    scheduleCron: string;
    targetPath: string;
    lastBackupAt: string | null;
    lastBackupStatus: 'ok' | 'pending' | 'unavailable';
  };
  updates: {
    installedVersion: string;
    protocolRevision: string;
    releaseChannel: 'stable' | 'edge';
    autoCheckEnabled: false;
  };
  diagnostics: {
    serverReachable: boolean;
    wsTransportState: 'connected' | 'disconnected' | 'simulated-dev';
    apiLatencyMs: number | null;
    activeWebSocketSubscribers: number;
    openConflictsTotal: number;
    memoryRssMiB: number | null;
    uptimeSeconds: number | null;
  };
}

export interface InstanceStatus {
  instanceName: string;
  hostname: string;
  version: string;
  protocolVersion: string;
  serverConnectivity: 'online' | 'degraded' | 'offline';
  wsSyncConnectivity: 'connected' | 'reconnecting' | 'disconnected';
  syncIntervalMs: number;
  onboardingRequired: boolean;
  authenticated?: boolean;
  currentUser: {
    displayName: string;
    handle: string;
    role: 'owner' | 'admin' | 'member' | 'auditor';
  };
  counts: {
    houses: number;
    connectedClients: number;
    totalClients: number;
    activeAgents: number;
    openConflicts: number;
  };
}

export interface SearchResultItem {
  kind: 'house' | 'stack' | 'chip' | 'client' | 'agent';
  title: string;
  subtitle: string;
  hsciAddress?: string;
  route: string;
  badge?: string;
}

export interface OnboardingSetupPayload {
  instanceName: string;
  adminDisplayName: string;
  adminHandle: string;
  adminEmail?: string;
  adminPassword?: string;
  firstHouseAlias: string;
  firstHouseDescription: string;
  firstStackAlias: string;
}

export interface BackupSnapshot {
  filename: string;
  path: string;
  sizeBytes: number;
  createdAt: string;
}

export interface DiagnosticsSummary {
  version: string;
  protocolVersion: string;
  uptimeSeconds: number;
  memorySysMiB: number;
  wsSubscribers: number;
  dbIntegrity: string;
  dbIntegrityOk: boolean;
  storageBytes: number;
  totalChips: number;
  totalRevisions: number;
  openConflicts: number;
  backupCount: number;
  syncSeq: number;
}

export interface HouseImportResult {
  houseAlias: string;
  stacksCreated: number;
  chipsCreated: number;
  chipsUpdated: number;
  chipsSkipped: number;
}
