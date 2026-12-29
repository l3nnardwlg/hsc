package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
)

func (a *app) exportCmd(ctx context.Context, args []string) error {
	fs := a.flags("export", "<house> [--out <file.json>]")
	outPath := fs.String("out", "", "write snapshot to file instead of stdout")
	pos, err := parse(fs, args, 1, 1)
	if err != nil {
		return err
	}
	cfg, c, err := a.session()
	if err != nil {
		return err
	}
	raw, err := c.ExportHouse(ctx, pos[0])
	if err != nil {
		return explain(err, cfg)
	}
	var pretty any
	if json.Unmarshal(raw, &pretty) == nil {
		if b, err := json.MarshalIndent(pretty, "", "  "); err == nil {
			raw = append(b, '\n')
		}
	}
	if *outPath != "" {
		if err := os.WriteFile(*outPath, raw, 0o644); err != nil {
			return err
		}
		fmt.Fprintf(a.io.out, "Exported house %s to %s (%d bytes).\n", pos[0], *outPath, len(raw))
		return nil
	}
	_, err = a.io.out.Write(raw)
	return err
}

func (a *app) importCmd(ctx context.Context, args []string) error {
	fs := a.flags("import", "<target-house> <snapshot.json>")
	pos, err := parse(fs, args, 2, 2)
	if err != nil {
		return err
	}
	raw, err := os.ReadFile(pos[1])
	if err != nil {
		return err
	}
	cfg, c, err := a.session()
	if err != nil {
		return err
	}
	res, err := c.ImportHouse(ctx, pos[0], json.RawMessage(raw))
	if err != nil {
		return explain(err, cfg)
	}
	fmt.Fprintf(a.io.out, "Imported into %s: %d stack(s) created, %d chip(s) created, %d updated, %d skipped.\n",
		res.HouseAlias, res.StacksCreated, res.ChipsCreated, res.ChipsUpdated, res.ChipsSkipped)
	return nil
}
