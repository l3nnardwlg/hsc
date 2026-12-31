import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Card, PageHeader, SectionHeader } from '../components/ui/Layout';

describe('Layout primitives', () => {
  it('renders PageHeader with eyebrow, title, description, and actions', () => {
    render(
      <PageHeader
        eyebrow="Infrastructure"
        title="Houses"
        description="Top-level knowledge spaces"
        actions={<button type="button">New House</button>}
      />,
    );

    expect(screen.getByText('Infrastructure')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Houses' })).toBeInTheDocument();
    expect(screen.getByText('Top-level knowledge spaces')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New House' })).toBeInTheDocument();
  });

  it('renders SectionHeader and Card', () => {
    render(
      <Card padded>
        <SectionHeader title="Recent Activity" description="Live stream" />
      </Card>,
    );

    expect(screen.getByRole('heading', { level: 2, name: 'Recent Activity' })).toBeInTheDocument();
    expect(screen.getByText('Live stream')).toBeInTheDocument();
  });
});
