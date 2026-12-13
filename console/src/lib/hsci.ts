/**
 * HSCI Storage Architecture Addressing & Validation (RFC-0001 §2 & §4)
 *
 * Canonical Chip Index address:
 *   /H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I
 *
 * Conflict variant address (RFC-0001 §4):
 *   /H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{ClientAHash}/I
 */

export interface ParsedHsciAddress {
  house: string;
  stack?: string;
  chip?: string;
  conflictClientHash?: string;
  hasIndexLeaf: boolean;
}

const SIMPLE_CHIP_ALIAS_RE = /^[A-Za-z0-9._-]+$/;
const RFC_HOUSE_ALIAS_RE = /^[a-z0-9]+$/;
const LEGACY_HYPHEN_HOUSE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RFC_STACK_ALIAS_RE = /^[A-Za-z0-9._]+$/;

/**
 * Normalizes a House alias according to RFC-0001 §2.1:
 * "House-Aliase werden vor der Verwendung kleingeschrieben."
 */
export function normalizeHouseAlias(input: string): string {
  return input.trim().toLowerCase();
}

export interface AliasValidationResult {
  valid: boolean;
  rfcStrict: boolean;
  normalized: string;
  error?: string;
  warning?: string;
}

export function validateHouseAlias(input: string): AliasValidationResult {
  const normalized = normalizeHouseAlias(input);
  if (!normalized) {
    return {
      valid: false,
      rfcStrict: false,
      normalized,
      error: 'House alias is required.',
    };
  }
  if (RFC_HOUSE_ALIAS_RE.test(normalized)) {
    return {
      valid: true,
      rfcStrict: true,
      normalized,
    };
  }
  if (LEGACY_HYPHEN_HOUSE_RE.test(normalized)) {
    return {
      valid: false,
      rfcStrict: false,
      normalized,
      error:
        'RFC-0001 §2 requires strict lowercase ASCII letters and numbers only ([a-z0-9]+), without hyphens.',
    };
  }
  return {
    valid: false,
    rfcStrict: false,
    normalized,
    error: 'House alias must use lowercase ASCII letters and digits ([a-z0-9]+).',
  };
}

export function isRfcCompliantHouseAlias(alias: string): boolean {
  return RFC_HOUSE_ALIAS_RE.test(alias);
}

export function validateStackAlias(input: string): AliasValidationResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return {
      valid: false,
      rfcStrict: false,
      normalized: trimmed,
      error: 'Stack alias is required.',
    };
  }
  if (!RFC_STACK_ALIAS_RE.test(trimmed)) {
    return {
      valid: false,
      rfcStrict: false,
      normalized: trimmed,
      error: 'Stack alias only permits ASCII letters, digits, dots (.), and underscores (_).',
    };
  }
  return {
    valid: true,
    rfcStrict: true,
    normalized: trimmed,
  };
}

export function validateChipAlias(input: string): AliasValidationResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return {
      valid: false,
      rfcStrict: false,
      normalized: trimmed,
      error: 'Chip alias is required.',
    };
  }
  if (trimmed.includes('}') || trimmed.includes('{') || trimmed.includes('\n')) {
    return {
      valid: false,
      rfcStrict: false,
      normalized: trimmed,
      error: 'Chip alias cannot contain braces or line breaks.',
    };
  }
  return {
    valid: true,
    rfcStrict: true,
    normalized: trimmed,
  };
}

/**
 * Formats a Chip segment inside `C{...}`.
 * Quotes aliases containing spaces or special characters as shown in RFC-0001 §2.1:
 * `/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I`
 */
export function formatChipToken(chipAlias: string): string {
  if (SIMPLE_CHIP_ALIAS_RE.test(chipAlias)) {
    return chipAlias;
  }
  const escaped = chipAlias.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${escaped}"`;
}

export function formatHouseAddress(houseAlias: string): string {
  return `/H{${normalizeHouseAlias(houseAlias)}}`;
}

export function formatStackAddress(houseAlias: string, stackAlias: string): string {
  return `/H{${normalizeHouseAlias(houseAlias)}}/S{${stackAlias}}`;
}

export function formatChipAddress(
  houseAlias: string,
  stackAlias: string,
  chipAlias: string,
  options?: { includeIndex?: boolean; conflictClientHash?: string },
): string {
  const includeIndex = options?.includeIndex ?? true;
  const base = `/H{${normalizeHouseAlias(houseAlias)}}/S{${stackAlias}}/C{${formatChipToken(chipAlias)}}`;
  const conflictSuffix = options?.conflictClientHash ? `{${options.conflictClientHash}}` : '';
  const indexLeaf = includeIndex ? '/I' : '';
  return `${base}${conflictSuffix}${indexLeaf}`;
}

/**
 * Formats CLI path matching `infos.md`:
 *   hsc read zeitgeist/auth.v1/decision
 */
export function formatCliReference(
  houseAlias: string,
  stackAlias?: string,
  chipAlias?: string,
): string {
  const h = normalizeHouseAlias(houseAlias);
  if (!stackAlias) return h;
  if (!chipAlias) return `${h}/${stackAlias}`;
  const c = /\s/.test(chipAlias) ? `"${chipAlias.replace(/"/g, '\\"')}"` : chipAlias;
  return `${h}/${stackAlias}/${c}`;
}

const HSCI_PARSE_RE =
  /^\/H\{([^}]+)\}(?:\/S\{([^}]+)\}(?:\/C\{(?:"((?:\\.|[^"\\])*)"|([^}]+))\}(?:\{([^}]+)\})?(\/I)?)?)?$/;

export function parseHsciAddress(address: string): ParsedHsciAddress | null {
  const trimmed = address.trim();
  const match = HSCI_PARSE_RE.exec(trimmed);
  if (!match) return null;

  const [, rawHouse, rawStack, quotedChip, bareChip, conflictHash, indexLeaf] = match;
  if (!rawHouse) return null;

  const unescapedChip =
    quotedChip !== undefined
      ? quotedChip.replace(/\\"/g, '"').replace(/\\\\/g, '\\')
      : bareChip;

  return {
    house: normalizeHouseAlias(rawHouse),
    stack: rawStack || undefined,
    chip: unescapedChip || undefined,
    conflictClientHash: conflictHash || undefined,
    hasIndexLeaf: Boolean(indexLeaf),
  };
}
