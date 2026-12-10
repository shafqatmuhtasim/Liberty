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
	_ = SaveInstallMeta(InstallMeta{RootDir: absRoot, ExePath: absExe})

	home, err := os.UserHomeDir()
	if err != nil {
		return "", "", err
	}
	appData := os.Getenv("APPDATA")
	if appData == "" {
		appData = filepath.Join(home, "AppData", "Roaming")
	}
	desktopDir := filepath.Join(home, "Desktop")
	startDir := filepath.Join(appData, "Microsoft", "Windows", "Start Menu", "Programs")

	// Prefer the .ico asset if present, otherwise use the icon embedded directly in Liberty.exe.
	iconPath := absExe
	icoCandidate := filepath.Join(absRoot, "assets", "brand", "exports", "liberty.ico")
	if _, statErr := os.Stat(icoCandidate); statErr == nil {
		iconPath = icoCandidate
	}

	if info, statErr := os.Stat(desktopDir); statErr == nil && info.IsDir() {
		desktopLnk = filepath.Join(desktopDir, "Liberty.lnk")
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

// UninstallShortcuts removes the Desktop & Start Menu shortcuts and disables Windows Login auto-start.
func UninstallShortcuts() error {
	_ = SetAutoStart(false, "")
	home, _ := os.UserHomeDir()
	appData := os.Getenv("APPDATA")
	if appData == "" {
		appData = filepath.Join(home, "AppData", "Roaming")
	}
	_ = os.Remove(filepath.Join(home, "Desktop", "Liberty.lnk"))
	_ = os.Remove(filepath.Join(appData, "Microsoft", "Windows", "Start Menu", "Programs", "Liberty.lnk"))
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
