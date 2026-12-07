package gauntlet_test

import (
	"testing"
	"time"

	"liberty/desktop/cmd/liberty-guard/internal/gauntlet"
	"liberty/desktop/guardapi"
)

func TestGauntlet_FullFlowAndBreakGlassScaling(t *testing.T) {
	rules := guardapi.GauntletRules{
		Cooldown:   45 * time.Second,
		Roast:      30 * time.Second,
		Hold:       10 * time.Second,
		Confession: "focus now",
		Intensity:  2,
	}
	kit := guardapi.RoastKit{AsOfStateVersion: 5, Lines: []string{"Custom roast line"}}

	// Break-glass with escalation 2 => 45s * 2 * 3 = 270s.
	now := gauntlet.Mono(0)
	g := gauntlet.Start("a1", guardapi.TrackBreakGlass, 2, []guardapi.Edit{guardapi.LockRelease{}}, "ship", 18, now, rules)

	if v := g.View(now); v.Stage.Stage != "cooldown" || v.Stage.SecondsLeft != 270 {
		t.Fatalf("unexpected initial cooldown view: %+v", v)
	}

	// Early Next cannot advance cooldown.
	g, verdict := gauntlet.Step(g, guardapi.Next{}, gauntlet.Mono(269*time.Second), rules, kit)
	if verdict != gauntlet.VerdictPending || g.View(gauntlet.Mono(269*time.Second)).Stage.Stage != "cooldown" {
		t.Fatalf("cooldown should not advance before readyAt")
	}

	// Exact readyAt advances to confession.
	now = gauntlet.Mono(270 * time.Second)
	g, verdict = gauntlet.Step(g, guardapi.Next{}, now, rules, kit)
	if verdict != gauntlet.VerdictPending || g.View(now).Stage.Stage != "confession" {
		t.Fatalf("expected confession stage, got %+v", g.View(now))
	}

	// Paste (>3 runes) must be rejected.
	g, _ = gauntlet.Step(g, guardapi.Type{Append: "focus"}, now, rules, kit)
	if g.View(now).Stage.Accepted != 0 {
		t.Fatalf("paste of 5 runes should be rejected")
	}

	// Type first char, then try too-fast (<40ms) second char -> rejected.
	g, _ = gauntlet.Step(g, guardapi.Type{Append: "f"}, now, rules, kit)
	if g.View(now).Stage.Accepted != 1 {
		t.Fatalf("expected 1 accepted rune, got %d", g.View(now).Stage.Accepted)
	}
	g, _ = gauntlet.Step(g, guardapi.Type{Append: "o"}, now+gauntlet.Mono(20*time.Millisecond), rules, kit)
	if g.View(now+gauntlet.Mono(20*time.Millisecond)).Stage.Accepted != 1 {
		t.Fatalf("typing faster than 40ms/rune should be rejected")
	}

	// Finish typing remaining runes at human speed (50ms/rune).
	for _, r := range []rune("ocus now") {
		now += gauntlet.Mono(50 * time.Millisecond)
		g, verdict = gauntlet.Step(g, guardapi.Type{Append: string(r)}, now, rules, kit)
		if verdict != gauntlet.VerdictPending {
			t.Fatalf("unexpected verdict during typing: %v", verdict)
		}
	}
	v := g.View(now)
	if v.Stage.Stage != "roast" || len(v.Stage.RoastLines) != 1 || v.Stage.RoastLines[0] != "Custom roast line" {
		t.Fatalf("expected roast stage with custom kit line, got %+v", v)
	}

	// Advance past 30s roast.
	now += gauntlet.Mono(30 * time.Second)
	g, _ = gauntlet.Step(g, guardapi.Next{}, now, rules, kit)
	if g.View(now).Stage.Stage != "shame_hold" {
		t.Fatalf("expected shame_hold stage, got %+v", g.View(now))
	}

	// Hold down in 250ms pulses for 5s, then drop a gap > 500ms -> must reset!
	g, _ = gauntlet.Step(g, guardapi.Hold{Down: true}, now, rules, kit)
	for i := 0; i < 20; i++ {
		now += gauntlet.Mono(250 * time.Millisecond)
		g, verdict = gauntlet.Step(g, guardapi.Hold{Down: true}, now, rules, kit)
		if verdict != gauntlet.VerdictPending {
			t.Fatalf("should not release before 10s hold")
		}
	}
	if g.View(now).Stage.Held != 5*time.Second {
		t.Fatalf("expected 5s held, got %v", g.View(now).Stage.Held)
	}

	// Heartbeat gap (600ms > 500ms) resets progress.
	now += gauntlet.Mono(600 * time.Millisecond)
	g, _ = gauntlet.Step(g, guardapi.Hold{Down: true}, now, rules, kit)
	if g.View(now).Stage.Held != 0 {
		t.Fatalf("expected heartbeat gap to reset held progress, got %v", g.View(now).Stage.Held)
	}

	// Complete continuous 10s hold in 250ms pulses.
	for i := 0; i < 40; i++ {
		now += gauntlet.Mono(250 * time.Millisecond)
		g, verdict = gauntlet.Step(g, guardapi.Hold{Down: true}, now, rules, kit)
	}
	if verdict != gauntlet.VerdictReleased {
		t.Fatalf("expected VerdictReleased after continuous 10s hold, got %v", verdict)
	}
}

func TestGauntlet_EmptyRoastKitFallsBackToTemplates(t *testing.T) {
	rules := guardapi.GauntletRules{Cooldown: time.Second, Roast: time.Second, Hold: time.Second, Confession: "ok", Intensity: 1}
	now := gauntlet.Mono(0)
	g := gauntlet.Start("a2", guardapi.TrackStandard, 1, nil, "why", 5, now, rules)
	now += gauntlet.Mono(time.Second)
	g, _ = gauntlet.Step(g, guardapi.Next{}, now, rules, guardapi.RoastKit{})
	g, _ = gauntlet.Step(g, guardapi.Type{Append: "o"}, now, rules, guardapi.RoastKit{})
	now += gauntlet.Mono(50 * time.Millisecond)
	g, _ = gauntlet.Step(g, guardapi.Type{Append: "k"}, now, rules, guardapi.RoastKit{})

	v := g.View(now)
	if v.Stage.Stage != "roast" || len(v.Stage.RoastLines) == 0 {
		t.Fatalf("expected built-in fallback roast templates on empty kit, got %+v", v)
	}
}

func TestGauntlet_NeverMindAbandonsFromEveryStage(t *testing.T) {
	rules := guardapi.GauntletRules{Cooldown: time.Second, Roast: time.Second, Hold: time.Second, Confession: "a", Intensity: 1}
	kit := guardapi.RoastKit{}

	// Stage 1: cooldown
	now := gauntlet.Mono(0)
	g := gauntlet.Start("s1", guardapi.TrackStandard, 1, nil, "why", 1, now, rules)
	if _, v := gauntlet.Step(g, guardapi.NeverMind{}, now, rules, kit); v != gauntlet.VerdictAbandoned {
		t.Fatalf("NeverMind in cooldown should abandon")
	}

	// Stage 2: confession
	now += gauntlet.Mono(time.Second)
	g, _ = gauntlet.Step(g, guardapi.Next{}, now, rules, kit)
	if _, v := gauntlet.Step(g, guardapi.NeverMind{}, now, rules, kit); v != gauntlet.VerdictAbandoned {
		t.Fatalf("NeverMind in confession should abandon")
	}

	// Stage 3: roast
	g, _ = gauntlet.Step(g, guardapi.Type{Append: "a"}, now, rules, kit)
	if _, v := gauntlet.Step(g, guardapi.NeverMind{}, now, rules, kit); v != gauntlet.VerdictAbandoned {
		t.Fatalf("NeverMind in roast should abandon")
	}

	// Stage 4: shame_hold
	now += gauntlet.Mono(time.Second)
	g, _ = gauntlet.Step(g, guardapi.Next{}, now, rules, kit)
	if _, v := gauntlet.Step(g, guardapi.NeverMind{}, now, rules, kit); v != gauntlet.VerdictAbandoned {
		t.Fatalf("NeverMind in shame_hold should abandon")
	}
}
