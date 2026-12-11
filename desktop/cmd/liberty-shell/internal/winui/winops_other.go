//go:build !windows

package winui

import "errors"

func LoadAppIcon(size int) uintptr                                              { return 0 }
func AcquireSingleInstance(name string) (uintptr, bool, error)                  { return 0, false, nil }
func ReleaseHandle(h uintptr)                                                   {}
func ShowErrorDialog(title, message string)                                     {}
func ShowInfoDialog(title, message string)                                      {}
func ElevateRun(exePath, args, workDir string) error                            { return errors.New("not supported on this OS") }
func IsAutoStartEnabled() bool                                                  { return false }
func SetAutoStart(enabled bool, exePath string) error                           { return errors.New("not supported on this OS") }
func CreateShortcut(lnk, target, args, dir, icon, desc string) error            { return errors.New("not supported on this OS") }
func RegisterApp(exePath, rootDir, iconPath string) error                       { return errors.New("not supported on this OS") }
func UnregisterApp() error                                                      { return nil }
func desktopFolder() string                                                     { return "" }
func programsFolder() string                                                    { return "" }
