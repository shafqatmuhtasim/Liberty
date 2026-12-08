// Command liberty-shell is the Windows companion shell for Liberty:
// hosts mcp-relay (for contained `agy acp`), `--denied` lockdown target screen,
// local activity tracker, and guarded uplink to the Liberty server. Pure Go, CGO_ENABLED=0.
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"

	"liberty/desktop/cmd/liberty-shell/internal/mcprelay"
)

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: liberty-shell <version|mcp-relay|--denied <target>>")
		os.Exit(2)
	}
	switch os.Args[1] {
	case "version":
		fmt.Println("liberty-shell 0.1.0 (pure-go)")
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
	default:
		fmt.Fprintf(os.Stderr, "unknown command %q\n", os.Args[1])
		os.Exit(2)
	}
}
