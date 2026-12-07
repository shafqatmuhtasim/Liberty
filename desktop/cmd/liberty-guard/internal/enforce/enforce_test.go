package enforce_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"liberty/desktop/cmd/liberty-guard/internal/enforce"
	"liberty/desktop/cmd/liberty-guard/internal/ratchet"
	"liberty/desktop/guardapi"
)

func TestHostsEnforcer_MergeIdempotentAndCleanUninstall(t *testing.T) {
	dir := t.TempDir()
	hostsPath := filepath.Join(dir, "hosts")
	journalPath := filepath.Join(dir, "journal.json")

	original := "127.0.0.1 localhost\n127.0.0.1 dev.zitemaker.local\n"
	if err := os.WriteFile(hostsPath, []byte(original), 0o644); err != nil {
		t.Fatal(err)
	}

	flushes := 0
	j := enforce.NewFileJournal(journalPath)
	h := &enforce.HostsEnforcer{
		Path:    hostsPath,
		Journal: j,
		FlushDNS: func(context.Context) error {
			flushes++
			return nil
		},
	}

	want := ratchet.Blockset{
		Domains:      []string{"x.com", "reddit.com"},
		AllowDomains: []string{"reddit.com"},
	}
	lease := enforce.Lease{Seq: 1, Until: time.Now().Add(time.Hour)}

	// First converge writes marked region, preserves user lines, excludes allowed reddit.com.
	health, err := h.Converge(context.Background(), want, lease)
	if err != nil || !health.Healthy {
		t.Fatalf("converge failed: health=%+v err=%v", health, err)
	}
	if flushes != 1 {
		t.Fatalf("expected 1 DNS flush, got %d", flushes)
	}

	gotBytes, _ := os.ReadFile(hostsPath)
	got := string(gotBytes)
	if !strings.Contains(got, "127.0.0.1 dev.zitemaker.local") {
		t.Fatalf("pre-existing hosts entry was lost:\n%s", got)
	}
	if !strings.Contains(got, "0.0.0.0 x.com") || !strings.Contains(got, "0.0.0.0 www.x.com") {
		t.Fatalf("expected x.com and www.x.com blocked:\n%s", got)
	}
	if strings.Contains(got, "reddit.com") {
		t.Fatalf("allowed domain reddit.com must not be blocked:\n%s", got)
	}

	// Second converge with identical want is a no-op (idempotent, no extra flush).
	if _, err := h.Converge(context.Background(), want, lease); err != nil {
		t.Fatal(err)
	}
	if flushes != 1 {
		t.Fatalf("idempotent converge should not rewrite or flush DNS, got %d flushes", flushes)
	}

	// Journal records prior state while locked.
	owned, err := j.AllOwned()
	if err != nil || len(owned["hosts"]) != 1 {
		t.Fatalf("expected hosts entry in journal, got %+v err=%v", owned, err)
	}

	// Empty want removes marked region, restores user content, and clears journal.
	if _, err := h.Converge(context.Background(), ratchet.Blockset{}, enforce.Lease{Seq: 2}); err != nil {
		t.Fatal(err)
	}
	restoredBytes, _ := os.ReadFile(hostsPath)
	if string(restoredBytes) != original {
		t.Fatalf("expected exact original hosts content:\nwant:\n%q\ngot:\n%q", original, string(restoredBytes))
	}
	owned, err = j.AllOwned()
	if err != nil || len(owned) != 0 {
		t.Fatalf("expected empty journal after cleanup, got %+v err=%v", owned, err)
	}
}

func TestMatchesExecutable_ExactPathProtectsMinecraftDevJavawAndSystem(t *testing.T) {
	gameJavaw := `C:\Users\Radif\AppData\Local\Packages\Microsoft.4297127D64EC6\runtime\bin\javaw.exe`
	devJavaw := `C:\Program Files\Java\jdk-21\bin\javaw.exe`
	blocked := []string{
		gameJavaw,
		"javaw.exe", // basename-only MUST be ignored
		`C:\Windows\System32\cmd.exe`,
		`C:\Program Files\Liberty\liberty-guard.exe`,
	}

	if !enforce.MatchesExecutable(blocked, gameJavaw) {
		t.Fatalf("expected exact game javaw path to match")
	}
	if !enforce.MatchesExecutable(blocked, strings.ToUpper(gameJavaw)) {
		t.Fatalf("expected case-insensitive exact Windows path to match")
	}
	if enforce.MatchesExecutable(blocked, devJavaw) {
		t.Fatalf("dev JDK javaw.exe for Minecraft plugin builds MUST NEVER match")
	}
	if enforce.MatchesExecutable(blocked, `C:\Windows\System32\cmd.exe`) {
		t.Fatalf("protected Windows System32 binary MUST NEVER match")
	}
	if enforce.MatchesExecutable(blocked, `C:\Program Files\Liberty\liberty-guard.exe`) {
		t.Fatalf("Liberty binary MUST NEVER match")
	}
}

type stubEnforcer struct {
	name      string
	fail      bool
	converged int
}

func (s *stubEnforcer) Name() string { return s.name }
func (s *stubEnforcer) Converge(_ context.Context, _ ratchet.Blockset, _ enforce.Lease) (guardapi.Health, error) {
	s.converged++
	if s.fail {
		return guardapi.Health{Name: s.name, Healthy: false}, errors.New("simulated registry error")
	}
	return guardapi.Health{Name: s.name, Healthy: true}, nil
}

func TestReconcile_IsolatesFailingEnforcer(t *testing.T) {
	e1 := &stubEnforcer{name: "broken", fail: true}
	e2 := &stubEnforcer{name: "healthy"}

	health := enforce.Reconcile(context.Background(), ratchet.DefaultState(), time.Now(), []enforce.Enforcer{e1, e2})
	if len(health) != 2 {
		t.Fatalf("expected 2 health entries, got %d", len(health))
	}
	if health[0].Healthy || !health[1].Healthy {
		t.Fatalf("unexpected health isolation: %+v", health)
	}
	if e2.converged != 1 {
		t.Fatalf("healthy enforcer must still converge when another fails")
	}
}
