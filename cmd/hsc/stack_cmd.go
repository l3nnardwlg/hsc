package main

import (
	"context"
	"fmt"

	"github.com/l3nnardwlg/hsc/client"
)

func (a *app) stackCmd(ctx context.Context, args []string) error {
	if len(args) == 0 {
		return usagef("usage: hsc stack <create|edit|delete> <house/stack> ...")
	}
	switch args[0] {
	case "create":
		fs := a.flags("stack create", "<house/stack> [--parent <parentStack>] [--description <text>]")
		parent := fs.String("parent", "", "optional parent stack alias to inherit from")
		desc := fs.String("description", "", "stack description")
		pos, err := parse(fs, args[1:], 1, 1)
		if err != nil {
			return err
		}
		ref, err := client.ParseStackRef(pos[0])
		if err != nil {
			return usagef("%v", err)
		}
		cfg, c, err := a.session()
		if err != nil {
			return err
		}
		st, err := c.CreateStack(ctx, ref.House, ref.Stack, *desc, *parent)
		if err != nil {
			return explain(err, cfg)
		}
		fmt.Fprintf(a.io.out, "Created stack %s/%s.\n", ref.House, st.Alias)
		return nil

	case "edit":
		fs := a.flags("stack edit", "<house/stack> --description <text>")
		desc := fs.String("description", "", "new stack description")
		pos, err := parse(fs, args[1:], 1, 1)
		if err != nil {
			return err
		}
		if *desc == "" {
			return usagef("--description is required")
		}
		ref, err := client.ParseStackRef(pos[0])
		if err != nil {
			return usagef("%v", err)
		}
		cfg, c, err := a.session()
		if err != nil {
			return err
		}
		if _, err := c.UpdateStackDescription(ctx, ref, *desc); err != nil {
			return explain(err, cfg)
		}
		fmt.Fprintf(a.io.out, "Updated stack %s.\n", ref)
		return nil

	case "delete":
		fs := a.flags("stack delete", "<house/stack>")
		pos, err := parse(fs, args[1:], 1, 1)
		if err != nil {
			return err
		}
		ref, err := client.ParseStackRef(pos[0])
		if err != nil {
			return usagef("%v", err)
		}
		cfg, c, err := a.session()
		if err != nil {
			return err
		}
		if err := c.DeleteStack(ctx, ref); err != nil {
			return explain(err, cfg)
		}
		fmt.Fprintf(a.io.out, "Deleted stack %s.\n", ref)
		return nil
	}
	return usagef("unknown subcommand %q (use create, edit, or delete)", args[0])
}
