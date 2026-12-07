// Package snapshot provides Ed25519-signed, dual-generation, rollback-resistant,
// fail-closed persistence for liberty-guard's state, plus wall-clock tamper resistance.
package snapshot

import (
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"liberty/desktop/cmd/liberty-guard/internal/ratchet"
	"liberty/desktop/guardapi"
)

var (
	ErrInvalidSignature = errors.New("guard: invalid snapshot signature")
	ErrStaleSeq         = errors.New("guard: snapshot sequence moved")
)

type Sealed struct {
	Body      []byte `json:"body"`
	Signature []byte `json:"signature"`
}

func Seal(priv ed25519.PrivateKey, s ratchet.State) (Sealed, error) {
	body, err := json.Marshal(s)
	if err != nil {
		return Sealed{}, err
	}
	sig := ed25519.Sign(priv, body)
	return Sealed{Body: body, Signature: sig}, nil
}

func Unseal(pub ed25519.PublicKey, x Sealed) (ratchet.State, error) {
	if len(x.Body) == 0 || len(x.Signature) != ed25519.SignatureSize {
		return ratchet.State{}, ErrInvalidSignature
	}
	if !ed25519.Verify(pub, x.Body, x.Signature) {
		return ratchet.State{}, ErrInvalidSignature
	}
	var s ratchet.State
	if err := json.Unmarshal(x.Body, &s); err != nil {
		return ratchet.State{}, err
	}
	return s, nil
}

// HighWater persists the monotonic sequence high-water mark (Windows SYSTEM registry in production).
type HighWater interface {
	Get() (seq uint64, initialized bool, err error)
	Set(seq uint64) error
}

// Store persists two alternating generations (snap-a.json / snap-b.json) with compare-and-swap on Seq.
type Store struct {
	dir  string
	priv ed25519.PrivateKey
	pub  ed25519.PublicKey
	hw   HighWater
	now  func() time.Time
}

func NewStore(dir string, priv ed25519.PrivateKey, hw HighWater, now func() time.Time) *Store {
	if now == nil {
		now = time.Now
	}
	return &Store{
		dir:  dir,
		priv: priv,
		pub:  priv.Public().(ed25519.PublicKey),
		hw:   hw,
		now:  now,
	}
}

// Load returns the newest valid generation with Seq >= HighWater.
// On a never-installed machine (HighWater uninitialized and no files), returns open default state.
// On a previously used install where both generations are missing, corrupted, or rolled back,
// it FAILS CLOSED: locks built-in packs and reports IntegrityRecovered (break-glass remains available).
func (st *Store) Load() (ratchet.State, guardapi.Integrity, error) {
	hwSeq, initialized, err := st.hw.Get()
	if err != nil {
		return failClosedState(st.now(), 1), guardapi.IntegrityRecovered, nil
	}

	var best *ratchet.State
	anyFilePresent := false
	for _, name := range []string{"snap-a.json", "snap-b.json"} {
		path := filepath.Join(st.dir, name)
		raw, rerr := os.ReadFile(path)
		if errors.Is(rerr, os.ErrNotExist) {
			continue
		}
		anyFilePresent = true
		if rerr != nil {
			continue
		}
		var x Sealed
		if uerr := json.Unmarshal(raw, &x); uerr != nil {
			continue
		}
		s, verr := Unseal(st.pub, x)
		if verr != nil {
			continue
		}
		if initialized && s.Seq < hwSeq {
			continue // rollback attempt rejected!
		}
		if best == nil || s.Seq > best.Seq {
			cp := s
			best = &cp
		}
	}

	if best != nil {
		return *best, guardapi.IntegrityOK, nil
	}
	if !initialized && !anyFilePresent {
		return ratchet.DefaultState(), guardapi.IntegrityOK, nil
	}
	// Tamper, corruption, or rollback detected on an initialized install -> FAIL CLOSED.
	return failClosedState(st.now(), hwSeq+1), guardapi.IntegrityRecovered, nil
}

// Commit writes atomically (temp -> fsync -> rename) into the alternating slot and advances HighWater.
func (st *Store) Commit(prevSeq uint64, next ratchet.State) error {
	hwSeq, initialized, err := st.hw.Get()
	if err != nil {
		return err
	}
	if initialized && prevSeq < hwSeq {
		return ErrStaleSeq
	}
	next.Seq = prevSeq + 1
	if err := os.MkdirAll(st.dir, 0o700); err != nil {
		return err
	}
	sealed, err := Seal(st.priv, next)
	if err != nil {
		return err
	}
	data, err := json.Marshal(sealed)
	if err != nil {
		return err
	}

	target := "snap-a.json"
	if next.Seq%2 == 1 {
		target = "snap-b.json"
	}
	dst := filepath.Join(st.dir, target)
	tmp := dst + ".tmp"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	if _, err := f.Write(data); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmp, dst); err != nil {
		return fmt.Errorf("guard: atomic rename snapshot: %w", err)
	}
	return st.hw.Set(next.Seq)
}

func failClosedState(now time.Time, seq uint64) ratchet.State {
	s := ratchet.DefaultState()
	s.Seq = seq
	s.WallHighWater = now
	s.Active = &ratchet.LockSession{
		Preset:    "deep-code",
		Why:       "Lockdown snapshot tampered or rolled back — fail-closed recovery active (break-glass available).",
		StartedAt: now,
		Until:     now.Add(2 * time.Hour),
		Blocks:    s.Config.Presets["deep-code"].Blocks.Clone(),
	}
	return s
}

// Clock provides both sleep-excluding monotonic time (gauntlet), elapsed time (lock expiry), and wall time.
type Clock interface {
	Elapsed() time.Duration
	Wall() time.Time
}

// TrustedNow prevents backward wall-clock tampering: it never returns earlier than WallHighWater
// and reconciles wall-clock jumps against monotonic elapsed duration since boot.
func TrustedNow(c Clock, bootWall time.Time, s ratchet.State) time.Time {
	monotonicWall := bootWall.Add(c.Elapsed())
	wall := c.Wall()
	best := wall
	if monotonicWall.After(best) {
		best = monotonicWall
	}
	if s.WallHighWater.After(best) {
		best = s.WallHighWater
	}
	return best
}
