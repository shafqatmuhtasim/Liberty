// Command liberty is the standalone double-clickable Windows desktop app (`Liberty.exe`) for Liberty Personal OS.
// Zero PowerShell, zero terminal windows: double-click to start Liberty silently, supervise the local server
// and Lockdown guard, attach the native Windows system tray + Alt+Space Quick Capture, and open Liberty.
package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"time"

	"liberty/desktop/agentevent"
	"liberty/desktop/cmd/liberty-shell/internal/daemon"
	"liberty/desktop/cmd/liberty-shell/internal/uplink"
	"liberty/desktop/cmd/liberty-shell/internal/winui"
	"liberty/desktop/guardapi"
)

const singleInstanceMutex = `Local\LibertyOS_Desktop_Running_v1`

func main() {
	winui.EnableDPIAwareness()
	background := flag.Bool("background", false, "start silently in the system tray without opening the app window")
	noOpen := flag.Bool("no-open", false, "do not open the app window on start")
	install := flag.Bool("install", false, "install Desktop + Start Menu shortcuts, login auto-start, and coding agent hooks")
	uninstall := flag.Bool("uninstall", false, "remove shortcuts, login auto-start and the Settings > Apps entry (your data stays)")
	quiet := flag.Bool("quiet", false, "with --uninstall: no dialog")
	port := flag.Int("port", 4180, "Liberty local server port")
	room := flag.String("room", "", "optional initial room to open")
	flag.Parse()

	exePath, _ := os.Executable()
	exePath, _ = filepath.Abs(exePath)

	if *uninstall {
		_ = winui.UninstallShortcuts()
		if !*quiet {
			winui.ShowInfoDialog("Liberty", "Liberty was removed from the Start menu, the desktop, Settings > Apps and login auto-start.\n\nYour data and backups are still here. Open Liberty.exe again to put it back.")
		}
		return
	}

	rootDir, err := locateWorkspaceRoot(exePath)
	if err != nil {
		winui.ShowErrorDialog("Liberty", fmt.Sprintf("Could not locate Liberty app files near:\n%s\n\n%v", exePath, err))
		os.Exit(1)
	}

	if *install {
		_ = winui.UninstallShortcuts() // start clean, so the next step is a full install
		if _, err := winui.EnsureInstalled(exePath, rootDir); err != nil {
			winui.ShowErrorDialog("Liberty Install", fmt.Sprintf("Could not install Liberty:\n%v", err))
			os.Exit(1)
		}
		if hookBin := findDesktopBin(rootDir, exePath, "liberty-hook.exe"); hookBin != "" {
			_, _ = winui.InstallAgentHooks(hookBin)
		}
		winui.ShowInfoDialog("Liberty Installed", "Liberty is in your Start menu, on your desktop and in Settings > Apps, and starts when you sign in to Windows.")
		return
	}

	// A plain double-click installs Liberty the first time: Start menu, desktop, Settings > Apps and auto-start.
	installStep, installErr := winui.EnsureInstalled(exePath, rootDir)

	serverURL := fmt.Sprintf("http://127.0.0.1:%d", *port)
	remote := loadRemoteServer()
	if remote.URL != "" {
		serverURL = remote.URL
	}

	// Single-instance lock: if Liberty is already running, just open/focus the app window immediately.
	mutexHandle, alreadyRunning, _ := winui.AcquireSingleInstance(singleInstanceMutex)
	if alreadyRunning {
		if !*background && !*noOpen {
			_ = winui.OpenAppWindow(serverURL, *room, false)
		}
		return
	}
	defer winui.ReleaseHandle(mutexHandle)

	logDir := libertyLogDir()
	_ = os.MkdirAll(logDir, 0o700)
	appLogFile, _ := os.OpenFile(filepath.Join(logDir, "liberty-app.log"), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	var logOut io.Writer = io.Discard
	if appLogFile != nil {
		defer appLogFile.Close()
		logOut = appLogFile
	}
	logger := log.New(logOut, "liberty: ", log.LstdFlags)
	logger.Printf("starting Liberty.exe (root=%s, server=%s, background=%v)", rootDir, serverURL, *background)
	switch {
	case installErr != nil:
		logger.Printf("install: %v", installErr)
	case installStep == winui.InstallFull:
		logger.Printf("installed: Start menu, desktop, Settings > Apps and login auto-start")
	case installStep == winui.InstallRepoint:
		logger.Printf("Liberty.exe moved: pointed the Start menu, auto-start and Settings > Apps at %s", exePath)
	}

	sigCtx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ctx, cancel := context.WithCancel(sigCtx)
	defer cancel()

	// 1. Ensure Liberty local Node server is running (silently, zero console windows),
	// unless server.json points at a Liberty server elsewhere.
	var serverCmd *exec.Cmd
	if remote.URL != "" {
		if err := waitForHealth(ctx, serverURL, 25*time.Second); err != nil {
			logger.Printf("remote server unreachable: %v", err)
			winui.ShowErrorDialog(
				"Liberty can't reach your server",
				fmt.Sprintf("Liberty is set to use your server at:\n%s\n\nIt didn't answer. Check that Tailscale is on and connected, then open Liberty again.\n\nTo run Liberty on this PC instead, delete:\n%s", serverURL, remoteServerPath()),
			)
			os.Exit(1)
		}
		logger.Printf("using remote server at %s", serverURL)
	} else if !isServerHealthy(serverURL) {
		var startErr error
		serverCmd, startErr = startHiddenServer(rootDir, *port, filepath.Join(logDir, "server.log"), logger)
		if startErr != nil {
			logger.Printf("failed to start server: %v", startErr)
			winui.ShowErrorDialog(
				"Liberty failed to start",
				fmt.Sprintf("Could not start the local Liberty server:\n\n%v\n\nLog file:\n%s", startErr, filepath.Join(logDir, "server.log")),
			)
			os.Exit(1)
		}
		if err := waitForHealth(ctx, serverURL, 35*time.Second); err != nil {
			stopChild(serverCmd)
			logger.Printf("server health timeout: %v", err)
			winui.ShowErrorDialog(
				"Liberty failed to start",
				fmt.Sprintf("The local Liberty server did not become ready in time:\n\n%v\n\nCheck log:\n%s", err, filepath.Join(logDir, "server.log")),
			)
			os.Exit(1)
		}
		logger.Printf("local server ready at %s", serverURL)
	} else {
		logger.Printf("reusing already-running server at %s", serverURL)
	}
	defer stopChild(serverCmd)

	// 2. Ensure liberty-guard.exe is running silently (dry-run by default; Admin --enforce available via tray UAC).
	var guardMu sync.Mutex
	var managedGuard *exec.Cmd
	guardBin := findDesktopBin(rootDir, exePath, "liberty-guard.exe")
	if guardBin != "" && !isGuardHealthy(guardapi.DefaultPipeName) {
		if cmd, err := startHiddenGuard(guardBin, rootDir, filepath.Join(logDir, "guard.log"), logger); err == nil {
			managedGuard = cmd
		}
	}
	defer func() {
		guardMu.Lock()
		cmd := managedGuard
		managedGuard = nil
		guardMu.Unlock()
		stopChild(cmd)
	}()

	// 3. Open Liberty's own window (WebView2, owned by this process) once the server is healthy.
	if !*background && !*noOpen {
		if err := winui.OpenAppWindow(serverURL, *room, false); err != nil {
			logger.Printf("open app window: %v", err)
		}
	}

	// 4. Run the desktop daemon (uplink + guard replica + coding agent spool) AND Windows System Tray + Alt+Space in-process.
	deviceID := "pc-windows"
	token := os.Getenv("LIBERTY_TOKEN")
	if remote.Token != "" {
		token = remote.Token
	}
	up := uplink.NewHTTPClient(serverURL, deviceID, token)
	up.Logf = logger.Printf
	defer up.Close()
	guardClient := guardapi.NewClient(guardapi.DefaultPipeName)
	defer guardClient.Close()

	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		_ = daemon.Run(ctx, daemon.Config{
			Uplink:    up,
			Guard:     guardClient,
			EventsDir: agentevent.DefaultSpoolDir(),
			Activity:  "coding",
			Logf:      logger.Printf,
		})
	}()

	if remote.URL != "" {
		wg.Add(1)
		go func() {
			defer wg.Done()
			keepBackupCopies(ctx, serverURL, token, logger.Printf)
		}()
	}

	trayErr := winui.RunTray(ctx, winui.TrayConfig{
		ServerURL: serverURL,
		Device:    deviceID,
		Token:     token,
		Hotkey:    "alt+space",
		QuitLabel: "Quit Liberty",
		OnQuit:    cancel,
		OnElevateGuard: func() error {
			if guardBin == "" {
				return fmt.Errorf("liberty-guard.exe was not found in %s", rootDir)
			}
			// Release our non-admin dry-run guard so the elevated --enforce guard takes over \\.\pipe\liberty-guard cleanly.
			guardMu.Lock()
			old := managedGuard
			managedGuard = nil
			guardMu.Unlock()
			stopChild(old)
			time.Sleep(250 * time.Millisecond)
			return winui.ElevateRun(guardBin, "serve --enforce", rootDir)
		},
		OnInstallShortcuts: func() error {
			_, _, err := winui.InstallShortcuts(exePath, rootDir)
			return err
		},
		IsAutoStart: winui.IsAutoStartEnabled,
		OnToggleAutoStart: func() (bool, error) {
			next := !winui.IsAutoStartEnabled()
			if err := winui.SetAutoStart(next, exePath); err != nil {
				return false, err
			}
			return next, nil
		},
		OnInstallHooks: func() error {
			hookBin := findDesktopBin(rootDir, exePath, "liberty-hook.exe")
			if hookBin == "" {
				return fmt.Errorf("liberty-hook.exe was not found in %s", rootDir)
			}
			_, err := winui.InstallAgentHooks(hookBin)
			return err
		},
		Logf: logger.Printf,
	})
	if trayErr != nil && ctx.Err() == nil {
		logger.Printf("tray exited: %v", trayErr)
	}

	cancel()
	wg.Wait()
	logger.Printf("Liberty.exe stopped cleanly")
}

func libertyLogDir() string {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		home, _ := os.UserHomeDir()
		base = filepath.Join(home, ".local", "share")
	}
	return filepath.Join(base, "Liberty", "logs")
}

func isWorkspaceRoot(dir string) bool {
	if dir == "" {
		return false
	}
	if _, err := os.Stat(filepath.Join(dir, "apps", "server", "src", "index.ts")); err == nil {
		return true
	}
	if _, err := os.Stat(filepath.Join(dir, "apps", "server", "dist", "index.js")); err == nil {
		return true
	}
	return false
}

func locateWorkspaceRoot(exePath string) (string, error) {
	exeDir := filepath.Dir(exePath)
	candidates := []string{
		exeDir,
		filepath.Dir(exeDir),
		filepath.Dir(filepath.Dir(exeDir)),
	}
	if cwd, err := os.Getwd(); err == nil {
		candidates = append(candidates, cwd)
	}
	if meta, ok := winui.LoadInstallMeta(); ok {
		candidates = append(candidates, meta.RootDir)
	}
	for _, c := range candidates {
		if isWorkspaceRoot(c) {
			return filepath.Abs(c)
		}
	}
	return "", fmt.Errorf("apps/server not found near %s", exeDir)
}

func findDesktopBin(rootDir, exePath, name string) string {
	candidates := []string{
		filepath.Join(filepath.Dir(exePath), name),
		filepath.Join(rootDir, "desktop", "bin", name),
		filepath.Join(rootDir, name),
	}
	for _, p := range candidates {
		if info, err := os.Stat(p); err == nil && !info.IsDir() {
			return p
		}
	}
	return ""
}

func findNodeExe() (string, error) {
	if p, err := exec.LookPath("node.exe"); err == nil {
		return p, nil
	}
	if p, err := exec.LookPath("node"); err == nil {
		return p, nil
	}
	for _, c := range []string{
		`C:\nvm4w\nodejs\node.exe`,
		filepath.Join(os.Getenv("ProgramFiles"), "nodejs", "node.exe"),
		filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", "nodejs", "node.exe"),
	} {
		if _, err := os.Stat(c); err == nil {
			return c, nil
		}
	}
	return "", fmt.Errorf("node.exe not found on PATH")
}

func startHiddenServer(rootDir string, port int, logPath string, logger *log.Logger) (*exec.Cmd, error) {
	nodeBin, err := findNodeExe()
	if err != nil {
		return nil, err
	}

	var args []string
	distEntry := filepath.Join(rootDir, "apps", "server", "dist", "index.js")
	srcEntry := filepath.Join(rootDir, "apps", "server", "src", "index.ts")
	if _, err := os.Stat(distEntry); err == nil {
		args = []string{distEntry}
	} else {
		tsxCandidates := []string{
			filepath.Join(rootDir, "apps", "server", "node_modules", "tsx", "dist", "cli.mjs"),
			filepath.Join(rootDir, "node_modules", "tsx", "dist", "cli.mjs"),
		}
		tsxCli := ""
		for _, c := range tsxCandidates {
			if _, err := os.Stat(c); err == nil {
				tsxCli = c
				break
			}
		}
		if tsxCli == "" {
			return nil, fmt.Errorf("tsx runtime not found under %s", rootDir)
		}
		args = []string{tsxCli, srcEntry}
	}

	logFile, err := os.OpenFile(logPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return nil, err
	}

	cmd := exec.Command(nodeBin, args...)
	cmd.Dir = rootDir
	cmd.Stdout = logFile
	cmd.Stderr = logFile
	env := append(os.Environ(),
		fmt.Sprintf("PORT=%d", port),
		"HOST=127.0.0.1",
	)
	webDist := filepath.Join(rootDir, "apps", "web", "dist")
	if _, err := os.Stat(filepath.Join(webDist, "index.html")); err == nil {
		env = append(env, "LIBERTY_WEB_DIST="+webDist)
	}
	cmd.Env = env
	hideWindow(cmd)

	if err := cmd.Start(); err != nil {
		_ = logFile.Close()
		return nil, err
	}
	logger.Printf("spawned hidden node server pid=%d", cmd.Process.Pid)
	go func() {
		_ = cmd.Wait()
		_ = logFile.Close()
	}()
	return cmd, nil
}

func startHiddenGuard(guardBin, rootDir, logPath string, logger *log.Logger) (*exec.Cmd, error) {
	logFile, err := os.OpenFile(logPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return nil, err
	}
	cmd := exec.Command(guardBin, "serve")
	cmd.Dir = rootDir
	cmd.Stdout = logFile
	cmd.Stderr = logFile
	hideWindow(cmd)
	if err := cmd.Start(); err != nil {
		_ = logFile.Close()
		return nil, err
	}
	logger.Printf("spawned hidden liberty-guard pid=%d", cmd.Process.Pid)
	go func() {
		_ = cmd.Wait()
		_ = logFile.Close()
	}()
	return cmd, nil
}

func isServerHealthy(serverURL string) bool {
	c := &http.Client{Timeout: 1200 * time.Millisecond}
	resp, err := c.Get(serverURL + "/api/v1/health")
	if err != nil {
		return false
	}
	_ = resp.Body.Close()
	return resp.StatusCode == http.StatusOK
}

func waitForHealth(ctx context.Context, serverURL string, timeout time.Duration) error {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if isServerHealthy(serverURL) {
			return nil
		}
		time.Sleep(250 * time.Millisecond)
	}
	return fmt.Errorf("timed out waiting for %s/api/v1/health", serverURL)
}

func isGuardHealthy(pipeName string) bool {
	c := guardapi.NewClient(pipeName)
	defer c.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 600*time.Millisecond)
	defer cancel()
	_, err := c.Status(ctx)
	return err == nil
}

func stopChild(cmd *exec.Cmd) {
	if cmd == nil || cmd.Process == nil {
		return
	}
	_ = cmd.Process.Kill()
}
