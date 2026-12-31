import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DiffViewer } from '../components/ui/DiffViewer';

describe('DiffViewer', () => {
  it('renders unified diff by default and switches to split view', () => {
    render(
      <DiffViewer
        beforeText={'line 1\nold'}
        afterText={'line 1\nnew'}
        beforeLabel="v1"
        afterLabel="v2"
      />,
    );

    expect(screen.getByText('+1')).toBeInTheDocument();
    expect(screen.getByText('-1')).toBeInTheDocument();
    expect(screen.getByText('old')).toBeInTheDocument();
    expect(screen.getByText('new')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Split' }));
    expect(screen.getAllByText('line 1').length).toBeGreaterThanOrEqual(2);
  });

  it('shows identical message when before and after match', () => {
    render(<DiffViewer beforeText="same" afterText="same" beforeLabel="A" afterLabel="B" />);
    expect(screen.getByText('No content differences between A and B.')).toBeInTheDocument();
  });

  it('handles null beforeText as pure additions', () => {
    render(<DiffViewer beforeText={null} afterText={'first\nsecond'} />);
    expect(screen.getByText('+2')).toBeInTheDocument();
    expect(screen.getByText('-0')).toBeInTheDocument();
    expect(screen.getByText('first')).toBeInTheDocument();
    expect(screen.getByText('second')).toBeInTheDocument();
  });
});
