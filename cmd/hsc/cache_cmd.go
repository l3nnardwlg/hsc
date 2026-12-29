package main

import (
	"context"
	"fmt"
)

func (a *app) cacheCmd(ctx context.Context, args []string) error {
	if len(args) == 0 {
		return usagef("usage: hsc cache <stats|clear>")
	}
	switch args[0] {
	case "stats":
		fs := a.flags("cache stats", "[--json]")
		asJSON := fs.Bool("json", false, "output as JSON")
		if _, err := parse(fs, args[1:], 0, 0); err != nil {
			return err
		}
		cache, err := a.openCache()
		if err != nil {
			return err
		}
		defer cache.Close()
		st, err := cache.Stats(ctx)
		if err != nil {
			return err
		}
		if *asJSON {
			return writeJSONOut(a.io.out, st)
		}
		last := st.LastSync
		if last == "" {
			last = "never"
		}
		fmt.Fprintf(a.io.out, "Chips:     %d\nStacks:    %d\nLast sync: %s\n", st.Chips, st.Stacks, last)
		return nil

	case "clear":
		fs := a.flags("cache clear", "")
		if _, err := parse(fs, args[1:], 0, 0); err != nil {
			return err
		}
		cache, err := a.openCache()
		if err != nil {
			return err
		}
		defer cache.Close()
		if err := cache.Clear(ctx); err != nil {
			return err
		}
		fmt.Fprintln(a.io.out, "Local cache cleared.")
		return nil
	}
	return usagef("unknown subcommand %q (use stats or clear)", args[0])
}
