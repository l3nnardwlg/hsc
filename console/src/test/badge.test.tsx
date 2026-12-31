import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Badge, StatusDot } from '../components/ui/Badge';

describe('Badge and StatusDot', () => {
  it('renders Badge with title and variant styling', () => {
    render(
      <Badge variant="success" title="Synced">
        Online
      </Badge>,
    );
    const badge = screen.getByText('Online');
    expect(badge).toHaveAttribute('title', 'Synced');
    expect(badge.className).toContain('text-status-success');
  });

  it('renders StatusDot with optional label', () => {
    render(<StatusDot tone="warning" label="Degraded" />);
    expect(screen.getByText('Degraded')).toBeInTheDocument();
  });
});
