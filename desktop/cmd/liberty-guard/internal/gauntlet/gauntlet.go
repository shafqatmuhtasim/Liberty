// Package gauntlet implements the guard-owned 4-stage Unlock Gauntlet state machine.
// Timers use a monotonic sleep-excluding clock, and paste rejection is enforced here — never only in UI.
package gauntlet

import (
	"math"
	"time"
	"unicode/utf8"

	"liberty/desktop/guardapi"
)

// Mono is a sleep-excluding monotonic timestamp (closing the laptop lid does not run out a cooldown).
type Mono time.Duration

const (
	MaxRunesPerType  = 3
	MinDelayPerRune  = 40 * time.Millisecond
	MaxHoldPulseGap  = 500 * time.Millisecond
	BreakGlassFactor = 3
)

type Verdict int

const (
	VerdictPending Verdict = iota
	VerdictReleased
	VerdictAbandoned
)

type stage interface{ stage() }

type (
	cooldownStage struct {
		readyAt       Mono
		why           string
		minutesLasted int
	}
	confessionStage struct {
		phrase   string
		accepted int
		lastAt   Mono
		hasTyped bool
	}
	roastStage struct {
		lines   []string
		readyAt Mono
	}
	shameHoldStage struct {
		held      time.Duration
		needed    time.Duration
		lastPulse Mono
		down      bool
	}
)

func (cooldownStage) stage()   {}
func (confessionStage) stage() {}
func (roastStage) stage()      {}
func (shameHoldStage) stage()  {}

type Machine struct {
	ID         guardapi.AttemptID
	Track      guardapi.Track
	Escalation int
	Owed       []guardapi.Edit
	stage      stage
}

var defaultRoastTemplates = []string{
	"You set this lock for a reason. The feed will still be loud when the timer ends.",
	"Folding early goes straight onto your weekly review. Stay in the editor.",
}

func Start(
	id guardapi.AttemptID,
	track guardapi.Track,
	escalation int,
	owed []guardapi.Edit,
	why string,
	minutesLasted int,
	now Mono,
	rules guardapi.GauntletRules,
) Machine {
	if escalation < 1 {
		escalation = 1
	}
	cd := rules.Cooldown
	if cd <= 0 {
		cd = 45 * time.Second
	}
	mult := escalation
	if track == guardapi.TrackBreakGlass {
		mult *= BreakGlassFactor
	}
	return Machine{
		ID:         id,
		Track:      track,
		Escalation: escalation,
		Owed:       owed,
		stage: cooldownStage{
			readyAt:       now + Mono(cd*time.Duration(mult)),
			why:           why,
			minutesLasted: minutesLasted,
		},
	}
}

func Step(g Machine, in guardapi.Input, now Mono, rules guardapi.GauntletRules, kit guardapi.RoastKit) (Machine, Verdict) {
	if _, ok := in.(guardapi.NeverMind); ok {
		return g, VerdictAbandoned
	}

	switch st := g.stage.(type) {
	case cooldownStage:
		if _, ok := in.(guardapi.Next); ok && now >= st.readyAt {
			phrase := rules.Confession
			if phrase == "" {
				phrase = guardapi.DefaultGauntletRules().Confession
			}
			g.stage = confessionStage{phrase: phrase, accepted: 0, lastAt: now}
		}
		return g, VerdictPending

	case confessionStage:
		t, ok := in.(guardapi.Type)
		if !ok || t.Append == "" {
			return g, VerdictPending
		}
		runes := []rune(t.Append)
		// Reject paste jumps (> 3 runes in a single message).
		if len(runes) > MaxRunesPerType {
			return g, VerdictPending
		}
		// Enforce minimum human typing cadence (>= 40ms per rune after first keystroke).
		if st.hasTyped {
			needed := Mono(MinDelayPerRune * time.Duration(len(runes)))
			if now-st.lastAt < needed {
				return g, VerdictPending
			}
		}
		target := []rune(st.phrase)
		if st.accepted+len(runes) > len(target) {
			return g, VerdictPending
		}
		for i, r := range runes {
			if target[st.accepted+i] != r {
				return g, VerdictPending
			}
		}
		st.accepted += len(runes)
		st.lastAt = now
		st.hasTyped = true
		if st.accepted == len(target) {
			roastDur := rules.Roast
			if roastDur <= 0 {
				roastDur = 30 * time.Second
			}
			lines := kit.Lines
			if len(lines) == 0 {
				lines = defaultRoastTemplates
			}
			g.stage = roastStage{
				lines:   append([]string(nil), lines...),
				readyAt: now + Mono(roastDur),
			}
		} else {
			g.stage = st
		}
		return g, VerdictPending

	case roastStage:
		if _, ok := in.(guardapi.Next); ok && now >= st.readyAt {
			holdDur := rules.Hold
			if holdDur <= 0 {
				holdDur = 10 * time.Second
			}
			g.stage = shameHoldStage{needed: holdDur}
		}
		return g, VerdictPending

	case shameHoldStage:
		switch v := in.(type) {
		case guardapi.Hold:
			if !v.Down {
				st.down = false
				st.held = 0
				g.stage = st
				return g, VerdictPending
			}
			if !st.down {
				st.down = true
				st.lastPulse = now
				g.stage = st
				return g, VerdictPending
			}
			delta := time.Duration(now - st.lastPulse)
			if delta < 0 || delta > MaxHoldPulseGap {
				// Heartbeat gap too large -> reset progress.
				st.held = 0
				st.lastPulse = now
				g.stage = st
				return g, VerdictPending
			}
			st.held += delta
			st.lastPulse = now
			g.stage = st
			if st.held >= st.needed {
				return g, VerdictReleased
			}
			return g, VerdictPending
		case guardapi.Poll:
			if st.down && time.Duration(now-st.lastPulse) > MaxHoldPulseGap {
				st.down = false
				st.held = 0
				g.stage = st
			}
			return g, VerdictPending
		}
		return g, VerdictPending
	}
	return g, VerdictPending
}

func (g Machine) View(now Mono) guardapi.GauntletView {
	var sv guardapi.StageView
	switch st := g.stage.(type) {
	case cooldownStage:
		sv = guardapi.StageView{
			Stage:         "cooldown",
			SecondsLeft:   secsRemaining(now, st.readyAt),
			Why:           st.why,
			MinutesLasted: st.minutesLasted,
		}
	case confessionStage:
		sv = guardapi.StageView{
			Stage:    "confession",
			Phrase:   st.phrase,
			Accepted: st.accepted,
		}
	case roastStage:
		sv = guardapi.StageView{
			Stage:       "roast",
			SecondsLeft: secsRemaining(now, st.readyAt),
			RoastLines:  append([]string(nil), st.lines...),
		}
	case shameHoldStage:
		sv = guardapi.StageView{
			Stage:  "shame_hold",
			Held:   st.held,
			Needed: st.needed,
		}
	}
	return guardapi.GauntletView{
		Attempt:    g.ID,
		Track:      g.Track,
		Escalation: g.Escalation,
		Stage:      sv,
	}
}

func secsRemaining(now, readyAt Mono) int {
	if now >= readyAt {
		return 0
	}
	return int(math.Ceil(time.Duration(readyAt - now).Seconds()))
}

// RuneCount returns the UTF-8 rune count of s (helper for tests & views).
func RuneCount(s string) int { return utf8.RuneCountInString(s) }
