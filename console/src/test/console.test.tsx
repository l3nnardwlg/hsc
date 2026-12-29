import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../state/ThemeContext';
import { ApiProvider } from '../state/ApiContext';
import { AppRoutes } from '../App';

/**
 * These tests exercise the real HttpHscApiClient against a stubbed `fetch`.
 * Responses are minimal, inline and exist only for the assertion at hand.
 */
type Route = unknown | ((url: string) => unknown);

function stubApi(routes: Record<string, Route>, status = 200) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = String(input);
    const path = url.replace(/^.*\/api\/v1/, '');
    const key = Object.keys(routes).find((k) => path === k || path.startsWith(`${k}?`));
    if (!key) {
      return new Response(JSON.stringify({ code: 'NOT_FOUND', message: `no route ${path}` }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      });
    }
    const route = routes[key];
    const body = typeof route === 'function' ? (route as (u: string) => unknown)(url) : route;
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const instanceStatus = {
  instanceName: 'test-instance',
  hostname: 'localhost',
  version: 'v0.0.0-test',
  protocolVersion: 'RFC-0001',
  serverConnectivity: 'online',
  wsSyncConnectivity: 'disconnected',
  syncIntervalMs: 3000,
  onboardingRequired: false,
  authenticated: true,
  currentUser: { displayName: 'Test User', handle: 'tester', role: 'owner' },
  counts: { houses: 0, connectedClients: 0, totalClients: 0, activeAgents: 0, openConflicts: 0 },
};

const deviceRequest = {
  userCode: 'BCDF-GHJK',
  clientName: 'dev-laptop',
  os: 'Windows',
  arch: 'amd64',
  clientVersion: '0.1.0',
  requestedFrom: '192.168.1.20',
  status: 'pending',
  expiresAt: '2099-01-01T00:00:00Z',
};

let currentLocation = '';

function LocationProbe() {
  const loc = useLocation();
  currentLocation = loc.pathname + loc.search;
  return null;
}

/** Path plus query the router ended up on, so redirects can be asserted exactly. */
function lastLocation() {
  return currentLocation;
}

function renderAtRoute(route: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <ApiProvider>
          <MemoryRouter
            initialEntries={[route]}
            future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          >
            <LocationProbe />
            <AppRoutes />
          </MemoryRouter>
        </ApiProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('HSC Web Console (live API only)', () => {
  beforeEach(() => {
    vi.stubGlobal('WebSocket', undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders the Houses empty state when the server has no Houses', async () => {
    stubApi({ '/instance/status': instanceStatus, '/houses': [] });
    renderAtRoute('/houses');
    expect(await screen.findByText('No Houses initialized on this instance')).toBeInTheDocument();
  });

  it('renders Houses returned by the backend', async () => {
    stubApi({
      '/instance/status': instanceStatus,
      '/houses': [
        {
          alias: 'alpha',
          description: 'First test house',
          rfcAliasCompliant: true,
          stackCount: 1,
          chipCount: 2,
          openConflictsCount: 0,
          connectedAgentsCount: 0,
          activeClientsCount: 0,
          defaultStack: 'Core.v1',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
          updatedBy: { id: 'u1', handle: 'tester', displayName: 'Test User', kind: 'human' },
        },
      ],
    });
    renderAtRoute('/houses');
    expect(await screen.findByText('alpha')).toBeInTheDocument();
    expect(screen.getByText('First test house')).toBeInTheDocument();
  });

  it('shows a truthful error banner when the backend is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('network down');
      }),
    );
    renderAtRoute('/houses');
    expect(
      await screen.findByText('Self-hosted HSC server is unreachable'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/fixture/i)).not.toBeInTheDocument();
  });

  it('redirects to the login screen when the session is not authenticated', async () => {
    stubApi({
      '/instance/status': { ...instanceStatus, authenticated: false },
      '/houses': [],
    });
    renderAtRoute('/houses');
    expect(await screen.findByText('Sign in to HSC')).toBeInTheDocument();
  });

  it('sends a fresh instance straight to onboarding without calling protected endpoints', async () => {
    const fetchMock = stubApi({
      '/instance/status': { ...instanceStatus, onboardingRequired: true, authenticated: false },
      '/houses': { code: 'UNAUTHORIZED', message: 'Authentication required.' },
    });
    renderAtRoute('/houses');
    expect(await screen.findByText('Welcome to AGF HSC')).toBeInTheDocument();
    expect(screen.queryByText('Backend API request failed')).not.toBeInTheDocument();
    const calledPaths = fetchMock.mock.calls.map(([u]) => String(u).replace(/^.*\/api\/v1/, ''));
    expect(calledPaths.some((p) => p.startsWith('/houses'))).toBe(false);
  });

  it('keeps users on onboarding while setup is required, even on /login', async () => {
    stubApi({
      '/instance/status': { ...instanceStatus, onboardingRequired: true, authenticated: false },
    });
    renderAtRoute('/login');
    expect(await screen.findByText('Welcome to AGF HSC')).toBeInTheDocument();
  });

  it('moves a signed-in user off /login and /onboarding to /overview', async () => {
    stubApi({ '/instance/status': instanceStatus, '/houses': [] });
    renderAtRoute('/login');
    expect(await screen.findByText('Instance Readiness Checklist')).toBeInTheDocument();
    expect(lastLocation()).toBe('/overview');
  });

  it('renders real Overview metrics, unresolved conflicts, and activity without fabricated numbers', async () => {
    stubApi({
      '/instance/status': {
        ...instanceStatus,
        counts: {
          houses: 1,
          connectedClients: 1,
          totalClients: 2,
          activeAgents: 1,
          openConflicts: 1,
        },
      },
      '/houses': [
        {
          alias: 'zeitgeist',
          description: 'Core architecture',
          rfcAliasCompliant: true,
          stackCount: 2,
          chipCount: 4,
          openConflictsCount: 1,
          connectedAgentsCount: 1,
          activeClientsCount: 1,
          defaultStack: 'Auth.v1',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-02T00:00:00Z',
          updatedBy: { id: 'u1', handle: 'tester', displayName: 'Test User', kind: 'human' },
        },
      ],
      '/conflicts': [
        {
          houseAlias: 'zeitgeist',
          stackAlias: 'Auth.v1',
          alias: 'Token Policy',
          canonicalAddress: '/H{zeitgeist}/S{Auth.v1}/C{"Token Policy"}/I',
          cliReference: 'zeitgeist/Auth.v1/"Token Policy"',
          indexContent: '# Policy',
          contentType: 'markdown',
          currentRevisionId: 'rev_001',
          parentRevisionId: null,
          author: { id: 'u1', handle: 'tester', displayName: 'Test User', kind: 'human' },
          approvalState: 'human-approved',
          tags: [],
          relatedAddresses: [],
          conflictStatus: 'conflicted',
          conflictVariants: [
            {
              id: 'var_1',
              clientHash: 'a1b2c3',
              clientName: 'win-dev',
              variantAddress: '/H{zeitgeist}/S{Auth.v1}/C{"Token Policy"}{a1b2c3}/I',
              baseRevisionId: 'rev_000',
              revisionId: 'rev_002',
              indexContent: '# Policy v2',
              author: { id: 'a1', handle: 'claude', displayName: 'Claude', kind: 'agent' },
              detectedAt: '2026-01-02T00:00:00Z',
              summary: 'Update token TTL',
            },
          ],
          sizeBytes: 64,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-02T00:00:00Z',
          permissions: {
            canRead: true,
            canWrite: true,
            canApprove: true,
            canResolveConflict: true,
          },
        },
      ],
      '/activity': {
        items: [
          {
            id: 'ev_1',
            type: 'conflict.detected',
            timestamp: '2026-01-02T00:00:00Z',
            actor: { id: 'a1', handle: 'claude', displayName: 'Claude', kind: 'agent' },
            hsciAddress: '/H{zeitgeist}/S{Auth.v1}/C{"Token Policy"}/I',
            summary: 'Preserved concurrent conflict variant {a1b2c3}',
          },
        ],
        total: 1,
        nextCursor: null,
      },
    });
    renderAtRoute('/overview');
    expect(await screen.findByText('1 House')).toBeInTheDocument();
    expect(screen.getByText('2 Stacks · 4 Chips')).toBeInTheDocument();
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
    expect(screen.getByText('Token Policy')).toBeInTheDocument();
    expect(screen.getByText('Preserved concurrent conflict variant {a1b2c3}')).toBeInTheDocument();
  });

  it('keeps the device code through sign-in by carrying it in ?next=', async () => {
    stubApi({ '/instance/status': { ...instanceStatus, authenticated: false } });
    renderAtRoute('/device?code=BCDF-GHJK');
    expect(await screen.findByText('Sign in to HSC')).toBeInTheDocument();
    expect(lastLocation()).toBe('/login?next=%2Fdevice%3Fcode%3DBCDF-GHJK');
  });

  it('returns a signed-in user to the page stored in ?next=', async () => {
    stubApi({
      '/instance/status': instanceStatus,
      '/auth/device/lookup': deviceRequest,
    });
    renderAtRoute('/login?next=%2Fdevice%3Fcode%3DBCDF-GHJK');
    expect(await screen.findByText('Connect a device')).toBeInTheDocument();
    expect(await screen.findByTestId('user-code')).toHaveTextContent('BCDF-GHJK');
  });

  it('ignores ?next= values that leave the app', async () => {
    stubApi({ '/instance/status': instanceStatus, '/houses': [] });
    renderAtRoute('/login?next=%2F%2Fevil.example.com');
    expect(await screen.findByText('Instance Readiness Checklist')).toBeInTheDocument();
    expect(lastLocation()).toBe('/overview');
  });

  it('shows who is asking and approves the device', async () => {
    const fetchMock = stubApi({
      '/instance/status': instanceStatus,
      '/auth/device/lookup': deviceRequest,
      '/auth/device/decision': {},
    });
    renderAtRoute('/device?code=BCDF-GHJK');

    expect(await screen.findByTestId('user-code')).toHaveTextContent('BCDF-GHJK');
    expect(screen.getByText('dev-laptop')).toBeInTheDocument();
    expect(screen.getByText('Windows / amd64')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Approve device' }));
    expect(await screen.findByText('Device approved')).toBeInTheDocument();

    const decision = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/auth/device/decision'));
    expect(JSON.parse(String((decision?.[1] as RequestInit).body))).toEqual({
      userCode: 'BCDF-GHJK',
      approve: true,
    });
  });

  it('lets the user deny a device request', async () => {
    const fetchMock = stubApi({
      '/instance/status': instanceStatus,
      '/auth/device/lookup': deviceRequest,
      '/auth/device/decision': {},
    });
    renderAtRoute('/device?code=BCDF-GHJK');
    fireEvent.click(await screen.findByRole('button', { name: 'Deny' }));
    expect(await screen.findByText('Request denied')).toBeInTheDocument();
    const decision = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/auth/device/decision'));
    expect(JSON.parse(String((decision?.[1] as RequestInit).body)).approve).toBe(false);
  });

  it('explains an unknown or expired device code instead of a raw error', async () => {
    stubApi({ '/instance/status': instanceStatus });
    renderAtRoute('/device?code=ZZZZ-ZZZZ');
    expect(
      await screen.findByText('No pending request matches this code. Check it and try again.'),
    ).toBeInTheDocument();
  });

  it('asks for a code when none is in the link', async () => {
    stubApi({ '/instance/status': instanceStatus });
    renderAtRoute('/device');
    expect(await screen.findByLabelText('Code from your terminal')).toBeInTheDocument();
  });

  it('requires matching passwords before the administrator step can continue', async () => {
    stubApi({
      '/instance/status': { ...instanceStatus, onboardingRequired: true, authenticated: false },
    });
    renderAtRoute('/onboarding');
    await screen.findByText('Welcome to AGF HSC');

    const next = () => screen.getByRole('button', { name: /continue/i });
    fireEvent.click(next()); // -> Instance
    fireEvent.click(next()); // -> Administrator

    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Jane Doe' } });
    fireEvent.change(screen.getByLabelText('Handle'), { target: { value: 'jane' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct-horse' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'different' } });

    expect(screen.getByText('Passwords do not match.')).toBeInTheDocument();
    expect(next()).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'correct-horse' },
    });
    expect(next()).toBeEnabled();
  });

  it('switches Houses between Table and Cards views', async () => {
    stubApi({
      '/instance/status': instanceStatus,
      '/houses': [
        {
          alias: 'zeitgeist',
          description: 'Authentication and identity house',
          rfcAliasCompliant: true,
          stackCount: 2,
          chipCount: 5,
          openConflictsCount: 0,
          connectedAgentsCount: 3,
          activeClientsCount: 1,
          defaultStack: 'Auth.v1',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
          updatedBy: { id: 'u1', handle: 'tester', displayName: 'Test User', kind: 'human' },
        },
      ],
    });
    renderAtRoute('/houses');
    expect(await screen.findByText('zeitgeist')).toBeInTheDocument();

    const cardsBtn = screen.getByRole('button', { name: /cards/i });
    fireEvent.click(cardsBtn);
    expect(cardsBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('S{Auth.v1}')).toBeInTheDocument();
  });

  it('renders bidirectional Chip relationships (outgoing References and incoming Referenced by)', async () => {
    const chipA = {
      houseAlias: 'zeitgeist',
      stackAlias: 'Auth.v1',
      alias: 'Coreauth System',
      canonicalAddress: '/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I',
      cliReference: 'zeitgeist/Auth.v1/"Coreauth System"',
      indexContent: '# Coreauth\nToken verification details.',
      contentType: 'markdown',
      currentRevisionId: 'rev_101',
      parentRevisionId: null,
      author: { id: 'u1', handle: 'tester', displayName: 'Test User', kind: 'human' },
      approvalState: 'human-approved',
      tags: ['auth', 'core'],
      relatedAddresses: ['/H{zeitgeist}/S{Auth.v1}/C{RateLimits}/I'],
      conflictStatus: 'clean',
      conflictVariants: [],
      sizeBytes: 128,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      permissions: { canRead: true, canWrite: true, canApprove: true, canResolveConflict: true },
    };
    const chipB = {
      ...chipA,
      alias: 'Session Gateway',
      canonicalAddress: '/H{zeitgeist}/S{Auth.v1}/C{"Session Gateway"}/I',
      cliReference: 'zeitgeist/Auth.v1/"Session Gateway"',
      relatedAddresses: ['/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I'],
    };

    stubApi({
      '/instance/status': instanceStatus,
      '/houses/zeitgeist/stacks/Auth.v1/chips': [chipA, chipB],
      '/houses/zeitgeist/stacks': [
        {
          houseAlias: 'zeitgeist',
          alias: 'Auth.v1',
          description: 'v1 auth stack',
          parentStackAlias: 'Core.v1',
          chipCount: 2,
          openConflictsCount: 0,
          subscribedClientsCount: 1,
          activeAgentsCount: 2,
          headRevisionId: 'rev_101',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ],
      '/houses/zeitgeist': {
        alias: 'zeitgeist',
        description: 'Auth house',
        rfcAliasCompliant: true,
        stackCount: 1,
        chipCount: 2,
        openConflictsCount: 0,
        connectedAgentsCount: 2,
        activeClientsCount: 1,
        defaultStack: 'Auth.v1',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        updatedBy: { id: 'u1', handle: 'tester', displayName: 'Test User', kind: 'human' },
      },
      '/houses': [],
    });

    renderAtRoute('/houses/zeitgeist/stacks/Auth.v1/chips/Coreauth%20System');
    expect(await screen.findByText('branched from S{Core.v1}')).toBeInTheDocument();
    expect(screen.getByText('Skip to main content')).toBeInTheDocument();
    expect(screen.getByText('zeitgeist/Auth.v1/RateLimits')).toBeInTheDocument();
    expect(screen.getByText('Referenced by:')).toBeInTheDocument();
    expect(screen.getAllByText('Session Gateway').length).toBeGreaterThan(0);

    // Filtering by #tag prefix matches tag 'core' without #
    fireEvent.change(screen.getByLabelText('Filter Chips in Stack'), {
      target: { value: '#core' },
    });
    expect(screen.getAllByText('Coreauth System').length).toBeGreaterThan(0);
  });

  it('opens Client Detail Drawer and displays attached AI agent sessions', async () => {
    stubApi({
      '/instance/status': instanceStatus,
      '/clients': [
        {
          id: 'cl_1',
          clientHash: 'f00baa',
          name: 'win-workstation',
          kind: 'desktop',
          os: 'Windows',
          arch: 'amd64',
          clientVersion: '0.2.0',
          identity: 'tester',
          endpointAddress: '100.64.0.12',
          connectionState: 'connected',
          syncState: 'synced',
          activeContext: { houseAlias: 'zeitgeist', stackAlias: 'Auth.v1' },
          queuedOfflineChanges: 0,
          lastSyncLatencyMs: 8,
          lastSyncedRevisionId: 'rev_101',
          lastSeenAt: '2026-12-13T19:00:00Z',
          registeredAt: '2026-12-13T18:00:00Z',
          keyExpiresAt: null,
          connectedAgentsCount: 1,
          assignedPermissions: [],
        },
      ],
      '/agents/sessions': [
        {
          id: 'ag_1',
          agentName: 'claude-code-win',
          runtimeRole: 'architect',
          provider: 'Anthropic',
          model: 'claude-sonnet',
          parentClientId: 'cl_1',
          parentClientName: 'win-workstation',
          parentClientHash: 'f00baa',
          currentHouse: 'zeitgeist',
          currentStack: 'Auth.v1',
          connectionState: 'active',
          lastActivityAt: '2026-12-13T19:00:00Z',
          startedAt: '2026-12-13T18:30:00Z',
          readsDelivered: 12,
          writesCommitted: 3,
          conflictsTriggered: 0,
          lastAccessedAddress: '/H{zeitgeist}/S{Auth.v1}/C{decision}/I',
          subscriptions: ['/H{zeitgeist}/S{Auth.v1}'],
          lastSyncedRevisionId: 'rev_101',
          revisionLag: 0,
          permissionMode: 'direct-write',
          assignedScopes: [],
        },
      ],
    });

    renderAtRoute('/clients?client=cl_1');
    expect(await screen.findByText('Attached AI Agent Sessions (1)')).toBeInTheDocument();
    expect(screen.getByText('claude-code-win')).toBeInTheDocument();
    expect(screen.getByText('Permanent (device grant)')).toBeInTheDocument();
  });

  it('shows contextual empty onboarding on Clients and Agents when none are enrolled', async () => {
    stubApi({
      '/instance/status': instanceStatus,
      '/clients': [],
      '/agents/sessions': [],
    });

    const first = renderAtRoute('/clients');
    expect(await screen.findByText('No HSC clients registered yet')).toBeInTheDocument();
    first.unmount();

    renderAtRoute('/agents');
    expect(await screen.findByText('No AI agent sessions registered yet')).toBeInTheDocument();
  });

  it('gracefully normalizes Go nil-slice null JSON arrays on empty Stacks and Fleet endpoints', async () => {
    stubApi({
      '/instance/status': instanceStatus,
      '/houses': null,
      '/houses/zeitgeist': {
        alias: 'zeitgeist',
        description: 'Auth house',
        rfcAliasCompliant: true,
        stackCount: 1,
        chipCount: 0,
        openConflictsCount: 0,
        connectedAgentsCount: 0,
        activeClientsCount: 0,
        defaultStack: 'Auth.v1',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        updatedBy: { id: 'u1', handle: 'tester', displayName: 'Test User', kind: 'human' },
      },
      '/houses/zeitgeist/stacks': [
        {
          houseAlias: 'zeitgeist',
          alias: 'Auth.v1',
          description: 'Empty initial stack',
          parentStackAlias: null,
          chipCount: 0,
          openConflictsCount: 0,
          subscribedClientsCount: 0,
          activeAgentsCount: 0,
          headRevisionId: '',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ],
      '/houses/zeitgeist/stacks/Auth.v1/chips': null,
    });

    const first = renderAtRoute('/houses/zeitgeist/stacks/Auth.v1');
    expect(await screen.findByText('No Chips in Stack Auth.v1')).toBeInTheDocument();
    first.unmount();

    renderAtRoute('/houses/zeitgeist/stacks/Auth.v1/chips/Coreauth%20System');
    expect(
      await screen.findByText('Chip "Coreauth System" does not exist yet'),
    ).toBeInTheDocument();
  });

  it('opens keyboard shortcuts reference modal when pressing ?', async () => {
    stubApi({
      '/instance/status': instanceStatus,
      '/houses': [],
      '/clients': [],
      '/agents/sessions': [],
      '/conflicts': [],
      '/activity': { items: [], total: 0, nextCursor: null },
    });

    renderAtRoute('/overview');
    await screen.findAllByText('test-instance');

    fireEvent.keyDown(window, { key: '?' });
    expect(await screen.findByText('Keyboard shortcuts')).toBeInTheDocument();
    expect(screen.getByText(/Toggle this keyboard shortcuts reference/i)).toBeInTheDocument();
  });

  it('navigates between views using g-prefixed keyboard chords', async () => {
    stubApi({
      '/instance/status': instanceStatus,
      '/houses': [],
      '/clients': [],
      '/agents/sessions': [],
      '/conflicts': [],
      '/activity': { items: [], total: 0, nextCursor: null },
    });

    renderAtRoute('/overview');
    await screen.findAllByText('test-instance');

    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'h' });
    expect(lastLocation()).toBe('/houses');

    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'c' });
    expect(lastLocation()).toBe('/clients');
  });
});
