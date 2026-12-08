package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"liberty/desktop/agentevent"
)

func TestParseHookFlags(t *testing.T) {
	env := map[string]string{"LOCALAPPDATA": `C:\Users\x\AppData\Local`}
	getenv := func(k string) string { return env[k] }

	opts, rest := parseHookFlags([]string{"--events-dir", "D:/inbox", "claude", "Stop"}, getenv)
	if opts.eventsDir != "D:/inbox" || !opts.explicit || strings.Join(rest, " ") != "claude Stop" {
		t.Fatalf("explicit flag: %+v %v", opts, rest)
	}
	opts, rest = parseHookFlags([]string{"codex", "notify", "--no-spool"}, getenv)
	if !opts.noSpool || strings.Join(rest, " ") != "codex notify" {
		t.Fatalf("no-spool: %+v %v", opts, rest)
	}
	opts, _ = parseHookFlags([]string{"claude", "Stop"}, getenv)
	if opts.explicit || opts.eventsDir != filepath.Join(env["LOCALAPPDATA"], "Liberty", "agent-events") {
		t.Fatalf("default dir: %+v", opts)
	}
	env[agentevent.SpoolDirEnv] = "E:/env-inbox"
	opts, _ = parseHookFlags([]string{"claude", "Stop"}, getenv)
	if !opts.explicit || opts.eventsDir != "E:/env-inbox" {
		t.Fatalf("env dir: %+v", opts)
	}
}

func TestHookSpoolsSanitizedEventAtomically(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "inbox")
	opts, rest := parseHookFlags([]string{"--events-dir=" + dir, "claude_code", "Notification"}, func(string) string { return "" })

	var out bytes.Buffer
	hookMain(rest, strings.NewReader(`{"session_id":"s-9","message":"PRIVATE TEXT","cwd":"C:\\secret"}`), &out, opts.deliver(nil))
	if out.String() != "{}\n" {
		t.Fatalf("stdout = %q", out.String())
	}
	entries, err := os.ReadDir(dir)
	if err != nil || len(entries) != 1 || !strings.HasSuffix(entries[0].Name(), agentevent.SpoolExt) {
		t.Fatalf("spool dir: %v %v", entries, err)
	}
	path := filepath.Join(dir, entries[0].Name())
	raw, _ := os.ReadFile(path)
	if strings.Contains(string(raw), "PRIVATE") || strings.Contains(string(raw), "secret") || strings.Contains(string(raw), "s-9") {
		t.Fatalf("spool leaked hook payload: %s", raw)
	}
	ev, err := agentevent.ReadSpool(path)
	if err != nil || ev.Agent != agentevent.ClaudeCode || ev.Phase != agentevent.NeedsInput {
		t.Fatalf("spooled event: %+v %v", ev, err)
	}
}

func TestHookDefaultSpoolRequiresExistingDir(t *testing.T) {
	missing := filepath.Join(t.TempDir(), "absent")
	opts := hookOptions{eventsDir: missing}
	if opts.spoolDir() != "" {
		t.Fatal("default (non-explicit) spool dir must not be created")
	}
	if _, err := os.Stat(missing); !os.IsNotExist(err) {
		t.Fatal("default spool dir was created")
	}
}
