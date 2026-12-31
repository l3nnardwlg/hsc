import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';

function ThrowingChild({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error('Boom in view');
  }
  return <div>Healthy view</div>;
}

describe('ErrorBoundary', () => {
  it('catches render errors and recovers on Retry view', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    let shouldThrow = true;

    const { rerender } = render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={shouldThrow} />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Boom in view')).toBeInTheDocument();

    shouldThrow = false;
    rerender(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={shouldThrow} />
      </ErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: /retry view/i }));

    expect(screen.getByText('Healthy view')).toBeInTheDocument();
    consoleError.mockRestore();
  });
});
