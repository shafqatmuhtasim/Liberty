package ratchet_test

import (
	"math/rand"
	"slices"
	"testing"
	"time"

	"liberty/desktop/cmd/liberty-guard/internal/ratchet"
	"liberty/desktop/guardapi"
)

func TestClampRemoteTighten_Enforces24hCap(t *testing.T) {
	now := time.Date(2026, 12, 8, 9, 0, 0, 0, time.UTC)
	edits := []guardapi.TighteningEdit{
		guardapi.LockStart{Preset: "deep-code", Until: now.Add(72 * time.Hour), Why: "phone lock"},
		guardapi.LockExtend{Until: now.Add(48 * time.Hour)},
		guardapi.LockExtend{Until: now.Add(2 * time.Hour)},
		guardapi.BlockAdd{Preset: "deep-code", Rule: guardapi.BlockRule{Kind: "domain", Value: "twitch.tv"}},
	}

	clamped := ratchet.ClampRemoteTighten(edits, now)
	if len(clamped) != 4 {
		t.Fatalf("expected 4 clamped edits, got %d", len(clamped))
	}

	maxUntil := now.Add(ratchet.MaxRemoteLockDuration)
	if got := clamped[0].(guardapi.LockStart).Until; !got.Equal(maxUntil) {
		t.Fatalf("LockStart expected %v, got %v", maxUntil, got)
	}
	if got := clamped[1].(guardapi.LockExtend).Until; !got.Equal(maxUntil) {
		t.Fatalf("LockExtend(48h) expected %v, got %v", maxUntil, got)
	}
	if got := clamped[2].(guardapi.LockExtend).Until; !got.Equal(now.Add(2 * time.Hour)) {
		t.Fatalf("LockExtend(2h) should remain untouched, got %v", got)
	}
}

func TestDecide_UnlockedAllowsFullControl(t *testing.T) {
	now := time.Date(2026, 12, 8, 9, 0, 0, 0, time.UTC)
	s := ratchet.DefaultState()

	next, owed := ratchet.Decide(s, []guardapi.Edit{
		guardapi.BlockRemove{Preset: "deep-code", Rule: guardapi.BlockRule{Kind: "domain", Value: "x.com"}},
		guardapi.GauntletLoosen{Rules: guardapi.GauntletRules{Cooldown: 15 * time.Second}},
	}, now)

	if len(owed) != 0 {
		t.Fatalf("expected no owed edits while unlocked, got %d", len(owed))
	}
	if slices.Contains(next.Config.Presets["deep-code"].Blocks.Domains, "x.com") {
		t.Fatalf("expected x.com to be removed while unlocked")
	}
	if next.Config.Rules.Cooldown != 15*time.Second {
		t.Fatalf("expected cooldown 15s while unlocked, got %v", next.Config.Rules.Cooldown)
	}
}

func TestDecide_LockedRatchetsAndQueuesLoosening(t *testing.T) {
	now := time.Date(2026, 12, 8, 9, 0, 0, 0, time.UTC)
	s := ratchet.DefaultState()
	s, _ = ratchet.Decide(s, []guardapi.Edit{
		guardapi.LockStart{Preset: "deep-code", Until: now.Add(2 * time.Hour), Why: "ship"},
	}, now)

	next, owed := ratchet.Decide(s, []guardapi.Edit{
		guardapi.BlockAdd{Preset: "deep-code", Rule: guardapi.BlockRule{Kind: "domain", Value: "tiktok.com"}},
		guardapi.LockExtend{Until: now.Add(4 * time.Hour)},
		guardapi.BlockRemove{Preset: "deep-code", Rule: guardapi.BlockRule{Kind: "domain", Value: "x.com"}},
		guardapi.LockRelease{},
		guardapi.GauntletTighten{Rules: guardapi.GauntletRules{Cooldown: 10 * time.Second}}, // sneaky weaker threshold
	}, now.Add(5*time.Minute))

	if !ratchet.AtLeastAsStrict(next, s) {
		t.Fatalf("ratchet invariant violated: next is weaker than s")
	}
	if len(owed) != 3 {
		t.Fatalf("expected 3 owed loosening edits, got %d", len(owed))
	}
	if !slices.Contains(next.Active.Blocks.Domains, "tiktok.com") || !slices.Contains(next.Active.Blocks.Domains, "x.com") {
		t.Fatalf("expected both tiktok.com and x.com to remain blocked: %v", next.Active.Blocks.Domains)
	}
	if !next.Active.Until.Equal(now.Add(4 * time.Hour)) {
		t.Fatalf("expected extended deadline, got %v", next.Active.Until)
	}
}

func TestDecide_Property_AlwaysAtLeastAsStrictWhileLocked(t *testing.T) {
	rng := rand.New(rand.NewSource(42))
	baseNow := time.Date(2026, 12, 8, 9, 0, 0, 0, time.UTC)
	domains := []string{"x.com", "youtube.com", "reddit.com", "tiktok.com", "twitch.tv", "news.ycombinator.com"}
	exes := []string{`C:\Games\Launcher\game.exe`, `C:\Games\Steam\steam.exe`}

	for trial := 0; trial < 250; trial++ {
		s := ratchet.DefaultState()
		s, _ = ratchet.Decide(s, []guardapi.Edit{
			guardapi.AllowAdd{Preset: "deep-code", Rule: guardapi.BlockRule{Kind: "domain", Value: "docs.rs"}},
			guardapi.LockStart{Preset: "deep-code", Until: baseNow.Add(3 * time.Hour), Why: "focus"},
		}, baseNow)

		now := baseNow.Add(10 * time.Minute)
		batch := make([]guardapi.Edit, 0, 12)
		for i := 0; i < 12; i++ {
			dom := domains[rng.Intn(len(domains))]
			exe := exes[rng.Intn(len(exes))]
			switch rng.Intn(12) {
			case 0:
				batch = append(batch, guardapi.LockStart{Preset: "deep-code", Until: now.Add(time.Duration(rng.Intn(600)) * time.Minute)})
			case 1:
				batch = append(batch, guardapi.LockExtend{Until: now.Add(time.Duration(rng.Intn(600)) * time.Minute)})
			case 2:
				batch = append(batch, guardapi.LockShorten{Until: now.Add(time.Duration(rng.Intn(60)) * time.Minute)})
			case 3:
				batch = append(batch, guardapi.LockRelease{})
			case 4:
				batch = append(batch, guardapi.BlockAdd{Preset: "deep-code", Rule: guardapi.BlockRule{Kind: "domain", Value: dom}})
			case 5:
				batch = append(batch, guardapi.BlockRemove{Preset: "deep-code", Rule: guardapi.BlockRule{Kind: "domain", Value: dom}})
			case 6:
				batch = append(batch, guardapi.BlockAdd{Preset: "deep-code", Rule: guardapi.BlockRule{Kind: "executable", Value: exe}})
			case 7:
				batch = append(batch, guardapi.AllowAdd{Preset: "deep-code", Rule: guardapi.BlockRule{Kind: "domain", Value: dom}})
			case 8:
				batch = append(batch, guardapi.AllowRemove{Preset: "deep-code", Rule: guardapi.BlockRule{Kind: "domain", Value: "docs.rs"}})
			case 9:
				batch = append(batch, guardapi.ScheduleAdd{Schedule: guardapi.Schedule{Preset: "deep-code", From: "09:00", To: "12:00"}})
			case 10:
				batch = append(batch, guardapi.GauntletTighten{Rules: guardapi.GauntletRules{
					Cooldown:  time.Duration(rng.Intn(120)+1) * time.Second,
					Roast:     time.Duration(rng.Intn(90)+1) * time.Second,
					Hold:      time.Duration(rng.Intn(30)+1) * time.Second,
					Intensity: rng.Intn(3) + 1,
				}})
			case 11:
				batch = append(batch, guardapi.GauntletLoosen{Rules: guardapi.GauntletRules{Cooldown: 5 * time.Second, Intensity: 1}})
			}
		}

		next, _ := ratchet.Decide(s, batch, now)
		if !ratchet.AtLeastAsStrict(next, s) {
			t.Fatalf("trial %d violated AtLeastAsStrict invariant", trial)
		}
	}
}
