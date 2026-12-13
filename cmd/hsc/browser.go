package main

import (
	"errors"
	"net/url"
	"os"
	"os/exec"
	"runtime"
)

// openBrowser opens a URL in the user's browser. Failure is normal on headless hosts; callers
// always print the URL as well, so they treat an error as "the user opens it themselves".
func openBrowser(target string) error {
	u, err := url.Parse(target)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return errors.New("refusing to open a non-http URL")
	}
	switch runtime.GOOS {
	case "windows":
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", target).Start()
	case "darwin":
		return exec.Command("open", target).Start()
	default:
		// Inside WSL the Windows browser is the useful one.
		if os.Getenv("WSL_DISTRO_NAME") != "" {
			if p, err := exec.LookPath("wslview"); err == nil {
				return exec.Command(p, target).Start()
			}
			if p, err := exec.LookPath("cmd.exe"); err == nil {
				return exec.Command(p, "/c", "start", "", target).Start()
			}
		}
		return exec.Command("xdg-open", target).Start()
	}
}
