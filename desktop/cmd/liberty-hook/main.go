// liberty-hook is a fail-open console forwarder for coding-agent lifecycle hooks
// (Claude Code, Antigravity, Codex). Whatever happens — missing pipe, slow stdin,
// malformed JSON, or panic — it prints "{}\n" to stdout and exits 0 within budget.
package main

import (
	"context"
	"encoding/json"
	"io"
	"os"
	"strings"
	"time"

	"liberty/desktop/agentevent"
)

const (
	hookBudget   = 50 * time.Millisecond
	maxInputByte = 64 * 1024
	pipePath     = `\\.\pipe\liberty-agents`
)

// Deliver is best-effort. No caller can act on a delivery error, so none is returned.
type Deliver func(ctx context.Context, ev agentevent.AgentEvent)

func main() {
	opts, rest := parseHookFlags(os.Args[1:], os.Getenv)
	hookMain(rest, os.Stdin, os.Stdout, opts.deliver(deliverPipe))
	os.Exit(0)
}

func hookMain(args []string, stdin io.Reader, stdout io.Writer, deliver Deliver) {
	defer func() {
		_ = recover()
		_, _ = io.WriteString(stdout, "{}\n")
	}()

	agent, hookName, ok := parseArgs(args)
	if !ok {
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), hookBudget)
	defer cancel()

	// Read stdin on a goroutine so an open-but-silent stdin can never stall past hookBudget.
	type readRes struct{ data []byte }
	ch := make(chan readRes, 1)
	go func() {
		b, _ := io.ReadAll(io.LimitReader(stdin, maxInputByte))
		ch <- readRes{data: b}
	}()

	var raw []byte
	select {
	case res := <-ch:
		raw = res.data
	case <-ctx.Done():
		return
	}

	ev, ok := parseHook(agent, hookName, raw, time.Now().UTC())
	if !ok {
		return
	}
	deliver(ctx, ev)
}

func parseArgs(args []string) (agentevent.AgentName, string, bool) {
	if len(args) < 2 {
		return "", "", false
	}
	switch strings.ToLower(strings.TrimSpace(args[0])) {
	case "claude", "claude_code", "claude-code":
		return agentevent.ClaudeCode, args[1], true
	case "antigravity", "agy":
		return agentevent.Antigravity, args[1], true
	case "codex":
		return agentevent.Codex, args[1], true
	default:
		return "", "", false
	}
}

// hookEnvelope decodes ONLY session identifier fields; all prompt/tool/path fields are discarded.
type hookEnvelope struct {
	SessionID      string `json:"session_id"`
	ConversationID string `json:"conversation_id"`
	ThreadID       string `json:"thread_id"`
	Type           string `json:"type"`
	Event          string `json:"event"`
}

func parseHook(agent agentevent.AgentName, hookName string, raw []byte, now time.Time) (agentevent.AgentEvent, bool) {
	var env hookEnvelope
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &env)
	}

	phase, ok := mapPhase(agent, hookName, env)
	if !ok {
		return agentevent.AgentEvent{}, false
	}

	rawID := env.SessionID
	if rawID == "" {
		rawID = env.ConversationID
	}
	if rawID == "" {
		rawID = env.ThreadID
	}

	return agentevent.AgentEvent{
		Agent: agent,
		Phase: phase,
		Run:   agentevent.HashRunKey(agent, rawID),
		At:    now,
	}, true
}

func mapPhase(agent agentevent.AgentName, hookName string, env hookEnvelope) (agentevent.AgentPhase, bool) {
	key := strings.ToLower(strings.TrimSpace(hookName))
	switch agent {
	case agentevent.ClaudeCode:
		switch key {
		case "userpromptsubmit", "pretooluse":
			return agentevent.Working, true
		case "notification":
			return agentevent.NeedsInput, true
		case "stop", "subagentstop":
			return agentevent.Completed, true
		}
	case agentevent.Antigravity:
		switch key {
		case "preinvocation", "pretooluse", "userpromptsubmit":
			return agentevent.Working, true
		case "stop":
			return agentevent.Completed, true
		}
	case agentevent.Codex:
		evt := strings.ToLower(strings.TrimSpace(env.Type))
		if evt == "" {
			evt = key
		}
		if evt == "agent-turn-complete" || key == "notify" || key == "stop" {
			return agentevent.Completed, true
		}
	}
	return "", false
}

// deliverPipe writes a single JSON line to \\.\pipe\liberty-agents if Liberty is running.
// If the pipe does not exist (Liberty closed) or cannot be opened immediately, it drops silently.
func deliverPipe(ctx context.Context, ev agentevent.AgentEvent) {
	payload, err := json.Marshal(ev)
	if err != nil {
		return
	}
	payload = append(payload, '\n')

	done := make(chan struct{})
	go func() {
		defer close(done)
		f, err := os.OpenFile(pipePath, os.O_WRONLY, 0)
		if err != nil {
			return // Liberty not running -> drop silently (no retry, no spool file)
		}
		_, _ = f.Write(payload)
		_ = f.Close()
	}()

	select {
	case <-done:
	case <-ctx.Done():
	}
}
