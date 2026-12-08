package daemon_test

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"liberty/desktop/agentevent"
	"liberty/desktop/cmd/liberty-guard/guardsvc"
	"liberty/desktop/cmd/liberty-shell/internal/daemon"
	"liberty/desktop/cmd/liberty-shell/internal/uplink"
	"liberty/desktop/guardapi"
)

// fakeServer implements the Liberty server's desktop contract: an SSE downstream fed from
// a channel and an upstream receiver that records every JSON body.
type fakeServer struct {
	frames   chan string
	upstream chan map[string]any
	mu       sync.Mutex
	headers  []http.Header
}

func newFakeServer() *fakeServer {
	return &fakeServer{frames: make(chan string, 16), upstream: make(chan map[string]any, 256)}
}

func (s *fakeServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	s.headers = append(s.headers, r.Header.Clone())
	s.mu.Unlock()
	switch {
	case r.Method == http.MethodGet && r.URL.Path == uplink.DownstreamPath:
		w.Header().Set("Content-Type", "text/event-stream")
		fl := w.(http.Flusher)
		_, _ = io.WriteString(w, ": connected\n\n")
		fl.Flush()
		keep := time.NewTicker(50 * time.Millisecond)
		defer keep.Stop()
		for {
			select {
			case <-r.Context().Done():
				return
			case f := <-s.frames:
				_, _ = fmt.Fprintf(w, "event: downstream\ndata: %s\n\n", f)
			case <-keep.C:
				_, _ = io.WriteString(w, ": keepalive\n\n")
			}
			fl.Flush()
		}
	case r.Method == http.MethodPost && r.URL.Path == uplink.UpstreamPath:
		var m map[string]any
		if err := json.NewDecoder(r.Body).Decode(&m); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		s.upstream <- m
		_, _ = io.WriteString(w, `{"ok":true}`)
	default:
		http.NotFound(w, r)
	}
}

// waitUpstream returns the first upstream body matching pred, discarding others.
func (s *fakeServer) waitUpstream(t *testing.T, what string, pred func(map[string]any) bool) map[string]any {
	t.Helper()
	deadline := time.After(10 * time.Second)
	for {
		select {
		case m := <-s.upstream:
			if pred(m) {
				return m
			}
		case <-deadline:
			t.Fatalf("timed out waiting for upstream %s", what)
		}
	}
}

func lockState(m map[string]any) string {
	if m["type"] != "lock_replica" {
		return ""
	}
	st, _ := m["status"].(map[string]any)
	lock, _ := st["lock"].(map[string]any)
	s, _ := lock["state"].(string)
	return s
}

func TestDaemon_EndToEnd_RealGuardPipeAndSSE(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	// 1. A real guard: sealed snapshot store + ratchet + gauntlet + dry-run enforcer, on a real named pipe.
	svc, err := guardsvc.Open(ctx, guardsvc.Options{StateDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	var b [6]byte
	_, _ = rand.Read(b[:])
	pipeName := fmt.Sprintf(`\\.\pipe\liberty-guard-test-%d-%s`, os.Getpid(), hex.EncodeToString(b[:]))
	l, err := guardapi.ListenPipe(pipeName)
	if errors.Is(err, guardapi.ErrUnsupported) {
		t.Skip("named pipes are windows-only")
	}
	if err != nil {
		t.Fatal(err)
	}
	guardCtx, stopGuard := context.WithCancel(ctx)
	guardDone := make(chan error, 1)
	go func() { guardDone <- svc.Run(guardCtx, l, t.Logf) }()

	// 2. A real HTTP server speaking the desktop SSE/upstream contract.
	fs := newFakeServer()
	srv := httptest.NewServer(fs)
	defer srv.Close()

	// 3. The real daemon loop.
	eventsDir := filepath.Join(t.TempDir(), "agent-events")
	rejected := make(chan error, 4)
	guardClient := guardapi.NewClient(pipeName)
	defer guardClient.Close()
	up := uplink.NewHTTPClient(srv.URL, "pc-windows", "tok")
	up.MinBackoff, up.MaxBackoff = 20*time.Millisecond, 100*time.Millisecond
	defer up.Close()

	daemonCtx, stopDaemon := context.WithCancel(ctx)
	daemonDone := make(chan error, 1)
	go func() {
		daemonDone <- daemon.Run(daemonCtx, daemon.Config{
			Uplink:         up,
			Guard:          guardClient,
			EventsDir:      eventsDir,
			Activity:       "coding",
			StatePollEvery: 100 * time.Millisecond,
			InboxPollEvery: 50 * time.Millisecond,
			OnRejected:     func(err error) { rejected <- err },
			Logf:           t.Logf,
		})
	}()

	// Initial heartbeat: the guard is online and open.
	fs.waitUpstream(t, "initial open lock_replica", func(m map[string]any) bool { return lockState(m) == "open" })

	// remote_tighten lock.start over SSE -> guard locks -> locked replica flows back up.
	until := time.Now().Add(time.Hour).UTC().Truncate(time.Second)
	fs.frames <- fmt.Sprintf(`{"type":"remote_tighten","edits":[{"edit":"lock.start","preset":"deep-code","until":%q,"why":"phone panic"}]}`,
		until.Format(time.RFC3339))
	locked := fs.waitUpstream(t, "locked lock_replica", func(m map[string]any) bool { return lockState(m) == "locked" })
	lock := locked["status"].(map[string]any)["lock"].(map[string]any)
	if lock["preset"] != "deep-code" || lock["why"] != "phone panic" {
		t.Fatalf("locked replica = %v", lock)
	}
	st, err := svc.Status(ctx)
	if err != nil || st.Locked == nil || !st.Locked.Until.Equal(until) {
		t.Fatalf("guard not locked after remote_tighten: st=%+v err=%v", st, err)
	}
	if st.Gauntlet != nil {
		t.Fatal("remote tighten must never open a gauntlet")
	}
	if domains, _ := svc.DryRun.Blocked(); len(domains) == 0 {
		t.Fatal("dry-run enforcer should be tracking blocked domains while locked")
	}

	// A compromised server sends a loosening edit dressed as remote_tighten: rejected, guard stays locked.
	fs.frames <- `{"type":"remote_tighten","edits":[{"edit":"lock.shorten","until":"2026-01-01T00:00:00Z"}]}`
	select {
	case err := <-rejected:
		if !strings.Contains(err.Error(), "non-tightening") {
			t.Fatalf("unexpected rejection reason: %v", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("malicious lock.shorten was not rejected")
	}
	st, err = svc.Status(ctx)
	if err != nil || st.Locked == nil || !st.Locked.Until.Equal(until) {
		t.Fatalf("guard must remain locked with original until: st=%+v err=%v", st, err)
	}

	// liberty-hook drops an agent event into the inbox -> SendAgent reaches the server -> file deleted.
	ev := agentevent.AgentEvent{Agent: agentevent.ClaudeCode, Phase: agentevent.NeedsInput,
		Run: agentevent.HashRunKey(agentevent.ClaudeCode, "sess-1"), At: time.Now().UTC()}
	path, err := agentevent.WriteSpool(eventsDir, ev)
	if err != nil {
		t.Fatal(err)
	}
	agent := fs.waitUpstream(t, "agent event", func(m map[string]any) bool { return m["type"] == "agent" })
	wire := agent["event"].(map[string]any)
	if wire["agent"] != "claude_code" || wire["state"] != "waiting" || wire["run"] != string(ev.Run) || agent["activity"] != "coding" {
		t.Fatalf("agent upstream = %v", agent)
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		if _, err := os.Stat(path); errors.Is(err, os.ErrNotExist) {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("delivered agent event file was not deleted")
		}
		time.Sleep(20 * time.Millisecond)
	}

	fs.mu.Lock()
	for _, h := range fs.headers {
		if h.Get("X-Liberty-Device") != "pc-windows" || h.Get("Authorization") != "Bearer tok" {
			fs.mu.Unlock()
			t.Fatalf("request missing device/auth headers: %v", h)
		}
	}
	fs.mu.Unlock()

	stopDaemon()
	select {
	case err := <-daemonDone:
		if err != nil {
			t.Fatalf("daemon.Run: %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("daemon did not stop on cancel")
	}
	stopGuard()
	select {
	case err := <-guardDone:
		if err != nil {
			t.Fatalf("guard Run: %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("guard did not stop on cancel")
	}
}

func TestDaemon_ReplicaOnlyOnChangeOrHeartbeat(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	g := &stubGuard{st: guardapi.Status{Integrity: guardapi.IntegrityOK}}
	up := &stubUplink{}
	done := make(chan struct{})
	go func() {
		_ = daemon.Run(ctx, daemon.Config{Uplink: up, Guard: g, StatePollEvery: 10 * time.Millisecond, HeartbeatEvery: time.Hour})
		close(done)
	}()
	time.Sleep(150 * time.Millisecond)
	if n := up.count(); n != 1 {
		t.Fatalf("unchanged status should be replicated once, got %d", n)
	}
	g.set(guardapi.Status{Integrity: guardapi.IntegrityOK, Locked: &guardapi.LockView{Preset: "p", Until: time.Now().Add(time.Hour)}})
	time.Sleep(150 * time.Millisecond)
	if n := up.count(); n != 2 {
		t.Fatalf("state change should be replicated, got %d sends", n)
	}
	cancel()
	<-done
}

type stubGuard struct {
	mu sync.Mutex
	st guardapi.Status
}

func (g *stubGuard) set(st guardapi.Status) { g.mu.Lock(); g.st = st; g.mu.Unlock() }
func (g *stubGuard) Status(context.Context) (guardapi.Status, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.st, nil
}
func (g *stubGuard) Apply(context.Context, []guardapi.TighteningEdit) (guardapi.Status, error) {
	return g.Status(context.Background())
}
func (g *stubGuard) ReplaceRoastKit(context.Context, guardapi.RoastKit) error { return nil }

type stubUplink struct {
	mu   sync.Mutex
	sent []uplink.Upstream
}

func (u *stubUplink) Send(_ context.Context, m uplink.Upstream) error {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.sent = append(u.sent, m)
	return nil
}
func (u *stubUplink) Next(ctx context.Context) (uplink.Downstream, error) {
	<-ctx.Done()
	return nil, ctx.Err()
}
func (u *stubUplink) count() int { u.mu.Lock(); defer u.mu.Unlock(); return len(u.sent) }
