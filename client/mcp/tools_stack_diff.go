package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
)

func (b *Bridge) createStack(ctx context.Context, raw json.RawMessage) (Result, error) {
	var a struct {
		House       string `json:"house"`
		Stack       string `json:"stack"`
		ParentStack string `json:"parentStack"`
		Description string `json:"description"`
	}
	if err := Decode(raw, &a); err != nil {
		return Result{}, err
	}
	if strings.TrimSpace(a.House) == "" || strings.TrimSpace(a.Stack) == "" {
		return Errorf("house and stack are required"), nil
	}
	st, err := b.writer().CreateStack(ctx, a.House, a.Stack, a.Description, a.ParentStack)
	if err != nil {
		return Errorf("could not create stack %s/%s: %v", a.House, a.Stack, err), nil
	}
	return Result{Text: fmt.Sprintf("Created stack %s/%s.", a.House, st.Alias)}, nil
}

func (b *Bridge) diffRevisions(ctx context.Context, raw json.RawMessage) (Result, error) {
	var a struct {
		BeforeRevisionID string `json:"beforeRevisionId"`
		AfterRevisionID  string `json:"afterRevisionId"`
	}
	if err := Decode(raw, &a); err != nil {
		return Result{}, err
	}
	if strings.TrimSpace(a.AfterRevisionID) == "" {
		return Errorf("afterRevisionId is required"), nil
	}
	d, err := b.Client.Diff(ctx, a.BeforeRevisionID, a.AfterRevisionID)
	if err != nil {
		return Errorf("could not compute diff: %v", err), nil
	}
	if d.Identical {
		return Result{Text: "No differences."}, nil
	}
	var sb strings.Builder
	for _, line := range d.Lines {
		prefix := " "
		switch line.Kind {
		case "added":
			prefix = "+"
		case "removed":
			prefix = "-"
		}
		fmt.Fprintf(&sb, "%s%s\n", prefix, line.Text)
	}
	return Result{Text: sb.String()}, nil
}
