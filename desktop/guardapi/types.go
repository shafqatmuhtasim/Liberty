// Package guardapi defines liberty-guard's complete public surface:
// sealed tightening/loosening edits, gauntlet inputs, status views, and the Warden interface.
// Zero network or LLM imports.
package guardapi

import (
	"context"
	"encoding/json"
	"fmt"
	"time"
)

type (
	PresetID  string
	AttemptID string
)

type Track string

const (
	TrackStandard   Track = "standard"
	TrackBreakGlass Track = "break_glass"
)

type Integrity string

const (
	IntegrityOK        Integrity = "ok"
	IntegrityRecovered Integrity = "recovered"
)

type BlockRule struct {
	Kind  string `json:"kind"` // "domain" | "pack" | "executable"
	Value string `json:"value"`
}

type Schedule struct {
	Preset PresetID       `json:"preset"`
	Days   []time.Weekday `json:"days"`
	From   string         `json:"from"` // local "HH:MM"
	To     string         `json:"to"`   // local "HH:MM"
}

type GauntletRules struct {
	Cooldown   time.Duration `json:"cooldown"`   // default 45s
	Roast      time.Duration `json:"roast"`      // default 30s
	Hold       time.Duration `json:"hold"`       // default 10s
	Confession string        `json:"confession"`
	Intensity  int           `json:"intensity"`  // 1..3
}

// UnmarshalJSON accepts both Go nanosecond durations (`cooldown`/`roast`/`hold`)
// and TypeScript domain second fields (`cooldownSec`/`roastSec`/`holdSec`).
func (g *GauntletRules) UnmarshalJSON(data []byte) error {
	var raw struct {
		Cooldown    time.Duration `json:"cooldown"`
		Roast       time.Duration `json:"roast"`
		Hold        time.Duration `json:"hold"`
		CooldownSec *int64        `json:"cooldownSec"`
		RoastSec    *int64        `json:"roastSec"`
		HoldSec     *int64        `json:"holdSec"`
		Confession  string        `json:"confession"`
		Intensity   int           `json:"intensity"`
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	g.Cooldown = raw.Cooldown
	g.Roast = raw.Roast
	g.Hold = raw.Hold
	if raw.CooldownSec != nil {
		g.Cooldown = time.Duration(*raw.CooldownSec) * time.Second
	}
	if raw.RoastSec != nil {
		g.Roast = time.Duration(*raw.RoastSec) * time.Second
	}
	if raw.HoldSec != nil {
		g.Hold = time.Duration(*raw.HoldSec) * time.Second
	}
	g.Confession = raw.Confession
	g.Intensity = raw.Intensity
	return nil
}

func DefaultGauntletRules() GauntletRules {
	return GauntletRules{
		Cooldown:   45 * time.Second,
		Roast:      30 * time.Second,
		Hold:       10 * time.Second,
		Confession: "I am choosing distraction over the work I promised to finish today.",
		Intensity:  2,
	}
}

// Edit is sealed. Direction lives in the Go type, never in a boolean flag.
type Edit interface{ edit() }

// TighteningEdit is the ONLY edit interface a remote (phone/VPS) path can decode.
type TighteningEdit interface {
	Edit
	tightens()
}

type (
	LockStart struct {
		Preset PresetID  `json:"preset"`
		Until  time.Time `json:"until"`
		Why    string    `json:"why"`
	}
	LockExtend struct {
		Until time.Time `json:"until"`
	}
	BlockAdd struct {
		Preset PresetID  `json:"preset"`
		Rule   BlockRule `json:"rule"`
	}
	AllowRemove struct {
		Preset PresetID  `json:"preset"`
		Rule   BlockRule `json:"rule"`
	}
	ScheduleAdd struct {
		Schedule Schedule `json:"schedule"`
	}
	// GauntletTighten only raises thresholds (longer timers / higher intensity).
	GauntletTighten struct {
		Rules GauntletRules `json:"rules"`
	}

	LockShorten struct {
		Until time.Time `json:"until"`
	}
	LockRelease struct{}
	BlockRemove struct {
		Preset PresetID  `json:"preset"`
		Rule   BlockRule `json:"rule"`
	}
	AllowAdd struct {
		Preset PresetID  `json:"preset"`
		Rule   BlockRule `json:"rule"`
	}
	ScheduleRemove struct {
		Schedule Schedule `json:"schedule"`
	}
	// GauntletLoosen lowers any threshold and is strictly local-keyboard gated.
	GauntletLoosen struct {
		Rules GauntletRules `json:"rules"`
	}
)

func (LockStart) edit()          {}
func (LockStart) tightens()      {}
func (LockExtend) edit()         {}
func (LockExtend) tightens()     {}
func (BlockAdd) edit()           {}
func (BlockAdd) tightens()       {}
func (AllowRemove) edit()        {}
func (AllowRemove) tightens()    {}
func (ScheduleAdd) edit()        {}
func (ScheduleAdd) tightens()    {}
func (GauntletTighten) edit()    {}
func (GauntletTighten) tightens() {}

func (LockShorten) edit()    {}
func (LockRelease) edit()    {}
func (BlockRemove) edit()    {}
func (AllowAdd) edit()       {}
func (ScheduleRemove) edit() {}
func (GauntletLoosen) edit() {}

// DecodeTighteningEdits decodes a JSON array from the remote phone/VPS relay.
// It has NO branch for any loosening verb: a compromised VPS cannot even construct one.
func DecodeTighteningEdits(raw []byte) ([]TighteningEdit, error) {
	var envelopes []json.RawMessage
	if err := json.Unmarshal(raw, &envelopes); err != nil {
		return nil, fmt.Errorf("guardapi: decode tightening edits: %w", err)
	}
	if len(envelopes) == 0 {
		return nil, fmt.Errorf("guardapi: empty tightening edits batch")
	}
	out := make([]TighteningEdit, 0, len(envelopes))
	for i, item := range envelopes {
		var tag struct {
			Edit string `json:"edit"`
		}
		if err := json.Unmarshal(item, &tag); err != nil {
			return nil, fmt.Errorf("guardapi: edit[%d] missing tag: %w", i, err)
		}
		switch tag.Edit {
		case "lock.start":
			var v LockStart
			if err := json.Unmarshal(item, &v); err != nil {
				return nil, fmt.Errorf("guardapi: edit[%d] lock.start: %w", i, err)
			}
			out = append(out, v)
		case "lock.extend":
			var v LockExtend
			if err := json.Unmarshal(item, &v); err != nil {
				return nil, fmt.Errorf("guardapi: edit[%d] lock.extend: %w", i, err)
			}
			out = append(out, v)
		case "block.add":
			var v BlockAdd
			if err := json.Unmarshal(item, &v); err != nil {
				return nil, fmt.Errorf("guardapi: edit[%d] block.add: %w", i, err)
			}
			out = append(out, v)
		case "allow.remove":
			var v AllowRemove
			if err := json.Unmarshal(item, &v); err != nil {
				return nil, fmt.Errorf("guardapi: edit[%d] allow.remove: %w", i, err)
			}
			out = append(out, v)
		case "schedule.add":
			var v ScheduleAdd
			if err := json.Unmarshal(item, &v); err != nil {
				return nil, fmt.Errorf("guardapi: edit[%d] schedule.add: %w", i, err)
			}
			out = append(out, v)
		case "gauntlet.tighten":
			var v GauntletTighten
			if err := json.Unmarshal(item, &v); err != nil {
				return nil, fmt.Errorf("guardapi: edit[%d] gauntlet.tighten: %w", i, err)
			}
			out = append(out, v)
		default:
			return nil, fmt.Errorf("guardapi: edit[%d] rejected non-tightening verb %q", i, tag.Edit)
		}
	}
	return out, nil
}

// Input is everything a human can do to a running gauntlet. There is no "skip".
type Input interface{ input() }

type (
	Poll      struct{}
	Type      struct{ Append string }
	Next      struct{}
	Hold      struct{ Down bool }
	NeverMind struct{} // valid in every stage
)

func (Poll) input()      {}
func (Type) input()      {}
func (Next) input()      {}
func (Hold) input()      {}
func (NeverMind) input() {}

type Health struct {
	Name    string `json:"name"`
	Healthy bool   `json:"healthy"`
	Detail  string `json:"detail,omitempty"`
}

type StageView struct {
	Stage         string        `json:"stage"` // "cooldown" | "confession" | "roast" | "shame_hold"
	SecondsLeft   int           `json:"secondsLeft"`
	Why           string        `json:"why,omitempty"`
	MinutesLasted int           `json:"minutesLasted,omitempty"`
	Phrase        string        `json:"phrase,omitempty"`
	Accepted      int           `json:"accepted,omitempty"`
	RoastLines    []string      `json:"roastLines,omitempty"`
	Held          time.Duration `json:"held,omitempty"`
	Needed        time.Duration `json:"needed,omitempty"`
}

type GauntletView struct {
	Attempt    AttemptID `json:"attempt"`
	Track      Track     `json:"track"`
	Escalation int       `json:"escalation"`
	Stage      StageView `json:"stage"`
}

type LockView struct {
	Preset    PresetID  `json:"preset"`
	StartedAt time.Time `json:"startedAt"`
	Until     time.Time `json:"until"`
	Why       string    `json:"why"`
}

type Status struct {
	Locked    *LockView     `json:"locked"` // nil = open
	Gauntlet  *GauntletView `json:"gauntlet"`
	Integrity Integrity     `json:"integrity"`
	Enforcers []Health      `json:"enforcers"`
}

// RoastKit is pre-written so the gauntlet never waits on a model or a network.
// Empty Lines purges personalized roasts cleanly on forget(); the gauntlet falls back to built-in templates.
type RoastKit struct {
	AsOfStateVersion uint64   `json:"asOfStateVersion"`
	Lines            []string `json:"lines"`
}

// Warden has no SetPolicy and no Unlock. Apply is how you ask for ANY change;
// loosening while locked comes back as a gauntlet in Status.
type Warden interface {
	Status(ctx context.Context) (Status, error)
	Apply(ctx context.Context, edits []Edit) (Status, error)
	Advance(ctx context.Context, attempt AttemptID, in Input) (Status, error)
	PutRoastKit(ctx context.Context, kit RoastKit) error
	Watch(ctx context.Context) (<-chan Status, error)
}
