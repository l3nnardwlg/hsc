import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatRelativeTime,
  formatShortDate,
  formatUptime,
} from '../lib/format';

describe('format utilities', () => {
  it('formats relative timestamps across ranges', () => {
    const now = Date.parse('2026-12-28T12:00:00Z');
    expect(formatRelativeTime(null, now)).toBe('never');
    expect(formatRelativeTime(undefined, now)).toBe('never');
    expect(formatRelativeTime('not-a-date', now)).toBe('not-a-date');
    expect(formatRelativeTime('2026-12-28T11:59:58Z', now)).toBe('just now');
    expect(formatRelativeTime('2026-12-28T11:59:30Z', now)).toBe('30s ago');
    expect(formatRelativeTime('2026-12-28T11:45:00Z', now)).toBe('15m ago');
    expect(formatRelativeTime('2026-12-28T09:00:00Z', now)).toBe('3h ago');
    expect(formatRelativeTime('2026-12-23T12:00:00Z', now)).toBe('5d ago');
    expect(formatRelativeTime('2026-10-01T08:30:00Z', now)).toBe('2026-10-01 08:30 UTC');
  });

  it('formats short dates safely', () => {
    expect(formatShortDate(null)).toBe('—');
    expect(formatShortDate('invalid')).toBe('invalid');
    expect(formatShortDate('2026-12-28T15:04:05Z')).toBe('2026-12-28 15:04 UTC');
  });

  it('formats byte sizes using IEC binary units', () => {
    expect(formatBytes(-1)).toBe('—');
    expect(formatBytes(Number.NaN)).toBe('—');
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe('—');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KiB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MiB');
    expect(formatBytes(2 * 1024 * 1024 * 1024)).toBe('2.00 GiB');
  });

  it('formats uptime durations', () => {
    expect(formatUptime(null)).toBe('—');
    expect(formatUptime(undefined)).toBe('—');
    expect(formatUptime(Number.NaN)).toBe('—');
    expect(formatUptime(-5)).toBe('—');
    expect(formatUptime(120)).toBe('2m');
    expect(formatUptime(3660)).toBe('1h 1m');
    expect(formatUptime(90060)).toBe('1d 1h 1m');
  });
});
