import { describe, expect, it } from 'vitest';
import {
  formatChipAddress,
  formatCliReference,
  isRfcCompliantHouseAlias,
  normalizeHouseAlias,
  parseHsciAddress,
  validateChipAlias,
  validateHouseAlias,
  validateStackAlias,
} from '../lib/hsci';

describe('HSCI addressing & RFC-0001 validation', () => {
  it('formats canonical HSCI address with quoted Chip alias containing spaces', () => {
    expect(formatChipAddress('Zeitgeist', 'Auth.v1', 'Coreauth System')).toBe(
      '/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I',
    );
  });

  it('formats sibling conflict variant address with ClientHash (RFC-0001 §4)', () => {
    expect(
      formatChipAddress('zeitgeist', 'Auth.v1', 'Coreauth System', {
        conflictClientHash: 'ClientAHash',
      }),
    ).toBe('/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{ClientAHash}/I');
  });

  it('parses canonical and conflict HSCI addresses accurately', () => {
    const canonical = parseHsciAddress('/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I');
    expect(canonical).toEqual({
      house: 'zeitgeist',
      stack: 'Auth.v1',
      chip: 'Coreauth System',
      conflictClientHash: undefined,
      hasIndexLeaf: true,
    });

    const conflict = parseHsciAddress(
      '/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{c7a91f}/I',
    );
    expect(conflict).toEqual({
      house: 'zeitgeist',
      stack: 'Auth.v1',
      chip: 'Coreauth System',
      conflictClientHash: 'c7a91f',
      hasIndexLeaf: true,
    });
  });

  it('enforces lowercase ASCII alphanumeric validation on new House creation (RFC-0001 §2)', () => {
    expect(normalizeHouseAlias('ZeitGeist')).toBe('zeitgeist');
    expect(validateHouseAlias('zeitgeist2').valid).toBe(true);
    expect(validateHouseAlias('music-hall').valid).toBe(false);
  });

  it('preserves Stack case and permits dots and underscores', () => {
    const valid = validateStackAlias('Auth.v1_rc');
    expect(valid.valid).toBe(true);
    expect(valid.normalized).toBe('Auth.v1_rc');
    expect(validateStackAlias('Auth/v1').valid).toBe(false);
  });

  it('formats CLI references matching infos.md', () => {
    expect(formatCliReference('zeitgeist', 'auth.v1', 'decision')).toBe(
      'zeitgeist/auth.v1/decision',
    );
  });

  it('rejects empty or malformed HSCI addresses safely', () => {
    expect(parseHsciAddress('')).toBeNull();
    expect(parseHsciAddress('not-an-hsci-path')).toBeNull();
    expect(validateHouseAlias('').valid).toBe(false);
    expect(validateStackAlias('').valid).toBe(false);
  });

  it('validates Chip aliases and RFC-strict House aliases', () => {
    expect(validateChipAlias('Coreauth System').valid).toBe(true);
    expect(validateChipAlias('').valid).toBe(false);
    expect(validateChipAlias('bad{chip}').valid).toBe(false);
    expect(validateChipAlias('bad\nchip').valid).toBe(false);
    expect(isRfcCompliantHouseAlias('zeitgeist')).toBe(true);
    expect(isRfcCompliantHouseAlias('zeit-geist')).toBe(false);
  });

  it('parses addresses without trailing /I leaf', () => {
    const parsed = parseHsciAddress('/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}');
    expect(parsed).toEqual({
      house: 'zeitgeist',
      stack: 'Auth.v1',
      chip: 'Coreauth System',
      conflictClientHash: undefined,
      hasIndexLeaf: false,
    });
  });
});
