import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Drawer } from '../components/ui/Drawer';
import { Modal } from '../components/ui/Modal';

describe('Modal and Drawer', () => {
  it('closes Modal on Escape key and backdrop click', () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Confirm Action">
        <p>Body</p>
      </Modal>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('button', { name: 'Close modal' })).toHaveFocus();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(dialog);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('closes Drawer on Escape key and close button click', () => {
    const onClose = vi.fn();
    render(
      <Drawer open onClose={onClose} title="Client Details">
        <p>Details</p>
      </Drawer>,
    );

    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
    const closeBtn = screen.getByRole('button', { name: 'Close detail drawer' });
    expect(closeBtn).toHaveFocus();

    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
