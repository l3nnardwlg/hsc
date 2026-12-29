package client

import (
	"context"
	"net/http"
	"net/url"
)

// DiffLine represents a single line in a revision diff returned by the server.
type DiffLine struct {
	Kind string `json:"kind"` // context, added, removed
	Text string `json:"text"`
}

// RevisionDiff is the response of GET /api/v1/revisions/diff.
type RevisionDiff struct {
	FromRevisionID string     `json:"fromRevisionId"`
	ToRevisionID   string     `json:"toRevisionId"`
	Identical      bool       `json:"identical"`
	Lines          []DiffLine `json:"lines"`
}

// RestoreRevision restores a historical revision by committing a new head revision.
func (c *Client) RestoreRevision(ctx context.Context, ref ChipRef, targetRevisionID, expectedCurrentRevisionID string) (Chip, error) {
	var out Chip
	err := c.do(ctx, http.MethodPost, chipPath(ref)+"/restore", map[string]any{
		"targetRevisionId":          targetRevisionID,
		"expectedCurrentRevisionId": expectedCurrentRevisionID,
	}, &out)
	return out, err
}

// UndeleteChip restores a previously soft-deleted chip.
func (c *Client) UndeleteChip(ctx context.Context, ref ChipRef) (Chip, error) {
	var out Chip
	err := c.do(ctx, http.MethodPost, chipPath(ref)+"/undelete", map[string]any{}, &out)
	return out, err
}

// Diff fetches a line-by-line diff between two revision IDs.
func (c *Client) Diff(ctx context.Context, beforeRev, afterRev string) (RevisionDiff, error) {
	q := url.Values{}
	if beforeRev != "" {
		q.Set("before", beforeRev)
	}
	q.Set("after", afterRev)
	var out RevisionDiff
	err := c.do(ctx, http.MethodGet, "/revisions/diff?"+q.Encode(), nil, &out)
	return out, err
}
