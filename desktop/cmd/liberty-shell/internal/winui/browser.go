package winui

import (
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

// AppURL builds a Liberty URL with optional room/spotlight deep-link query params.
func AppURL(serverURL, room string, spotlight bool) string {
	base := strings.TrimRight(strings.TrimSpace(serverURL), "/")
	if base == "" {
		base = "http://127.0.0.1:4180"
	}
	u, err := url.Parse(base)
	if err != nil {
		return base
	}
	q := u.Query()
	if room != "" {
		q.Set("room", room)
	}
	if spotlight {
		q.Set("spotlight", "1")
	}
	u.RawQuery = q.Encode()
	return u.String()
}

// FindAppBrowser locates Edge or Chrome on Windows for standalone chromeless `--app` window launching.
func FindAppBrowser() string {
	if runtime.GOOS != "windows" {
		for _, name := range []string{"microsoft-edge", "google-chrome", "chromium"} {
			if p, err := exec.LookPath(name); err == nil {
				return p
			}
		}
		return ""
	}
	candidates := []string{
		filepath.Join(os.Getenv("ProgramFiles(x86)"), "Microsoft", "Edge", "Application", "msedge.exe"),
		filepath.Join(os.Getenv("ProgramFiles"), "Microsoft", "Edge", "Application", "msedge.exe"),
		filepath.Join(os.Getenv("LOCALAPPDATA"), "Microsoft", "Edge", "Application", "msedge.exe"),
		filepath.Join(os.Getenv("ProgramFiles"), "Google", "Chrome", "Application", "chrome.exe"),
		filepath.Join(os.Getenv("ProgramFiles(x86)"), "Google", "Chrome", "Application", "chrome.exe"),
		filepath.Join(os.Getenv("LOCALAPPDATA"), "Google", "Chrome", "Application", "chrome.exe"),
	}
	for _, p := range candidates {
		if p != "" {
			if info, err := os.Stat(p); err == nil && !info.IsDir() {
				return p
			}
		}
	}
	return ""
}

func appProfileDir() string {
	if d := os.Getenv("LOCALAPPDATA"); d != "" {
		return filepath.Join(d, "Liberty", "desktop-profile")
	}
	return filepath.Join(os.TempDir(), "liberty-desktop-profile")
}

// openBrowserAppWindow opens Liberty in a chromeless Edge or Chrome --app window with a persistent Liberty profile.
// It is the fallback when Liberty cannot host its own window (no WebView2 runtime, or not on Windows): that window
// belongs to the browser, so the taskbar shows the browser's icon.
func openBrowserAppWindow(target string) error {
	browser := FindAppBrowser()
	if browser != "" {
		profile := appProfileDir()
		_ = os.MkdirAll(profile, 0o700)
		args := []string{
			"--app=" + target,
			"--user-data-dir=" + profile,
			"--class=LibertyOS",
			"--window-size=1380,880",
			"--disable-features=msEdgeSidebarV2",
			"--no-first-run",
			"--no-default-browser-check",
		}
		cmd := exec.Command(browser, args...)
		return cmd.Start()
	}
	if runtime.GOOS == "windows" {
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", target).Start()
	}
	return fmt.Errorf("winui: no app-mode browser found to open %s", target)
}
