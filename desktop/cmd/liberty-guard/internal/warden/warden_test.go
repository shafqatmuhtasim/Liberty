package warden_test

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"liberty/desktop/cmd/liberty-guard/internal/enforce"
	"liberty/desktop/cmd/liberty-guard/internal/gauntlet"
	"liberty/desktop/cmd/liberty-guard/internal/ratchet"
	"liberty/desktop/cmd/liberty-guard/internal/snapshot"
	"liberty/desktop/cmd/liberty-guard/internal/warden"
	"liberty/desktop/guardapi"
)

type memHW struct {
	seq  uint64
	init bool
}

func (m *memHW) Get() (uint64, bool, error) { return m.seq, m.init, nil }
func (m *memHW) Set(seq uint64) error       { m.seq = seq; m.init = true; return nil }

type testClock struct {
	mono    gauntlet.Mono
	elapsed time.Duration
	wall    time.Time
}

func (c *testClock) Mono() gauntlet.Mono      { return c.mono }
func (c *testClock) Elapsed() time.Duration   { return c.elapsed }
func (c *testClock) Wall() time.Time          { return c.wall }
func (c *testClock) Advance(d time.Duration) {
	c.mono += gauntlet.Mono(d)
	c.elapsed += d
	c.wall = c.wall.Add(d)
}

func setupWarden(t *testing.T) (*warden.Warden, *snapshot.Store, *enforce.FileJournal, string, *testClock, *memHW, ed25519.PrivateKey) {
	t.Helper()
	dir := t.TempDir()
	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	hw := &memHW{}
	clk := &testClock{wall: time.Date(2026, 12, 8, 9, 0, 0, 0, time.UTC)}
	hostsPath := filepath.Join(dir, "hosts")
	if err := os.WriteFile(hostsPath, []byte("127.0.0.1 localhost\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	journal := enforce.NewFileJournal(filepath.Join(dir, "journal.json"))
	hostsEnf := &enforce.HostsEnforcer{Path: hostsPath, Journal: journal}
	store := snapshot.NewStore(dir, priv, hw, clk.Wall)

	w, err := warden.New(context.Background(), store, journal, []enforce.Enforcer{hostsEnf}, clk)
	if err != nil {
		t.Fatal(err)
	}
	return w, store, journal, hostsPath, clk, hw, priv
}

func TestWarden_LockWobbleRestartEscalationThenRelease(t *testing.T) {
	ctx := context.Background()
	w, store, journal, hostsPath, clk, _, _ := setupWarden(t)
	std := w.Bound(guardapi.TrackStandard)

	// Configure short phrase for test speed while unlocked.
	_, err := std.Apply(ctx, []guardapi.Edit{
		guardapi.GauntletLoosen{Rules: guardapi.GauntletRules{
			Cooldown:   10 * time.Second,
			Roast:      5 * time.Second,
			Hold:       2 * time.Second,
			Confession: "fold",
			Intensity:  2,
		}},
	})
	if err != nil {
		t.Fatal(err)
	}

	// Start 2h lock.
	st, err := std.Apply(ctx, []guardapi.Edit{
		guardapi.LockStart{Preset: "deep-code", Until: clk.Wall().Add(2 * time.Hour), Why: "ship Liberty"},
	})
	if err != nil || st.Locked == nil {
		t.Fatalf("expected active lock, got st=%+v err=%v", st, err)
	}

	// Uninstall must refuse while locked.
	if err := w.Uninstall(ctx); err != warden.ErrLockedCannotUninstall {
		t.Fatalf("Uninstall while locked must return ErrLockedCannotUninstall, got %v", err)
	}

	// Hosts file must now block x.com.
	hostsRaw, _ := os.ReadFile(hostsPath)
	if !strings.Contains(string(hostsRaw), "0.0.0.0 x.com") {
		t.Fatalf("hosts file should block x.com while locked:\n%s", string(hostsRaw))
	}

	// Wobble #1: ask for LockRelease -> opens gauntlet with escalation 1 (10s).
	clk.Advance(12 * time.Minute)
	st, err = std.Apply(ctx, []guardapi.Edit{guardapi.LockRelease{}})
	if err != nil || st.Gauntlet == nil || st.Gauntlet.Escalation != 1 || st.Gauntlet.Stage.SecondsLeft != 10 {
		t.Fatalf("expected escalation-1 gauntlet (10s), got %+v err=%v", st.Gauntlet, err)
	}

	// Simulate guard service restart! New Warden on same store must abandon live gauntlet,
	// keep the lock active, and remember AttemptsToday=1 so next wobble escalates to 2x (20s).
	hostsEnf := &enforce.HostsEnforcer{Path: hostsPath, Journal: journal}
	w2, err := warden.New(ctx, store, journal, []enforce.Enforcer{hostsEnf}, clk)
	if err != nil {
		t.Fatal(err)
	}
	std2 := w2.Bound(guardapi.TrackStandard)
	st2, _ := std2.Status(ctx)
	if st2.Locked == nil || st2.Gauntlet != nil {
		t.Fatalf("after restart: lock must stay active and in-memory gauntlet must be gone: %+v", st2)
	}

	// Put personalized roast kit then purge it via empty kit -> gauntlet falls back cleanly.
	if err := std2.PutRoastKit(ctx, guardapi.RoastKit{AsOfStateVersion: 1, Lines: []string{"personalized"}}); err != nil {
		t.Fatal(err)
	}
	if err := std2.PutRoastKit(ctx, guardapi.RoastKit{AsOfStateVersion: 2, Lines: nil}); err != nil {
		t.Fatal(err)
	}

	// Wobble #2 after restart -> escalation 2 => 20s cooldown.
	st2, err = std2.Apply(ctx, []guardapi.Edit{guardapi.LockRelease{}})
	if err != nil || st2.Gauntlet == nil || st2.Gauntlet.Escalation != 2 || st2.Gauntlet.Stage.SecondsLeft != 20 {
		t.Fatalf("expected escalation-2 gauntlet (20s), got %+v err=%v", st2.Gauntlet, err)
	}
	attemptID := st2.Gauntlet.Attempt

	// Complete all 4 stages.
	clk.Advance(20 * time.Second)
	st2, _ = std2.Advance(ctx, attemptID, guardapi.Next{})
	for _, r := range "fold" {
		clk.Advance(50 * time.Millisecond)
		st2, _ = std2.Advance(ctx, attemptID, guardapi.Type{Append: string(r)})
	}
	if st2.Gauntlet.Stage.Stage != "roast" || len(st2.Gauntlet.Stage.RoastLines) == 0 || st2.Gauntlet.Stage.RoastLines[0] == "personalized" {
		t.Fatalf("purged RoastKit must use built-in fallback templates, got %+v", st2.Gauntlet.Stage)
	}
	clk.Advance(5 * time.Second)
	st2, _ = std2.Advance(ctx, attemptID, guardapi.Next{})
	st2, _ = std2.Advance(ctx, attemptID, guardapi.Hold{Down: true})
	for i := 0; i < 8; i++ {
		clk.Advance(250 * time.Millisecond)
		st2, _ = std2.Advance(ctx, attemptID, guardapi.Hold{Down: true})
	}

	if st2.Locked != nil || st2.Gauntlet != nil {
		t.Fatalf("expected lock released after completing gauntlet, got %+v", st2)
	}

	// Verify folded-early record persisted in snapshot and hosts file cleaned.
	persisted, _, _ := store.Load()
	if len(persisted.Unsynced) != 1 || persisted.Unsynced[0].Track != guardapi.TrackStandard {
		t.Fatalf("expected 1 unsynced folded-early entry, got %+v", persisted.Unsynced)
	}
	hostsRaw, _ = os.ReadFile(hostsPath)
	if strings.Contains(string(hostsRaw), "liberty-guard") {
		t.Fatalf("hosts file should be cleaned after release:\n%s", string(hostsRaw))
	}

	// Uninstall now succeeds and verifies empty journal.
	if err := w2.Uninstall(ctx); err != nil {
		t.Fatalf("Uninstall after release should succeed, got %v", err)
	}
}

func TestWarden_RemoteTightenCapsAt24hAndExpiresOnTick(t *testing.T) {
	ctx := context.Background()
	w, _, _, hostsPath, clk, _, _ := setupWarden(t)

	st, err := w.ApplyRemoteTighten(ctx, []guardapi.TighteningEdit{
		guardapi.LockStart{Preset: "deep-code", Until: clk.Wall().Add(96 * time.Hour), Why: "phone panic"},
	})
	if err != nil || st.Locked == nil {
		t.Fatalf("remote tighten failed: st=%+v err=%v", st, err)
	}
	if !st.Locked.Until.Equal(clk.Wall().Add(ratchet.MaxRemoteLockDuration)) {
		t.Fatalf("expected remote lock capped at 24h, got %v", st.Locked.Until.Sub(clk.Wall()))
	}
	if st.Gauntlet != nil {
		t.Fatalf("remote tighten must never open a gauntlet")
	}

	// Advance past 24h and run lease tick -> lock expires and hosts cleaned.
	clk.Advance(24*time.Hour + time.Minute)
	st, err = w.ReconcileTick(ctx)
	if err != nil || st.Locked != nil {
		t.Fatalf("expected expired lock after ReconcileTick, got st=%+v err=%v", st, err)
	}
	hostsRaw, _ := os.ReadFile(hostsPath)
	if strings.Contains(string(hostsRaw), "x.com") {
		t.Fatalf("expired lock must clean hosts file")
	}
}

// Architectural gate: liberty-guard MUST have ZERO network or HTTP imports anywhere in its dependency graph.
func TestLibertyGuard_ZeroNetworkImports(t *testing.T) {
	goBin := os.Getenv("LIBERTY_GO_BIN")
	if goBin == "" {
		if localAppData := os.Getenv("LOCALAPPDATA"); localAppData != "" {
			candidate := filepath.Join(localAppData, "liberty-dev-tools", "go", "bin", "go.exe")
			if _, err := os.Stat(candidate); err == nil {
				goBin = candidate
			}
		}
	}
	if goBin == "" {
		goBin = "go"
	}

	cmd := exec.Command(goBin, "list", "-f", `{{join .Deps "\n"}}`, "liberty/desktop/cmd/liberty-guard")
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("go list -deps failed: %v\n%s", err, string(out))
	}
	forbidden := []string{"net", "net/http", "net/url", "crypto/tls", "net/rpc"}
	deps := strings.Split(strings.TrimSpace(string(out)), "\n")
	for _, dep := range deps {
		dep = strings.TrimSpace(dep)
		for _, bad := range forbidden {
			if dep == bad || strings.HasPrefix(dep, bad+"/") {
				t.Fatalf("architectural violation: liberty-guard transitively imports forbidden network package %q", dep)
			}
		}
	}
}
