package mcp

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/l3nnardwlg/hsc/client"
)

func (b *Bridge) deleteChip(ctx context.Context, raw json.RawMessage) (Result, error) {
	var a struct {
		Address string `json:"address"`
		Summary string `json:"summary"`
	}
	if err := Decode(raw, &a); err != nil {
		return Result{}, err
	}
	ref, err := client.ParseChipRef(a.Address)
	if err != nil {
		return Errorf("%v", err), nil
	}
	if err := b.writer().DeleteChip(ctx, ref, a.Summary); err != nil {
		return Errorf("could not delete %s: %v", ref, err), nil
	}
	if b.Cache != nil {
		_ = b.Cache.DeleteChip(ctx, ref)
	}
	return Result{Text: fmt.Sprintf("Soft-deleted %s.", ref)}, nil
}
