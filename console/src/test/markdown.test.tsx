import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarkdownView } from '../components/ui/MarkdownView';

describe('MarkdownView', () => {
  it('renders safe links with target="_blank" and rel="noopener noreferrer"', () => {
    render(<MarkdownView content="[Docs](https://example.com/docs)" />);
    const link = screen.getByRole('link', { name: 'Docs' });
    expect(link).toHaveAttribute('href', 'https://example.com/docs');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('strips dangerous javascript: and data: link schemes', () => {
    render(
      <MarkdownView
        content={'[Click](javascript:alert(1)) and [Data](data:text/html,hi) and [Ctrl](java\u0000script:alert(2))'}
      />,
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('Click')).toBeInTheDocument();
    expect(screen.getByText('Data')).toBeInTheDocument();
  });

  it('renders GFM tables and code blocks', () => {
    render(
      <MarkdownView
        content={'| Key | Val |\n| --- | --- |\n| a | 1 |\n\n```ts\nconst x = 1;\n```'}
      />,
    );
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('const x = 1;')).toBeInTheDocument();
  });
});
