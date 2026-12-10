//go:build !windows

package winui

import (
	"context"
	"fmt"
)

type TrayConfig struct {
	ServerURL string
	Device    string
	Token     string
	Hotkey    string
	OnQuit    func()
	Logf      func(format string, args ...any)
}

func RunTray(ctx context.Context, _ TrayConfig) error {
	<-ctx.Done()
	return nil
}

func ShowQuickCapture() (string, bool) {
	fmt.Println("Quick capture popup is only supported on Windows.")
	return "", false
}
