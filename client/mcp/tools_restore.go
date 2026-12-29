package mcp

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/l3nnardwlg/hsc/client"
)

func (b *Bridge) restoreRevision(ctx context.Context, raw json.RawMessage) (Result, error) {
	var a struct {
		Address          string `json:"address"`
		TargetRevisionID string `json:"targetRevisionId"`
	}
	if err := Decode(raw, &a); err != nil {
		return Result{}, err
	}
	ref, err := client.ParseChipRef(a.Address)
	if err != nil {
		return Errorf("%v", err), nil
	}
	if a.TargetRevisionID == "" {
		return Errorf("targetRevisionId is required"), nil
	}
	cur, err := b.Client.Chip(ctx, ref)
	if err != nil {
		return Errorf("could not read current chip %s: %v", ref, err), nil
	}
	ch, err := b.writer().RestoreRevision(ctx, ref, a.TargetRevisionID, cur.CurrentRevisionID)
	if err != nil {
		return Errorf("could not restore %s: %v", ref, err), nil
	}
	b.remember(ctx, ch)
	return Result{Text: fmt.Sprintf("Restored %s to content of %s (new revision %s).", ref, a.TargetRevisionID, ch.CurrentRevisionID)}, nil
}
