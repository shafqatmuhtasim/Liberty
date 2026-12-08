// Command liberty-shell is the Windows companion shell for Liberty:
// hosts mcp-relay (for contained `agy acp`), `--denied` lockdown target screen,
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
	"syscall"

	"liberty/desktop/agentevent"
	"liberty/desktop/cmd/liberty-shell/internal/daemon"
	"liberty/desktop/cmd/liberty-shell/internal/mcprelay"
	"liberty/desktop/cmd/liberty-shell/internal/uplink"
	"liberty/desktop/guardapi"
)

const usage = `usage:
  liberty-shell run --server URL [--device ID] [--token TOKEN] [--pipe NAME] [--events-dir DIR]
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
		fmt.Println("liberty-shell 0.2.0 (pure-go)")
	case "run":
		os.Exit(cmdRun(os.Args[2:]))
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
	if err := fs.Parse(args); err != nil {
		return 2
	}

	logger := log.New(os.Stderr, "liberty-shell: ", log.LstdFlags)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	up := uplink.NewHTTPClient(*server, *device, *token)
	up.Logf = logger.Printf
	defer up.Close()
	guard := guardapi.NewClient(*pipe)
	defer guard.Close()

	logger.Printf("run: server=%s device=%s pipe=%s events=%s", *server, *device, *pipe, *eventsDir)
	err := daemon.Run(ctx, daemon.Config{
		Uplink:    up,
		Guard:     guard,
		EventsDir: *eventsDir,
		Activity:  *activity,
		Logf:      logger.Printf,
	})
	if err != nil {
		logger.Printf("run: %v", err)
		return 1
	}
	logger.Printf("run: stopped")
	return 0
}
