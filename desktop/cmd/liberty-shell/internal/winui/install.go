package winui

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// InstallMeta persists the Liberty workspace root so shortcuts and Login Auto-Start always find the runtime.
type InstallMeta struct {
	RootDir string `json:"rootDir"`
	ExePath string `json:"exePath"`
	// Installed is set once the first launch has added the shortcuts, auto-start and the Settings > Apps entry.
	Installed bool `json:"installed,omitempty"`
}

// InstallStep is what a launch has to do so Liberty shows up like an installed app.
type InstallStep int

const (
	// InstallNothing: installed already, from this same Liberty.exe.
	InstallNothing InstallStep = iota
	// InstallFull: first launch. Desktop and Start Menu shortcuts, auto-start at login, and Settings > Apps.
	InstallFull
	// InstallRepoint: installed before, but Liberty.exe has moved. Point the Start Menu, auto-start and Settings > Apps at the new one.
	InstallRepoint
)

// PlanInstall decides what this launch must do, from what the last launch recorded.
func PlanInstall(meta InstallMeta, exePath string) InstallStep {
	if !meta.Installed {
		return InstallFull
	}
	if !strings.EqualFold(filepath.Clean(meta.ExePath), filepath.Clean(exePath)) {
		return InstallRepoint
	}
	return InstallNothing
}

// EnsureInstalled makes a plain double-click on Liberty.exe install it: no separate installer, no flags.
// It runs on every launch and does nothing once Liberty is installed from this same file.
func EnsureInstalled(exePath, rootDir string) (InstallStep, error) {
	meta, _ := LoadInstallMeta()
	step := PlanInstall(meta, exePath)
	switch step {
	case InstallFull:
		if _, _, err := InstallShortcuts(exePath, rootDir); err != nil {
			return step, err
		}
		if err := SetAutoStart(true, exePath); err != nil {
			return step, err
		}
	case InstallRepoint:
		if err := createStartMenuShortcut(exePath, rootDir); err != nil {
			return step, err
		}
		if IsAutoStartEnabled() {
			if err := SetAutoStart(true, exePath); err != nil {
				return step, err
			}
		}
	}
	if step != InstallNothing {
		if err := RegisterApp(exePath, rootDir, iconFor(exePath, rootDir)); err != nil {
			return step, err
		}
	}
	return step, SaveInstallMeta(InstallMeta{RootDir: rootDir, ExePath: exePath, Installed: true})
}

func desktopDir() string {
	if dir := desktopFolder(); dir != "" {
		return dir
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, "Desktop")
}

func startMenuDir() string {
	if dir := programsFolder(); dir != "" {
		return dir
	}
	appData := os.Getenv("APPDATA")
	if appData == "" {
		home, _ := os.UserHomeDir()
		appData = filepath.Join(home, "AppData", "Roaming")
	}
	return filepath.Join(appData, "Microsoft", "Windows", "Start Menu", "Programs")
}

// iconFor prefers the brand .ico beside the app files, else the icon inside Liberty.exe.
func iconFor(exePath, rootDir string) string {
	ico := filepath.Join(rootDir, "assets", "brand", "exports", "liberty.ico")
	if _, err := os.Stat(ico); err == nil {
		return ico
	}
	return exePath
}

func createStartMenuShortcut(exePath, rootDir string) error {
	dir := startMenuDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	return CreateShortcut(filepath.Join(dir, "Liberty.lnk"), exePath, "", rootDir, iconFor(exePath, rootDir), "Liberty Personal OS")
}

func InstallMetaPath() string {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		home, _ := os.UserHomeDir()
		base = filepath.Join(home, ".local", "share")
	}
	return filepath.Join(base, "Liberty", "install.json")
}

func SaveInstallMeta(meta InstallMeta) error {
	p := InstallMetaPath()
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		return err
	}
	b, err := json.MarshalIndent(meta, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(p, b, 0o600)
}

func LoadInstallMeta() (InstallMeta, bool) {
	b, err := os.ReadFile(InstallMetaPath())
	if err != nil {
		return InstallMeta{}, false
	}
	var m InstallMeta
	if err := json.Unmarshal(b, &m); err != nil {
		return InstallMeta{}, false
	}
	return m, m.RootDir != ""
}

// InstallShortcuts creates native Desktop and Start Menu .lnk shortcuts pointing to Liberty.exe.
func InstallShortcuts(exePath, rootDir string) (desktopLnk, startMenuLnk string, err error) {
	absExe, err := filepath.Abs(exePath)
	if err != nil {
		return "", "", err
	}
	absRoot, err := filepath.Abs(rootDir)
	if err != nil {
		return "", "", err
	}

	desktop := desktopDir()
	startDir := startMenuDir()
	iconPath := iconFor(absExe, absRoot)

	if info, statErr := os.Stat(desktop); statErr == nil && info.IsDir() {
		desktopLnk = filepath.Join(desktop, "Liberty.lnk")
		if err := CreateShortcut(desktopLnk, absExe, "", absRoot, iconPath, "Liberty Personal OS"); err != nil {
			return "", "", fmt.Errorf("desktop shortcut: %w", err)
		}
	}

	if err := os.MkdirAll(startDir, 0o755); err == nil {
		startMenuLnk = filepath.Join(startDir, "Liberty.lnk")
		if err := CreateShortcut(startMenuLnk, absExe, "", absRoot, iconPath, "Liberty Personal OS"); err != nil {
			return desktopLnk, "", fmt.Errorf("start menu shortcut: %w", err)
		}
	}

	return desktopLnk, startMenuLnk, nil
}

// UninstallShortcuts removes the Desktop & Start Menu shortcuts, login auto-start and the Settings > Apps entry.
// Your data and backups stay. Opening Liberty.exe again installs it again.
func UninstallShortcuts() error {
	_ = SetAutoStart(false, "")
	_ = UnregisterApp()
	_ = os.Remove(filepath.Join(desktopDir(), "Liberty.lnk"))
	_ = os.Remove(filepath.Join(startMenuDir(), "Liberty.lnk"))
	if meta, ok := LoadInstallMeta(); ok {
		meta.Installed = false
		_ = SaveInstallMeta(meta)
	}
	return nil
}

// InstallAgentHooks registers liberty-hook.exe in ~/.claude/settings.json natively (no PowerShell).
func InstallAgentHooks(hookExePath string) (string, error) {
	absHook, err := filepath.Abs(hookExePath)
	if err != nil {
		return "", err
	}
	if _, err := os.Stat(absHook); err != nil {
		return "", fmt.Errorf("liberty-hook.exe not found at %s", absHook)
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	settingsPath := filepath.Join(home, ".claude", "settings.json")
	if err := os.MkdirAll(filepath.Dir(settingsPath), 0o755); err != nil {
		return "", err
	}

	root := map[string]any{}
	if raw, err := os.ReadFile(settingsPath); err == nil && len(strings.TrimSpace(string(raw))) > 0 {
		if err := json.Unmarshal(raw, &root); err != nil {
			return "", fmt.Errorf("parse %s: %w", settingsPath, err)
		}
	}

	hooksMap, ok := root["hooks"].(map[string]any)
	if !ok || hooksMap == nil {
		hooksMap = map[string]any{}
	}

	type hookSpec struct {
		event string
		state string
	}
	specs := []hookSpec{
		{event: "UserPromptSubmit", state: "working"},
		{event: "PreToolUse", state: "working"},
		{event: "Notification", state: "waiting"},
		{event: "Stop", state: "done"},
	}

	for _, spec := range specs {
		cmd := fmt.Sprintf(`"%s" --agent claude --state %s`, absHook, spec.state)
		var existing []any
		if arr, ok := hooksMap[spec.event].([]any); ok {
			for _, item := range arr {
				if serialized, _ := json.Marshal(item); strings.Contains(strings.ToLower(string(serialized)), "liberty-hook") {
					continue // replace old liberty-hook entry cleanly
				}
				existing = append(existing, item)
			}
		}
		existing = append(existing, map[string]any{
			"hooks": []any{
				map[string]any{
					"type":    "command",
					"command": cmd,
				},
			},
		})
		hooksMap[spec.event] = existing
	}

	root["hooks"] = hooksMap
	out, err := json.MarshalIndent(root, "", "  ")
	if err != nil {
		return "", err
	}
	if err := os.WriteFile(settingsPath, out, 0o644); err != nil {
		return "", err
	}
	return settingsPath, nil
}
