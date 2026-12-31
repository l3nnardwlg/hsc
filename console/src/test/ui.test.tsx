import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../components/ui/Button';
import { Input, SearchInput, Select, Textarea } from '../components/ui/Field';

describe('UI primitives', () => {
  it('renders Button with default type="button" and handles clicks', () => {
    const onClick = vi.fn();
    render(
      <Button variant="primary" onClick={onClick}>
        Save
      </Button>,
    );
    const btn = screen.getByRole('button', { name: 'Save' });
    expect(btn).toHaveAttribute('type', 'button');
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('applies monospace class when Input mono prop is set', () => {
    render(<Input mono placeholder="HSCI" />);
    expect(screen.getByPlaceholderText('HSCI')).toHaveClass('font-mono');
  });

  it('shows clear button in SearchInput when value is non-empty', () => {
    const onClear = vi.fn();
    render(<SearchInput value="zeitgeist" onChange={() => {}} onClear={onClear} />);
    const clearBtn = screen.getByRole('button', { name: /clear/i });
    fireEvent.click(clearBtn);
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('applies monospace class to Select and Textarea when mono is set', () => {
    render(
      <>
        <Select mono aria-label="Scope">
          <option value="read">read</option>
        </Select>
        <Textarea mono placeholder="Content" />
      </>,
    );
    expect(screen.getByLabelText('Scope')).toHaveClass('font-mono');
    expect(screen.getByPlaceholderText('Content')).toHaveClass('font-mono');
  });
});
