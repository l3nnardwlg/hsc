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

    const fromNull = computeLineDiff(null, '');
    expect(fromNull.identical).toBe(true);
    expect(fromNull.lines).toEqual([]);
  });

  it('normalizes CRLF line endings and fast-paths identical large documents', () => {
    const crlf = computeLineDiff('a\r\nb', 'a\nb');
    expect(crlf.identical).toBe(true);
    expect(crlf.stats).toEqual({ additions: 0, deletions: 0, unchanged: 2 });

    const large = Array.from({ length: 600 }, (_, i) => `line-${i}`).join('\n');
    const largeRes = computeLineDiff(large, large);
    expect(largeRes.identical).toBe(true);
    expect(largeRes.stats.unchanged).toBe(600);

    const largeOther = Array.from({ length: 600 }, (_, i) => `other-${i}`).join('\n');
    const fallbackRes = computeLineDiff(large, largeOther);
    expect(fallbackRes.identical).toBe(false);
    expect(fallbackRes.stats).toEqual({ additions: 600, deletions: 600, unchanged: 0 });
  });
});
