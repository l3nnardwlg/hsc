import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HscApiError } from '../api/contract';
import { ApiErrorBanner } from '../components/ui/ApiErrorBanner';

describe('ApiErrorBanner', () => {
  it('renders offline heading and metadata for offline HscApiError', () => {
    const onRetry = vi.fn();
    const err = new HscApiError({
      message: 'Failed to fetch',
      status: 0,
      code: 'NETWORK_ERROR',
      endpoint: '/api/v1/status',
      isOffline: true,
    });

    render(<ApiErrorBanner error={err} onRetry={onRetry} />);

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Self-hosted HSC server is unreachable')).toBeInTheDocument();
    expect(screen.getByText('code: NETWORK_ERROR')).toBeInTheDocument();
    expect(screen.getByText('endpoint: /api/v1/status')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /retry connection/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders fallback message for non-HscApiError values', () => {
    render(<ApiErrorBanner error={new Error('Unexpected failure')} />);
    expect(screen.getByText('Backend API request failed')).toBeInTheDocument();
    expect(screen.getByText('Unexpected failure')).toBeInTheDocument();
  });
});
