package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"os"
	"strings"

	"github.com/l3nnardwlg/hsc/client"
)

func (a *app) connect(ctx context.Context, args []string) error {
	fs := a.flags("connect", "[--server <url>] [--name <device>] [--auth-key <key> | --user <handle>] [--no-browser]")
	server := fs.String("server", "", "HSC server address, e.g. https://hsc.example.com")
	name := fs.String("name", "", "name for this device (default: hostname)")
	authKey := fs.String("auth-key", "", "registration key for headless setup (create one in the console under Access)")
	user := fs.String("user", "", "sign in with this handle or e-mail instead of the browser; the password is read from $HSC_PASSWORD or stdin")
	noBrowser := fs.Bool("no-browser", false, "print the approval link instead of opening it")
	if _, err := parse(fs, args, 0, 0); err != nil {
		return err
	}
	if *authKey != "" && *user != "" {
		return usagef("use either --auth-key or --user, not both")
	}

	cfg, err := client.LoadConfig(a.dir)
	if err != nil {
		return err
	}
	if *server != "" {
		cfg.Server = *server
	}
	if cfg.Server == "" {
		return usagef("no server given. Use: hsc connect --server https://hsc.example.com")
	}
	base, err := client.NormalizeServerURL(cfg.Server)
	if err != nil {
		return usagef("%v", err)
	}
	// Switching servers must not keep a token that belongs to the old one.
	if cfg.Server != "" && base != cfg.Server {
		cfg.ClientToken, cfg.ClientID, cfg.ClientHash, cfg.Identity = "", "", "", ""
	}
	cfg.Server = base
	c := client.New(base, "")
	if a.pollInterval > 0 {
		c.PollInterval = a.pollInterval
	}

	st, err := c.Status(ctx)
	if err != nil {
		return unreachable(base, err)
	}
	if st.OnboardingRequired {
		return fmt.Errorf("%s has not been set up yet. Open it in a browser and create the administrator account first", base)
	}

	// Already connected with a token that still works: nothing to do.
	if cfg.Connected() {
		if me, err := client.New(base, cfg.ClientToken).Me(ctx); err == nil {
			fmt.Fprintf(a.io.out, "Already connected to %s as %s (%s). Run `hsc logout` first to connect a different identity.\n",
				st.InstanceName, me.Handle, cfg.Name)
			return nil
		}
	}

	dev := client.LocalDeviceInfo(*name)
	fmt.Fprintf(a.io.out, "Connecting to %s (%s)\n", st.InstanceName, base)

	var creds client.Credentials
	switch {
	case *authKey != "":
		creds, err = c.RegisterWithKey(ctx, *authKey, dev)
	case *user != "":
		pw, perr := a.readPassword()
		if perr != nil {
			return perr
		}
		creds, err = c.LoginWithPassword(ctx, *user, pw, dev)
	default:
		creds, err = a.deviceLogin(ctx, c, dev, !*noBrowser)
	}
	if err != nil {
		return explainConnect(err)
	}

	cfg = creds.Apply(cfg)
	if err := cfg.Save(a.dir); err != nil {
		return fmt.Errorf("connected, but could not save the credentials to %s: %w", a.dir, err)
	}
	fmt.Fprintf(a.io.out, "\nConnected as %s. This device is %q (#%s).\n", cfg.Identity, cfg.Name, cfg.ClientHash)
	fmt.Fprintln(a.io.out, "Next: `hsc houses` to see what you can access, or `hsc watch <house>/<stack>` to start syncing.")
	return nil
}

func (a *app) deviceLogin(ctx context.Context, c *client.Client, dev client.DeviceInfo, open bool) (client.Credentials, error) {
	flow, err := c.StartDeviceFlow(ctx, dev)
	if err != nil {
		return client.Credentials{}, err
	}
	link := flow.VerificationURIComplete
	if link == "" {
		link = flow.VerificationURI
	}
	fmt.Fprintf(a.io.out, "\nApprove this device in your browser:\n\n    %s\n\nConfirm that the code shown there is:\n\n    %s\n\n", link, flow.UserCode)
	if open && a.openBrowser != nil {
		if err := a.openBrowser(link); err != nil {
			fmt.Fprintln(a.io.out, "(Could not open a browser here. Open the link above on any device.)")
		}
	}
	fmt.Fprintln(a.io.out, "Waiting for approval... (Ctrl-C to cancel)")
	return c.Wait(ctx, flow)
}

// readPassword takes the password from $HSC_PASSWORD or the first line of stdin. It is never a
// flag, because flags show up in process listings and shell history.
func (a *app) readPassword() (string, error) {
	if pw := os.Getenv("HSC_PASSWORD"); pw != "" {
		return pw, nil
	}
	if a.io.in == nil {
		return "", usagef("set $HSC_PASSWORD or pipe the password on stdin")
	}
	line, err := bufio.NewReader(a.io.in).ReadString('\n')
	pw := strings.TrimRight(line, "\r\n")
	if pw == "" {
		if err != nil {
			return "", usagef("no password given: set $HSC_PASSWORD or pipe it on stdin")
		}
		return "", usagef("the password is empty")
	}
	return pw, nil
}

func unreachable(base string, err error) error {
	var ae *client.APIError
	if errors.As(err, &ae) {
		return fmt.Errorf("%s answered, but it does not look like an HSC server (HTTP %d: %s)", base, ae.Status, ae.Message)
	}
	hint := ""
	if strings.HasPrefix(base, "https://") {
		hint = " (if the server has no TLS, use http:// explicitly)"
	}
	return fmt.Errorf("cannot reach %s%s: %w", base, hint, err)
}

func explainConnect(err error) error {
	var ae *client.APIError
	if errors.As(err, &ae) {
		switch ae.Code {
		case "INVALID_REGISTRATION_KEY":
			return errors.New("that registration key is invalid, expired, revoked or already used")
		case "INVALID_CREDENTIALS":
			return errors.New("wrong handle/e-mail or password")
		case "ONBOARDING_REQUIRED":
			return errors.New(ae.Message)
		}
	}
	return err
}

func (a *app) logout(ctx context.Context, args []string) error {
	fs := a.flags("logout", "[--revoke]")
	revoke := fs.Bool("revoke", false, "also delete this device on the server (requires an administrator token)")
	if _, err := parse(fs, args, 0, 0); err != nil {
		return err
	}
	cfg, err := client.LoadConfig(a.dir)
	if err != nil {
		return err
	}
	if !cfg.Connected() {
		fmt.Fprintln(a.io.out, "Not connected.")
		return nil
	}
	if *revoke {
		if err := client.New(cfg.Server, cfg.ClientToken).Revoke(ctx, cfg.ClientID); err != nil {
			// Do not strand the user with a token they asked to remove.
			fmt.Fprintf(a.io.err, "Could not revoke this device on the server: %v\n", err)
			fmt.Fprintln(a.io.err, "An administrator can remove it under Clients in the console. Removing the local credentials anyway.")
		}
	}
	if err := client.ClearCredentials(a.dir); err != nil {
		return err
	}
	fmt.Fprintf(a.io.out, "Signed out of %s. The server address and local cache were kept.\n", cfg.Server)
	if !*revoke {
		fmt.Fprintln(a.io.out, "This device is still listed under Clients in the console; remove it there or use `hsc logout --revoke` next time.")
	}
	return nil
}
