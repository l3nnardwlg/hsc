package main

import (
	"context"
	"fmt"

	"github.com/l3nnardwlg/hsc/client"
)

func (a *app) restoreCmd(ctx context.Context, args []string) error {
	fs := a.flags("restore", "<house/stack/chip> <revision-id>")
	pos, err := parse(fs, args, 2, 2)
	if err != nil {
		return err
	}
	ref, err := client.ParseChipRef(pos[0])
	if err != nil {
		return usagef("%v", err)
	}
	cfg, c, err := a.session()
	if err != nil {
		return err
	}
	cur, err := c.Chip(ctx, ref)
	if err != nil {
		return explain(err, cfg)
	}
	ch, err := c.RestoreRevision(ctx, ref, pos[1], cur.CurrentRevisionID)
	if err != nil {
		return explain(err, cfg)
	}
	a.remember(ctx, ch)
	fmt.Fprintf(a.io.out, "Restored %s to content of %s (new head revision %s).\n", ref, pos[1], ch.CurrentRevisionID)
	return nil
}

func (a *app) undeleteCmd(ctx context.Context, args []string) error {
	fs := a.flags("undelete", "<house/stack/chip>")
	pos, err := parse(fs, args, 1, 1)
	if err != nil {
		return err
	}
	ref, err := client.ParseChipRef(pos[0])
	if err != nil {
		return usagef("%v", err)
	}
	cfg, c, err := a.session()
	if err != nil {
		return err
	}
	ch, err := c.UndeleteChip(ctx, ref)
	if err != nil {
		return explain(err, cfg)
	}
	a.remember(ctx, ch)
	fmt.Fprintf(a.io.out, "Undeleted %s (revision %s).\n", ref, ch.CurrentRevisionID)
	return nil
}
