// Command liberty-guard is the offline-proof Windows Lockdown enforcement service.
// Pure Go (CGO_ENABLED=0) with ZERO network, HTTP, or LLM imports: its only IPC is the
// \\.\pipe\liberty-guard named pipe, implemented on raw kernel32 calls in guardapi.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"os/signal"
	"syscall"
	"time"

	"liberty/desktop/cmd/liberty-guard/guardsvc"
	"liberty/desktop/guardapi"
)

const version = "liberty-guard 0.2.0 (pure-go, zero-net)"

const usage = `usage:
  liberty-guard serve       [--pipe NAME] [--state DIR] [--enforce] [--hosts PATH]
  liberty-guard status      [--pipe NAME] [--offline --state DIR]
  liberty-guard break-glass [--state DIR] [--enforce] [--hosts PATH]
  liberty-guard version`

func main() {
	os.Exit(run(os.Args[1:], os.Stdin, os.Stdout, os.Stderr))
}

func run(args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	if len(args) < 1 {
		fmt.Fprintln(stderr, usage)
		return 2
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	var err error
	switch args[0] {
	case "version", "--version", "-v":
		fmt.Fprintln(stdout, version)
		return 0
	case "serve":
		err = cmdServe(ctx, args[1:], stderr)
	case "status":
		err = cmdStatus(ctx, args[1:], stdout, stderr)
	case "break-glass":
		err = cmdBreakGlass(ctx, args[1:], stdin, stdout, stderr)
	case "help", "-h", "--help":
		fmt.Fprintln(stdout, usage)
		return 0
	default:
		fmt.Fprintf(stderr, "liberty-guard: unknown command %q\n%s\n", args[0], usage)
		return 2
	}
	if errors.Is(err, flag.ErrHelp) {
		return 2
	}
	if err != nil {
		fmt.Fprintf(stderr, "liberty-guard %s: %v\n", args[0], err)
		return 1
	}
	return 0
}

func cmdServe(ctx context.Context, args []string, stderr io.Writer) error {
	fs := flag.NewFlagSet("serve", flag.ContinueOnError)
	fs.SetOutput(stderr)
	pipe := fs.String("pipe", guardapi.DefaultPipeName, "named pipe to listen on")
	state := fs.String("state", guardsvc.DefaultStateDir(), "guard state directory")
	enforceOS := fs.Bool("enforce", false, "apply real OS enforcement (hosts file; needs Administrator)")
	dryRun := fs.Bool("dry-run", true, "track blocks in memory only (default; ignored with --enforce)")
	hosts := fs.String("hosts", "", "hosts file path for --enforce (default: system hosts)")
	if err := fs.Parse(args); err != nil {
		return err
	}
	_ = dryRun // dry-run is simply "not --enforce"; the flag exists for explicitness.

	logger := log.New(stderr, "liberty-guard: ", log.LstdFlags)
	svc, err := guardsvc.Open(ctx, guardsvc.Options{StateDir: *state, Enforce: *enforceOS, HostsPath: *hosts})
	if err != nil {
		return err
	}
	l, err := guardapi.ListenPipe(*pipe)
	if err != nil {
		return err
	}
	mode := "dry-run (no OS changes)"
	if *enforceOS {
		mode = "ENFORCING"
	}
	logger.Printf("serving %s, state %s, %s", *pipe, *state, mode)
	err = svc.Run(ctx, l, logger.Printf)
	logger.Printf("stopped")
	return err
}

func cmdStatus(ctx context.Context, args []string, stdout, stderr io.Writer) error {
	fs := flag.NewFlagSet("status", flag.ContinueOnError)
	fs.SetOutput(stderr)
	pipe := fs.String("pipe", guardapi.DefaultPipeName, "named pipe to dial")
	offline := fs.Bool("offline", false, "read state directly instead of asking the running guard")
	state := fs.String("state", guardsvc.DefaultStateDir(), "guard state directory (with --offline)")
	if err := fs.Parse(args); err != nil {
		return err
	}

	var st guardapi.Status
	if *offline {
		svc, err := guardsvc.Open(ctx, guardsvc.Options{StateDir: *state})
		if err != nil {
			return err
		}
		if st, err = svc.Status(ctx); err != nil {
			return err
		}
	} else {
		cctx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		client := guardapi.NewClient(*pipe)
		defer client.Close()
		var err error
		if st, err = client.Status(cctx); err != nil {
			return err
		}
	}
	enc := json.NewEncoder(stdout)
	enc.SetIndent("", "  ")
	return enc.Encode(st)
}

func cmdBreakGlass(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) error {
	fs := flag.NewFlagSet("break-glass", flag.ContinueOnError)
	fs.SetOutput(stderr)
	state := fs.String("state", guardsvc.DefaultStateDir(), "guard state directory")
	enforceOS := fs.Bool("enforce", false, "converge real OS enforcement after release (needs Administrator)")
	hosts := fs.String("hosts", "", "hosts file path for --enforce (default: system hosts)")
	if err := fs.Parse(args); err != nil {
		return err
	}
	svc, err := guardsvc.Open(ctx, guardsvc.Options{StateDir: *state, Enforce: *enforceOS, HostsPath: *hosts})
	if err != nil {
		return err
	}
	return guardsvc.RunBreakGlass(ctx, svc.BreakGlass(), stdin, stdout)
}
