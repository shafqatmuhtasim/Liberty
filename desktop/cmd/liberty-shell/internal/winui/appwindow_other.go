//go:build !windows

package winui

// EnableDPIAwareness is a no-op off Windows.
func EnableDPIAwareness() {}

// OpenAppWindow opens Liberty in a browser app window: only Windows has a native Liberty window.
func OpenAppWindow(serverURL, room string, spotlight bool) error {
	return openBrowserAppWindow(AppURL(serverURL, room, spotlight))
}
