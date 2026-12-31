export type DiffLineKind = 'context' | 'added' | 'removed';

export interface DiffLine {
  kind: DiffLineKind;
  oldLineNumber: number | null;
  newLineNumber: number | null;
  text: string;
}

export interface DiffStats {
  additions: number;
  deletions: number;
  unchanged: number;
}

export interface ComputedDiff {
  lines: DiffLine[];
  stats: DiffStats;
  identical: boolean;
}

/**
 * Pure TypeScript LCS line diff engine for Chip Index revision and conflict comparison.
 */
export function computeLineDiff(beforeText: string | null, afterText: string): ComputedDiff {
  const oldLines = beforeText === null || beforeText === '' ? [] : beforeText.split(/\r?\n/);
  const newLines = afterText === '' ? [] : afterText.split(/\r?\n/);

  const m = oldLines.length;
  const n = newLines.length;

  // Fast path for identical content (avoids DP allocation even on large documents)
  if (m === n && oldLines.every((line, idx) => line === newLines[idx])) {
    return {
      lines: oldLines.map((text, idx) => ({
        kind: 'context',
        oldLineNumber: idx + 1,
        newLineNumber: idx + 1,
        text,
      })),
      stats: { additions: 0, deletions: 0, unchanged: m },
      identical: true,
    };
  }

  // Guard against overly large matrices on giant documents while remaining accurate for typical Chips
  if (m * n > 250_000) {
    return computeFallbackLinearDiff(oldLines, newLines);
  }

  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    const row = dp[i]!;
    const nextRow = dp[i + 1]!;
    for (let j = n - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        row[j] = (nextRow[j + 1] ?? 0) + 1;
      } else {
        const down = nextRow[j] ?? 0;
        const right = row[j + 1] ?? 0;
        row[j] = down >= right ? down : right;
      }
    }
  }

  const lines: DiffLine[] = [];
  let additions = 0;
  let deletions = 0;
  let unchanged = 0;

  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      lines.push({
        kind: 'context',
        oldLineNumber: i + 1,
        newLineNumber: j + 1,
        text: oldLines[i] ?? '',
      });
      unchanged++;
      i++;
      j++;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      lines.push({
        kind: 'removed',
        oldLineNumber: i + 1,
        newLineNumber: null,
        text: oldLines[i] ?? '',
      });
      deletions++;
      i++;
    } else {
      lines.push({
        kind: 'added',
        oldLineNumber: null,
        newLineNumber: j + 1,
        text: newLines[j] ?? '',
      });
      additions++;
      j++;
    }
  }

  while (i < m) {
    lines.push({
      kind: 'removed',
      oldLineNumber: i + 1,
      newLineNumber: null,
      text: oldLines[i] ?? '',
    });
    deletions++;
    i++;
  }

  while (j < n) {
    lines.push({
      kind: 'added',
      oldLineNumber: null,
      newLineNumber: j + 1,
      text: newLines[j] ?? '',
    });
    additions++;
    j++;
  }

  return {
    lines,
    stats: { additions, deletions, unchanged },
    identical: additions === 0 && deletions === 0,
  };
}

function computeFallbackLinearDiff(oldLines: string[], newLines: string[]): ComputedDiff {
  const lines: DiffLine[] = [];
  let additions = 0;
  let deletions = 0;

  oldLines.forEach((text, idx) => {
    lines.push({ kind: 'removed', oldLineNumber: idx + 1, newLineNumber: null, text });
    deletions++;
  });
  newLines.forEach((text, idx) => {
    lines.push({ kind: 'added', oldLineNumber: null, newLineNumber: idx + 1, text });
    additions++;
  });

  return {
    lines,
    stats: { additions, deletions, unchanged: 0 },
    identical: false,
  };
}
