import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ShortcutsModal } from '../components/shell/ShortcutsModal';

describe('ShortcutsModal', () => {
  it('renders global and navigation shortcuts when open', () => {
    const onClose = vi.fn();
    render(<ShortcutsModal open onClose={onClose} />);

    expect(screen.getByText('Keyboard shortcuts')).toBeInTheDocument();
    expect(screen.getByText('Go to Overview')).toBeInTheDocument();
    expect(screen.getByText('Go to Houses')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
