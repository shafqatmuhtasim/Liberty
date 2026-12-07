// Package warden coordinates the signed snapshot store, active-lock ratchet,
// in-memory unlock gauntlet, and level-triggered enforcers.
// Zero network or LLM imports.
package warden

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"sync"
	"time"

	"liberty/desktop/cmd/liberty-guard/internal/enforce"
	"liberty/desktop/cmd/liberty-guard/internal/gauntlet"
	"liberty/desktop/cmd/liberty-guard/internal/ratchet"
	"liberty/desktop/cmd/liberty-guard/internal/snapshot"
	"liberty/desktop/guardapi"
)

var (
	ErrLockedCannotUninstall = errors.New("guard: cannot uninstall while lockdown is active")
	ErrJournalNotEmpty       = errors.New("guard: uninstall aborted; enforcer journal is not empty")
)

type SnapshotStore interface {
	Load() (ratchet.State, guardapi.Integrity, error)
	Commit(prevSeq uint64, next ratchet.State) error
}

type Clock interface {
	snapshot.Clock
	Mono() gauntlet.Mono
}

type Warden struct {
	mu          sync.Mutex
	store       SnapshotStore
	journal     enforce.Journal
	enforcers   []enforce.Enforcer
	clock       Clock
	bootWall    time.Time
	live        *gauntlet.Machine
	kit         guardapi.RoastKit
	lastHealth  []guardapi.Health
	watchers    map[int]chan guardapi.Status
	nextWatchID int
	attemptSeq  uint64
}

func New(ctx context.Context, store SnapshotStore, journal enforce.Journal, enforcers []enforce.Enforcer, clock Clock) (*Warden, error) {
	w := &Warden{
		store:     store,
		journal:   journal,
		enforcers: enforcers,
		clock:     clock,
		bootWall:  clock.Wall(),
		watchers:  map[int]chan guardapi.Status{},
	}
	s, _, err := w.store.Load()
	if err != nil {
		return nil, err
	}
	now := snapshot.TrustedNow(w.clock, w.bootWall, s)
	w.lastHealth = enforce.Reconcile(ctx, s, now, w.enforcers)
	return w, nil
}

// Bound returns a guardapi.Warden whose Track is bound at construction time
// (pipe server binds TrackStandard; local console binds TrackBreakGlass).
func (w *Warden) Bound(track guardapi.Track) guardapi.Warden {
	return boundWarden{w: w, track: track}
}

// ApplyRemoteTighten is the ONLY entry point for remote (phone/VPS) commands.
// It enforces the 24h remote lock cap and accepts only TighteningEdit values,
// so a remote caller can never loosen a lock or even open a gauntlet.
func (w *Warden) ApplyRemoteTighten(ctx context.Context, edits []guardapi.TighteningEdit) (guardapi.Status, error) {
	w.mu.Lock()
	s, _, err := w.store.Load()
	w.mu.Unlock()
	if err != nil {
		return guardapi.Status{}, err
	}
	now := snapshot.TrustedNow(w.clock, w.bootWall, s)
	clamped := ratchet.ClampRemoteTighten(edits, now)
	return w.apply(ctx, clamped, guardapi.TrackStandard)
}

// ReconcileTick runs the periodic lease check (every 60s in production):
// expires finished locks, persists the cleared state, and re-converges all enforcers.
func (w *Warden) ReconcileTick(ctx context.Context) (guardapi.Status, error) {
	w.mu.Lock()
	defer w.mu.Unlock()

	s, integrity, err := w.store.Load()
	if err != nil {
		return guardapi.Status{}, err
	}
	now := snapshot.TrustedNow(w.clock, w.bootWall, s)
	if s.Active != nil && !now.Before(s.Active.Until) {
		next := s.Clone()
		next.Active = nil
		if now.After(next.WallHighWater) {
			next.WallHighWater = now
		}
		if err := w.store.Commit(s.Seq, next); err != nil {
			return guardapi.Status{}, err
		}
		w.live = nil
		s = next
		s.Seq++
	}
	w.lastHealth = enforce.Reconcile(ctx, s, now, w.enforcers)
	st := w.statusLocked(s, integrity, now)
	w.broadcastLocked(st)
	return st, nil
}

// Uninstall refuses while lockdown is active; otherwise converges all enforcers to empty
// and verifies no journaled mutations remain.
func (w *Warden) Uninstall(ctx context.Context) error {
	w.mu.Lock()
	defer w.mu.Unlock()

	s, _, err := w.store.Load()
	if err != nil {
		return err
	}
	now := snapshot.TrustedNow(w.clock, w.bootWall, s)
	if s.Active != nil && now.Before(s.Active.Until) {
		return ErrLockedCannotUninstall
	}
	w.lastHealth = enforce.ReconcileWant(ctx, ratchet.Blockset{}, enforce.Lease{Seq: s.Seq}, w.enforcers)
	for _, h := range w.lastHealth {
		if !h.Healthy {
			return fmt.Errorf("guard: uninstall enforcer %q failed: %s", h.Name, h.Detail)
		}
	}
	if w.journal != nil {
		owned, err := w.journal.AllOwned()
		if err != nil {
			return err
		}
		if len(owned) > 0 {
			return ErrJournalNotEmpty
		}
	}
	return nil
}

func (w *Warden) status(ctx context.Context) (guardapi.Status, error) {
	if err := ctx.Err(); err != nil {
		return guardapi.Status{}, err
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	s, integrity, err := w.store.Load()
	if err != nil {
		return guardapi.Status{}, err
	}
	now := snapshot.TrustedNow(w.clock, w.bootWall, s)
	return w.statusLocked(s, integrity, now), nil
}

func (w *Warden) apply(ctx context.Context, edits []guardapi.Edit, track guardapi.Track) (guardapi.Status, error) {
	if err := ctx.Err(); err != nil {
		return guardapi.Status{}, err
	}
	w.mu.Lock()
	defer w.mu.Unlock()

	s, integrity, err := w.store.Load()
	if err != nil {
		return guardapi.Status{}, err
	}
	now := snapshot.TrustedNow(w.clock, w.bootWall, s)

	base := s.Clone()
	if !base.WallHighWater.IsZero() && sameDayOrLaterRollover(base.WallHighWater, now) {
		base.AttemptsToday = 0
	}

	next, owed := ratchet.Decide(base, edits, now)
	if now.After(next.WallHighWater) {
		next.WallHighWater = now
	}
	if len(owed) > 0 {
		next.AttemptsToday++
	}

	changed := !reflect.DeepEqual(s, next)
	if changed {
		if err := w.store.Commit(s.Seq, next); err != nil {
			return guardapi.Status{}, err
		}
		next.Seq = s.Seq + 1
		s = next
		// Reconcile AFTER Commit: if we crash in between, boot reconcile repairs it.
		w.lastHealth = enforce.Reconcile(ctx, s, now, w.enforcers)
	}

	if len(owed) > 0 && s.Active != nil {
		w.attemptSeq++
		id := guardapi.AttemptID(fmt.Sprintf("attempt-%d", w.attemptSeq))
		minsLasted := int(now.Sub(s.Active.StartedAt).Minutes())
		if minsLasted < 0 {
			minsLasted = 0
		}
		m := gauntlet.Start(
			id,
			track,
			s.AttemptsToday,
			owed,
			s.Active.Why,
			minsLasted,
			w.clock.Mono(),
			s.Config.Rules,
		)
		w.live = &m
	} else if s.Active == nil {
		w.live = nil
	}

	st := w.statusLocked(s, integrity, now)
	w.broadcastLocked(st)
	return st, nil
}

func (w *Warden) advance(ctx context.Context, id guardapi.AttemptID, in guardapi.Input) (guardapi.Status, error) {
	if err := ctx.Err(); err != nil {
		return guardapi.Status{}, err
	}
	w.mu.Lock()
	defer w.mu.Unlock()

	s, integrity, err := w.store.Load()
	if err != nil {
		return guardapi.Status{}, err
	}
	now := snapshot.TrustedNow(w.clock, w.bootWall, s)
	if w.live == nil || w.live.ID != id {
		return w.statusLocked(s, integrity, now), nil
	}

	nextMachine, verdict := gauntlet.Step(*w.live, in, w.clock.Mono(), s.Config.Rules, w.kit)
	switch verdict {
	case gauntlet.VerdictPending:
		w.live = &nextMachine
	case gauntlet.VerdictAbandoned:
		w.live = nil
	case gauntlet.VerdictReleased:
		minsLasted := 0
		if s.Active != nil {
			minsLasted = int(now.Sub(s.Active.StartedAt).Minutes())
			if minsLasted < 0 {
				minsLasted = 0
			}
		}
		// ONLY call site of ratchet.Loosen in the entire codebase.
		next := ratchet.Loosen(s, nextMachine.Owed, now)
		if now.After(next.WallHighWater) {
			next.WallHighWater = now
		}
		next.Unsynced = append(next.Unsynced, ratchet.FoldedEarly{
			At:            now,
			MinutesLasted: minsLasted,
			Track:         nextMachine.Track,
		})
		if err := w.store.Commit(s.Seq, next); err != nil {
			return guardapi.Status{}, err
		}
		next.Seq = s.Seq + 1
		s = next
		w.live = nil
		w.lastHealth = enforce.Reconcile(ctx, s, now, w.enforcers)
	}

	st := w.statusLocked(s, integrity, now)
	w.broadcastLocked(st)
	return st, nil
}

func (w *Warden) putRoastKit(ctx context.Context, kit guardapi.RoastKit) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	w.kit = guardapi.RoastKit{
		AsOfStateVersion: kit.AsOfStateVersion,
		Lines:            append([]string(nil), kit.Lines...),
	}
	return nil
}

func (w *Warden) watch(ctx context.Context) (<-chan guardapi.Status, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	w.mu.Lock()
	s, integrity, err := w.store.Load()
	if err != nil {
		w.mu.Unlock()
		return nil, err
	}
	now := snapshot.TrustedNow(w.clock, w.bootWall, s)
	initial := w.statusLocked(s, integrity, now)

	w.nextWatchID++
	id := w.nextWatchID
	ch := make(chan guardapi.Status, 8)
	ch <- initial
	w.watchers[id] = ch
	w.mu.Unlock()

	go func() {
		<-ctx.Done()
		w.mu.Lock()
		if c, ok := w.watchers[id]; ok {
			delete(w.watchers, id)
			close(c)
		}
		w.mu.Unlock()
	}()
	return ch, nil
}

func (w *Warden) statusLocked(s ratchet.State, integrity guardapi.Integrity, now time.Time) guardapi.Status {
	var locked *guardapi.LockView
	if s.Active != nil && now.Before(s.Active.Until) {
		locked = &guardapi.LockView{
			Preset:    s.Active.Preset,
			StartedAt: s.Active.StartedAt,
			Until:     s.Active.Until,
			Why:       s.Active.Why,
		}
	}
	var gv *guardapi.GauntletView
	if w.live != nil {
		v := w.live.View(w.clock.Mono())
		gv = &v
	}
	health := make([]guardapi.Health, len(w.lastHealth))
	copy(health, w.lastHealth)
	return guardapi.Status{
		Locked:    locked,
		Gauntlet:  gv,
		Integrity: integrity,
		Enforcers: health,
	}
}

func (w *Warden) broadcastLocked(st guardapi.Status) {
	for _, ch := range w.watchers {
		select {
		case ch <- st:
		default:
			// Drop oldest unread snapshot so slow watchers never block the guard.
			select {
			case <-ch:
			default:
			}
			select {
			case ch <- st:
			default:
			}
		}
	}
}

func sameDayOrLaterRollover(prev, now time.Time) bool {
	py, pm, pd := prev.UTC().Date()
	ny, nm, nd := now.UTC().Date()
	if ny != py {
		return ny > py
	}
	if nm != pm {
		return nm > pm
	}
	return nd > pd
}

type boundWarden struct {
	w     *Warden
	track guardapi.Track
}

var _ guardapi.Warden = boundWarden{}

func (b boundWarden) Status(ctx context.Context) (guardapi.Status, error) {
	return b.w.status(ctx)
}

func (b boundWarden) Apply(ctx context.Context, edits []guardapi.Edit) (guardapi.Status, error) {
	return b.w.apply(ctx, edits, b.track)
}

func (b boundWarden) Advance(ctx context.Context, attempt guardapi.AttemptID, in guardapi.Input) (guardapi.Status, error) {
	return b.w.advance(ctx, attempt, in)
}

func (b boundWarden) PutRoastKit(ctx context.Context, kit guardapi.RoastKit) error {
	return b.w.putRoastKit(ctx, kit)
}

func (b boundWarden) Watch(ctx context.Context) (<-chan guardapi.Status, error) {
	return b.w.watch(ctx)
}
