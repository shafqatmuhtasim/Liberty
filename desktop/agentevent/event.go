// Package agentevent defines the sanitized event vocabulary shared by liberty-hook and liberty-shell.
// By construction it holds NO prompt text, NO file paths, and NO arbitrary free-text fields.
package agentevent

import (
	"crypto/sha256"
	"encoding/hex"
	"time"
)

type AgentName string

const (
	ClaudeCode  AgentName = "claude_code"
	Antigravity AgentName = "antigravity"
	Codex       AgentName = "codex"
)

type AgentPhase string

const (
	Working    AgentPhase = "working"
	NeedsInput AgentPhase = "needs_input"
	Completed  AgentPhase = "completed"
)

// RunKey is a one-way truncated SHA-256 hash of an agent's session identifier.
// It cannot be reversed into a filesystem path, repository name, or prompt.
type RunKey string

func HashRunKey(agent AgentName, rawSessionID string) RunKey {
	if rawSessionID == "" {
		return ""
	}
	sum := sha256.Sum256([]byte(string(agent) + "\x00" + rawSessionID))
	return RunKey(hex.EncodeToString(sum[:12]))
}

// AgentEvent has no free-text field on purpose: hook payloads can carry prompts and paths.
type AgentEvent struct {
	Agent AgentName  `json:"agent"`
	Phase AgentPhase `json:"phase"`
	Run   RunKey     `json:"run"`
	At    time.Time  `json:"at"`
}
