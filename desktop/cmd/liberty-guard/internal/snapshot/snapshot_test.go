package snapshot_test

import (
	"crypto/ed25519"
	"crypto/rand"
	"os"
	"path/filepath"
	"testing"
	"time"

	"liberty/desktop/cmd/liberty-guard/internal/ratchet"
	"liberty/desktop/cmd/liberty-guard/internal/snapshot"
	"liberty/desktop/guardapi"
)

type memHighWater struct {
	seq  uint64
	init bool
}

func (m *memHighWater) Get() (uint64, bool, error) { return m.seq, m.init, nil }
func (m *memHighWater) Set(seq uint64) error       { m.seq = seq; m.init = true; return nil }

type fakeClock struct {
	elapsed time.Duration
	wall    time.Time
}

func (f fakeClock) Elapsed() time.Duration { return f.elapsed }
func (f fakeClock) Wall() time.Time        { return f.wall }

func newKey(t *testing.T) ed25519.PrivateKey {
	t.Helper()
	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return priv
}

func TestSealUnseal_TamperRejected(t *testing.T) {
	priv := newKey(t)
	pub := priv.Public().(ed25519.PublicKey)

	s := ratchet.DefaultState()
	s.Seq = 7
	sealed, err := snapshot.Seal(priv, s)
	if err != nil {
		t.Fatal(err)
	}
	got, err := snapshot.Unseal(pub, sealed)
	if err != nil || got.Seq != 7 {
		t.Fatalf("expected valid unseal seq 7, got %+v err=%v", got, err)
	}

	tampered := sealed
	tampered.Body = append([]byte(nil), sealed.Body...)
	tampered.Body[0] ^= 0xff
	if _, err := snapshot.Unseal(pub, tampered); err == nil {
		t.Fatalf("tampered body must fail verification")
	}
}

func TestStore_FreshInstallThenDualGenThenRollbackFailClosed(t *testing.T) {
	dir := t.TempDir()
	priv := newKey(t)
	hw := &memHighWater{}
	now := time.Date(2026, 12, 8, 9, 0, 0, 0, time.UTC)
	store := snapshot.NewStore(dir, priv, hw, func() time.Time { return now })

	// 1. Fresh install -> open + IntegrityOK.
	s0, integrity, err := store.Load()
	if err != nil || integrity != guardapi.IntegrityOK || s0.Active != nil {
		t.Fatalf("fresh install should be open & OK, got active=%v integrity=%v err=%v", s0.Active, integrity, err)
	}

	// 2. Commit unlocked state (Seq 1 -> snap-b.json), save a copy for rollback attack.
	if err := store.Commit(0, s0); err != nil {
		t.Fatal(err)
	}
	oldUnlockedBytes, err := os.ReadFile(filepath.Join(dir, "snap-b.json"))
	if err != nil {
		t.Fatal(err)
	}

	// 3. Commit locked state (Seq 2 -> snap-a.json).
	s1, _ := ratchet.Decide(s0, []guardapi.Edit{
		guardapi.LockStart{Preset: "deep-code", Until: now.Add(2 * time.Hour), Why: "ship"},
	}, now)
	if err := store.Commit(1, s1); err != nil {
		t.Fatal(err)
	}

	// Stale Commit with prevSeq=0 must fail with ErrStaleSeq.
	if err := store.Commit(0, s1); err != snapshot.ErrStaleSeq {
		t.Fatalf("expected ErrStaleSeq, got %v", err)
	}

	// 4. Rollback attack: overwrite BOTH slots with the older valid signed "unlocked" snapshot (Seq 1 < HighWater 2).
	if err := os.WriteFile(filepath.Join(dir, "snap-a.json"), oldUnlockedBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "snap-b.json"), oldUnlockedBytes, 0o600); err != nil {
		t.Fatal(err)
	}

	recovered, integrity, err := store.Load()
	if err != nil {
		t.Fatal(err)
	}
	if integrity != guardapi.IntegrityRecovered || recovered.Active == nil {
		t.Fatalf("rollback attack must FAIL CLOSED with IntegrityRecovered + active lock, got integrity=%v active=%v", integrity, recovered.Active)
	}
}

func TestTrustedNow_ResistsBackwardWallClockTampering(t *testing.T) {
	bootWall := time.Date(2026, 12, 8, 9, 0, 0, 0, time.UTC)
	s := ratchet.DefaultState()
	s.WallHighWater = bootWall.Add(30 * time.Minute)

	// Attacker sets Windows wall clock back 5 hours while running (15m elapsed).
	clk := fakeClock{
		elapsed: 15 * time.Minute,
		wall:    bootWall.Add(-5 * time.Hour),
	}
	got := snapshot.TrustedNow(clk, bootWall, s)
	if got.Before(s.WallHighWater) {
		t.Fatalf("TrustedNow fell behind WallHighWater: got %v < %v", got, s.WallHighWater)
	}

	// Monotonic elapsed surpasses WallHighWater (60m elapsed) even with wall clock still rolled back.
	clk.elapsed = 60 * time.Minute
	got = snapshot.TrustedNow(clk, bootWall, s)
	expected := bootWall.Add(60 * time.Minute)
	if !got.Equal(expected) {
		t.Fatalf("expected monotonic fallback %v, got %v", expected, got)
	}
}
