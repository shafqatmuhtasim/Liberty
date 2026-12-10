// Command liberty-shell is the Windows native companion shell for Liberty:
// hosts the system tray + global Alt+Space Quick Capture hotkey, standalone desktop app launcher,
// mcp-relay (for contained `agy acp`), `--denied` lockdown target screen,
// local activity tracker, and guarded uplink to the Liberty server. Pure Go, CGO_ENABLED=0.
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"

	"liberty/desktop/agentevent"
	"liberty/desktop/cmd/liberty-shell/internal/daemon"
	"liberty/desktop/cmd/liberty-shell/internal/mcprelay"
	"liberty/desktop/cmd/liberty-shell/internal/uplink"
	"liberty/desktop/cmd/liberty-shell/internal/winui"
	"liberty/desktop/guardapi"
)

const usage = `usage:
  liberty-shell run     [--server URL] [--device ID] [--token TOKEN] [--pipe NAME] [--events-dir DIR] [--tray] [--hotkey alt+space|ctrl+shift+space|off]
  liberty-shell open    [--server URL] [--room ROOM] [--spotlight]
  liberty-shell capture [--server URL] [--device ID] [--token TOKEN] [task text...]
  liberty-shell status  [--server URL] [--device ID] [--token TOKEN]
  liberty-shell mcp-relay
  liberty-shell --denied <target>
  liberty-shell version`

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, usage)
		os.Exit(2)
	}
	switch os.Args[1] {
	case "version":
		fmt.Println("liberty-shell 0.3.0 (pure-go, windows-tray)")
	case "run":
		os.Exit(cmdRun(os.Args[2:]))
	case "open":
		os.Exit(cmdOpen(os.Args[2:]))
	case "capture":
		os.Exit(cmdCapture(os.Args[2:]))
	case "status":
		os.Exit(cmdStatus(os.Args[2:]))
	case "--denied":
		target := "blocked application"
		if len(os.Args) >= 3 {
			target = os.Args[2]
		}
		// Never launches target. Reports denial clearly and points to break-glass if guard is unreachable.
		fmt.Printf("Liberty Lockdown is active. %q cannot launch while your focus lock is holding.\n", target)
		fmt.Println("To unlock early, complete the Unlock Gauntlet in Liberty or run `liberty-guard break-glass`.")
	case "mcp-relay":
		endpoint := os.Getenv("LIBERTY_MCP_URL")
		token := os.Getenv("LIBERTY_MCP_TOKEN")
		toolsRaw := os.Getenv("LIBERTY_MCP_TOOLS")
		if endpoint == "" || token == "" {
			fmt.Fprintln(os.Stderr, "liberty-shell mcp-relay: LIBERTY_MCP_URL and LIBERTY_MCP_TOKEN are required")
			os.Exit(1)
		}
		var tools []mcprelay.ToolDef
		if toolsRaw != "" {
			if err := json.Unmarshal([]byte(toolsRaw), &tools); err != nil {
				fmt.Fprintf(os.Stderr, "liberty-shell mcp-relay: invalid LIBERTY_MCP_TOOLS: %v\n", err)
				os.Exit(1)
			}
		}
		if err := mcprelay.Run(context.Background(), os.Stdin, os.Stdout, endpoint, token, tools, nil); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
	case "help", "-h", "--help":
		fmt.Println(usage)
	default:
		fmt.Fprintf(os.Stderr, "unknown command %q\n%s\n", os.Args[1], usage)
		os.Exit(2)
	}
}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func cmdRun(args []string) int {
	fs := flag.NewFlagSet("run", flag.ContinueOnError)
	server := fs.String("server", envOr("LIBERTY_SERVER", "http://127.0.0.1:4180"), "Liberty server base URL")
	device := fs.String("device", envOr("LIBERTY_DEVICE", "pc-windows"), "device id sent as X-Liberty-Device")
	token := fs.String("token", os.Getenv("LIBERTY_TOKEN"), "optional bearer token (or LIBERTY_TOKEN)")
	pipe := fs.String("pipe", guardapi.DefaultPipeName, "liberty-guard named pipe")
	eventsDir := fs.String("events-dir", agentevent.DefaultSpoolDir(), "liberty-hook agent event inbox (empty disables)")
	activity := fs.String("activity", "coding", "activity label attached to agent events")
	tray := fs.Bool("tray", false, "run native Windows system tray icon and global Quick Capture hotkey")
	hotkey := fs.String("hotkey", envOr("LIBERTY_HOTKEY", "alt+space"), "global capture hotkey: alt+space, ctrl+shift+space, or off")
	if err := fs.Parse(args); err != nil {
		return 2
	}

	logger := log.New(os.Stderr, "liberty-shell: ", log.LstdFlags)
	sigCtx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ctx, cancel := context.WithCancel(sigCtx)
	defer cancel()

	up := uplink.NewHTTPClient(*server, *device, *token)
	up.Logf = logger.Printf
	defer up.Close()
	guard := guardapi.NewClient(*pipe)
	defer guard.Close()

	logger.Printf("run: server=%s device=%s pipe=%s events=%s tray=%v", *server, *device, *pipe, *eventsDir, *tray)

	var wg sync.WaitGroup
	errCh := make(chan error, 2)

	if *tray {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := winui.RunTray(ctx, winui.TrayConfig{
				ServerURL: *server,
				Device:    *device,
				Token:     *token,
				Hotkey:    *hotkey,
				OnQuit:    cancel,
				Logf:      logger.Printf,
			}); err != nil && ctx.Err() == nil {
				logger.Printf("tray: %v", err)
			}
		}()
	}

	wg.Add(1)
	go func() {
		defer wg.Done()
		errCh <- daemon.Run(ctx, daemon.Config{
			Uplink:    up,
			Guard:     guard,
			EventsDir: *eventsDir,
			Activity:  *activity,
			Logf:      logger.Printf,
		})
	}()

	err := <-errCh
	cancel()
	wg.Wait()
	if err != nil {
		logger.Printf("run: %v", err)
		return 1
	}
	logger.Printf("run: stopped")
	return 0
}

func cmdOpen(args []string) int {
	fs := flag.NewFlagSet("open", flag.ContinueOnError)
	server := fs.String("server", envOr("LIBERTY_SERVER", "http://127.0.0.1:4180"), "Liberty server base URL")
	room := fs.String("room", "", "optional room: today, space, learn, inbox, lockdown, settings")
	spotlight := fs.Bool("spotlight", false, "open Spotlight command bar immediately")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if err := winui.OpenAppWindow(*server, *room, *spotlight); err != nil {
		fmt.Fprintf(os.Stderr, "liberty-shell open: %v\n", err)
		return 1
	}
	return 0
}

func cmdCapture(args []string) int {
	fs := flag.NewFlagSet("capture", flag.ContinueOnError)
	server := fs.String("server", envOr("LIBERTY_SERVER", "http://127.0.0.1:4180"), "Liberty server base URL")
	device := fs.String("device", envOr("LIBERTY_DEVICE", "pc-windows"), "device id sent as X-Liberty-Device")
	token := fs.String("token", os.Getenv("LIBERTY_TOKEN"), "optional bearer token (or LIBERTY_TOKEN)")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	text := strings.TrimSpace(strings.Join(fs.Args(), " "))
	if text == "" {
		var ok bool
		text, ok = winui.ShowQuickCapture()
		if !ok {
			return 0
		}
		text = strings.TrimSpace(text)
		if text == "" {
			_ = winui.OpenAppWindow(*server, "", true)
			return 0
		}
	}
	client := winui.NewServerClient(*server, *device, *token)
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
	defer cancel()
	id, err := client.QuickCaptureTask(ctx, text)
	if err != nil {
		fmt.Fprintf(os.Stderr, "liberty-shell capture: %v\n", err)
		return 1
	}
	fmt.Printf("Captured task %s: %s\n", id, text)
	return 0
}

func cmdStatus(args []string) int {
	fs := flag.NewFlagSet("status", flag.ContinueOnError)
	server := fs.String("server", envOr("LIBERTY_SERVER", "http://127.0.0.1:4180"), "Liberty server base URL")
	device := fs.String("device", envOr("LIBERTY_DEVICE", "pc-windows"), "device id sent as X-Liberty-Device")
	token := fs.String("token", os.Getenv("LIBERTY_TOKEN"), "optional bearer token (or LIBERTY_TOKEN)")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	client := winui.NewServerClient(*server, *device, *token)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	sum, err := client.Status(ctx)
	if err != nil {
		fmt.Fprintf(os.Stderr, "liberty-shell status: server unreachable (%v)\n", err)
		return 1
	}
	lockState := "open"
	if sum.Locked {
		lockState = fmt.Sprintf("locked (%s, %dm left)", sum.LockPreset, max(1, int(time.Until(sum.LockUntil).Minutes())))
	}
	fmt.Printf("server:   ok (%s)\n", *server)
	fmt.Printf("lockdown: %s\n", lockState)
	fmt.Printf("guard:    %v\n", sum.GuardLive)
	fmt.Printf("agents:   %d active\n", len(sum.Agents))
	return 0
}
