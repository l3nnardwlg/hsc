import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ToastProvider, useToast } from '../components/ui/Toast';

function ToastTrigger() {
  const { pushToast } = useToast();
  return (
    <button type="button" onClick={() => pushToast('success', 'Saved changes', 'All synced')}>
      Trigger
    </button>
  );
}

describe('ToastProvider', () => {
  it('displays and dismisses toast notifications', () => {
    render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByText('Trigger'));
    expect(screen.getByText('Saved changes')).toBeInTheDocument();
    expect(screen.getByText('All synced')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Dismiss notification'));
    expect(screen.queryByText('Saved changes')).not.toBeInTheDocument();
  });
});
