import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CopyButton } from '../components/ui/CopyButton';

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
});
