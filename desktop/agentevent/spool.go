package agentevent

// The spool is a directory inbox: liberty-hook drops one JSON AgentEvent per file
// (temp file + rename, so readers never see a partial write) and liberty-shell run
// streams and deletes them.

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// SpoolDirEnv overrides the default spool directory for both writer and reader.
const SpoolDirEnv = "LIBERTY_AGENT_EVENTS_DIR"

// SpoolExt is the extension of complete spool files; anything else (e.g. *.tmp) is ignored.
const SpoolExt = ".json"

// DefaultSpoolDir is $LIBERTY_AGENT_EVENTS_DIR, else %LOCALAPPDATA%\Liberty\agent-events,
// else "" (no spool).
func DefaultSpoolDir() string {
	if d := os.Getenv(SpoolDirEnv); d != "" {
		return d
	}
	if d := os.Getenv("LOCALAPPDATA"); d != "" {
		return filepath.Join(d, "Liberty", "agent-events")
	}
	return ""
}

// Valid reports whether ev uses only the sealed vocabulary.
func (ev AgentEvent) Valid() bool {
	switch ev.Agent {
	case ClaudeCode, Antigravity, Codex:
	default:
		return false
	}
	switch ev.Phase {
	case Working, NeedsInput, Completed:
	default:
		return false
	}
	return !ev.At.IsZero()
}

// WriteSpool atomically writes ev into dir as <unix-nanos>-<pid>.json and returns the path.
// File names sort chronologically.
func WriteSpool(dir string, ev AgentEvent) (string, error) {
	if !ev.Valid() {
		return "", fmt.Errorf("agentevent: refusing to spool invalid event %+v", ev)
	}
	body, err := json.Marshal(ev)
	if err != nil {
		return "", err
	}
	at := ev.At
	if at.IsZero() {
		at = time.Now()
	}
	name := fmt.Sprintf("%020d-%d%s", at.UnixNano(), os.Getpid(), SpoolExt)
	final := filepath.Join(dir, name)
	tmp, err := os.CreateTemp(dir, name+".*.tmp")
	if err != nil {
		return "", err
	}
	tmpName := tmp.Name()
	if _, err := tmp.Write(body); err != nil {
		_ = tmp.Close()
		_ = os.Remove(tmpName)
		return "", err
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpName)
		return "", err
	}
	if err := os.Rename(tmpName, final); err != nil {
		_ = os.Remove(tmpName)
		return "", err
	}
	return final, nil
}

// ReadSpool parses one spool file.
func ReadSpool(path string) (AgentEvent, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return AgentEvent{}, err
	}
	var ev AgentEvent
	if err := json.Unmarshal(raw, &ev); err != nil {
		return AgentEvent{}, fmt.Errorf("agentevent: %s: %w", filepath.Base(path), err)
	}
	if !ev.Valid() {
		return AgentEvent{}, fmt.Errorf("agentevent: %s: invalid event", filepath.Base(path))
	}
	return ev, nil
}
