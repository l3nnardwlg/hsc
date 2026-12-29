import { describe, expect, it } from 'vitest';
import { computeLineDiff } from '../lib/diff';

describe('computeLineDiff', () => {
  it('identifies identical texts without spurious diff lines', () => {
    const res = computeLineDiff('alpha\nbeta', 'alpha\nbeta');
    expect(res.identical).toBe(true);
    expect(res.stats).toEqual({ additions: 0, deletions: 0, unchanged: 2 });
  });

  it('computes additions, removals, and context lines accurately', () => {
    const res = computeLineDiff('line 1\nold line\nline 3', 'line 1\nnew line\nline 3');
    expect(res.identical).toBe(false);
    expect(res.stats).toEqual({ additions: 1, deletions: 1, unchanged: 2 });
    expect(res.lines.map((l) => l.kind)).toEqual(['context', 'removed', 'added', 'context']);
  });

  it('handles empty inputs and full additions/deletions cleanly', () => {
    const fromEmpty = computeLineDiff('', 'first\nsecond');
    expect(fromEmpty.identical).toBe(false);
    expect(fromEmpty.stats.additions).toBeGreaterThanOrEqual(2);

    const toEmpty = computeLineDiff('only line', '');
    expect(toEmpty.identical).toBe(false);
    expect(toEmpty.stats.deletions).toBeGreaterThanOrEqual(1);
  });
});
