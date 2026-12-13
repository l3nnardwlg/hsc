import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../state/ThemeContext';
import { ApiProvider } from '../state/ApiContext';
import { AppRoutes } from '../App';
import { DevFixtureHscApiClient } from '../api/devFixtureClient';

function renderAtRoute(route: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <ApiProvider>
          <MemoryRouter
            initialEntries={[route]}
            future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          >
            <AppRoutes />
          </MemoryRouter>
        </ApiProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('HSC Web Console Views & Safety Invariants', () => {
  it('renders Houses landing view with development fixture isolation banner', async () => {
    renderAtRoute('/houses');
    expect(await screen.findByText('zeitgeist')).toBeInTheDocument();
    expect(screen.getByText('guckloch')).toBeInTheDocument();
    expect(screen.getByText('ackerschnacker')).toBeInTheDocument();
    expect(screen.getByText('infrastructure')).toBeInTheDocument();
    expect(screen.getByText('DEV FIXTURES')).toBeInTheDocument();
  });

  it('renders Knowledge Explorer with canonical HSCI address and open conflict warning', async () => {
    renderAtRoute('/houses/zeitgeist/stacks/Auth.v1/chips/Coreauth%20System');
    await waitFor(() => {
      expect(
        screen.getAllByText('/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I').length,
      ).toBeGreaterThan(0);
    });
    expect(screen.getByText(/2 conflict variants/i)).toBeInTheDocument();
  });

  it('never silently overwrites a Chip with open conflict variants', async () => {
    const client = new DevFixtureHscApiClient();
    await expect(
      client.updateChipIndex({
        houseAlias: 'zeitgeist',
        stackAlias: 'Auth.v1',
        chipAlias: 'Coreauth System',
        expectedRevisionId: 'r-7c41e09',
        indexContent: 'Attempted silent overwrite',
        summary: 'bad overwrite',
      }),
    ).rejects.toThrow(/unresolved conflict variants/i);
  });

  it('displays 32+ concurrent agent sessions and delivery provenance disclaimer', async () => {
    const client = new DevFixtureHscApiClient();
    const sessions = await client.listAgentSessions();
    expect(sessions.length).toBeGreaterThanOrEqual(32);

    renderAtRoute('/agents');
    expect(await screen.findByText('auth-spec-auditor')).toBeInTheDocument();
    expect(screen.getByText(/Delivery vs\. comprehension/i)).toBeInTheDocument();
  });

  it('distinguishes disconnected clients truthfully from connected clients', async () => {
    renderAtRoute('/clients');
    expect(await screen.findByText('thinkpad-jonas-arch')).toBeInTheDocument();
    expect(screen.getAllByText('Disconnected').length).toBeGreaterThan(0);
    expect(screen.getByText(/Offline queue \(2\)/i)).toBeInTheDocument();
  });
});
