// Package uplink defines the two sealed unions crossing between liberty-shell and the VPS.
// Raw window samples cannot even be named here, and Downstream.RemoteTighten cannot carry a loosening edit.
package uplink

import (
	"context"
	"encoding/json"
	"fmt"

	"liberty/desktop/agentevent"
	"liberty/desktop/cmd/liberty-shell/internal/watch"
	"liberty/desktop/guardapi"
)

// Upstream is the complete sealed list of messages allowed to leave this PC.
type Upstream interface{ upstream() }

type (
	SendAggregate struct {
		DayAggregate watch.DayAggregate `json:"dayAggregate"`
	}
	SendAgent struct {
		Event    agentevent.AgentEvent `json:"event"`
		Activity string                `json:"activity"`
	}
	SendDrift struct {
		Category watch.Category `json:"category"`
		Minutes  int            `json:"minutes"`
		Activity string         `json:"activity"`
	}
	SendFirstUnlock struct {
		Day string `json:"day"`
	}
	SendLateNight struct {
		Day string `json:"day"`
	}
	SendLockReplica struct {
		Status guardapi.Status `json:"status"`
	}
)

func (SendAggregate) upstream()   {}
func (SendAgent) upstream()       {}
func (SendDrift) upstream()       {}
func (SendFirstUnlock) upstream() {}
func (SendLateNight) upstream()   {}
func (SendLockReplica) upstream() {}

// Downstream is the complete sealed list of messages the VPS may push to liberty-shell.
type Downstream interface{ downstream() }

type (
	// RemoteTighten accepts ONLY TighteningEdit: a compromised VPS cannot even open a gauntlet.
	RemoteTighten struct {
		Edits []guardapi.TighteningEdit `json:"edits"`
	}
	ReplaceRoastKit struct {
		Kit guardapi.RoastKit `json:"kit"`
	}
	ShowNudge struct {
		Text  string `json:"text"`
		Route string `json:"route"`
	}
	DestroySession struct {
		Session string `json:"session"`
	}
)

func (RemoteTighten) downstream()   {}
func (ReplaceRoastKit) downstream() {}
func (ShowNudge) downstream()       {}
func (DestroySession) downstream()  {}

type Client interface {
	Send(ctx context.Context, m Upstream) error
	Next(ctx context.Context) (Downstream, error)
}

// DecodeDownstream parses a server frame into the sealed Downstream union.
// Any remote_tighten containing a loosening verb is rejected by guardapi.DecodeTighteningEdits.
func DecodeDownstream(raw []byte) (Downstream, error) {
	var env struct {
		Type    string          `json:"type"`
		Edits   json.RawMessage `json:"edits,omitempty"`
		Kit     guardapi.RoastKit `json:"kit,omitempty"`
		Text    string          `json:"text,omitempty"`
		Route   string          `json:"route,omitempty"`
		Session string          `json:"session,omitempty"`
	}
	if err := json.Unmarshal(raw, &env); err != nil {
		return nil, fmt.Errorf("uplink: decode downstream: %w", err)
	}
	switch env.Type {
	case "remote_tighten":
		edits, err := guardapi.DecodeTighteningEdits(env.Edits)
		if err != nil {
			return nil, fmt.Errorf("uplink: remote_tighten rejected: %w", err)
		}
		return RemoteTighten{Edits: edits}, nil
	case "replace_roast_kit":
		return ReplaceRoastKit{Kit: env.Kit}, nil
	case "show_nudge":
		return ShowNudge{Text: env.Text, Route: env.Route}, nil
	case "destroy_session":
		return DestroySession{Session: env.Session}, nil
	default:
		return nil, fmt.Errorf("uplink: unknown downstream message %q", env.Type)
	}
}
