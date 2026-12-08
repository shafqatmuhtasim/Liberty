// Package guardsvc assembles a live liberty-guard: Ed25519-sealed snapshot store, ratchet,
// gauntlet and enforcers behind a warden, exposed as a guardapi.Handler over the named pipe.
// It lives outside internal/ so liberty-shell's integration tests can run a real guard
// in-process. Zero network imports (enforced by TestLibertyGuard_ZeroNetworkImports).
package guardsvc

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"liberty/desktop/cmd/liberty-guard/internal/enforce"
	"liberty/desktop/cmd/liberty-guard/internal/gauntlet"
	"liberty/desktop/cmd/liberty-guard/internal/snapshot"
	"liberty/desktop/cmd/liberty-guard/internal/warden"
	"liberty/desktop/guardapi"
)

// ReconcileEvery is the lease check period: expired locks are cleared and enforcers re-converged.
const ReconcileEvery = 60 * time.Second

type Options struct {
	// StateDir holds guard.key, the sealed snapshots, the high-water mark and the enforcer journal.
	StateDir string
	// Enforce selects the real OS enforcers (hosts file; needs Administrator). When false a
	// MemoryEnforcer records what would be blocked and touches nothing.
	Enforce bool
	// HostsPath overrides the hosts file used with Enforce (default: the system hosts file).
	HostsPath string
}

// DefaultStateDir is LIBERTY_GUARD_DIR, else %LOCALAPPDATA%\Liberty\guard, else <tmp>/liberty-guard.
func DefaultStateDir() string {
	if d := os.Getenv("LIBERTY_GUARD_DIR"); d != "" {
		return d
	}
	if d := os.Getenv("LOCALAPPDATA"); d != "" {
		return filepath.Join(d, "Liberty", "guard")
	}
	return filepath.Join(os.TempDir(), "liberty-guard")
}

func DefaultHostsPath() string {
	root := os.Getenv("SystemRoot")
	if root == "" {
		root = `C:\Windows`
	}
	return filepath.Join(root, "System32", "drivers", "etc", "hosts")
}

// Service is a running guard. It implements guardapi.Handler.
type Service struct {
	Warden *warden.Warden
	// DryRun is non-nil when the service runs without --enforce.
	DryRun *enforce.MemoryEnforcer
}

var _ guardapi.Handler = (*Service)(nil)

// Open loads (or creates) the signing key and state, then boots the warden, which immediately
// reconciles every enforcer against the persisted state.
func Open(ctx context.Context, opts Options) (*Service, error) {
	dir := opts.StateDir
	if dir == "" {
		dir = DefaultStateDir()
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, fmt.Errorf("guardsvc: state dir: %w", err)
	}
	priv, err := loadOrCreateKey(filepath.Join(dir, "guard.key"))
	if err != nil {
		return nil, fmt.Errorf("guardsvc: signing key: %w", err)
	}
	clk := NewSystemClock()
	store := snapshot.NewStore(dir, priv, fileHighWater{path: filepath.Join(dir, "highwater")}, clk.Wall)
	journal := enforce.NewFileJournal(filepath.Join(dir, "journal.json"))

	svc := &Service{}
	var enforcers []enforce.Enforcer
	if opts.Enforce {
		hosts := opts.HostsPath
		if hosts == "" {
			hosts = DefaultHostsPath()
		}
		enforcers = append(enforcers, &enforce.HostsEnforcer{Path: hosts, Journal: journal})
	} else {
		svc.DryRun = &enforce.MemoryEnforcer{}
		enforcers = append(enforcers, svc.DryRun)
	}

	w, err := warden.New(ctx, store, journal, enforcers, clk)
	if err != nil {
		return nil, fmt.Errorf("guardsvc: boot warden: %w", err)
	}
	svc.Warden = w
	return svc, nil
}

func (s *Service) Status(ctx context.Context) (guardapi.Status, error) {
	return s.Warden.Bound(guardapi.TrackStandard).Status(ctx)
}

// ApplyTighten is the pipe's "apply": tightening-only, treated as remote (24h lock cap),
// never opens a gauntlet.
func (s *Service) ApplyTighten(ctx context.Context, edits []guardapi.TighteningEdit) (guardapi.Status, error) {
	return s.Warden.ApplyRemoteTighten(ctx, edits)
}

// StartGauntlet applies arbitrary edits on the standard track; loosening while locked
// comes back as a gauntlet instead of taking effect.
func (s *Service) StartGauntlet(ctx context.Context, edits []guardapi.Edit) (guardapi.Status, error) {
	return s.Warden.Bound(guardapi.TrackStandard).Apply(ctx, edits)
}

func (s *Service) StepGauntlet(ctx context.Context, attempt guardapi.AttemptID, in guardapi.Input) (guardapi.Status, error) {
	return s.Warden.Bound(guardapi.TrackStandard).Advance(ctx, attempt, in)
}

func (s *Service) ReplaceRoastKit(ctx context.Context, kit guardapi.RoastKit) error {
	return s.Warden.Bound(guardapi.TrackStandard).PutRoastKit(ctx, kit)
}

// Run serves the pipe protocol on l and runs the periodic lease reconcile until ctx ends.
func (s *Service) Run(ctx context.Context, l guardapi.Listener, logf func(string, ...any)) error {
	if logf == nil {
		logf = func(string, ...any) {}
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()

	tickDone := make(chan struct{})
	go func() {
		defer close(tickDone)
		t := time.NewTicker(ReconcileEvery)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				if _, err := s.Warden.ReconcileTick(ctx); err != nil && ctx.Err() == nil {
					logf("reconcile tick: %v", err)
				}
			}
		}
	}()

	err := guardapi.Serve(ctx, l, s)
	cancel()
	<-tickDone
	if errors.Is(err, context.Canceled) {
		err = nil
	}
	return err
}

// SystemClock: Mono is Go's monotonic clock since process start.
type SystemClock struct{ start time.Time }

func NewSystemClock() SystemClock { return SystemClock{start: time.Now()} }

func (c SystemClock) Mono() gauntlet.Mono    { return gauntlet.Mono(time.Since(c.start)) }
func (c SystemClock) Elapsed() time.Duration { return time.Since(c.start) }
func (c SystemClock) Wall() time.Time        { return time.Now().UTC() }

type fileHighWater struct{ path string }

func (f fileHighWater) Get() (uint64, bool, error) {
	raw, err := os.ReadFile(f.path)
	if os.IsNotExist(err) {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, err
	}
	v, err := strconv.ParseUint(strings.TrimSpace(string(raw)), 10, 64)
	if err != nil {
		return 0, true, err
	}
	return v, true, nil
}

func (f fileHighWater) Set(seq uint64) error {
	if err := os.MkdirAll(filepath.Dir(f.path), 0o700); err != nil {
		return err
	}
	tmp := f.path + ".tmp"
	if err := os.WriteFile(tmp, []byte(strconv.FormatUint(seq, 10)), 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, f.path)
}

func loadOrCreateKey(path string) (ed25519.PrivateKey, error) {
	raw, err := os.ReadFile(path)
	if err == nil && len(raw) == ed25519.PrivateKeySize {
		return ed25519.PrivateKey(raw), nil
	}
	if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, err
	}
	if err := os.WriteFile(path, priv, 0o600); err != nil {
		return nil, err
	}
	return priv, nil
}
