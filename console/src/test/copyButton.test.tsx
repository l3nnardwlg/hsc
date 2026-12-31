import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CopyButton, CopyCodeRow } from '../components/ui/CopyButton';

describe('CopyButton', () => {
  it('copies value using navigator.clipboard and shows copied state', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(<CopyButton value="/H{zeitgeist}/S{Auth.v1}" label="Copy path" />);

    fireEvent.click(screen.getByRole('button', { name: /copy copy path/i }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('/H{zeitgeist}/S{Auth.v1}');
      expect(screen.getByText('Copied')).toBeInTheDocument();
    });
  });

  it('renders CopyCodeRow with prefix, code, and label', () => {
    render(<CopyCodeRow label="CLI" prefix="$" code="hsc doctor" />);
    expect(screen.getByText('CLI')).toBeInTheDocument();
    expect(screen.getByText('$')).toBeInTheDocument();
    expect(screen.getByText('hsc doctor')).toBeInTheDocument();
  });
});
