package main

import (
	"context"
	"fmt"
)

func (a *app) houseCmd(ctx context.Context, args []string) error {
	if len(args) == 0 {
		return usagef("usage: hsc house <create|edit|delete> ...")
	}
	switch args[0] {
	case "create":
		fs := a.flags("house create", "<alias> [--description <text>] [--stack <initial>]")
		desc := fs.String("description", "", "short description of the house")
		stack := fs.String("stack", "Core.v1", "initial stack alias")
		pos, err := parse(fs, args[1:], 1, 1)
		if err != nil {
			return err
		}
		cfg, c, err := a.session()
		if err != nil {
			return err
		}
		h, err := c.CreateHouse(ctx, pos[0], *desc, *stack)
		if err != nil {
			return explain(err, cfg)
		}
		fmt.Fprintf(a.io.out, "Created house %s (default stack %s).\n", h.Alias, h.DefaultStack)
		return nil

	case "edit":
		fs := a.flags("house edit", "<alias> --description <text>")
		desc := fs.String("description", "", "new house description")
		pos, err := parse(fs, args[1:], 1, 1)
		if err != nil {
			return err
		}
		if *desc == "" {
			return usagef("--description is required")
		}
		cfg, c, err := a.session()
		if err != nil {
			return err
		}
		h, err := c.UpdateHouseDescription(ctx, pos[0], *desc)
		if err != nil {
			return explain(err, cfg)
		}
		fmt.Fprintf(a.io.out, "Updated house %s.\n", h.Alias)
		return nil

	case "delete":
		fs := a.flags("house delete", "<alias>")
		pos, err := parse(fs, args[1:], 1, 1)
		if err != nil {
			return err
		}
		cfg, c, err := a.session()
		if err != nil {
			return err
		}
		if err := c.DeleteHouse(ctx, pos[0]); err != nil {
			return explain(err, cfg)
		}
		fmt.Fprintf(a.io.out, "Deleted house %s.\n", pos[0])
		return nil
	}
	return usagef("unknown subcommand %q (use create, edit, or delete)", args[0])
}
