import type {
  AccessOverview,
  AccessUser,
  ActivityEvent,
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
  formatChipAddress,
  formatCliReference,
  isRfcCompliantHouseAlias,
  normalizeHouseAlias,
  validateChipAlias,
  validateHouseAlias,
  validateStackAlias,
} from '../lib/hsci';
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
  type HscApiClient,
  HscApiError,
  type ResolveConflictInput,
  type SyncStreamListener,
  type UpdateChipIndexInput,
} from './contract';
import { createInitialDevFixtureStore, type DevFixtureStore } from '../fixtures/devFixtures';

/**
 * Explicit development-only adapter.
 * Isolates RFC-0001 fixture state from production HTTP calls.
 */
export class DevFixtureHscApiClient implements HscApiClient {
  public readonly mode = 'dev-fixtures' as const;
  private store: DevFixtureStore;
  private listeners = new Set<SyncStreamListener>();
  private revCounter = 9100;

  constructor() {
    this.store = createInitialDevFixtureStore();
  }

  private nextRevId(): string {
    this.revCounter += 1;
    return `r-${this.revCounter.toString(16)}f2`;
  }

  private recalculateCounts(): void {
    for (const stack of this.store.stacks) {
      const sChips = this.store.chips.filter(
        (c) => c.houseAlias === stack.houseAlias && c.stackAlias === stack.alias,
      );
      stack.chipCount = sChips.length;
      stack.openConflictsCount = sChips.filter((c) => c.conflictStatus === 'conflicted').length;
    }

    for (const house of this.store.houses) {
      const hStacks = this.store.stacks.filter((s) => s.houseAlias === house.alias);
      const hChips = this.store.chips.filter((c) => c.houseAlias === house.alias);
      house.stackCount = hStacks.length;
      house.chipCount = hChips.length;
      house.openConflictsCount = hChips.filter((c) => c.conflictStatus === 'conflicted').length;
    }

    this.store.settings.storage.totalChipsStored = this.store.chips.length;
    this.store.settings.storage.totalRevisionsStored = this.store.revisions.length;
    this.store.settings.diagnostics.openConflictsTotal = this.store.chips.filter(
      (c) => c.conflictStatus === 'conflicted',
    ).length;
    this.store.settings.diagnostics.activeWebSocketSubscribers = this.store.clients.filter(
      (c) => c.connectionState === 'connected',
    ).length;
  }

  private emitActivity(event: ActivityEvent): void {
    this.store.activity.unshift(event);
    for (const listener of this.listeners) {
      listener({
        type: 'activity.event',
        timestamp: event.timestamp,
        event,
      });
    }
  }

  async getInstanceStatus(): Promise<InstanceStatus> {
    this.recalculateCounts();
    return {
      instanceName: this.store.settings.general.instanceName,
      hostname: typeof window !== 'undefined' ? window.location.host : 'localhost:5173',
      version: this.store.settings.updates.installedVersion,
      protocolVersion: this.store.settings.updates.protocolRevision,
      serverConnectivity: 'online',
      wsSyncConnectivity: 'connected',
      syncIntervalMs: 3000,
      dataSourceMode: 'dev-fixtures',
      fixturesAvailable: true,
      onboardingRequired: this.store.onboardingRequired,
      authenticated: true,
      currentUser: {
        displayName: 'Lennard W.',
        handle: 'lennard',
        role: 'owner',
      },
      counts: {
        houses: this.store.houses.length,
        connectedClients: this.store.clients.filter((c) => c.connectionState === 'connected')
          .length,
        totalClients: this.store.clients.length,
        activeAgents: this.store.agents.filter((a) => a.connectionState === 'active').length,
        openConflicts: this.store.chips.filter((c) => c.conflictStatus === 'conflicted').length,
      },
    };
  }

  async login(): Promise<void> {}

  async logout(): Promise<void> {}

  async globalSearch(query: string): Promise<SearchResultItem[]> {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    const results: SearchResultItem[] = [];

    for (const h of this.store.houses) {
      if (h.alias.includes(q) || h.description.toLowerCase().includes(q)) {
        results.push({
          kind: 'house',
          title: h.alias,
          subtitle: h.description,
          hsciAddress: `/H{${h.alias}}`,
          route: `/houses/${encodeURIComponent(h.alias)}`,
          badge: `${h.stackCount} stacks`,
        });
      }
    }

    for (const s of this.store.stacks) {
      const addr = `/H{${s.houseAlias}}/S{${s.alias}}`;
      if (
        s.alias.toLowerCase().includes(q) ||
        addr.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q)
      ) {
        results.push({
          kind: 'stack',
          title: `${s.houseAlias} / ${s.alias}`,
          subtitle: s.description,
          hsciAddress: addr,
          route: `/houses/${encodeURIComponent(s.houseAlias)}/stacks/${encodeURIComponent(s.alias)}`,
          badge: `${s.chipCount} chips`,
        });
      }
    }

    for (const c of this.store.chips) {
      if (
        c.alias.toLowerCase().includes(q) ||
        c.canonicalAddress.toLowerCase().includes(q) ||
        c.indexContent.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q))
      ) {
        results.push({
          kind: 'chip',
          title: c.alias,
          subtitle: `${c.houseAlias} / ${c.stackAlias}`,
          hsciAddress: c.canonicalAddress,
          route: `/houses/${encodeURIComponent(c.houseAlias)}/stacks/${encodeURIComponent(c.stackAlias)}/chips/${encodeURIComponent(c.alias)}`,
          badge: c.conflictStatus === 'conflicted' ? 'CONFLICT' : c.currentRevisionId,
        });
      }
    }

    for (const cl of this.store.clients) {
      if (
        cl.name.toLowerCase().includes(q) ||
        cl.clientHash.toLowerCase().includes(q) ||
        cl.identity.toLowerCase().includes(q)
      ) {
        results.push({
          kind: 'client',
          title: cl.name,
          subtitle: `${cl.os} · ${cl.identity}`,
          route: `/clients?q=${encodeURIComponent(cl.name)}`,
          badge: cl.connectionState,
        });
      }
    }

    for (const ag of this.store.agents) {
      if (
        ag.agentName.toLowerCase().includes(q) ||
        (ag.model && ag.model.toLowerCase().includes(q)) ||
        ag.id.toLowerCase().includes(q)
      ) {
        results.push({
          kind: 'agent',
          title: ag.agentName,
          subtitle: `${ag.parentClientName} · ${ag.model ?? 'custom'}`,
          route: `/agents?q=${encodeURIComponent(ag.agentName)}`,
          badge: ag.connectionState,
        });
      }
    }

    return results.slice(0, 18);
  }

  async listHouses(): Promise<House[]> {
    this.recalculateCounts();
    return structuredClone(this.store.houses);
  }

  async getHouse(houseAlias: string): Promise<House> {
    this.recalculateCounts();
    const normalized = normalizeHouseAlias(houseAlias);
    const found = this.store.houses.find((h) => h.alias === normalized);
    if (!found) {
      throw new HscApiError({
        message: `House /H{${normalized}} was not found.`,
        status: 404,
        code: 'HOUSE_NOT_FOUND',
        endpoint: `/houses/${normalized}`,
      });
    }
    return structuredClone(found);
  }

  async createHouse(input: CreateHouseInput): Promise<House> {
    const check = validateHouseAlias(input.alias);
    if (!check.valid) {
      throw new HscApiError({
        message: check.error ?? 'Invalid House alias.',
        status: 400,
        code: 'INVALID_HOUSE_ALIAS',
        endpoint: '/houses',
      });
    }
    if (this.store.houses.some((h) => h.alias === check.normalized)) {
      throw new HscApiError({
        message: `House /H{${check.normalized}} already exists.`,
        status: 409,
        code: 'HOUSE_EXISTS',
        endpoint: '/houses',
        isConflict: true,
      });
    }

    const defaultStack = input.initialStackAlias?.trim() || 'Core.v1';
    const stackCheck = validateStackAlias(defaultStack);
    if (!stackCheck.valid) {
      throw new HscApiError({
        message: stackCheck.error ?? 'Invalid initial Stack alias.',
        status: 400,
        code: 'INVALID_STACK_ALIAS',
        endpoint: '/houses',
      });
    }

    const now = new Date().toISOString();
    const actor = {
      id: 'usr_lennard',
      displayName: 'Lennard W.',
      handle: 'lennard',
      kind: 'human' as const,
      clientHash: 'c7a91f',
    };

    const newHouse: House = {
      alias: check.normalized,
      description: input.description.trim() || 'Shared project knowledge space.',
      rfcAliasCompliant: isRfcCompliantHouseAlias(check.normalized),
      stackCount: 1,
      chipCount: 0,
      openConflictsCount: 0,
      connectedAgentsCount: 0,
      activeClientsCount: 0,
      defaultStack: stackCheck.normalized,
      createdAt: now,
      updatedAt: now,
      updatedBy: actor,
    };

    const initialStack: Stack = {
      houseAlias: check.normalized,
      alias: stackCheck.normalized,
      description: 'Initial knowledge stack',
      parentStackAlias: null,
      chipCount: 0,
      openConflictsCount: 0,
      subscribedClientsCount: 0,
      activeAgentsCount: 0,
      headRevisionId: this.nextRevId(),
      createdAt: now,
      updatedAt: now,
    };

    this.store.houses.unshift(newHouse);
    this.store.stacks.push(initialStack);
    this.recalculateCounts();

    this.emitActivity({
      id: `evt_${Date.now()}`,
      type: 'house.created',
      timestamp: now,
      actor,
      houseAlias: newHouse.alias,
      stackAlias: initialStack.alias,
      hsciAddress: `/H{${newHouse.alias}}`,
      summary: `Created House /H{${newHouse.alias}} with initial Stack S{${initialStack.alias}}`,
    });

    return structuredClone(newHouse);
  }

  async listStacks(houseAlias: string): Promise<Stack[]> {
    this.recalculateCounts();
    const normalized = normalizeHouseAlias(houseAlias);
    return structuredClone(this.store.stacks.filter((s) => s.houseAlias === normalized));
  }

  async createStack(input: CreateStackInput): Promise<Stack> {
    const houseAlias = normalizeHouseAlias(input.houseAlias);
    const check = validateStackAlias(input.alias);
    if (!check.valid) {
      throw new HscApiError({
        message: check.error ?? 'Invalid Stack alias.',
        status: 400,
        code: 'INVALID_STACK_ALIAS',
        endpoint: `/houses/${houseAlias}/stacks`,
      });
    }
    if (
      this.store.stacks.some(
        (s) => s.houseAlias === houseAlias && s.alias === check.normalized,
      )
    ) {
      throw new HscApiError({
        message: `Stack /H{${houseAlias}}/S{${check.normalized}} already exists.`,
        status: 409,
        code: 'STACK_EXISTS',
        endpoint: `/houses/${houseAlias}/stacks`,
        isConflict: true,
      });
    }

    const now = new Date().toISOString();
    const newStack: Stack = {
      houseAlias,
      alias: check.normalized,
      description: input.description.trim() || 'Versioned knowledge stack',
      parentStackAlias: input.parentStackAlias ?? null,
      chipCount: 0,
      openConflictsCount: 0,
      subscribedClientsCount: 0,
      activeAgentsCount: 0,
      headRevisionId: this.nextRevId(),
      createdAt: now,
      updatedAt: now,
    };

    // If branched from an existing parent stack, clone its canonical chips as initial snapshot
    if (input.parentStackAlias) {
      const parentChips = this.store.chips.filter(
        (c) => c.houseAlias === houseAlias && c.stackAlias === input.parentStackAlias,
      );
      for (const pc of parentChips) {
        const cloned: Chip = {
          ...structuredClone(pc),
          stackAlias: newStack.alias,
          canonicalAddress: formatChipAddress(houseAlias, newStack.alias, pc.alias),
          cliReference: formatCliReference(houseAlias, newStack.alias, pc.alias),
          conflictStatus: 'clean',
          conflictVariants: [],
          updatedAt: now,
        };
        this.store.chips.push(cloned);
      }
    }

    this.store.stacks.push(newStack);
    this.recalculateCounts();

    this.emitActivity({
      id: `evt_${Date.now()}`,
      type: 'stack.created',
      timestamp: now,
      actor: { id: 'usr_lennard', displayName: 'Lennard W.', handle: 'lennard', kind: 'human' },
      houseAlias,
      stackAlias: newStack.alias,
      hsciAddress: `/H{${houseAlias}}/S{${newStack.alias}}`,
      summary: input.parentStackAlias
        ? `Branched Stack S{${newStack.alias}} from S{${input.parentStackAlias}} in /H{${houseAlias}}`
        : `Created Stack /H{${houseAlias}}/S{${newStack.alias}}`,
    });

    return structuredClone(newStack);
  }

  async listChips(houseAlias: string, stackAlias: string): Promise<Chip[]> {
    const h = normalizeHouseAlias(houseAlias);
    return structuredClone(
      this.store.chips.filter((c) => c.houseAlias === h && c.stackAlias === stackAlias),
    );
  }

  async getChip(houseAlias: string, stackAlias: string, chipAlias: string): Promise<Chip> {
    const h = normalizeHouseAlias(houseAlias);
    const chip = this.store.chips.find(
      (c) => c.houseAlias === h && c.stackAlias === stackAlias && c.alias === chipAlias,
    );
    if (!chip) {
      throw new HscApiError({
        message: `Chip ${formatChipAddress(h, stackAlias, chipAlias)} was not found.`,
        status: 404,
        code: 'CHIP_NOT_FOUND',
        endpoint: `/houses/${h}/stacks/${stackAlias}/chips/${chipAlias}`,
      });
    }
    return structuredClone(chip);
  }

  async createChip(input: CreateChipInput): Promise<Chip> {
    const h = normalizeHouseAlias(input.houseAlias);
    const check = validateChipAlias(input.alias);
    if (!check.valid) {
      throw new HscApiError({
        message: check.error ?? 'Invalid Chip alias.',
        status: 400,
        code: 'INVALID_CHIP_ALIAS',
        endpoint: `/houses/${h}/stacks/${input.stackAlias}/chips`,
      });
    }
    if (
      this.store.chips.some(
        (c) => c.houseAlias === h && c.stackAlias === input.stackAlias && c.alias === check.normalized,
      )
    ) {
      throw new HscApiError({
        message: `Chip ${formatChipAddress(h, input.stackAlias, check.normalized)} already exists.`,
        status: 409,
        code: 'CHIP_EXISTS',
        endpoint: `/houses/${h}/stacks/${input.stackAlias}/chips`,
        isConflict: true,
      });
    }

    const now = new Date().toISOString();
    const revId = this.nextRevId();
    const actor = {
      id: 'usr_lennard',
      displayName: 'Lennard W.',
      handle: 'lennard',
      kind: 'human' as const,
      clientHash: 'c7a91f',
      clientName: 'web-console',
    };

    const chip: Chip = {
      houseAlias: h,
      stackAlias: input.stackAlias,
      alias: check.normalized,
      canonicalAddress: formatChipAddress(h, input.stackAlias, check.normalized),
      cliReference: formatCliReference(h, input.stackAlias, check.normalized),
      indexContent: input.indexContent,
      contentType: 'markdown',
      currentRevisionId: revId,
      parentRevisionId: null,
      author: actor,
      approvalState: 'human-approved',
      tags: input.tags ?? [],
      relatedAddresses: [],
      conflictStatus: 'clean',
      conflictVariants: [],
      sizeBytes: new TextEncoder().encode(input.indexContent).length,
      createdAt: now,
      updatedAt: now,
      permissions: {
        canRead: true,
        canWrite: true,
        canApprove: true,
        canResolveConflict: true,
      },
    };

    this.store.chips.push(chip);
    this.store.revisions.unshift({
      id: revId,
      houseAlias: h,
      stackAlias: input.stackAlias,
      chipAlias: chip.alias,
      hsciAddress: chip.canonicalAddress,
      parentRevisionId: null,
      author: actor,
      timestamp: now,
      summary: input.summary.trim() || `Create Chip ${chip.alias}`,
      previousContent: null,
      content: chip.indexContent,
      approvalState: 'human-approved',
      isConflictVariant: false,
    });

    this.recalculateCounts();
    this.emitActivity({
      id: `evt_${Date.now()}`,
      type: 'chip.created',
      timestamp: now,
      actor,
      houseAlias: h,
      stackAlias: input.stackAlias,
      chipAlias: chip.alias,
      hsciAddress: chip.canonicalAddress,
      revisionId: revId,
      summary: `Created Chip ${chip.canonicalAddress} (${revId})`,
    });

    return structuredClone(chip);
  }

  async updateChipIndex(input: UpdateChipIndexInput): Promise<Chip> {
    const h = normalizeHouseAlias(input.houseAlias);
    const chip = this.store.chips.find(
      (c) => c.houseAlias === h && c.stackAlias === input.stackAlias && c.alias === input.chipAlias,
    );
    if (!chip) {
      throw new HscApiError({
        message: 'Target Chip not found.',
        status: 404,
        code: 'CHIP_NOT_FOUND',
        endpoint: `/houses/${h}/stacks/${input.stackAlias}/chips/${input.chipAlias}/index`,
      });
    }

    // Never silently overwrite an open conflict or mismatched base revision!
    if (chip.conflictStatus === 'conflicted') {
      throw new HscApiError({
        message: `Chip ${chip.canonicalAddress} has unresolved conflict variants. Resolve open conflicts before committing a direct overwrite.`,
        status: 409,
        code: 'OPEN_CONFLICT_BLOCKS_OVERWRITE',
        endpoint: `/houses/${h}/stacks/${input.stackAlias}/chips/${input.chipAlias}/index`,
        isConflict: true,
      });
    }

    if (chip.currentRevisionId !== input.expectedRevisionId) {
      throw new HscApiError({
        message: `Revision mismatch: expected ${input.expectedRevisionId}, but canonical head is ${chip.currentRevisionId}. Refusing to overwrite concurrent revision.`,
        status: 409,
        code: 'REVISION_CONFLICT',
        endpoint: `/houses/${h}/stacks/${input.stackAlias}/chips/${input.chipAlias}/index`,
        isConflict: true,
      });
    }

    const now = new Date().toISOString();
    const prevContent = chip.indexContent;
    const prevRev = chip.currentRevisionId;
    const nextRev = this.nextRevId();
    const actor = {
      id: 'usr_lennard',
      displayName: 'Lennard W.',
      handle: 'lennard',
      kind: 'human' as const,
      clientHash: 'console',
      clientName: 'web-console',
    };

    chip.parentRevisionId = prevRev;
    chip.currentRevisionId = nextRev;
    chip.indexContent = input.indexContent;
    chip.sizeBytes = new TextEncoder().encode(input.indexContent).length;
    chip.updatedAt = now;
    chip.author = actor;
    if (input.approvalState) {
      chip.approvalState = input.approvalState;
    }

    this.store.revisions.unshift({
      id: nextRev,
      houseAlias: h,
      stackAlias: input.stackAlias,
      chipAlias: chip.alias,
      hsciAddress: chip.canonicalAddress,
      parentRevisionId: prevRev,
      author: actor,
      timestamp: now,
      summary: input.summary.trim() || `Update ${chip.alias} Index`,
      previousContent: prevContent,
      content: chip.indexContent,
      approvalState: chip.approvalState,
      isConflictVariant: false,
    });

    this.recalculateCounts();
    this.emitActivity({
      id: `evt_${Date.now()}`,
      type: 'chip.updated',
      timestamp: now,
      actor,
      houseAlias: h,
      stackAlias: input.stackAlias,
      chipAlias: chip.alias,
      hsciAddress: chip.canonicalAddress,
      revisionId: nextRev,
      summary: input.summary.trim() || `Committed revision ${nextRev} on ${chip.canonicalAddress}`,
    });

    return structuredClone(chip);
  }

  async resolveChipConflict(input: ResolveConflictInput): Promise<Chip> {
    const h = normalizeHouseAlias(input.houseAlias);
    const chip = this.store.chips.find(
      (c) => c.houseAlias === h && c.stackAlias === input.stackAlias && c.alias === input.chipAlias,
    );
    if (!chip) {
      throw new HscApiError({
        message: 'Target Chip not found.',
        status: 404,
        code: 'CHIP_NOT_FOUND',
        endpoint: `/houses/${h}/stacks/${input.stackAlias}/chips/${input.chipAlias}/conflicts/resolve`,
      });
    }

    if (chip.currentRevisionId !== input.expectedCanonicalRevisionId) {
      throw new HscApiError({
        message: `Canonical revision moved to ${chip.currentRevisionId} during conflict resolution. Reload before resolving.`,
        status: 409,
        code: 'CANONICAL_REVISION_MOVED',
        endpoint: `/houses/${h}/stacks/${input.stackAlias}/chips/${input.chipAlias}/conflicts/resolve`,
        isConflict: true,
      });
    }

    const now = new Date().toISOString();
    const prevContent = chip.indexContent;
    const prevRev = chip.currentRevisionId;
    const nextRev = this.nextRevId();
    const actor = {
      id: 'usr_lennard',
      displayName: 'Lennard W.',
      handle: 'lennard',
      kind: 'human' as const,
      clientHash: 'console',
    };

    const resolvedHashes = chip.conflictVariants
      .filter((v) => input.resolvedVariantIds.includes(v.id))
      .map((v) => v.clientHash);

    chip.conflictVariants = chip.conflictVariants.filter(
      (v) => !input.resolvedVariantIds.includes(v.id),
    );
    chip.conflictStatus = chip.conflictVariants.length > 0 ? 'conflicted' : 'clean';
    chip.parentRevisionId = prevRev;
    chip.currentRevisionId = nextRev;
    chip.indexContent = input.chosenContent;
    chip.sizeBytes = new TextEncoder().encode(input.chosenContent).length;
    chip.approvalState = 'human-approved';
    chip.author = actor;
    chip.updatedAt = now;

    // Clear client sync conflict indicator when no conflicts remain on that stack
    if (chip.conflictStatus === 'clean') {
      for (const cl of this.store.clients) {
        if (
          cl.syncState === 'conflict-pending' &&
          cl.activeContext?.houseAlias === h &&
          cl.activeContext?.stackAlias === input.stackAlias
        ) {
          cl.syncState = 'synced';
        }
      }
    }

    this.store.revisions.unshift({
      id: nextRev,
      houseAlias: h,
      stackAlias: input.stackAlias,
      chipAlias: chip.alias,
      hsciAddress: chip.canonicalAddress,
      parentRevisionId: prevRev,
      author: actor,
      timestamp: now,
      summary:
        input.resolutionSummary.trim() ||
        `Resolved conflict variants {${resolvedHashes.join('}, {')}} into canonical ${nextRev}`,
      previousContent: prevContent,
      content: chip.indexContent,
      approvalState: 'human-approved',
      isConflictVariant: false,
    });

    this.recalculateCounts();
    this.emitActivity({
      id: `evt_${Date.now()}`,
      type: 'conflict.resolved',
      timestamp: now,
      actor,
      houseAlias: h,
      stackAlias: input.stackAlias,
      chipAlias: chip.alias,
      hsciAddress: chip.canonicalAddress,
      revisionId: nextRev,
      summary: `Resolved conflict variants {${resolvedHashes.join('}, {')}} on ${chip.canonicalAddress} -> ${nextRev}`,
    });

    return structuredClone(chip);
  }

  async listRevisions(
    houseAlias: string,
    stackAlias: string,
    chipAlias?: string,
  ): Promise<Revision[]> {
    const h = normalizeHouseAlias(houseAlias);
    return structuredClone(
      this.store.revisions
        .filter(
          (r) =>
            r.houseAlias === h &&
            r.stackAlias === stackAlias &&
            (chipAlias ? r.chipAlias === chipAlias : true),
        )
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
    );
  }

  async restoreRevision(params: {
    houseAlias: string;
    stackAlias: string;
    chipAlias: string;
    targetRevisionId: string;
    expectedCurrentRevisionId: string;
  }): Promise<Chip> {
    const targetRev = this.store.revisions.find((r) => r.id === params.targetRevisionId);
    if (!targetRev) {
      throw new HscApiError({
        message: `Revision ${params.targetRevisionId} not found.`,
        status: 404,
        code: 'REVISION_NOT_FOUND',
        endpoint: `/revisions/${params.targetRevisionId}`,
      });
    }

    return this.updateChipIndex({
      houseAlias: params.houseAlias,
      stackAlias: params.stackAlias,
      chipAlias: params.chipAlias,
      expectedRevisionId: params.expectedCurrentRevisionId,
      indexContent: targetRev.content,
      summary: `Restore Index content from revision ${params.targetRevisionId}`,
      approvalState: 'human-approved',
    });
  }

  async listClients(): Promise<HscClient[]> {
    return structuredClone(this.store.clients);
  }

  async renameClient(clientId: string, newName: string): Promise<HscClient> {
    const trimmed = newName.trim();
    if (!trimmed) {
      throw new HscApiError({
        message: 'Client name cannot be empty.',
        status: 400,
        code: 'INVALID_CLIENT_NAME',
        endpoint: `/clients/${clientId}`,
      });
    }
    const client = this.store.clients.find((c) => c.id === clientId);
    if (!client) {
      throw new HscApiError({
        message: 'Client not found.',
        status: 404,
        code: 'CLIENT_NOT_FOUND',
        endpoint: `/clients/${clientId}`,
      });
    }
    client.name = trimmed;
    for (const ag of this.store.agents) {
      if (ag.parentClientId === clientId) {
        ag.parentClientName = trimmed;
      }
    }
    return structuredClone(client);
  }

  async revokeClient(clientId: string): Promise<void> {
    const idx = this.store.clients.findIndex((c) => c.id === clientId);
    if (idx === -1) return;
    const [removed] = this.store.clients.splice(idx, 1);
    for (const ag of this.store.agents) {
      if (ag.parentClientId === clientId) {
        ag.connectionState = 'disconnected';
      }
    }
    if (removed) {
      this.emitActivity({
        id: `evt_${Date.now()}`,
        type: 'client.disconnected',
        timestamp: new Date().toISOString(),
        actor: { id: 'usr_lennard', displayName: 'Lennard W.', handle: 'lennard', kind: 'human' },
        summary: `Revoked client ${removed.name} (${removed.clientHash}) and terminated active WebSocket lease`,
      });
    }
  }

  async listAgentSessions(): Promise<AgentSession[]> {
    return structuredClone(this.store.agents);
  }

  async listActivity(query: ActivityQuery): Promise<ActivityPage> {
    const limit = query.limit ?? 20;
    const cursor = query.cursor ?? 0;
    const q = query.search?.trim().toLowerCase() ?? '';

    const filtered = this.store.activity.filter((item) => {
      if (query.eventType && query.eventType !== 'all' && item.type !== query.eventType) {
        return false;
      }
      if (query.houseAlias && item.houseAlias !== query.houseAlias) {
        return false;
      }
      if (q) {
        const hay = `${item.summary} ${item.hsciAddress ?? ''} ${item.actor.displayName} ${item.revisionId ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const slice = filtered.slice(cursor, cursor + limit);
    const nextCursor = cursor + limit < filtered.length ? cursor + limit : null;

    return {
      items: structuredClone(slice),
      total: filtered.length,
      nextCursor,
    };
  }

  subscribeSyncStream(listener: SyncStreamListener): () => void {
    this.listeners.add(listener);
    const timer = window.setInterval(() => {
      listener({
        type: 'sync.tick',
        timestamp: new Date().toISOString(),
      });
    }, 3000);

    return () => {
      this.listeners.delete(listener);
      window.clearInterval(timer);
    };
  }

  async getAccessOverview(): Promise<AccessOverview> {
    return structuredClone(this.store.access);
  }

  async createUser(_input: CreateUserInput): Promise<AccessUser> {
    throw new HscApiError({
      message: 'User mutations require a live HSC Core backend connection.',
      status: 501,
      code: 'FIXTURE_READ_ONLY',
      endpoint: '/access/users',
    });
  }

  async createRegistrationKey(
    input: CreateRegistrationKeyInput,
  ): Promise<{ key: RegistrationKey; plainTextSecret: string }> {
    const now = new Date();
    const expires = new Date(now.getTime() + input.expiresInDays * 86_400_000);
    const suffix = Math.random().toString(16).slice(2, 10);
    const plainTextSecret = `hsc-regkey-devfixture-${suffix}9a4d`;

    const key: RegistrationKey = {
      id: `rk_${Date.now()}`,
      label: input.label.trim() || 'unnamed-key',
      keyPreview: `hsc-regkey-${suffix.slice(0, 4)}••••••9a4d`,
      reusable: input.reusable,
      ephemeral: input.ephemeral,
      preAuthorizedScopes: input.preAuthorizedScopes,
      usedCount: 0,
      createdAt: now.toISOString(),
      expiresAt: expires.toISOString(),
      revoked: false,
    };

    this.store.access.registrationKeys.unshift(key);
    return { key: structuredClone(key), plainTextSecret };
  }

  async revokeRegistrationKey(keyId: string): Promise<void> {
    const found = this.store.access.registrationKeys.find((k) => k.id === keyId);
    if (found) {
      found.revoked = true;
    }
  }

  async createApiToken(
    _input: CreateApiTokenInput,
  ): Promise<{ token: ApiToken; plainTextSecret: string }> {
    throw new HscApiError({
      message: 'Token creation requires a live HSC Core backend connection.',
      status: 501,
      code: 'FIXTURE_READ_ONLY',
      endpoint: '/access/tokens',
    });
  }

  async revokeApiToken(_tokenId: string): Promise<void> {
    throw new HscApiError({
      message: 'Token revocation requires a live HSC Core backend connection.',
      status: 501,
      code: 'FIXTURE_READ_ONLY',
      endpoint: '/access/tokens',
    });
  }

  async createPermissionRule(_input: CreatePermissionRuleInput): Promise<ResourcePermissionRule> {
    throw new HscApiError({
      message: 'ACL mutations require a live HSC Core backend connection.',
      status: 501,
      code: 'FIXTURE_READ_ONLY',
      endpoint: '/access/permissions',
    });
  }

  async deletePermissionRule(_ruleId: string): Promise<void> {
    throw new HscApiError({
      message: 'ACL mutations require a live HSC Core backend connection.',
      status: 501,
      code: 'FIXTURE_READ_ONLY',
      endpoint: '/access/permissions',
    });
  }

  async getSettings(): Promise<InstanceSettings> {
    this.recalculateCounts();
    return structuredClone(this.store.settings);
  }

  async updateGeneralSettings(
    patch: Partial<InstanceSettings['general']>,
  ): Promise<InstanceSettings> {
    this.store.settings.general = {
      ...this.store.settings.general,
      ...patch,
    };
    this.store.instanceName = this.store.settings.general.instanceName;
    return structuredClone(this.store.settings);
  }

  async createBackup(): Promise<{ snapshotPath: string; createdAt: string }> {
    const createdAt = new Date().toISOString();
    this.store.settings.backups.lastBackupAt = createdAt;
    this.store.settings.backups.lastBackupStatus = 'ok';
    return {
      snapshotPath: '/var/lib/hsc/snapshots/hsc-devfixture-snapshot.db',
      createdAt,
    };
  }

  async completeOnboarding(payload: OnboardingSetupPayload): Promise<InstanceStatus> {
    this.store.settings.general.instanceName = payload.instanceName.trim() || 'hsc.local';
    this.store.onboardingRequired = false;

    const normalizedHouse = normalizeHouseAlias(payload.firstHouseAlias);
    if (normalizedHouse && !this.store.houses.some((h) => h.alias === normalizedHouse)) {
      await this.createHouse({
        alias: normalizedHouse,
        description: payload.firstHouseDescription || 'Initial project knowledge house',
        initialStackAlias: payload.firstStackAlias || 'Core.v1',
      });
    }

    return this.getInstanceStatus();
  }
}
