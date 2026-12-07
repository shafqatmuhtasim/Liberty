// Package ratchet owns lockdown configuration, the one-way active-lock ratchet,
// and the 24-hour remote lock cap. Pure logic, zero I/O.
package ratchet

import (
	"slices"
	"strings"
	"time"

	"liberty/desktop/guardapi"
)

// MaxRemoteLockDuration caps phone/VPS-triggered LockStart/LockExtend edits so a
// compromised VPS or typo can never lock the PC indefinitely. Local PC locks are uncapped.
const MaxRemoteLockDuration = 24 * time.Hour

type Blockset struct {
	Domains      []string `json:"domains"`
	AllowDomains []string `json:"allowDomains"`
	// Exact full executable paths (UseFilter+FilterFullPath); dev javaw.exe is never matched.
	Executables []string `json:"executables"`
}

type Preset struct {
	ID     guardapi.PresetID `json:"id"`
	Name   string            `json:"name"`
	Blocks Blockset          `json:"blocks"`
}

type Config struct {
	Presets   map[guardapi.PresetID]Preset `json:"presets"`
	Schedules []guardapi.Schedule          `json:"schedules"`
	Rules     guardapi.GauntletRules       `json:"rules"`
}

type LockSession struct {
	Preset    guardapi.PresetID `json:"preset"`
	Why       string            `json:"why"`
	StartedAt time.Time         `json:"startedAt"`
	Until     time.Time         `json:"until"`
	// Resolved copy: editing a preset elsewhere cannot thin a running lock.
	Blocks Blockset `json:"blocks"`
}

type FoldedEarly struct {
	At            time.Time      `json:"at"`
	MinutesLasted int            `json:"minutesLasted"`
	Track         guardapi.Track `json:"track"`
}

type State struct {
	Seq           uint64        `json:"seq"`
	Config        Config        `json:"config"`
	Active        *LockSession  `json:"active"`
	AttemptsToday int           `json:"attemptsToday"`
	WallHighWater time.Time     `json:"wallHighWater"`
	Unsynced      []FoldedEarly `json:"unsynced"`
}

func DefaultState() State {
	return State{
		Config: Config{
			Presets: map[guardapi.PresetID]Preset{
				"deep-code": {
					ID:   "deep-code",
					Name: "Deep Code",
					Blocks: Blockset{
						Domains: []string{"x.com", "twitter.com", "youtube.com", "reddit.com"},
					},
				},
			},
			Rules: guardapi.DefaultGauntletRules(),
		},
	}
}

func (s State) Clone() State {
	out := s
	out.Config.Presets = make(map[guardapi.PresetID]Preset, len(s.Config.Presets))
	for k, p := range s.Config.Presets {
		p.Blocks = p.Blocks.Clone()
		out.Config.Presets[k] = p
	}
	out.Config.Schedules = slices.Clone(s.Config.Schedules)
	if s.Active != nil {
		cp := *s.Active
		cp.Blocks = cp.Blocks.Clone()
		out.Active = &cp
	}
	out.Unsynced = slices.Clone(s.Unsynced)
	return out
}

func (b Blockset) Clone() Blockset {
	return Blockset{
		Domains:      slices.Clone(b.Domains),
		AllowDomains: slices.Clone(b.AllowDomains),
		Executables:  slices.Clone(b.Executables),
	}
}

// ClampRemoteTighten caps LockStart/LockExtend deadlines to now + MaxRemoteLockDuration. Pure.
func ClampRemoteTighten(edits []guardapi.TighteningEdit, now time.Time) []guardapi.Edit {
	maxUntil := now.Add(MaxRemoteLockDuration)
	out := make([]guardapi.Edit, 0, len(edits))
	for _, e := range edits {
		switch v := e.(type) {
		case guardapi.LockStart:
			if v.Until.After(maxUntil) {
				v.Until = maxUntil
			}
			out = append(out, v)
		case guardapi.LockExtend:
			if v.Until.After(maxUntil) {
				v.Until = maxUntil
			}
			out = append(out, v)
		default:
			out = append(out, e)
		}
	}
	return out
}

// Decide splits a request into what applies immediately and what must be earned via the gauntlet. Pure.
// Invariant: if s.Active != nil (and not expired), AtLeastAsStrict(next, s) is ALWAYS true.
func Decide(s State, edits []guardapi.Edit, now time.Time) (next State, owed []guardapi.Edit) {
	next = s.Clone()
	if next.Active != nil && !now.Before(next.Active.Until) {
		next.Active = nil
	}

	// While Lockdown is OFF, full control applies immediately.
	if next.Active == nil {
		for _, e := range edits {
			applyUnrestricted(&next, e, now)
		}
		return next, nil
	}

	// While Lockdown is ON, only monotone tightening applies immediately; everything else is owed.
	for _, e := range edits {
		switch v := e.(type) {
		case guardapi.LockStart:
			applyTighteningStart(&next, v, now)
		case guardapi.LockExtend:
			if v.Until.After(next.Active.Until) {
				next.Active.Until = v.Until
			}
		case guardapi.BlockAdd:
			addRule(&next.Config, v.Preset, v.Rule)
			if v.Preset == "" || v.Preset == next.Active.Preset {
				addBlockRule(&next.Active.Blocks, v.Rule)
			}
		case guardapi.AllowRemove:
			removeAllow(&next.Config, v.Preset, v.Rule)
			if v.Preset == "" || v.Preset == next.Active.Preset {
				next.Active.Blocks.AllowDomains = removeStr(next.Active.Blocks.AllowDomains, norm(v.Rule.Value))
			}
		case guardapi.ScheduleAdd:
			next.Config.Schedules = appendScheduleUnique(next.Config.Schedules, v.Schedule)
		case guardapi.GauntletTighten:
			if isGauntletNoWeaker(v.Rules, next.Config.Rules) {
				next.Config.Rules = joinGauntletTighter(next.Config.Rules, v.Rules)
			} else {
				owed = append(owed, v)
			}
		default:
			owed = append(owed, e)
		}
	}
	return next, owed
}

// Loosen applies earned loosening edits. Call ONLY from warden.Advance on VerdictReleased.
func Loosen(s State, owed []guardapi.Edit, now time.Time) State {
	next := s.Clone()
	for _, e := range owed {
		applyUnrestricted(&next, e, now)
	}
	return next
}

// AtLeastAsStrict verifies the active-lock ratchet invariant: a is >= as strict as b.
func AtLeastAsStrict(a, b State) bool {
	if b.Active == nil {
		return true
	}
	if a.Active == nil {
		return false
	}
	if a.Active.Until.Before(b.Active.Until) {
		return false
	}
	if !isSuperset(a.Active.Blocks.Domains, b.Active.Blocks.Domains) {
		return false
	}
	if !isSuperset(a.Active.Blocks.Executables, b.Active.Blocks.Executables) {
		return false
	}
	if !isSuperset(b.Active.Blocks.AllowDomains, a.Active.Blocks.AllowDomains) {
		return false
	}
	if !isGauntletNoWeaker(a.Config.Rules, b.Config.Rules) {
		return false
	}
	if len(a.Config.Schedules) < len(b.Config.Schedules) {
		return false
	}
	return true
}

func applyUnrestricted(s *State, e guardapi.Edit, now time.Time) {
	switch v := e.(type) {
	case guardapi.LockStart:
		applyTighteningStart(s, v, now)
	case guardapi.LockExtend:
		if s.Active != nil && v.Until.After(s.Active.Until) {
			s.Active.Until = v.Until
		}
	case guardapi.LockShorten:
		if s.Active != nil && v.Until.Before(s.Active.Until) {
			if !v.Until.After(now) {
				s.Active = nil
			} else {
				s.Active.Until = v.Until
			}
		}
	case guardapi.LockRelease:
		s.Active = nil
	case guardapi.BlockAdd:
		addRule(&s.Config, v.Preset, v.Rule)
		if s.Active != nil && (v.Preset == "" || v.Preset == s.Active.Preset) {
			addBlockRule(&s.Active.Blocks, v.Rule)
		}
	case guardapi.BlockRemove:
		removeRule(&s.Config, v.Preset, v.Rule)
		if s.Active != nil && (v.Preset == "" || v.Preset == s.Active.Preset) {
			removeBlockRule(&s.Active.Blocks, v.Rule)
		}
	case guardapi.AllowAdd:
		addAllow(&s.Config, v.Preset, v.Rule)
		if s.Active != nil && (v.Preset == "" || v.Preset == s.Active.Preset) {
			s.Active.Blocks.AllowDomains = addStr(s.Active.Blocks.AllowDomains, norm(v.Rule.Value))
		}
	case guardapi.AllowRemove:
		removeAllow(&s.Config, v.Preset, v.Rule)
		if s.Active != nil && (v.Preset == "" || v.Preset == s.Active.Preset) {
			s.Active.Blocks.AllowDomains = removeStr(s.Active.Blocks.AllowDomains, norm(v.Rule.Value))
		}
	case guardapi.ScheduleAdd:
		s.Config.Schedules = appendScheduleUnique(s.Config.Schedules, v.Schedule)
	case guardapi.ScheduleRemove:
		s.Config.Schedules = removeSchedule(s.Config.Schedules, v.Schedule)
	case guardapi.GauntletTighten:
		s.Config.Rules = joinGauntletTighter(s.Config.Rules, v.Rules)
	case guardapi.GauntletLoosen:
		s.Config.Rules = mergeGauntletLooser(s.Config.Rules, v.Rules)
	}
}

func applyTighteningStart(s *State, v guardapi.LockStart, now time.Time) {
	if !v.Until.After(now) {
		return
	}
	preset, ok := s.Config.Presets[v.Preset]
	blocks := Blockset{}
	if ok {
		blocks = preset.Blocks.Clone()
	}
	if s.Active == nil {
		s.Active = &LockSession{
			Preset:    v.Preset,
			Why:       v.Why,
			StartedAt: now,
			Until:     v.Until,
			Blocks:    blocks,
		}
		return
	}
	// Starting another lock while locked is a join: union(blocks), intersection(allows), max(until).
	if v.Until.After(s.Active.Until) {
		s.Active.Until = v.Until
	}
	for _, d := range blocks.Domains {
		s.Active.Blocks.Domains = addStr(s.Active.Blocks.Domains, norm(d))
	}
	for _, x := range blocks.Executables {
		s.Active.Blocks.Executables = addStr(s.Active.Blocks.Executables, x)
	}
	// Never widen allowlist on a join.
	if len(blocks.AllowDomains) > 0 {
		s.Active.Blocks.AllowDomains = intersectStr(s.Active.Blocks.AllowDomains, blocks.AllowDomains)
	}
}

func addRule(c *Config, id guardapi.PresetID, rule guardapi.BlockRule) {
	if c.Presets == nil {
		c.Presets = map[guardapi.PresetID]Preset{}
	}
	p := c.Presets[id]
	p.ID = id
	addBlockRule(&p.Blocks, rule)
	c.Presets[id] = p
}

func removeRule(c *Config, id guardapi.PresetID, rule guardapi.BlockRule) {
	p, ok := c.Presets[id]
	if !ok {
		return
	}
	removeBlockRule(&p.Blocks, rule)
	c.Presets[id] = p
}

func addAllow(c *Config, id guardapi.PresetID, rule guardapi.BlockRule) {
	if c.Presets == nil {
		c.Presets = map[guardapi.PresetID]Preset{}
	}
	p := c.Presets[id]
	p.ID = id
	p.Blocks.AllowDomains = addStr(p.Blocks.AllowDomains, norm(rule.Value))
	c.Presets[id] = p
}

func removeAllow(c *Config, id guardapi.PresetID, rule guardapi.BlockRule) {
	p, ok := c.Presets[id]
	if !ok {
		return
	}
	p.Blocks.AllowDomains = removeStr(p.Blocks.AllowDomains, norm(rule.Value))
	c.Presets[id] = p
}

func addBlockRule(b *Blockset, r guardapi.BlockRule) {
	switch r.Kind {
	case "domain", "pack":
		b.Domains = addStr(b.Domains, norm(r.Value))
	case "executable":
		b.Executables = addStr(b.Executables, strings.TrimSpace(r.Value))
	}
}

func removeBlockRule(b *Blockset, r guardapi.BlockRule) {
	switch r.Kind {
	case "domain", "pack":
		b.Domains = removeStr(b.Domains, norm(r.Value))
	case "executable":
		b.Executables = removeStr(b.Executables, strings.TrimSpace(r.Value))
	}
}

func isGauntletNoWeaker(next, prev guardapi.GauntletRules) bool {
	if next.Cooldown > 0 && next.Cooldown < prev.Cooldown {
		return false
	}
	if next.Roast > 0 && next.Roast < prev.Roast {
		return false
	}
	if next.Hold > 0 && next.Hold < prev.Hold {
		return false
	}
	if next.Intensity > 0 && next.Intensity < prev.Intensity {
		return false
	}
	if next.Confession != "" && prev.Confession != "" && len([]rune(next.Confession)) < len([]rune(prev.Confession)) {
		return false
	}
	return true
}

func joinGauntletTighter(base, delta guardapi.GauntletRules) guardapi.GauntletRules {
	out := base
	if delta.Cooldown > out.Cooldown {
		out.Cooldown = delta.Cooldown
	}
	if delta.Roast > out.Roast {
		out.Roast = delta.Roast
	}
	if delta.Hold > out.Hold {
		out.Hold = delta.Hold
	}
	if delta.Intensity > out.Intensity {
		out.Intensity = delta.Intensity
	}
	if len(delta.Confession) >= len(base.Confession) && delta.Confession != "" {
		out.Confession = delta.Confession
	}
	return out
}

func mergeGauntletLooser(base, delta guardapi.GauntletRules) guardapi.GauntletRules {
	out := base
	if delta.Cooldown > 0 {
		out.Cooldown = delta.Cooldown
	}
	if delta.Roast > 0 {
		out.Roast = delta.Roast
	}
	if delta.Hold > 0 {
		out.Hold = delta.Hold
	}
	if delta.Intensity >= 1 && delta.Intensity <= 3 {
		out.Intensity = delta.Intensity
	}
	if delta.Confession != "" {
		out.Confession = delta.Confession
	}
	return out
}

func norm(s string) string { return strings.ToLower(strings.TrimSpace(s)) }

func addStr(list []string, v string) []string {
	if v == "" || slices.Contains(list, v) {
		return list
	}
	return append(list, v)
}

func removeStr(list []string, v string) []string {
	out := make([]string, 0, len(list))
	for _, x := range list {
		if x != v {
			out = append(out, x)
		}
	}
	return out
}

func intersectStr(a, b []string) []string {
	out := make([]string, 0, len(a))
	for _, x := range a {
		if slices.Contains(b, x) {
			out = append(out, x)
		}
	}
	return out
}

func isSuperset(sup, sub []string) bool {
	for _, x := range sub {
		if !slices.Contains(sup, x) {
			return false
		}
	}
	return true
}

func scheduleEq(a, b guardapi.Schedule) bool {
	return a.Preset == b.Preset && a.From == b.From && a.To == b.To && slices.Equal(a.Days, b.Days)
}

func appendScheduleUnique(list []guardapi.Schedule, s guardapi.Schedule) []guardapi.Schedule {
	for _, existing := range list {
		if scheduleEq(existing, s) {
			return list
		}
	}
	return append(list, s)
}

func removeSchedule(list []guardapi.Schedule, s guardapi.Schedule) []guardapi.Schedule {
	out := make([]guardapi.Schedule, 0, len(list))
	for _, existing := range list {
		if !scheduleEq(existing, s) {
			out = append(out, existing)
		}
	}
	return out
}
