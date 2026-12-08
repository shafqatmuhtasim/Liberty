// Package daemon is `liberty-shell run`: it bridges the Liberty server (HTTP/SSE uplink)
// and liberty-guard (named pipe), and streams coding-agent hook events upstream.
//
// Three loops run until ctx ends:
//  1. downstream: server frames -> guard (remote_tighten, replace_roast_kit) + lock replica back up
//  2. heartbeat:  guard status -> lock replica, on change and at least every HeartbeatEvery
//  3. inbox:      liberty-hook spool files -> SendAgent, deleted once delivered
package daemon

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"liberty/desktop/agentevent"
	"liberty/desktop/cmd/liberty-shell/internal/uplink"
	"liberty/desktop/guardapi"
)

const (
	DefaultHeartbeatEvery = 30 * time.Second
	DefaultStatePollEvery = 2 * time.Second
	DefaultInboxPollEvery = 250 * time.Millisecond
	DefaultStaleEventAge  = 10 * time.Minute
	guardCallTimeout      = 10 * time.Second
	sendTimeout           = 15 * time.Second
)

// Guard is the slice of guardapi.Client the daemon needs. Apply only accepts tightening edits.
type Guard interface {
	Status(ctx context.Context) (guardapi.Status, error)
	Apply(ctx context.Context, edits []guardapi.TighteningEdit) (guardapi.Status, error)
	ReplaceRoastKit(ctx context.Context, kit guardapi.RoastKit) error
}

var _ Guard = (*guardapi.Client)(nil)

type Config struct {
	Uplink uplink.Client
	Guard  Guard

	// EventsDir is the liberty-hook spool inbox; created on start. Empty disables the inbox loop.
	EventsDir string
	// Activity is attached to every SendAgent (server-side presence label).
	Activity string

	HeartbeatEvery time.Duration // max interval between replicas (default 30s)
	StatePollEvery time.Duration // guard poll interval to detect changes (default 2s)
	InboxPollEvery time.Duration // default 250ms
	StaleEventAge  time.Duration // spool files older than this are dropped unsent (default 10m)

	// Optional hooks (also used by tests).
	OnNudge          func(uplink.ShowNudge)
	OnDestroySession func(uplink.DestroySession)
	OnRejected       func(error) // a downstream frame was refused (malformed or loosening)
	Logf             func(format string, args ...any)
}

func (c *Config) defaults() {
	if c.HeartbeatEvery <= 0 {
		c.HeartbeatEvery = DefaultHeartbeatEvery
	}
	if c.StatePollEvery <= 0 {
		c.StatePollEvery = DefaultStatePollEvery
	}
	if c.StatePollEvery > c.HeartbeatEvery {
		c.StatePollEvery = c.HeartbeatEvery
	}
	if c.InboxPollEvery <= 0 {
		c.InboxPollEvery = DefaultInboxPollEvery
	}
	if c.StaleEventAge <= 0 {
		c.StaleEventAge = DefaultStaleEventAge
	}
	if c.Logf == nil {
		c.Logf = func(string, ...any) {}
	}
}

type daemon struct {
	cfg Config

	replicaMu   sync.Mutex
	lastKey     string
	lastPushed  time.Time
	guardOnline bool
	guardKnown  bool

	upMu   sync.Mutex
	upDown bool
}

// noteUpstream logs upstream failures once per outage instead of on every retry.
func (d *daemon) noteUpstream(ctx context.Context, what string, err error) {
	if ctx.Err() != nil {
		return
	}
	d.upMu.Lock()
	defer d.upMu.Unlock()
	switch {
	case err != nil && !d.upDown:
		d.upDown = true
		d.cfg.Logf("daemon: server unreachable (%s): %v; retrying quietly", what, err)
	case err == nil && d.upDown:
		d.upDown = false
		d.cfg.Logf("daemon: server reachable again")
	}
}

// Run blocks until ctx is cancelled; it returns nil on cancellation.
func Run(ctx context.Context, cfg Config) error {
	if cfg.Uplink == nil || cfg.Guard == nil {
		return errors.New("daemon: Uplink and Guard are required")
	}
	cfg.defaults()
	if cfg.EventsDir != "" {
		if err := os.MkdirAll(cfg.EventsDir, 0o700); err != nil {
			return err
		}
	}
	d := &daemon{cfg: cfg}

	var wg sync.WaitGroup
	loops := []func(context.Context){d.downstreamLoop, d.heartbeatLoop}
	if cfg.EventsDir != "" {
		loops = append(loops, d.inboxLoop)
	}
	for _, loop := range loops {
		wg.Add(1)
		go func() {
			defer wg.Done()
			loop(ctx)
		}()
	}
	wg.Wait()
	return nil
}

func (d *daemon) downstreamLoop(ctx context.Context) {
	for {
		msg, err := d.cfg.Uplink.Next(ctx)
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			d.cfg.Logf("daemon: rejected downstream frame: %v", err)
			if d.cfg.OnRejected != nil {
				d.cfg.OnRejected(err)
			}
			continue
		}
		d.handle(ctx, msg)
	}
}

func (d *daemon) handle(ctx context.Context, msg uplink.Downstream) {
	switch m := msg.(type) {
	case uplink.RemoteTighten:
		cctx, cancel := context.WithTimeout(ctx, guardCallTimeout)
		st, err := d.cfg.Guard.Apply(cctx, m.Edits)
		cancel()
		if err != nil {
			d.cfg.Logf("daemon: guard refused remote_tighten (%d edits): %v", len(m.Edits), err)
			d.observeGuard(false)
			return
		}
		d.observeGuard(true)
		d.cfg.Logf("daemon: applied remote_tighten (%d edits); locked=%v", len(m.Edits), st.Locked != nil)
		d.pushReplica(ctx, st, true)
	case uplink.ReplaceRoastKit:
		cctx, cancel := context.WithTimeout(ctx, guardCallTimeout)
		err := d.cfg.Guard.ReplaceRoastKit(cctx, m.Kit)
		cancel()
		if err != nil {
			d.cfg.Logf("daemon: guard refused replace_roast_kit: %v", err)
			return
		}
		d.cfg.Logf("daemon: roast kit replaced (%d lines)", len(m.Kit.Lines))
	case uplink.ShowNudge:
		d.cfg.Logf("daemon: nudge %q -> %s", m.Text, m.Route)
		if d.cfg.OnNudge != nil {
			d.cfg.OnNudge(m)
		}
	case uplink.DestroySession:
		d.cfg.Logf("daemon: destroy session %q", m.Session)
		if d.cfg.OnDestroySession != nil {
			d.cfg.OnDestroySession(m)
		}
	default:
		d.cfg.Logf("daemon: ignoring downstream %T", msg)
	}
}

func (d *daemon) heartbeatLoop(ctx context.Context) {
	t := time.NewTicker(d.cfg.StatePollEvery)
	defer t.Stop()
	for {
		cctx, cancel := context.WithTimeout(ctx, guardCallTimeout)
		st, err := d.cfg.Guard.Status(cctx)
		cancel()
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			d.observeGuard(false, err)
		} else {
			d.observeGuard(true)
			d.pushReplica(ctx, st, false)
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

func (d *daemon) observeGuard(online bool, why ...error) {
	d.replicaMu.Lock()
	defer d.replicaMu.Unlock()
	if d.guardKnown && d.guardOnline == online {
		return
	}
	d.guardKnown, d.guardOnline = true, online
	if online {
		d.cfg.Logf("daemon: liberty-guard reachable")
	} else {
		d.cfg.Logf("daemon: liberty-guard unreachable: %v", errors.Join(why...))
		d.lastKey = "" // force a replica as soon as it is back
	}
}

// replicaKey ignores ticking countdowns so a running gauntlet is not re-sent every poll.
func replicaKey(st guardapi.Status) string {
	r := uplink.ReplicaFromStatus(st)
	if r.Gauntlet != nil {
		r.Gauntlet.Stage = map[string]any{"stage": r.Gauntlet.Stage["stage"], "accepted": r.Gauntlet.Stage["accepted"]}
	}
	b, _ := json.Marshal(r)
	return string(b)
}

// pushReplica sends a lock replica when forced, when the state changed, or when the last
// one is older than HeartbeatEvery.
func (d *daemon) pushReplica(ctx context.Context, st guardapi.Status, force bool) {
	d.replicaMu.Lock()
	defer d.replicaMu.Unlock()
	key := replicaKey(st)
	if !force && key == d.lastKey && time.Since(d.lastPushed) < d.cfg.HeartbeatEvery {
		return
	}
	cctx, cancel := context.WithTimeout(ctx, sendTimeout)
	defer cancel()
	err := d.cfg.Uplink.Send(cctx, uplink.SendLockReplica{Status: st})
	d.noteUpstream(ctx, "lock replica", err)
	if err != nil {
		d.lastKey = ""
		return
	}
	d.lastKey = key
	d.lastPushed = time.Now()
}

func (d *daemon) inboxLoop(ctx context.Context) {
	t := time.NewTicker(d.cfg.InboxPollEvery)
	defer t.Stop()
	for {
		d.drainInbox(ctx)
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

func (d *daemon) drainInbox(ctx context.Context) {
	entries, err := os.ReadDir(d.cfg.EventsDir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			_ = os.MkdirAll(d.cfg.EventsDir, 0o700)
		}
		return
	}
	names := make([]string, 0, len(entries))
	for _, e := range entries {
		if e.Type().IsRegular() && strings.HasSuffix(e.Name(), agentevent.SpoolExt) {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names) // names start with zero-padded unix nanos: chronological
	for _, name := range names {
		if ctx.Err() != nil {
			return
		}
		path := filepath.Join(d.cfg.EventsDir, name)
		ev, err := agentevent.ReadSpool(path)
		if err != nil {
			if !errors.Is(err, os.ErrNotExist) {
				d.cfg.Logf("daemon: dropping unreadable agent event %s: %v", name, err)
				_ = os.Remove(path)
			}
			continue
		}
		if time.Since(ev.At) > d.cfg.StaleEventAge {
			_ = os.Remove(path)
			continue
		}
		cctx, cancel := context.WithTimeout(ctx, sendTimeout)
		err = d.cfg.Uplink.Send(cctx, uplink.SendAgent{Event: ev, Activity: d.cfg.Activity})
		cancel()
		d.noteUpstream(ctx, "agent event", err)
		if err != nil {
			return // keep order: retry this file first next tick
		}
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			d.cfg.Logf("daemon: could not delete delivered agent event %s: %v", name, err)
		}
	}
}
