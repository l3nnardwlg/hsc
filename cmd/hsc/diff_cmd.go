package main

import (
	"context"
	"fmt"
)

func (a *app) diffCmd(ctx context.Context, args []string) error {
	fs := a.flags("diff", "<before-revision> <after-revision> [--json]")
	asJSON := fs.Bool("json", false, "output as JSON")
	pos, err := parse(fs, args, 2, 2)
	if err != nil {
		return err
	}
	cfg, c, err := a.session()
	if err != nil {
		return err
	}
	d, err := c.Diff(ctx, pos[0], pos[1])
	if err != nil {
		return explain(err, cfg)
	}
	if *asJSON {
		return writeJSONOut(a.io.out, d)
	}
	if d.Identical {
		fmt.Fprintln(a.io.out, "No differences.")
		return nil
	}
	for _, line := range d.Lines {
		prefix := " "
		switch line.Kind {
		case "added":
			prefix = "+"
		case "removed":
			prefix = "-"
		}
		fmt.Fprintf(a.io.out, "%s%s\n", prefix, line.Text)
	}
	return nil
}
