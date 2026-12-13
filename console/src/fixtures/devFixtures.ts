import type {
  AccessOverview,
  ActivityEvent,
  AgentPermissionMode,
  AgentSession,
  AuthorAttribution,
  Chip,
  HscClient,
  House,
  InstanceSettings,
  Revision,
  Stack,
} from '../domain/types';
import { formatChipAddress, formatCliReference, isRfcCompliantHouseAlias } from '../lib/hsci';

export interface DevFixtureStore {
  instanceName: string;
  onboardingRequired: boolean;
  houses: House[];
  stacks: Stack[];
  chips: Chip[];
  revisions: Revision[];
  clients: HscClient[];
  agents: AgentSession[];
  activity: ActivityEvent[];
  access: AccessOverview;
  settings: InstanceSettings;
}

const AUTHORS: Record<string, AuthorAttribution> = {
  lennard: {
    id: 'usr_lennard',
    displayName: 'Lennard W.',
    handle: 'lennard',
    kind: 'human',
    clientHash: 'c7a91f',
    clientName: 'ws-lennard-win11',
  },
  mira: {
    id: 'usr_mira',
    displayName: 'Mira K.',
    handle: 'mira',
    kind: 'human',
    clientHash: 'b19d44',
    clientName: 'mbp-mira-berlin',
  },
  jonas: {
    id: 'usr_jonas',
    displayName: 'Jonas R.',
    handle: 'jonas',
    kind: 'human',
    clientHash: 'f03c82',
    clientName: 'thinkpad-jonas-arch',
  },
  agentArch: {
    id: 'agt_arch_01',
    displayName: 'auth-spec-auditor',
    handle: 'agent:auth-spec-auditor',
    kind: 'agent',
    clientHash: 'e42b08',
    clientName: 'node-build-eu1',
    model: 'claude-3.7-sonnet',
  },
  agentDb: {
    id: 'agt_db_02',
    displayName: 'schema-drift-watcher',
    handle: 'agent:schema-drift-watcher',
    kind: 'agent',
    clientHash: 'a88e12',
    clientName: 'srv-db-runner-01',
    model: 'gemini-2.5-pro',
  },
  agentLocal: {
    id: 'agt_loc_03',
    displayName: 'local-rust-indexer',
    handle: 'agent:local-rust-indexer',
    kind: 'agent',
    clientHash: 'd51f90',
    clientName: 'gpu-rack-local-01',
    model: 'qwen2.5-coder:32b',
  },
};

function makeChip(params: {
  houseAlias: string;
  stackAlias: string;
  alias: string;
  indexContent: string;
  currentRevisionId: string;
  parentRevisionId: string | null;
  author: AuthorAttribution;
  approvalState: Chip['approvalState'];
  tags: string[];
  relatedAddresses?: string[];
  updatedAt: string;
  createdAt?: string;
  conflictVariants?: Chip['conflictVariants'];
  canWrite?: boolean;
}): Chip {
  const variants = params.conflictVariants ?? [];
  return {
    houseAlias: params.houseAlias,
    stackAlias: params.stackAlias,
    alias: params.alias,
    canonicalAddress: formatChipAddress(params.houseAlias, params.stackAlias, params.alias),
    cliReference: formatCliReference(params.houseAlias, params.stackAlias, params.alias),
    indexContent: params.indexContent,
    contentType: 'markdown',
    currentRevisionId: params.currentRevisionId,
    parentRevisionId: params.parentRevisionId,
    author: params.author,
    approvalState: params.approvalState,
    tags: params.tags,
    relatedAddresses: params.relatedAddresses ?? [],
    conflictStatus: variants.length > 0 ? 'conflicted' : 'clean',
    conflictVariants: variants,
    sizeBytes: new TextEncoder().encode(params.indexContent).length,
    createdAt: params.createdAt ?? '2026-12-10T09:15:00Z',
    updatedAt: params.updatedAt,
    permissions: {
      canRead: true,
      canWrite: params.canWrite ?? true,
      canApprove: true,
      canResolveConflict: true,
    },
  };
}

function buildAgentSessions(): AgentSession[] {
  const specs: Array<{
    name: string;
    role: string;
    provider: string | null;
    model: string | null;
    clientIdx: number;
    house: string;
    stack: string;
    state: AgentSession['connectionState'];
    reads: number;
    writes: number;
    conflicts: number;
    lag: number;
    perm: AgentPermissionMode;
    minsAgo: number;
    lastChip: string;
  }> = [
    { name: 'auth-spec-auditor', role: 'Security Specification Verifier', provider: 'Anthropic', model: 'claude-3.7-sonnet', clientIdx: 2, house: 'zeitgeist', stack: 'Auth.v1', state: 'active', reads: 142, writes: 9, conflicts: 1, lag: 0, perm: 'propose-write', minsAgo: 0, lastChip: 'Coreauth System' },
    { name: 'token-boundary-checker', role: 'JWT & Session Invariant Agent', provider: 'Google', model: 'gemini-2.5-pro', clientIdx: 0, house: 'zeitgeist', stack: 'Auth.v1', state: 'active', reads: 88, writes: 3, conflicts: 0, lag: 0, perm: 'propose-write', minsAgo: 1, lastChip: 'decision' },
    { name: 'oauth-migration-planner', role: 'Stack Upgrade Synthesizer', provider: 'Anthropic', model: 'claude-3.7-sonnet', clientIdx: 1, house: 'zeitgeist', stack: 'Auth.v2', state: 'active', reads: 64, writes: 5, conflicts: 0, lag: 0, perm: 'propose-write', minsAgo: 1, lastChip: 'Passkey Enrollment Flow' },
    { name: 'schema-drift-watcher', role: 'SQL Migration Observer', provider: 'Google', model: 'gemini-2.5-pro', clientIdx: 3, house: 'zeitgeist', stack: 'Database.v1', state: 'active', reads: 319, writes: 14, conflicts: 0, lag: 0, perm: 'direct-write', minsAgo: 0, lastChip: 'PostgreSQL Connection Topology' },
    { name: 'pg-index-advisor', role: 'Query Plan Context Reader', provider: 'Local / Ollama', model: 'qwen2.5-coder:32b', clientIdx: 5, house: 'zeitgeist', stack: 'Database.v1', state: 'active', reads: 205, writes: 0, conflicts: 0, lag: 0, perm: 'read-only', minsAgo: 2, lastChip: 'Partitioning Strategy' },
    { name: 'viewport-frame-profiler', role: 'Latency Budget Monitor', provider: 'OpenAI', model: 'o3-mini', clientIdx: 1, house: 'guckloch', stack: 'Viewport.v1', state: 'active', reads: 112, writes: 4, conflicts: 0, lag: 0, perm: 'propose-write', minsAgo: 1, lastChip: 'WebRTC Transport Constraints' },
    { name: 'zero-telemetry-guard', role: 'Egress Policy Verifier', provider: null, model: 'deterministic-policy-v2', clientIdx: 6, house: 'guckloch', stack: 'TelemetryOptOut.v1', state: 'active', reads: 410, writes: 1, conflicts: 0, lag: 0, perm: 'read-only', minsAgo: 0, lastChip: 'Airgapped Host Guarantees' },
    { name: 'optics-shader-writer', role: 'WebGPU Context Assistant', provider: 'Anthropic', model: 'claude-3.7-sonnet', clientIdx: 0, house: 'guckloch', stack: 'Viewport.v1', state: 'idle', reads: 51, writes: 2, conflicts: 0, lag: 0, perm: 'propose-write', minsAgo: 14, lastChip: 'WebRTC Transport Constraints' },
    { name: 'dsp-buffer-tuner', role: 'Audio Ringbuffer Analyst', provider: 'Local / vLLM', model: 'llama-3.3-70b-instruct', clientIdx: 5, house: 'music-hall', stack: 'AudioPipeline.v2', state: 'active', reads: 174, writes: 7, conflicts: 0, lag: 0, perm: 'propose-write', minsAgo: 1, lastChip: 'Low-Latency ALSA Graph' },
    { name: 'opus-framing-verifier', role: 'Codec Bitstream Auditor', provider: 'Google', model: 'gemini-2.5-flash', clientIdx: 2, house: 'music-hall', stack: 'CodecMatrix.v1', state: 'active', reads: 95, writes: 2, conflicts: 0, lag: 0, perm: 'read-only', minsAgo: 3, lastChip: 'FLAC Archival Profile' },
    { name: 'jitter-sim-worker-01', role: 'Packet Loss Simulation Agent', provider: 'Local / Ollama', model: 'qwen2.5-coder:32b', clientIdx: 5, house: 'music-hall', stack: 'AudioPipeline.v2', state: 'active', reads: 79, writes: 0, conflicts: 0, lag: 0, perm: 'read-only', minsAgo: 2, lastChip: 'Low-Latency ALSA Graph' },
    { name: 'jitter-sim-worker-02', role: 'Packet Loss Simulation Agent', provider: 'Local / Ollama', model: 'qwen2.5-coder:32b', clientIdx: 5, house: 'music-hall', stack: 'AudioPipeline.v2', state: 'active', reads: 83, writes: 0, conflicts: 0, lag: 1, perm: 'read-only', minsAgo: 4, lastChip: 'Clock Drift Compensation' },
    { name: 'ratchet-state-prover', role: 'Double Ratchet Spec Reader', provider: 'Anthropic', model: 'claude-3.7-sonnet', clientIdx: 3, house: 'ackerschnacker', stack: 'Protocol.v1', state: 'active', reads: 263, writes: 6, conflicts: 0, lag: 0, perm: 'propose-write', minsAgo: 0, lastChip: 'Session Ratchet Invariants' },
    { name: 'federation-peering-bot', role: 'Relay Topology Sync Agent', provider: 'OpenAI', model: 'gpt-4.1', clientIdx: 2, house: 'ackerschnacker', stack: 'Federation.v1', state: 'active', reads: 129, writes: 5, conflicts: 0, lag: 0, perm: 'propose-write', minsAgo: 2, lastChip: 'Relay Discovery DNS-SD' },
    { name: 'envelope-wire-linter', role: 'Protobuf Contract Checker', provider: null, model: 'wire-lint-0.9', clientIdx: 6, house: 'ackerschnacker', stack: 'Protocol.v1', state: 'active', reads: 332, writes: 0, conflicts: 0, lag: 0, perm: 'read-only', minsAgo: 1, lastChip: 'Session Ratchet Invariants' },
    { name: 'ack-retry-analyzer', role: 'Backoff Curve Recommender', provider: 'Google', model: 'gemini-2.5-pro', clientIdx: 4, house: 'ackerschnacker', stack: 'Protocol.v1', state: 'disconnected', reads: 47, writes: 1, conflicts: 0, lag: 3, perm: 'propose-write', minsAgo: 195, lastChip: 'Offline Delivery Queue' },
    { name: 'compose-topology-keeper', role: 'Container Spec Maintainer', provider: 'Anthropic', model: 'claude-3.7-sonnet', clientIdx: 0, house: 'infrastructure', stack: 'Mesh.v1', state: 'active', reads: 298, writes: 12, conflicts: 0, lag: 0, perm: 'direct-write', minsAgo: 0, lastChip: 'Self-Hosted Compose Spec' },
    { name: 'sqlite-wal-guardian', role: 'Storage Checkpoint Monitor', provider: 'Local / Ollama', model: 'deepseek-r1:32b', clientIdx: 3, house: 'infrastructure', stack: 'Backups.v1', state: 'active', reads: 184, writes: 4, conflicts: 0, lag: 0, perm: 'propose-write', minsAgo: 1, lastChip: 'Litestream & Snapshot Policy' },
    { name: 'brainsync-cadence-probe', role: '3s Sync Tick Diagnostics', provider: null, model: 'hsc-probe-daemon', clientIdx: 8, house: 'infrastructure', stack: 'BrainSync.v1', state: 'active', reads: 920, writes: 18, conflicts: 0, lag: 0, perm: 'direct-write', minsAgo: 0, lastChip: 'WebSocket 3s Cadence Spec' },
    { name: 'tls-cert-expiry-watcher', role: 'ACME / Internal CA Inspector', provider: null, model: 'certwatch-1.2', clientIdx: 8, house: 'infrastructure', stack: 'Mesh.v1', state: 'active', reads: 150, writes: 2, conflicts: 0, lag: 0, perm: 'direct-write', minsAgo: 3, lastChip: 'Reverse Proxy & mTLS' },
    { name: 'ci-pr-context-hydrator-01', role: 'Ephemeral PR Context Reader', provider: 'Anthropic', model: 'claude-3.5-haiku', clientIdx: 6, house: 'zeitgeist', stack: 'Auth.v1', state: 'active', reads: 44, writes: 0, conflicts: 0, lag: 0, perm: 'read-only', minsAgo: 1, lastChip: 'Coreauth System' },
    { name: 'ci-pr-context-hydrator-02', role: 'Ephemeral PR Context Reader', provider: 'Anthropic', model: 'claude-3.5-haiku', clientIdx: 6, house: 'zeitgeist', stack: 'Database.v1', state: 'active', reads: 39, writes: 0, conflicts: 0, lag: 0, perm: 'read-only', minsAgo: 2, lastChip: 'PostgreSQL Connection Topology' },
    { name: 'ci-pr-context-hydrator-03', role: 'Ephemeral PR Context Reader', provider: 'Google', model: 'gemini-2.5-flash', clientIdx: 7, house: 'ackerschnacker', stack: 'Protocol.v1', state: 'idle', reads: 61, writes: 0, conflicts: 0, lag: 0, perm: 'read-only', minsAgo: 19, lastChip: 'Session Ratchet Invariants' },
    { name: 'ci-arch-regression-gate', role: 'ADR Compliance Check', provider: 'OpenAI', model: 'o3-mini', clientIdx: 6, house: 'infrastructure', stack: 'BrainSync.v1', state: 'active', reads: 128, writes: 0, conflicts: 0, lag: 0, perm: 'read-only', minsAgo: 1, lastChip: 'Conflict Hash Addressing' },
    { name: 'rust-sdk-codegen-agent', role: 'Brain SDK Type Emitter', provider: 'Local / vLLM', model: 'qwen2.5-coder:32b', clientIdx: 5, house: 'infrastructure', stack: 'BrainSync.v1', state: 'active', reads: 215, writes: 6, conflicts: 0, lag: 0, perm: 'propose-write', minsAgo: 2, lastChip: 'Conflict Hash Addressing' },
    { name: 'cli-manpage-sync', role: 'CLI Help Context Writer', provider: 'Anthropic', model: 'claude-3.7-sonnet', clientIdx: 0, house: 'infrastructure', stack: 'BrainSync.v1', state: 'idle', reads: 74, writes: 3, conflicts: 0, lag: 0, perm: 'propose-write', minsAgo: 26, lastChip: 'WebSocket 3s Cadence Spec' },
    { name: 'session-revocation-sim', role: 'Auth Edge-Case Simulator', provider: 'Google', model: 'gemini-2.5-pro', clientIdx: 2, house: 'zeitgeist', stack: 'Auth.v2', state: 'active', reads: 93, writes: 2, conflicts: 0, lag: 0, perm: 'propose-write', minsAgo: 3, lastChip: 'Passkey Enrollment Flow' },
    { name: 'rbac-matrix-synthesizer', role: 'House/Stack ACL Reviewer', provider: 'Anthropic', model: 'claude-3.7-sonnet', clientIdx: 1, house: 'zeitgeist', stack: 'Auth.v1', state: 'active', reads: 118, writes: 4, conflicts: 0, lag: 0, perm: 'propose-write', minsAgo: 2, lastChip: 'Session Token Policy' },
    { name: 'offline-queue-fuzzer', role: 'Reconnect Replay Tester', provider: 'Local / Ollama', model: 'llama-3.3-70b-instruct', clientIdx: 4, house: 'infrastructure', stack: 'BrainSync.v1', state: 'disconnected', reads: 156, writes: 5, conflicts: 1, lag: 4, perm: 'propose-write', minsAgo: 185, lastChip: 'Conflict Hash Addressing' },
    { name: 'audio-xrun-correlator', role: 'Kernel Scheduling Reader', provider: 'Local / vLLM', model: 'qwen2.5-coder:32b', clientIdx: 5, house: 'music-hall', stack: 'AudioPipeline.v2', state: 'active', reads: 66, writes: 1, conflicts: 0, lag: 0, perm: 'read-only', minsAgo: 4, lastChip: 'Clock Drift Compensation' },
    { name: 'webrtc-ice-matrix-agent', role: 'NAT Traversal Knowledge Sync', provider: 'OpenAI', model: 'gpt-4.1-mini', clientIdx: 1, house: 'guckloch', stack: 'Viewport.v1', state: 'active', reads: 103, writes: 2, conflicts: 0, lag: 0, perm: 'propose-write', minsAgo: 5, lastChip: 'TURN Relay Fallback' },
    { name: 'backup-restore-drill-bot', role: 'Snapshot Integrity Verifier', provider: null, model: 'hsc-verify-0.1', clientIdx: 8, house: 'infrastructure', stack: 'Backups.v1', state: 'active', reads: 241, writes: 8, conflicts: 0, lag: 0, perm: 'direct-write', minsAgo: 2, lastChip: 'Litestream & Snapshot Policy' },
    { name: 'dns-sd-mdns-inspector', role: 'LAN Peer Discovery Reader', provider: 'Google', model: 'gemini-2.5-flash', clientIdx: 9, house: 'ackerschnacker', stack: 'Federation.v1', state: 'idle', reads: 38, writes: 0, conflicts: 0, lag: 1, perm: 'read-only', minsAgo: 42, lastChip: 'Relay Discovery DNS-SD' },
    { name: 'hsci-escaping-testgen', role: 'Alias Grammar Edge-Case Agent', provider: 'Anthropic', model: 'claude-3.7-sonnet', clientIdx: 0, house: 'infrastructure', stack: 'BrainSync.v1', state: 'active', reads: 167, writes: 5, conflicts: 0, lag: 0, perm: 'propose-write', minsAgo: 1, lastChip: 'Conflict Hash Addressing' },
  ];

  const clientsMeta = [
    { id: 'cli_01', name: 'ws-lennard-win11', hash: 'c7a91f' },
    { id: 'cli_02', name: 'mbp-mira-berlin', hash: 'b19d44' },
    { id: 'cli_03', name: 'node-build-eu1', hash: 'e42b08' },
    { id: 'cli_04', name: 'srv-db-runner-01', hash: 'a88e12' },
    { id: 'cli_05', name: 'thinkpad-jonas-arch', hash: 'f03c82' },
    { id: 'cli_06', name: 'gpu-rack-local-01', hash: 'd51f90' },
    { id: 'cli_07', name: 'gha-ephemeral-runner-14', hash: '91cc3a' },
    { id: 'cli_08', name: 'gha-ephemeral-runner-15', hash: '92dd4b' },
    { id: 'cli_09', name: 'svc-brainsync-auditor', hash: '44ef01' },
    { id: 'cli_10', name: 'staging-edge-gateway', hash: '77ab29' },
  ];

  const baseTime = Date.parse('2026-12-13T11:32:00Z');

  return specs.map((s, index) => {
    const parent = clientsMeta[s.clientIdx]!;
    const lastActivityAt = new Date(baseTime - s.minsAgo * 60_000 - (index % 5) * 7_000).toISOString();
    const startedAt = new Date(baseTime - (s.minsAgo + 180 + index * 9) * 60_000).toISOString();
    return {
      id: `ses_${(index + 1).toString().padStart(2, '0')}f8${parent.hash.slice(0, 4)}`,
      agentName: s.name,
      runtimeRole: s.role,
      provider: s.provider,
      model: s.model,
      parentClientId: parent.id,
      parentClientName: parent.name,
      parentClientHash: parent.hash,
      currentHouse: s.house,
      currentStack: s.stack,
      connectionState: s.state,
      lastActivityAt,
      startedAt,
      readsDelivered: s.reads,
      writesCommitted: s.writes,
      conflictsTriggered: s.conflicts,
      lastAccessedAddress: formatChipAddress(s.house, s.stack, s.lastChip),
      subscriptions: [
        `/H{${s.house}}/S{${s.stack}}`,
        ...(index % 3 === 0 ? ['/H{infrastructure}/S{BrainSync.v1}'] : []),
      ],
      lastSyncedRevisionId: `r-${(8100 + index * 7).toString(16)}c4`,
      revisionLag: s.lag,
      permissionMode: s.perm,
      assignedScopes: [
        {
          scope: `/H{${s.house}}/S{${s.stack}}`,
          access: s.perm === 'read-only' ? 'read' : 'read-write',
        },
      ],
    };
  });
}

export function createInitialDevFixtureStore(): DevFixtureStore {
  const chips: Chip[] = [
    makeChip({
      houseAlias: 'zeitgeist',
      stackAlias: 'Auth.v1',
      alias: 'Coreauth System',
      currentRevisionId: 'r-7c41e09',
      parentRevisionId: 'r-6b10a22',
      author: AUTHORS.lennard!,
      approvalState: 'human-approved',
      tags: ['auth', 'rfc-0001', 'canonical'],
      relatedAddresses: [
        '/H{zeitgeist}/S{Auth.v1}/C{decision}/I',
        '/H{zeitgeist}/S{Auth.v1}/C{"Session Token Policy"}/I',
      ],
      updatedAt: '2026-12-13T11:18:00Z',
      indexContent: `# Coreauth System — Canonical Specification

Status: **Canonical Baseline (r-7c41e09)**

## Context

Zeitgeist requires deterministic authentication across self-hosted developer workstations and automated HSC clients without relying on hosted third-party identity lock-in.

## Current Baseline Decision

- Primary authentication uses local **Ed25519 client keys** paired via \`hsc connect --server https://<instance>\` browser confirmation.
- Session tokens are short-lived **PASETO v4.public** assertions (15m TTL) backed by revocable refresh leases in SQLite/PostgreSQL.
- Every House and Stack subscription on the Brain Sync WebSocket (\`/api/v1/sync\`) validates scope permissions at handshake and on ACL rotation.

> Open conflict detected: Two concurrent edits arrived during sync cycle #14082 (\`c7a91f\` vs \`e42b08\`). Canonical revision \`r-7c41e09\` remains active until human resolution.`,
      conflictVariants: [
        {
          id: 'cfv_01',
          clientHash: 'c7a91f',
          clientName: 'ws-lennard-win11',
          variantAddress: '/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{c7a91f}/I',
          baseRevisionId: 'r-7c41e09',
          revisionId: 'r-7c41e09+c7a91f',
          author: AUTHORS.lennard!,
          detectedAt: '2026-12-13T11:24:03Z',
          summary: 'Specify self-hosted GoTrue / Supabase-compatible local auth option for initial MVP',
          indexContent: `# Coreauth System — Canonical Specification

Status: **Proposed Update (ws-lennard-win11 · c7a91f)**

## Context

Zeitgeist requires deterministic authentication across self-hosted developer workstations and automated HSC clients without relying on hosted third-party identity lock-in.

## MVP Auth Provider Selection

Wir nehmen für Auth im ersten MVP eine lokal betriebene **Supabase Auth (GoTrue)** Instanz im Docker-Compose-Verbund, weil sie Open Source und kostenlos selbst hostbar ist.

- CLI-Pairing via \`hsc connect --server https://<instance>\` öffnet den Browser-Device-Flow.
- Session tokens nutzen EdDSA-signierte JWTs (15m TTL) mit lokaler Key-Rotation.
- Brain Sync WebSocket (\`/api/v1/sync\`) prüft House-/Stack-Lese- und Schreibrechte bei jedem Subscribe-Frame.`,
        },
        {
          id: 'cfv_02',
          clientHash: 'e42b08',
          clientName: 'node-build-eu1',
          variantAddress: '/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{e42b08}/I',
          baseRevisionId: 'r-7c41e09',
          revisionId: 'r-7c41e09+e42b08',
          author: AUTHORS.agentArch!,
          detectedAt: '2026-12-13T11:24:03Z',
          summary: 'Harden PASETO v4 key rotation & add hardware-backed SSH agent key signing',
          indexContent: `# Coreauth System — Canonical Specification

Status: **Agent Proposal (auth-spec-auditor · e42b08)**

## Context

Zeitgeist requires deterministic authentication across self-hosted developer workstations and automated HSC clients without external identity dependencies.

## Current Baseline Decision

- Primary authentication uses **Ed25519 client keys** (with optional SSH-agent hardware key signing) paired via \`hsc connect --server https://<instance>\`.
- Session tokens are short-lived **PASETO v4.public** assertions (10m TTL, strict \`kid\` rotation every 24h) stored in local keyring.
- Service accounts must bind explicit \`/H{<house>}/S{<stack>}\` scope manifests; wildcard write scopes are rejected.`,
        },
      ],
    }),
    makeChip({
      houseAlias: 'zeitgeist',
      stackAlias: 'Auth.v1',
      alias: 'decision',
      currentRevisionId: 'r-7b99d10',
      parentRevisionId: 'r-5a02c11',
      author: AUTHORS.mira!,
      approvalState: 'human-approved',
      tags: ['adr', 'cli-pairing'],
      relatedAddresses: ['/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I'],
      updatedAt: '2026-12-13T10:42:00Z',
      indexContent: `# ADR-004: Browser-Assisted CLI Pairing Flow

Reference command (\`infos.md\`):

\`\`\`bash
hsc connect --server https://hsc.example.com
\`\`\`

## Decision

1. \`hsc connect\` requests a short-lived device verification code from \`POST /api/v1/auth/device\`.
2. The user authenticates in their browser against their own self-hosted HSC URL — **never** routed through an external AGF Studios cloud broker.
3. Upon approval, the client receives a scoped client certificate / token and derives its stable 6-hex \`ClientHash\` used for Brain Sync conflict attribution.`,
    }),
    makeChip({
      houseAlias: 'zeitgeist',
      stackAlias: 'Auth.v1',
      alias: 'Session Token Policy',
      currentRevisionId: 'r-7a31f04',
      parentRevisionId: null,
      author: AUTHORS.agentArch!,
      approvalState: 'agent-proposed',
      tags: ['security', 'tokens'],
      updatedAt: '2026-12-13T09:50:00Z',
      indexContent: `# Session Token & Replay Protection Policy

- Access lease duration: \`900s\` (15 minutes)
- WebSocket heartbeat lease re-validation: every \`60s\` (20 Brain Sync cycles)
- Revoked clients are disconnected immediately with WebSocket close code \`4401\`.

> Note: Authored by \`agent:auth-spec-auditor\`. Pending human sign-off before enforcement in Brain Core.`,
    }),
    makeChip({
      houseAlias: 'zeitgeist',
      stackAlias: 'Auth.v2',
      alias: 'Passkey Enrollment Flow',
      currentRevisionId: 'r-8012ab3',
      parentRevisionId: 'r-7901cc0',
      author: AUTHORS.mira!,
      approvalState: 'human-approved',
      tags: ['webauthn', 'v2'],
      updatedAt: '2026-12-13T08:30:00Z',
      indexContent: `# Auth.v2 — WebAuthn / Passkey Admin Console Enrollment

\`Auth.v2\` branches off \`Auth.v1\` to specify FIDO2 Passkey login for self-hosted console administrators.

- RP ID binds dynamically to the configured self-hosted hostname (e.g. \`hsc.internal.lan\`).
- Zero external attestation services required.`,
    }),
    makeChip({
      houseAlias: 'zeitgeist',
      stackAlias: 'Database.v1',
      alias: 'PostgreSQL Connection Topology',
      currentRevisionId: 'r-8120fe1',
      parentRevisionId: 'r-7f09aa2',
      author: AUTHORS.agentDb!,
      approvalState: 'human-approved',
      tags: ['postgres', 'storage'],
      updatedAt: '2026-12-13T11:29:00Z',
      indexContent: `# Storage Engine Topology

| Deployment Tier | Primary Store | Sync Journal | Max Recommended Agents |
|---|---|---|---|
| Single Node / Homelab | SQLite 3.46 (WAL, \`synchronous=NORMAL\`) | Embedded ring buffer | ~64 concurrent |
| Team Cluster | PostgreSQL 17 | \`LISTEN/NOTIFY\` + WAL sequence | 500+ concurrent |

All Chip mutations and conflict variants are committed inside a single serializable transaction.`,
    }),
    makeChip({
      houseAlias: 'zeitgeist',
      stackAlias: 'Database.v1',
      alias: 'Partitioning Strategy',
      currentRevisionId: 'r-7e88b12',
      parentRevisionId: null,
      author: AUTHORS.jonas!,
      approvalState: 'human-approved',
      tags: ['indexing', 'revisions'],
      updatedAt: '2026-12-12T17:15:00Z',
      indexContent: `# Revision Log Indexing

Revisions are indexed by \`(house_alias, stack_alias, chip_alias, revision_seq DESC)\` so \`hsc watch\` delta sync computes changes since \`last_synced_revision_id\` in sub-millisecond time.`,
    }),
    makeChip({
      houseAlias: 'guckloch',
      stackAlias: 'Viewport.v1',
      alias: 'WebRTC Transport Constraints',
      currentRevisionId: 'r-6d44a90',
      parentRevisionId: null,
      author: AUTHORS.mira!,
      approvalState: 'human-approved',
      tags: ['webrtc', 'latency'],
      updatedAt: '2026-12-13T10:05:00Z',
      indexContent: `# Viewport Stream Budget

- End-to-end glass-to-glass latency target on LAN: \`< 28 ms\`
- Prefer UDP host candidates; disable STUN lookups when operating in isolated VLAN mode.`,
    }),
    makeChip({
      houseAlias: 'guckloch',
      stackAlias: 'Viewport.v1',
      alias: 'TURN Relay Fallback',
      currentRevisionId: 'r-6d90c12',
      parentRevisionId: null,
      author: AUTHORS.jonas!,
      approvalState: 'human-approved',
      tags: ['coturn', 'nat'],
      updatedAt: '2026-12-12T14:10:00Z',
      indexContent: `# Self-Hosted TURN Fallback

Use internal \`coturn\` with ephemeral HMAC credentials rotated every 12 hours.`,
    }),
    makeChip({
      houseAlias: 'guckloch',
      stackAlias: 'TelemetryOptOut.v1',
      alias: 'Airgapped Host Guarantees',
      currentRevisionId: 'r-6f12e01',
      parentRevisionId: null,
      author: AUTHORS.lennard!,
      approvalState: 'human-approved',
      tags: ['privacy', 'airgap'],
      updatedAt: '2026-12-13T11:02:00Z',
      indexContent: `# Zero Outbound Telemetry Guarantee

Guckloch and HSC instances must boot and operate with \`0\` outbound DNS or HTTPS packets to \`agf-studios.com\` or third-party CDNs. All fonts, icons, and assets are bundled locally.`,
    }),
    makeChip({
      houseAlias: 'music-hall',
      stackAlias: 'AudioPipeline.v2',
      alias: 'Low-Latency ALSA Graph',
      currentRevisionId: 'r-5c91d44',
      parentRevisionId: 'r-5b10a08',
      author: AUTHORS.agentLocal!,
      approvalState: 'human-approved',
      tags: ['audio', 'pipewire', 'dsp'],
      updatedAt: '2026-12-13T11:11:00Z',
      indexContent: `# AudioPipeline.v2 — Lock-Free DSP Graph

- Quantum size: \`64 frames @ 48 kHz\` (\`1.33 ms\` period)
- Zero heap allocations permitted on real-time audio thread.

> RFC-0001 Alias Note: House \`music-hall\` is a development fixture containing a hyphen. RFC-0001 §2 specifies \`[a-z0-9]+\` for newly created Houses while §7 tracks final punctuation rules.`,
    }),
    makeChip({
      houseAlias: 'music-hall',
      stackAlias: 'AudioPipeline.v2',
      alias: 'Clock Drift Compensation',
      currentRevisionId: 'r-5c98e21',
      parentRevisionId: null,
      author: AUTHORS.jonas!,
      approvalState: 'agent-proposed',
      tags: ['ptp', 'clock'],
      updatedAt: '2026-12-12T21:40:00Z',
      indexContent: `# Adaptive Resampling Window

Track PTP hardware clock offset across multi-room receivers using a 256-sample PI loop filter.`,
    }),
    makeChip({
      houseAlias: 'music-hall',
      stackAlias: 'CodecMatrix.v1',
      alias: 'FLAC Archival Profile',
      currentRevisionId: 'r-5a11b02',
      parentRevisionId: null,
      author: AUTHORS.mira!,
      approvalState: 'human-approved',
      tags: ['flac', 'codec'],
      updatedAt: '2026-12-11T16:20:00Z',
      indexContent: `# Lossless Archival Profile

Encode master stems at 24-bit / 96 kHz FLAC compression level 8 with embedded SHA-256 MD5 stream verification.`,
    }),
    makeChip({
      houseAlias: 'ackerschnacker',
      stackAlias: 'Protocol.v1',
      alias: 'Session Ratchet Invariants',
      currentRevisionId: 'r-9a04c77',
      parentRevisionId: 'r-8f71d30',
      author: AUTHORS.lennard!,
      approvalState: 'human-approved',
      tags: ['crypto', 'e2ee'],
      updatedAt: '2026-12-13T11:27:00Z',
      indexContent: `# Ackerschnacker Session Ratchet Invariants

1. Message keys are deleted immediately after decryption; out-of-order skipped keys expire after \`2000\` steps or \`7 days\`.
2. Prekey bundles are signed with the device's long-term Ed25519 identity key.`,
    }),
    makeChip({
      houseAlias: 'ackerschnacker',
      stackAlias: 'Protocol.v1',
      alias: 'Offline Delivery Queue',
      currentRevisionId: 'r-8e55a19',
      parentRevisionId: null,
      author: AUTHORS.jonas!,
      approvalState: 'human-approved',
      tags: ['queue', 'retry'],
      updatedAt: '2026-12-12T19:00:00Z',
      indexContent: `# Store-and-Forward Spool Limits

Per-recipient encrypted spool cap: \`64 MiB\` or \`10,000\` envelopes, evicted only on signed delivery receipt or TTL expiration (30d).`,
    }),
    makeChip({
      houseAlias: 'ackerschnacker',
      stackAlias: 'Federation.v1',
      alias: 'Relay Discovery DNS-SD',
      currentRevisionId: 'r-8d12f08',
      parentRevisionId: null,
      author: AUTHORS.mira!,
      approvalState: 'human-approved',
      tags: ['dns', 'federation'],
      updatedAt: '2026-12-12T11:45:00Z',
      indexContent: `# SRV & DNS-SD Federation Discovery

Peers advertise \`_ackerschnacker._tcp.<domain>\` with pinned SPKI SHA-256 TXT fingerprints.`,
    }),
    makeChip({
      houseAlias: 'infrastructure',
      stackAlias: 'BrainSync.v1',
      alias: 'WebSocket 3s Cadence Spec',
      currentRevisionId: 'r-9c88e01',
      parentRevisionId: 'r-9b40d11',
      author: AUTHORS.lennard!,
      approvalState: 'human-approved',
      tags: ['rfc-0001', 'brainsync', 'websocket'],
      relatedAddresses: ['/H{infrastructure}/S{BrainSync.v1}/C{"Conflict Hash Addressing"}/I'],
      updatedAt: '2026-12-13T11:30:00Z',
      indexContent: `# Brain Sync Protocol — 3-Second Cadence (RFC-0001 §3)

- Transport: Persistent WebSocket (\`wss://<host>/api/v1/sync\`).
- Subscription unit: Single active \`(House, Stack)\` working context per stream channel.
- Initial Sync: Immediate snapshot/delta handshake upon subscribe.
- Regular Sync: Every **3,000 ms**, active subscribers in the same \`House/Stack\` exchange delta frames.
- Stack Isolation: Clients subscribed to \`/H{zeitgeist}/S{Database.v1}\` receive zero traffic from \`/H{zeitgeist}/S{Auth.v1}\`.`,
    }),
    makeChip({
      houseAlias: 'infrastructure',
      stackAlias: 'BrainSync.v1',
      alias: 'Conflict Hash Addressing',
      currentRevisionId: 'r-9c91f45',
      parentRevisionId: 'r-9c12a03',
      author: AUTHORS.lennard!,
      approvalState: 'human-approved',
      tags: ['rfc-0001', 'conflicts', 'hsci'],
      updatedAt: '2026-12-13T11:31:00Z',
      indexContent: `# Non-Destructive Conflict Addressing (RFC-0001 §4)

Competing edits against the same base revision are **never** silently overwritten.

Canonical target:

\`\`\`text
/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I
\`\`\`

Concurrent edits produce preserved sibling variants attributed by client hash:

\`\`\`text
/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{ClientAHash}/I
/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{ClientBHash}/I
\`\`\`

The last confirmed canonical revision remains readable while an operator or authorized workflow resolves the variants.`,
    }),
    makeChip({
      houseAlias: 'infrastructure',
      stackAlias: 'Mesh.v1',
      alias: 'Self-Hosted Compose Spec',
      currentRevisionId: 'r-9b11c04',
      parentRevisionId: null,
      author: AUTHORS.jonas!,
      approvalState: 'human-approved',
      tags: ['docker', 'self-hosted'],
      updatedAt: '2026-12-13T10:15:00Z',
      indexContent: `# Self-Hosted Deployment (\`docker compose up -d\`)

\`\`\`yaml
services:
  hsc:
    image: ghcr.io/l3nnardwlg/hsc:0.1.0
    ports:
      - "8480:8480"
    volumes:
      - hsc_data:/var/lib/hsc
    environment:
      HSC_PUBLIC_URL: https://hsc.example.com
\`\`\`

The compiled HSC Web Console static bundle is served directly by the \`hsc\` binary — no Node.js runtime container required.`,
    }),
    makeChip({
      houseAlias: 'infrastructure',
      stackAlias: 'Mesh.v1',
      alias: 'Reverse Proxy & mTLS',
      currentRevisionId: 'r-9a72b19',
      parentRevisionId: null,
      author: AUTHORS.mira!,
      approvalState: 'human-approved',
      tags: ['caddy', 'nginx', 'tls'],
      updatedAt: '2026-12-12T15:00:00Z',
      indexContent: `# Reverse Proxy WebSocket Upgrade Rules

Ensure \`Upgrade: websocket\` and \`Connection: Upgrade\` headers are forwarded to \`/api/v1/sync\` with idle read timeout \`>= 120s\`.`,
    }),
    makeChip({
      houseAlias: 'infrastructure',
      stackAlias: 'Backups.v1',
      alias: 'Litestream & Snapshot Policy',
      currentRevisionId: 'r-9801d22',
      parentRevisionId: null,
      author: AUTHORS.agentLocal!,
      approvalState: 'human-approved',
      tags: ['backups', 'sqlite'],
      updatedAt: '2026-12-13T07:45:00Z',
      indexContent: `# Atomic Snapshot & WAL Replication

Run \`VACUUM INTO\` hourly to local encrypted ZFS dataset \`/tank/backups/hsc\` and verify revision checksums nightly.`,
    }),
  ];

  const revisions: Revision[] = [
    {
      id: 'r-7c41e09+e42b08',
      houseAlias: 'zeitgeist',
      stackAlias: 'Auth.v1',
      chipAlias: 'Coreauth System',
      hsciAddress: '/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{e42b08}/I',
      parentRevisionId: 'r-7c41e09',
      author: AUTHORS.agentArch!,
      timestamp: '2026-12-13T11:24:03Z',
      summary: '[Conflict Variant e42b08] Harden PASETO v4 key rotation & add SSH agent signing',
      previousContent: chips[0]!.indexContent,
      content: chips[0]!.conflictVariants[1]!.indexContent,
      approvalState: 'agent-proposed',
      isConflictVariant: true,
      conflictClientHash: 'e42b08',
      hasUnresolvedConflict: true,
    },
    {
      id: 'r-7c41e09+c7a91f',
      houseAlias: 'zeitgeist',
      stackAlias: 'Auth.v1',
      chipAlias: 'Coreauth System',
      hsciAddress: '/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{c7a91f}/I',
      parentRevisionId: 'r-7c41e09',
      author: AUTHORS.lennard!,
      timestamp: '2026-12-13T11:24:03Z',
      summary: '[Conflict Variant c7a91f] Specify self-hosted Supabase GoTrue MVP option',
      previousContent: chips[0]!.indexContent,
      content: chips[0]!.conflictVariants[0]!.indexContent,
      approvalState: 'unreviewed',
      isConflictVariant: true,
      conflictClientHash: 'c7a91f',
      hasUnresolvedConflict: true,
    },
    {
      id: 'r-7c41e09',
      houseAlias: 'zeitgeist',
      stackAlias: 'Auth.v1',
      chipAlias: 'Coreauth System',
      hsciAddress: '/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I',
      parentRevisionId: 'r-6b10a22',
      author: AUTHORS.lennard!,
      timestamp: '2026-12-13T11:18:00Z',
      summary: 'Establish PASETO v4 + Ed25519 CLI pairing canonical baseline',
      previousContent: `# Coreauth System — Initial Draft\n\nStatus: **Draft (r-6b10a22)**\n\n## Context\n\nEvaluate self-hosted auth mechanisms for Zeitgeist workstations.\n\n## Candidates\n\n- Local Ed25519 keys\n- Self-hosted Supabase Auth`,
      content: chips[0]!.indexContent,
      approvalState: 'human-approved',
      isConflictVariant: false,
      hasUnresolvedConflict: true,
    },
    {
      id: 'r-6b10a22',
      houseAlias: 'zeitgeist',
      stackAlias: 'Auth.v1',
      chipAlias: 'Coreauth System',
      hsciAddress: '/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I',
      parentRevisionId: null,
      author: AUTHORS.mira!,
      timestamp: '2026-12-11T14:20:00Z',
      summary: 'Initialize Coreauth System Chip with evaluation candidates',
      previousContent: null,
      content: `# Coreauth System — Initial Draft\n\nStatus: **Draft (r-6b10a22)**\n\n## Context\n\nEvaluate self-hosted auth mechanisms for Zeitgeist workstations.\n\n## Candidates\n\n- Local Ed25519 keys\n- Self-hosted Supabase Auth`,
      approvalState: 'human-approved',
      isConflictVariant: false,
    },
    {
      id: 'r-7b99d10',
      houseAlias: 'zeitgeist',
      stackAlias: 'Auth.v1',
      chipAlias: 'decision',
      hsciAddress: '/H{zeitgeist}/S{Auth.v1}/C{decision}/I',
      parentRevisionId: 'r-5a02c11',
      author: AUTHORS.mira!,
      timestamp: '2026-12-13T10:42:00Z',
      summary: 'Document browser-assisted CLI pairing flow without central cloud dependency',
      previousContent: `# ADR-004: CLI Pairing\n\nUse \`hsc connect --server https://hsc.example.com\` followed by browser verification.`,
      content: chips[1]!.indexContent,
      approvalState: 'human-approved',
      isConflictVariant: false,
    },
  ];

  // Ensure every other chip has at least its head revision in the revision ledger
  for (const chip of chips) {
    if (!revisions.some((r) => r.id === chip.currentRevisionId)) {
      revisions.push({
        id: chip.currentRevisionId,
        houseAlias: chip.houseAlias,
        stackAlias: chip.stackAlias,
        chipAlias: chip.alias,
        hsciAddress: chip.canonicalAddress,
        parentRevisionId: chip.parentRevisionId,
        author: chip.author,
        timestamp: chip.updatedAt,
        summary: `Update ${chip.alias} specification`,
        previousContent: null,
        content: chip.indexContent,
        approvalState: chip.approvalState,
        isConflictVariant: false,
      });
    }
  }

  const agents = buildAgentSessions();

  const stacksSeed: Array<{
    houseAlias: string;
    alias: string;
    description: string;
    parent: string | null;
  }> = [
    { houseAlias: 'zeitgeist', alias: 'Auth.v1', description: 'Production authentication architecture & CLI pairing invariants', parent: null },
    { houseAlias: 'zeitgeist', alias: 'Auth.v2', description: 'Next-gen WebAuthn Passkey & hardware key branch', parent: 'Auth.v1' },
    { houseAlias: 'zeitgeist', alias: 'Database.v1', description: 'Relational storage topology, WAL tuning, and revision indexing', parent: null },
    { houseAlias: 'guckloch', alias: 'Viewport.v1', description: 'Low-latency optical inspection transport & WebRTC framing', parent: null },
    { houseAlias: 'guckloch', alias: 'TelemetryOptOut.v1', description: 'Zero-egress & airgapped self-hosting verification rules', parent: null },
    { houseAlias: 'music-hall', alias: 'AudioPipeline.v2', description: 'Real-time lock-free PipeWire/ALSA DSP routing', parent: null },
    { houseAlias: 'music-hall', alias: 'CodecMatrix.v1', description: 'Lossless archival and Opus realtime profiles', parent: null },
    { houseAlias: 'ackerschnacker', alias: 'Protocol.v1', description: 'Double-ratchet E2EE session invariants and wire format', parent: null },
    { houseAlias: 'ackerschnacker', alias: 'Federation.v1', description: 'Self-hosted relay discovery via DNS-SD and pinned SPKI', parent: null },
    { houseAlias: 'infrastructure', alias: 'BrainSync.v1', description: 'RFC-0001 HSCI addressing, 3s WebSocket sync, and conflict resolution', parent: null },
    { houseAlias: 'infrastructure', alias: 'Mesh.v1', description: 'Docker Compose deployment, reverse proxy, and internal TLS', parent: null },
    { houseAlias: 'infrastructure', alias: 'Backups.v1', description: 'SQLite WAL snapshots, checksum audits, and restore drills', parent: null },
  ];

  const clients: HscClient[] = [
    {
      id: 'cli_01',
      clientHash: 'c7a91f',
      name: 'ws-lennard-win11',
      kind: 'desktop',
      os: 'Windows 11 Pro 24H2',
      arch: 'x86_64',
      clientVersion: '0.1.0-rc.2',
      identity: 'lennard@agf-local.lan',
      endpointAddress: '10.24.0.12',
      connectionState: 'connected',
      syncState: 'conflict-pending',
      activeContext: { houseAlias: 'zeitgeist', stackAlias: 'Auth.v1' },
      queuedOfflineChanges: 0,
      lastSyncLatencyMs: 11,
      lastSyncedRevisionId: 'r-7c41e09',
      lastSeenAt: '2026-12-13T11:32:01Z',
      registeredAt: '2026-12-01T09:00:00Z',
      keyExpiresAt: '2027-06-01T09:00:00Z',
      connectedAgentsCount: agents.filter((a) => a.parentClientId === 'cli_01' && a.connectionState !== 'disconnected').length,
      assignedPermissions: [{ scope: '/H{*}/*', access: 'admin' }],
    },
    {
      id: 'cli_02',
      clientHash: 'b19d44',
      name: 'mbp-mira-berlin',
      kind: 'cli',
      os: 'macOS 15.2',
      arch: 'arm64',
      clientVersion: '0.1.0-rc.2',
      identity: 'mira@agf-local.lan',
      endpointAddress: '10.24.0.19',
      connectionState: 'connected',
      syncState: 'synced',
      activeContext: { houseAlias: 'zeitgeist', stackAlias: 'Auth.v2' },
      queuedOfflineChanges: 0,
      lastSyncLatencyMs: 18,
      lastSyncedRevisionId: 'r-8012ab3',
      lastSeenAt: '2026-12-13T11:32:02Z',
      registeredAt: '2026-12-02T10:30:00Z',
      keyExpiresAt: '2027-06-02T10:30:00Z',
      connectedAgentsCount: agents.filter((a) => a.parentClientId === 'cli_02' && a.connectionState !== 'disconnected').length,
      assignedPermissions: [
        { scope: '/H{zeitgeist}/*', access: 'read-write' },
        { scope: '/H{guckloch}/*', access: 'read-write' },
        { scope: '/H{ackerschnacker}/*', access: 'read-write' },
      ],
    },
    {
      id: 'cli_03',
      clientHash: 'e42b08',
      name: 'node-build-eu1',
      kind: 'headless-server',
      os: 'Debian 12.8 (Bookworm)',
      arch: 'x86_64',
      clientVersion: '0.1.0-rc.2',
      identity: 'svc:build-cluster-eu1',
      endpointAddress: '10.24.10.4',
      connectionState: 'connected',
      syncState: 'conflict-pending',
      activeContext: { houseAlias: 'zeitgeist', stackAlias: 'Auth.v1' },
      queuedOfflineChanges: 0,
      lastSyncLatencyMs: 4,
      lastSyncedRevisionId: 'r-7c41e09',
      lastSeenAt: '2026-12-13T11:32:03Z',
      registeredAt: '2026-12-03T14:00:00Z',
      keyExpiresAt: null,
      connectedAgentsCount: agents.filter((a) => a.parentClientId === 'cli_03' && a.connectionState !== 'disconnected').length,
      assignedPermissions: [
        { scope: '/H{zeitgeist}/S{Auth.v1}', access: 'read-write' },
        { scope: '/H{music-hall}/*', access: 'read' },
        { scope: '/H{ackerschnacker}/*', access: 'read-write' },
      ],
    },
    {
      id: 'cli_04',
      clientHash: 'a88e12',
      name: 'srv-db-runner-01',
      kind: 'headless-server',
      os: 'Ubuntu 24.04.1 LTS',
      arch: 'x86_64',
      clientVersion: '0.1.0-rc.2',
      identity: 'svc:db-platform',
      endpointAddress: '10.24.10.11',
      connectionState: 'connected',
      syncState: 'synced',
      activeContext: { houseAlias: 'zeitgeist', stackAlias: 'Database.v1' },
      queuedOfflineChanges: 0,
      lastSyncLatencyMs: 3,
      lastSyncedRevisionId: 'r-8120fe1',
      lastSeenAt: '2026-12-13T11:32:02Z',
      registeredAt: '2026-12-04T08:15:00Z',
      keyExpiresAt: null,
      connectedAgentsCount: agents.filter((a) => a.parentClientId === 'cli_04' && a.connectionState !== 'disconnected').length,
      assignedPermissions: [
        { scope: '/H{zeitgeist}/S{Database.v1}', access: 'read-write' },
        { scope: '/H{infrastructure}/S{Backups.v1}', access: 'read-write' },
      ],
    },
    {
      id: 'cli_05',
      clientHash: 'f03c82',
      name: 'thinkpad-jonas-arch',
      kind: 'cli',
      os: 'Arch Linux 6.12.4',
      arch: 'x86_64',
      clientVersion: '0.1.0-rc.1',
      identity: 'jonas@agf-local.lan',
      endpointAddress: '10.24.0.33',
      connectionState: 'disconnected',
      syncState: 'offline-queued',
      activeContext: { houseAlias: 'ackerschnacker', stackAlias: 'Protocol.v1' },
      queuedOfflineChanges: 2,
      lastSyncLatencyMs: null,
      lastSyncedRevisionId: 'r-8f71d30',
      lastSeenAt: '2026-12-13T08:21:14Z',
      registeredAt: '2026-12-02T16:40:00Z',
      keyExpiresAt: '2027-06-02T16:40:00Z',
      connectedAgentsCount: 0,
      assignedPermissions: [
        { scope: '/H{ackerschnacker}/*', access: 'read-write' },
        { scope: '/H{music-hall}/*', access: 'read-write' },
      ],
    },
    {
      id: 'cli_06',
      clientHash: 'd51f90',
      name: 'gpu-rack-local-01',
      kind: 'headless-server',
      os: 'NixOS 24.11',
      arch: 'x86_64',
      clientVersion: '0.1.0-rc.2',
      identity: 'svc:local-inference-rack',
      endpointAddress: '10.24.20.2',
      connectionState: 'connected',
      syncState: 'syncing',
      activeContext: { houseAlias: 'music-hall', stackAlias: 'AudioPipeline.v2' },
      queuedOfflineChanges: 0,
      lastSyncLatencyMs: 6,
      lastSyncedRevisionId: 'r-5c91d44',
      lastSeenAt: '2026-12-13T11:32:03Z',
      registeredAt: '2026-12-05T11:20:00Z',
      keyExpiresAt: null,
      connectedAgentsCount: agents.filter((a) => a.parentClientId === 'cli_06' && a.connectionState !== 'disconnected').length,
      assignedPermissions: [
        { scope: '/H{music-hall}/*', access: 'read-write' },
        { scope: '/H{zeitgeist}/S{Database.v1}', access: 'read' },
        { scope: '/H{infrastructure}/S{BrainSync.v1}', access: 'read-write' },
      ],
    },
    {
      id: 'cli_07',
      clientHash: '91cc3a',
      name: 'gha-ephemeral-runner-14',
      kind: 'cicd',
      os: 'Ubuntu 24.04 Container',
      arch: 'x86_64',
      clientVersion: '0.1.0-rc.2',
      identity: 'ci:selfhosted-forgejo-runner',
      endpointAddress: '10.24.30.14',
      connectionState: 'connected',
      syncState: 'synced',
      activeContext: { houseAlias: 'infrastructure', stackAlias: 'BrainSync.v1' },
      queuedOfflineChanges: 0,
      lastSyncLatencyMs: 5,
      lastSyncedRevisionId: 'r-9c91f45',
      lastSeenAt: '2026-12-13T11:31:59Z',
      registeredAt: '2026-12-13T10:55:00Z',
      keyExpiresAt: '2026-12-14T10:55:00Z',
      connectedAgentsCount: agents.filter((a) => a.parentClientId === 'cli_07' && a.connectionState !== 'disconnected').length,
      assignedPermissions: [{ scope: '/H{*}/*', access: 'read' }],
    },
    {
      id: 'cli_08',
      clientHash: '92dd4b',
      name: 'gha-ephemeral-runner-15',
      kind: 'cicd',
      os: 'Ubuntu 24.04 Container',
      arch: 'x86_64',
      clientVersion: '0.1.0-rc.2',
      identity: 'ci:selfhosted-forgejo-runner',
      endpointAddress: '10.24.30.15',
      connectionState: 'disconnected',
      syncState: 'idle',
      activeContext: null,
      queuedOfflineChanges: 0,
      lastSyncLatencyMs: null,
      lastSyncedRevisionId: 'r-9a04c77',
      lastSeenAt: '2026-12-13T11:13:00Z',
      registeredAt: '2026-12-13T10:40:00Z',
      keyExpiresAt: '2026-12-14T10:40:00Z',
      connectedAgentsCount: 0,
      assignedPermissions: [{ scope: '/H{*}/*', access: 'read' }],
    },
    {
      id: 'cli_09',
      clientHash: '44ef01',
      name: 'svc-brainsync-auditor',
      kind: 'service-account',
      os: 'Alpine Linux 3.21',
      arch: 'arm64',
      clientVersion: '0.1.0-rc.2',
      identity: 'sa:brainsync-auditor',
      endpointAddress: '127.0.0.1',
      connectionState: 'connected',
      syncState: 'synced',
      activeContext: { houseAlias: 'infrastructure', stackAlias: 'BrainSync.v1' },
      queuedOfflineChanges: 0,
      lastSyncLatencyMs: 1,
      lastSyncedRevisionId: 'r-9c91f45',
      lastSeenAt: '2026-12-13T11:32:03Z',
      registeredAt: '2026-12-01T09:05:00Z',
      keyExpiresAt: null,
      connectedAgentsCount: agents.filter((a) => a.parentClientId === 'cli_09' && a.connectionState !== 'disconnected').length,
      assignedPermissions: [{ scope: '/H{infrastructure}/*', access: 'read-write' }],
    },
    {
      id: 'cli_10',
      clientHash: '77ab29',
      name: 'staging-edge-gateway',
      kind: 'service-account',
      os: 'FreeBSD 14.2-RELEASE',
      arch: 'x86_64',
      clientVersion: '0.1.0-rc.1',
      identity: 'sa:edge-federation-ro',
      endpointAddress: '10.24.40.3',
      connectionState: 'reconnecting',
      syncState: 'syncing',
      activeContext: { houseAlias: 'ackerschnacker', stackAlias: 'Federation.v1' },
      queuedOfflineChanges: 0,
      lastSyncLatencyMs: 82,
      lastSyncedRevisionId: 'r-8d12f08',
      lastSeenAt: '2026-12-13T11:31:41Z',
      registeredAt: '2026-12-07T13:00:00Z',
      keyExpiresAt: '2027-03-07T13:00:00Z',
      connectedAgentsCount: agents.filter((a) => a.parentClientId === 'cli_10' && a.connectionState !== 'disconnected').length,
      assignedPermissions: [{ scope: '/H{ackerschnacker}/S{Federation.v1}', access: 'read' }],
    },
  ];

  const stacks: Stack[] = stacksSeed.map((s) => {
    const stackChips = chips.filter(
      (c) => c.houseAlias === s.houseAlias && c.stackAlias === s.alias,
    );
    const openConflictsCount = stackChips.reduce(
      (acc, c) => acc + (c.conflictStatus === 'conflicted' ? 1 : 0),
      0,
    );
    const subscribedClientsCount = clients.filter(
      (c) =>
        c.connectionState === 'connected' &&
        c.activeContext?.houseAlias === s.houseAlias &&
        c.activeContext?.stackAlias === s.alias,
    ).length;
    const activeAgentsCount = agents.filter(
      (a) =>
        a.connectionState === 'active' &&
        a.currentHouse === s.houseAlias &&
        a.currentStack === s.alias,
    ).length;
    const latestChip = [...stackChips].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    )[0];

    return {
      houseAlias: s.houseAlias,
      alias: s.alias,
      description: s.description,
      parentStackAlias: s.parent,
      chipCount: stackChips.length,
      openConflictsCount,
      subscribedClientsCount,
      activeAgentsCount,
      headRevisionId: latestChip?.currentRevisionId ?? 'r-0000000',
      createdAt: '2026-12-05T10:00:00Z',
      updatedAt: latestChip?.updatedAt ?? '2026-12-12T10:00:00Z',
    };
  });

  const housesSeed: Array<{
    alias: string;
    description: string;
    defaultStack: string;
    updatedBy: AuthorAttribution;
  }> = [
    {
      alias: 'zeitgeist',
      description: 'Core platform authentication, session architecture, and PostgreSQL storage topology.',
      defaultStack: 'Auth.v1',
      updatedBy: AUTHORS.lennard!,
    },
    {
      alias: 'guckloch',
      description: 'Low-latency optical viewport transport, WebRTC framing, and zero-telemetry host policies.',
      defaultStack: 'Viewport.v1',
      updatedBy: AUTHORS.mira!,
    },
    {
      alias: 'music-hall',
      description: 'Real-time lock-free PipeWire/ALSA audio routing, PTP clock sync, and lossless codecs.',
      defaultStack: 'AudioPipeline.v2',
      updatedBy: AUTHORS.agentLocal!,
    },
    {
      alias: 'ackerschnacker',
      description: 'End-to-end encrypted messaging ratchet protocol, offline spooling, and DNS-SD relay peering.',
      defaultStack: 'Protocol.v1',
      updatedBy: AUTHORS.lennard!,
    },
    {
      alias: 'infrastructure',
      description: 'Self-hosted HSC deployment specs, RFC-0001 Brain Sync protocol invariants, and WAL backups.',
      defaultStack: 'BrainSync.v1',
      updatedBy: AUTHORS.lennard!,
    },
  ];

  const houses: House[] = housesSeed.map((h) => {
    const houseStacks = stacks.filter((s) => s.houseAlias === h.alias);
    const houseChips = chips.filter((c) => c.houseAlias === h.alias);
    const latestUpdate = [...houseChips].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    )[0];

    return {
      alias: h.alias,
      description: h.description,
      rfcAliasCompliant: isRfcCompliantHouseAlias(h.alias),
      stackCount: houseStacks.length,
      chipCount: houseChips.length,
      openConflictsCount: houseChips.filter((c) => c.conflictStatus === 'conflicted').length,
      connectedAgentsCount: agents.filter(
        (a) => a.currentHouse === h.alias && a.connectionState !== 'disconnected',
      ).length,
      activeClientsCount: clients.filter(
        (c) => c.activeContext?.houseAlias === h.alias && c.connectionState === 'connected',
      ).length,
      defaultStack: h.defaultStack,
      createdAt: '2026-12-01T09:00:00Z',
      updatedAt: latestUpdate?.updatedAt ?? '2026-12-12T12:00:00Z',
      updatedBy: h.updatedBy,
    };
  });

  const activity: ActivityEvent[] = [
    {
      id: 'evt_01',
      type: 'conflict.detected',
      timestamp: '2026-12-13T11:24:03Z',
      actor: AUTHORS.agentArch!,
      houseAlias: 'zeitgeist',
      stackAlias: 'Auth.v1',
      chipAlias: 'Coreauth System',
      hsciAddress: '/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I',
      revisionId: 'r-7c41e09',
      summary: 'Concurrent edit conflict preserved as {c7a91f} and {e42b08} without overwriting canonical r-7c41e09',
      metadata: { clientA: 'c7a91f (ws-lennard-win11)', clientB: 'e42b08 (node-build-eu1)' },
    },
    {
      id: 'evt_02',
      type: 'chip.updated',
      timestamp: '2026-12-13T11:31:00Z',
      actor: AUTHORS.lennard!,
      houseAlias: 'infrastructure',
      stackAlias: 'BrainSync.v1',
      chipAlias: 'Conflict Hash Addressing',
      hsciAddress: '/H{infrastructure}/S{BrainSync.v1}/C{"Conflict Hash Addressing"}/I',
      revisionId: 'r-9c91f45',
      summary: 'Updated RFC-0001 §4 sibling conflict variant address examples',
    },
    {
      id: 'evt_03',
      type: 'revision.created',
      timestamp: '2026-12-13T11:30:00Z',
      actor: AUTHORS.lennard!,
      houseAlias: 'infrastructure',
      stackAlias: 'BrainSync.v1',
      chipAlias: 'WebSocket 3s Cadence Spec',
      hsciAddress: '/H{infrastructure}/S{BrainSync.v1}/C{"WebSocket 3s Cadence Spec"}/I',
      revisionId: 'r-9c88e01',
      summary: 'Committed revision r-9c88e01 specifying 3,000 ms stack-scoped delta sync',
    },
    {
      id: 'evt_04',
      type: 'chip.updated',
      timestamp: '2026-12-13T11:29:00Z',
      actor: AUTHORS.agentDb!,
      houseAlias: 'zeitgeist',
      stackAlias: 'Database.v1',
      chipAlias: 'PostgreSQL Connection Topology',
      hsciAddress: '/H{zeitgeist}/S{Database.v1}/C{"PostgreSQL Connection Topology"}/I',
      revisionId: 'r-8120fe1',
      summary: 'Updated SQLite WAL vs PostgreSQL 17 concurrency benchmarks',
    },
    {
      id: 'evt_05',
      type: 'chip.updated',
      timestamp: '2026-12-13T11:27:00Z',
      actor: AUTHORS.lennard!,
      houseAlias: 'ackerschnacker',
      stackAlias: 'Protocol.v1',
      chipAlias: 'Session Ratchet Invariants',
      hsciAddress: '/H{ackerschnacker}/S{Protocol.v1}/C{"Session Ratchet Invariants"}/I',
      revisionId: 'r-9a04c77',
      summary: 'Tightened skipped message key retention cap to 2,000 steps',
    },
    {
      id: 'evt_06',
      type: 'client.disconnected',
      timestamp: '2026-12-13T11:13:00Z',
      actor: { id: 'sys', displayName: 'Brain Sync Daemon', handle: 'system', kind: 'system' },
      summary: 'Ephemeral CI client gha-ephemeral-runner-15 (92dd4b) closed WebSocket cleanly after workflow completion',
    },
    {
      id: 'evt_07',
      type: 'chip.updated',
      timestamp: '2026-12-13T11:11:00Z',
      actor: AUTHORS.agentLocal!,
      houseAlias: 'music-hall',
      stackAlias: 'AudioPipeline.v2',
      chipAlias: 'Low-Latency ALSA Graph',
      hsciAddress: '/H{music-hall}/S{AudioPipeline.v2}/C{"Low-Latency ALSA Graph"}/I',
      revisionId: 'r-5c91d44',
      summary: 'Verified 64-frame @ 48 kHz lock-free quantum budget on NixOS rack',
    },
    {
      id: 'evt_08',
      type: 'agent.registered',
      timestamp: '2026-12-13T10:55:12Z',
      actor: AUTHORS.agentArch!,
      houseAlias: 'zeitgeist',
      stackAlias: 'Auth.v1',
      summary: 'Agent ci-pr-context-hydrator-01 subscribed to /H{zeitgeist}/S{Auth.v1} via gha-ephemeral-runner-14',
    },
    {
      id: 'evt_09',
      type: 'client.connected',
      timestamp: '2026-12-13T10:55:00Z',
      actor: { id: 'ci_14', displayName: 'gha-ephemeral-runner-14', handle: 'ci:forgejo', kind: 'system', clientHash: '91cc3a' },
      summary: 'CI runner gha-ephemeral-runner-14 (91cc3a) authenticated with ephemeral registration key',
    },
    {
      id: 'evt_10',
      type: 'chip.updated',
      timestamp: '2026-12-13T10:42:00Z',
      actor: AUTHORS.mira!,
      houseAlias: 'zeitgeist',
      stackAlias: 'Auth.v1',
      chipAlias: 'decision',
      hsciAddress: '/H{zeitgeist}/S{Auth.v1}/C{decision}/I',
      revisionId: 'r-7b99d10',
      summary: 'Approved ADR-004 browser-assisted hsc connect pairing flow',
    },
    {
      id: 'evt_11',
      type: 'chip.created',
      timestamp: '2026-12-13T09:50:00Z',
      actor: AUTHORS.agentArch!,
      houseAlias: 'zeitgeist',
      stackAlias: 'Auth.v1',
      chipAlias: 'Session Token Policy',
      hsciAddress: '/H{zeitgeist}/S{Auth.v1}/C{"Session Token Policy"}/I',
      revisionId: 'r-7a31f04',
      summary: 'Created agent-proposed Chip Session Token Policy awaiting human approval',
    },
    {
      id: 'evt_12',
      type: 'stack.created',
      timestamp: '2026-12-13T08:25:00Z',
      actor: AUTHORS.mira!,
      houseAlias: 'zeitgeist',
      stackAlias: 'Auth.v2',
      hsciAddress: '/H{zeitgeist}/S{Auth.v2}',
      summary: 'Branched Stack Auth.v2 from Auth.v1 for WebAuthn Passkey specification',
    },
    {
      id: 'evt_13',
      type: 'client.disconnected',
      timestamp: '2026-12-13T08:21:14Z',
      actor: AUTHORS.jonas!,
      houseAlias: 'ackerschnacker',
      stackAlias: 'Protocol.v1',
      summary: 'Client thinkpad-jonas-arch (f03c82) lost heartbeat; local offline queue holds 2 unsynced mutations',
    },
    {
      id: 'evt_14',
      type: 'permission.changed',
      timestamp: '2026-12-12T18:05:00Z',
      actor: AUTHORS.lennard!,
      houseAlias: 'infrastructure',
      stackAlias: 'Backups.v1',
      summary: 'Granted sa:brainsync-auditor read-write scope on /H{infrastructure}/*',
    },
    {
      id: 'evt_15',
      type: 'house.created',
      timestamp: '2026-12-01T09:00:00Z',
      actor: AUTHORS.lennard!,
      houseAlias: 'zeitgeist',
      hsciAddress: '/H{zeitgeist}',
      summary: 'Initialized House /H{zeitgeist} on self-hosted instance hsc.internal.lan',
    },
  ];

  // Expand realistic historical events for pagination validation (35 total events)
  for (let k = 16; k <= 36; k++) {
    const sampleChip = chips[k % chips.length]!;
    activity.push({
      id: `evt_${k.toString().padStart(2, '0')}`,
      type: k % 4 === 0 ? 'agent.registered' : 'revision.created',
      timestamp: new Date(Date.parse('2026-12-12T16:00:00Z') - (k - 15) * 3600_000).toISOString(),
      actor: k % 2 === 0 ? AUTHORS.mira! : AUTHORS.agentDb!,
      houseAlias: sampleChip.houseAlias,
      stackAlias: sampleChip.stackAlias,
      chipAlias: sampleChip.alias,
      hsciAddress: sampleChip.canonicalAddress,
      revisionId: sampleChip.currentRevisionId,
      summary:
        k % 4 === 0
          ? `Agent session registered on /H{${sampleChip.houseAlias}}/S{${sampleChip.stackAlias}}`
          : `Synchronized delta revision for ${sampleChip.canonicalAddress}`,
    });
  }

  activity.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  const access: AccessOverview = {
    capabilities: {
      usersWrite: false,
      registrationKeysWrite: true,
      tokensWrite: false,
      permissionsWrite: false,
      reasonIfReadOnly:
        'Server-side RBAC policy mutations are read-only until Brain Core ACL persistence (RFC-0001 §5 / §7) is connected. Console refuses to simulate permission changes.',
    },
    users: [
      {
        id: 'usr_lennard',
        displayName: 'Lennard W.',
        email: 'lennard@agf-local.lan',
        role: 'owner',
        groups: ['core-architects', 'infra-ops'],
        activeClients: 1,
        lastAuthenticatedAt: '2026-12-13T11:15:00Z',
        status: 'active',
      },
      {
        id: 'usr_mira',
        displayName: 'Mira K.',
        email: 'mira@agf-local.lan',
        role: 'admin',
        groups: ['core-architects', 'security'],
        activeClients: 1,
        lastAuthenticatedAt: '2026-12-13T10:30:00Z',
        status: 'active',
      },
      {
        id: 'usr_jonas',
        displayName: 'Jonas R.',
        email: 'jonas@agf-local.lan',
        role: 'member',
        groups: ['protocol-eng', 'dsp-eng'],
        activeClients: 0,
        lastAuthenticatedAt: '2026-12-13T08:10:00Z',
        status: 'active',
      },
      {
        id: 'usr_audit',
        displayName: ' Clara S.',
        email: 'clara@agf-local.lan',
        role: 'auditor',
        groups: ['security'],
        activeClients: 0,
        lastAuthenticatedAt: '2026-12-11T15:40:00Z',
        status: 'active',
      },
    ],
    groups: [
      {
        id: 'grp_01',
        name: 'core-architects',
        description: 'Full administrative access and canonical conflict resolution across Houses',
        memberCount: 2,
        scopes: [{ scope: '/H{*}/*', access: 'admin' }],
      },
      {
        id: 'grp_02',
        name: 'protocol-eng',
        description: 'Read-write access to ackerschnacker and guckloch stacks',
        memberCount: 3,
        scopes: [
          { scope: '/H{ackerschnacker}/*', access: 'read-write' },
          { scope: '/H{guckloch}/*', access: 'read-write' },
        ],
      },
      {
        id: 'grp_03',
        name: 'infra-ops',
        description: 'Self-hosted deployment, backups, and Brain Sync mesh administration',
        memberCount: 2,
        scopes: [{ scope: '/H{infrastructure}/*', access: 'admin' }],
      },
    ],
    serviceAccounts: [
      {
        id: 'sa_01',
        name: 'brainsync-auditor',
        principal: 'sa:brainsync-auditor',
        purpose: 'Automated 3s sync latency probing and nightly backup checksum logging',
        createdBy: 'lennard',
        createdAt: '2026-12-01T09:05:00Z',
        lastUsedAt: '2026-12-13T11:32:03Z',
        scopes: [{ scope: '/H{infrastructure}/*', access: 'read-write' }],
        active: true,
      },
      {
        id: 'sa_02',
        name: 'selfhosted-forgejo-runner',
        principal: 'ci:selfhosted-forgejo-runner',
        purpose: 'Read-only architectural context hydration during CI pull request verification',
        createdBy: 'mira',
        createdAt: '2026-12-04T12:00:00Z',
        lastUsedAt: '2026-12-13T11:31:59Z',
        scopes: [{ scope: '/H{*}/*', access: 'read' }],
        active: true,
      },
      {
        id: 'sa_03',
        name: 'edge-federation-ro',
        principal: 'sa:edge-federation-ro',
        purpose: 'Read-only DNS-SD relay peering snapshot consumer',
        createdBy: 'lennard',
        createdAt: '2026-12-07T13:00:00Z',
        lastUsedAt: '2026-12-13T11:31:41Z',
        scopes: [{ scope: '/H{ackerschnacker}/S{Federation.v1}', access: 'read' }],
        active: true,
      },
    ],
    agentIdentities: [
      {
        id: 'agp_01',
        identityPrefix: 'agent:* (Workstation Bound)',
        description: 'Agents spawned by authenticated developer desktop or CLI clients inherit parent scope ceilings',
        requireParentClientAuth: true,
        defaultPermissionMode: 'propose-write',
        requiresHumanApprovalForCanonical: true,
        allowedHouses: ['zeitgeist', 'guckloch', 'music-hall', 'ackerschnacker', 'infrastructure'],
      },
      {
        id: 'agp_02',
        identityPrefix: 'ci-pr-context-*',
        description: 'Ephemeral CI agents restricted strictly to non-mutating Index reads',
        requireParentClientAuth: true,
        defaultPermissionMode: 'read-only',
        requiresHumanApprovalForCanonical: true,
        allowedHouses: ['zeitgeist', 'guckloch', 'ackerschnacker', 'infrastructure'],
      },
      {
        id: 'agp_03',
        identityPrefix: 'brainsync-* / schema-drift-*',
        description: 'Trusted deterministic infrastructure observers permitted direct writes to designated operational Chips',
        requireParentClientAuth: true,
        defaultPermissionMode: 'direct-write',
        requiresHumanApprovalForCanonical: false,
        allowedHouses: ['infrastructure', 'zeitgeist'],
      },
    ],
    registrationKeys: [
      {
        id: 'rk_01',
        label: 'ci-forgejo-ephemeral-pool',
        keyPreview: 'hsc-regkey-9f2a••••••c81e',
        reusable: true,
        ephemeral: true,
        preAuthorizedScopes: ['/H{*}/*:read'],
        usedCount: 18,
        createdAt: '2026-12-04T12:00:00Z',
        expiresAt: '2027-01-04T12:00:00Z',
        revoked: false,
      },
      {
        id: 'rk_02',
        label: 'gpu-rack-local-bootstrap',
        keyPreview: 'hsc-regkey-3d10••••••77a4',
        reusable: false,
        ephemeral: false,
        preAuthorizedScopes: ['/H{music-hall}/*:read-write'],
        usedCount: 1,
        createdAt: '2026-12-05T11:15:00Z',
        expiresAt: '2026-12-06T11:15:00Z',
        revoked: false,
      },
      {
        id: 'rk_03',
        label: 'deprecated-staging-bootstrap',
        keyPreview: 'hsc-regkey-1a04••••••09ff',
        reusable: false,
        ephemeral: false,
        preAuthorizedScopes: ['/H{guckloch}/*:read'],
        usedCount: 1,
        createdAt: '2026-12-02T08:00:00Z',
        expiresAt: '2026-12-09T08:00:00Z',
        revoked: true,
      },
    ],
    apiTokens: [
      {
        id: 'tok_01',
        name: 'nightly-snapshot-verifier',
        tokenPrefix: 'hsc_pat_41e9••••',
        owner: 'lennard',
        scopes: [{ scope: '/H{infrastructure}/S{Backups.v1}', access: 'read' }],
        createdAt: '2026-12-06T09:00:00Z',
        lastUsedAt: '2026-12-13T03:00:04Z',
        expiresAt: '2027-06-06T09:00:00Z',
      },
      {
        id: 'tok_02',
        name: 'local-cli-script-export',
        tokenPrefix: 'hsc_pat_88c2••••',
        owner: 'mira',
        scopes: [{ scope: '/H{zeitgeist}/*', access: 'read' }],
        createdAt: '2026-12-10T14:20:00Z',
        lastUsedAt: '2026-12-12T19:11:00Z',
        expiresAt: '2027-03-10T14:20:00Z',
      },
    ],
    housePermissions: [
      {
        id: 'hp_01',
        targetType: 'house',
        houseAlias: 'zeitgeist',
        hsciPattern: '/H{zeitgeist}/*',
        subjectType: 'group',
        subjectName: 'core-architects',
        access: 'admin',
        updatedAt: '2026-12-01T09:00:00Z',
      },
      {
        id: 'hp_02',
        targetType: 'house',
        houseAlias: 'ackerschnacker',
        hsciPattern: '/H{ackerschnacker}/*',
        subjectType: 'group',
        subjectName: 'protocol-eng',
        access: 'read-write',
        updatedAt: '2026-12-02T11:00:00Z',
      },
      {
        id: 'hp_03',
        targetType: 'house',
        houseAlias: 'infrastructure',
        hsciPattern: '/H{infrastructure}/*',
        subjectType: 'group',
        subjectName: 'infra-ops',
        access: 'admin',
        updatedAt: '2026-12-01T09:05:00Z',
      },
    ],
    stackPermissions: [
      {
        id: 'sp_01',
        targetType: 'stack',
        houseAlias: 'zeitgeist',
        stackAlias: 'Auth.v1',
        hsciPattern: '/H{zeitgeist}/S{Auth.v1}',
        subjectType: 'agent-role',
        subjectName: 'agent:* (Workstation Bound)',
        access: 'write-proposal',
        updatedAt: '2026-12-08T10:00:00Z',
      },
      {
        id: 'sp_02',
        targetType: 'stack',
        houseAlias: 'zeitgeist',
        stackAlias: 'Database.v1',
        hsciPattern: '/H{zeitgeist}/S{Database.v1}',
        subjectType: 'service-account',
        subjectName: 'svc:db-platform',
        access: 'read-write',
        updatedAt: '2026-12-04T08:15:00Z',
      },
      {
        id: 'sp_03',
        targetType: 'stack',
        houseAlias: 'ackerschnacker',
        stackAlias: 'Federation.v1',
        hsciPattern: '/H{ackerschnacker}/S{Federation.v1}',
        subjectType: 'service-account',
        subjectName: 'sa:edge-federation-ro',
        access: 'read',
        updatedAt: '2026-12-07T13:00:00Z',
      },
    ],
    auditLogs: [
      {
        id: 'aud_01',
        timestamp: '2026-12-13T11:24:03Z',
        actor: 'agent:auth-spec-auditor (via e42b08)',
        action: 'chip.write.conflict_branched',
        target: '/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{e42b08}/I',
        ipAddress: '10.24.10.4',
        outcome: 'allowed',
        detail: 'Base revision mismatch against concurrent edit c7a91f; preserved as conflict variant.',
      },
      {
        id: 'aud_02',
        timestamp: '2026-12-13T11:01:44Z',
        actor: 'ci-pr-context-hydrator-01 (via 91cc3a)',
        action: 'chip.write.attempt',
        target: '/H{zeitgeist}/S{Auth.v1}/C{decision}/I',
        ipAddress: '10.24.30.14',
        outcome: 'denied',
        detail: 'Rejected write frame: ephemeral CI registration key is restricted to read-only scope.',
      },
      {
        id: 'aud_03',
        timestamp: '2026-12-13T10:55:00Z',
        actor: 'ci:selfhosted-forgejo-runner',
        action: 'client.register.ephemeral',
        target: 'gha-ephemeral-runner-14 (91cc3a)',
        ipAddress: '10.24.30.14',
        outcome: 'allowed',
        detail: 'Authenticated via reusable ephemeral key rk_01 (24h TTL).',
      },
      {
        id: 'aud_04',
        timestamp: '2026-12-12T18:05:00Z',
        actor: 'lennard@agf-local.lan',
        action: 'acl.scope.grant',
        target: 'sa:brainsync-auditor -> /H{infrastructure}/*',
        ipAddress: '10.24.0.12',
        outcome: 'allowed',
        detail: 'Granted read-write scope for automated backup verification.',
      },
    ],
  };

  const settings: InstanceSettings = {
    general: {
      instanceName: 'hsc.internal.lan',
      publicUrl:
        typeof window !== 'undefined' ? window.location.origin : 'https://hsc.internal.lan',
      defaultStackName: 'Core.v1',
      environmentLabel: 'Self-Hosted · Development Fixtures',
    },
    authentication: {
      method: 'Local Ed25519 Device Pairing + Browser Session',
      browserAuthFlowEnabled: true,
      sessionTtlHours: 12,
      requireClientCertOrKey: true,
      oidcIssuer: null,
    },
    storage: {
      engine: 'SQLite 3.46 (WAL + Transactional HSCI Ledger)',
      dataDirectory: '/var/lib/hsc/data',
      walModeEnabled: true,
      indexSizeLimitKiB: 512,
      usedBytes: 48_912_384,
      totalChipsStored: chips.length,
      totalRevisionsStored: 184,
    },
    synchronization: {
      protocol: 'Brain Sync Protocol v0.1 (RFC-0001 §3)',
      wsEndpoint: '/api/v1/sync',
      syncCadenceMs: 3000,
      deltaSyncEnabled: true,
      offlineQueueEnabled: true,
      conflictStrategy: 'Preserve canonical + sibling {ClientHash} variants (never overwrite)',
    },
    security: {
      tlsMode: 'Reverse Proxy TLS 1.3 (Strict Same-Origin)',
      requireHumanApprovalOnAgentConflict: true,
      strictHouseLowercaseValidation: true,
      auditRetentionDays: 90,
      telemetryEnabled: false,
    },
    backups: {
      automatedSnapshots: true,
      scheduleCron: '0 * * * *',
      targetPath: '/var/lib/hsc/snapshots',
      lastBackupAt: '2026-12-13T11:00:02Z',
      lastBackupStatus: 'ok',
    },
    updates: {
      installedVersion: '0.1.0-dev (RFC-0001)',
      protocolRevision: 'HSCI / Brain Sync 0.1',
      releaseChannel: 'stable',
      autoCheckEnabled: false,
    },
    diagnostics: {
      serverReachable: true,
      wsTransportState: 'simulated-dev',
      apiLatencyMs: 2,
      activeWebSocketSubscribers: clients.filter((c) => c.connectionState === 'connected').length,
      openConflictsTotal: chips.filter((c) => c.conflictStatus === 'conflicted').length,
      memoryRssMiB: 34.6,
      uptimeSeconds: 1_046_520,
    },
  };

  return {
    instanceName: 'hsc.internal.lan',
    onboardingRequired: false,
    houses,
    stacks,
    chips,
    revisions,
    clients,
    agents,
    activity,
    access,
    settings,
  };
}
