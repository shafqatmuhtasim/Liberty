package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"

	"liberty/desktop/agentevent"
)

// hookOptions controls the spool inbox that `liberty-shell run` drains.
//
// Directory resolution: --events-dir DIR, else $LIBERTY_AGENT_EVENTS_DIR, else
// %LOCALAPPDATA%\Liberty\agent-events. An explicit directory is created on demand; the
// default one is only used if it already exists (liberty-shell run creates it), so a PC
// without the shell never accumulates files. --no-spool disables spooling.
type hookOptions struct {
	eventsDir string
	explicit  bool
	noSpool   bool
}

// parseHookFlags strips liberty-hook's own flags from anywhere in args and returns the
// remaining positional arguments (<agent> <hook>). It never fails: unknown input is passed on.
func parseHookFlags(args []string, getenv func(string) string) (hookOptions, []string) {
	var opts hookOptions
	rest := make([]string, 0, len(args))
	for i := 0; i < len(args); i++ {
		a := args[i]
		switch {
		case a == "--no-spool":
			opts.noSpool = true
		case a == "--events-dir" && i+1 < len(args):
			opts.eventsDir, opts.explicit = args[i+1], true
			i++
		case strings.HasPrefix(a, "--events-dir="):
			opts.eventsDir, opts.explicit = strings.TrimPrefix(a, "--events-dir="), true
		default:
			rest = append(rest, a)
		}
	}
	if opts.eventsDir == "" {
		if d := getenv(agentevent.SpoolDirEnv); d != "" {
			opts.eventsDir, opts.explicit = d, true
		} else if d := getenv("LOCALAPPDATA"); d != "" {
			opts.eventsDir = filepath.Join(d, "Liberty", "agent-events")
		}
	}
	return opts, rest
}

// spoolDir returns the directory to spool into, or "" when spooling is off.
func (o hookOptions) spoolDir() string {
	if o.noSpool || o.eventsDir == "" {
		return ""
	}
	if o.explicit {
		if err := os.MkdirAll(o.eventsDir, 0o700); err != nil {
			return ""
		}
		return o.eventsDir
	}
	if fi, err := os.Stat(o.eventsDir); err != nil || !fi.IsDir() {
		return ""
	}
	return o.eventsDir
}

// deliver spools the event (best-effort, silent) and then hands it to next.
func (o hookOptions) deliver(next Deliver) Deliver {
	return func(ctx context.Context, ev agentevent.AgentEvent) {
		if dir := o.spoolDir(); dir != "" {
			_, _ = agentevent.WriteSpool(dir, ev)
		}
		if next != nil {
			next(ctx, ev)
		}
	}
}
