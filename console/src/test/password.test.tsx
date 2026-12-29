import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiProvider } from '../state/ApiContext';
import { SettingsPasswordCard } from '../views/SettingsPasswordCard';

describe('SettingsPasswordCard', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('validates password length and confirmation mismatch before submitting', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ApiProvider>
          <SettingsPasswordCard />
        </ApiProvider>
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByLabelText(/Current password/i), { target: { value: 'OldPass123!' } });
    fireEvent.change(screen.getByLabelText(/^New password/i), { target: { value: 'short' } });
    fireEvent.change(screen.getByLabelText(/Confirm new password/i), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: /Update Password/i }));

    expect(screen.getByText(/at least 8 characters/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^New password/i), { target: { value: 'ValidPass123!' } });
    fireEvent.change(screen.getByLabelText(/Confirm new password/i), { target: { value: 'Mismatch123!' } });
    fireEvent.click(screen.getByRole('button', { name: /Update Password/i }));

    expect(screen.getByText(/do not match/i)).toBeInTheDocument();
  });
});
