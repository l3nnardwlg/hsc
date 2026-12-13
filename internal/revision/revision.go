package revision

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
	"sync/atomic"
)

var revSeq atomic.Uint64

// NewID generates a collision-resistant, human-readable revision identifier (`r-<hex>`).
func NewID() string {
	var b [4]byte
	_, _ = rand.Read(b[:])
	seq := revSeq.Add(1)
	return fmt.Sprintf("r-%04x%s", uint16(seq&0xffff), hex.EncodeToString(b[:3]))
}

// ContentHash computes the lowercase hex SHA-256 digest of a Chip Index payload.
func ContentHash(content string) string {
	sum := sha256.Sum256([]byte(content))
	return hex.EncodeToString(sum[:])
}

// DiffLine represents a single line in a computed revision diff.
type DiffLine struct {
	Kind          string `json:"kind"` // context, added, removed
	OldLineNumber *int   `json:"oldLineNumber"`
	NewLineNumber *int   `json:"newLineNumber"`
	Text          string `json:"text"`
}

// DiffStats summarizes line additions, deletions, and unchanged context lines.
type DiffStats struct {
	Additions int `json:"additions"`
	Deletions int `json:"deletions"`
	Unchanged int `json:"unchanged"`
}

// ComputedDiff holds the line-level comparison between two revisions.
type ComputedDiff struct {
	Lines     []DiffLine `json:"lines"`
	Stats     DiffStats  `json:"stats"`
	Identical bool       `json:"identical"`
}

func splitLines(s string) []string {
	if s == "" {
		return nil
	}
	normalized := strings.ReplaceAll(s, "\r\n", "\n")
	return strings.Split(normalized, "\n")
}

// ComputeDiff computes an LCS line diff between before and after Chip Index texts.
func ComputeDiff(before *string, after string) ComputedDiff {
	var oldLines []string
	if before != nil {
		oldLines = splitLines(*before)
	}
	newLines := splitLines(after)

	m := len(oldLines)
	n := len(newLines)

	if m*n > 250_000 {
		var lines []DiffLine
		for i, t := range oldLines {
			ln := i + 1
			lines = append(lines, DiffLine{Kind: "removed", OldLineNumber: &ln, Text: t})
		}
		for j, t := range newLines {
			ln := j + 1
			lines = append(lines, DiffLine{Kind: "added", NewLineNumber: &ln, Text: t})
		}
		return ComputedDiff{
			Lines:     lines,
			Stats:     DiffStats{Additions: n, Deletions: m},
			Identical: m == 0 && n == 0,
		}
	}

	dp := make([][]int, m+1)
	for i := range dp {
		dp[i] = make([]int, n+1)
	}
	for i := m - 1; i >= 0; i-- {
		for j := n - 1; j >= 0; j-- {
			if oldLines[i] == newLines[j] {
				dp[i][j] = dp[i+1][j+1] + 1
			} else if dp[i+1][j] >= dp[i][j+1] {
				dp[i][j] = dp[i+1][j]
			} else {
				dp[i][j] = dp[i][j+1]
			}
		}
	}

	lines := make([]DiffLine, 0, m+n)
	var stats DiffStats
	i, j := 0, 0
	for i < m && j < n {
		if oldLines[i] == newLines[j] {
			ol, nl := i+1, j+1
			lines = append(lines, DiffLine{Kind: "context", OldLineNumber: &ol, NewLineNumber: &nl, Text: oldLines[i]})
			stats.Unchanged++
			i++
			j++
		} else if dp[i+1][j] >= dp[i][j+1] {
			ol := i + 1
			lines = append(lines, DiffLine{Kind: "removed", OldLineNumber: &ol, Text: oldLines[i]})
			stats.Deletions++
			i++
		} else {
			nl := j + 1
			lines = append(lines, DiffLine{Kind: "added", NewLineNumber: &nl, Text: newLines[j]})
			stats.Additions++
			j++
		}
	}
	for i < m {
		ol := i + 1
		lines = append(lines, DiffLine{Kind: "removed", OldLineNumber: &ol, Text: oldLines[i]})
		stats.Deletions++
		i++
	}
	for j < n {
		nl := j + 1
		lines = append(lines, DiffLine{Kind: "added", NewLineNumber: &nl, Text: newLines[j]})
		stats.Additions++
		j++
	}

	return ComputedDiff{
		Lines:     lines,
		Stats:     stats,
		Identical: stats.Additions == 0 && stats.Deletions == 0,
	}
}
