package guardapi_test

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"liberty/desktop/guardapi"
)

// fakeGuard is a tiny in-memory Handler: tightening locks, loosening opens a gauntlet.
type fakeGuard struct {
	mu      sync.Mutex
	locked  *guardapi.LockView
	gaunt   *guardapi.GauntletView
	kit     guardapi.RoastKit
	applied [][]guardapi.TighteningEdit
}

func (f *fakeGuard) snapshot() guardapi.Status {
	return guardapi.Status{Locked: f.locked, Gauntlet: f.gaunt, Integrity: guardapi.IntegrityOK,
		Enforcers: []guardapi.Health{{Name: "fake", Healthy: true}}}
}

func (f *fakeGuard) Status(context.Context) (guardapi.Status, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.snapshot(), nil
}

func (f *fakeGuard) ApplyTighten(_ context.Context, edits []guardapi.TighteningEdit) (guardapi.Status, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.applied = append(f.applied, edits)
	for _, e := range edits {
		if ls, ok := e.(guardapi.LockStart); ok {
			f.locked = &guardapi.LockView{Preset: ls.Preset, Until: ls.Until, Why: ls.Why}
		}
	}
	return f.snapshot(), nil
}

func (f *fakeGuard) StartGauntlet(_ context.Context, edits []guardapi.Edit) (guardapi.Status, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.locked != nil {
		f.gaunt = &guardapi.GauntletView{Attempt: "attempt-1", Track: guardapi.TrackStandard, Stage: guardapi.StageView{Stage: "cooldown"}}
	}
	return f.snapshot(), nil
}

func (f *fakeGuard) StepGauntlet(_ context.Context, attempt guardapi.AttemptID, in guardapi.Input) (guardapi.Status, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if _, ok := in.(guardapi.NeverMind); ok && f.gaunt != nil && f.gaunt.Attempt == attempt {
		f.gaunt = nil
	}
	return f.snapshot(), nil
}

func (f *fakeGuard) ReplaceRoastKit(_ context.Context, kit guardapi.RoastKit) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.kit = kit
	return nil
}

func testPipeName(t *testing.T) string {
	t.Helper()
	var b [6]byte
	_, _ = rand.Read(b[:])
	return fmt.Sprintf(`\\.\pipe\liberty-guard-test-%d-%s`, os.Getpid(), hex.EncodeToString(b[:]))
}

func listenOrSkip(t *testing.T) (*guardapi.PipeListener, string) {
	t.Helper()
	name := testPipeName(t)
	l, err := guardapi.ListenPipe(name)
	if errors.Is(err, guardapi.ErrUnsupported) {
		t.Skip("named pipes are windows-only")
	}
	if err != nil {
		t.Fatalf("ListenPipe: %v", err)
	}
	return l, name
}

func TestRPC_OverRealNamedPipe(t *testing.T) {
	l, name := listenOrSkip(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	guard := &fakeGuard{}
	serveCtx, stopServe := context.WithCancel(ctx)
	served := make(chan error, 1)
	go func() { served <- guardapi.Serve(serveCtx, l, guard) }()

	client := guardapi.NewClient(name)
	defer client.Close()

	if err := client.Ping(ctx); err != nil {
		t.Fatalf("ping: %v", err)
	}
	st, err := client.Status(ctx)
	if err != nil || st.Locked != nil || len(st.Enforcers) != 1 {
		t.Fatalf("status: st=%+v err=%v", st, err)
	}

	until := time.Date(2026, 12, 8, 18, 0, 0, 0, time.UTC)
	st, err = client.Apply(ctx, []guardapi.TighteningEdit{guardapi.LockStart{Preset: "deep-code", Until: until, Why: "ship it"}})
	if err != nil || st.Locked == nil || !st.Locked.Until.Equal(until) {
		t.Fatalf("apply lock.start: st=%+v err=%v", st, err)
	}

	// Loosening via gauntlet_start opens a gauntlet; NeverMind abandons it.
	st, err = client.StartGauntlet(ctx, []guardapi.Edit{guardapi.LockRelease{}})
	if err != nil || st.Gauntlet == nil {
		t.Fatalf("gauntlet_start: st=%+v err=%v", st, err)
	}
	st, err = client.StepGauntlet(ctx, st.Gauntlet.Attempt, guardapi.NeverMind{})
	if err != nil || st.Gauntlet != nil {
		t.Fatalf("gauntlet_step never_mind: st=%+v err=%v", st, err)
	}

	if err := client.ReplaceRoastKit(ctx, guardapi.RoastKit{AsOfStateVersion: 7, Lines: []string{"really?"}}); err != nil {
		t.Fatalf("replace_roast_kit: %v", err)
	}

	// Concurrent independent clients each get their own pipe instance.
	var wg sync.WaitGroup
	errs := make(chan error, 8)
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			c := guardapi.NewClient(name)
			defer c.Close()
			for j := 0; j < 5; j++ {
				if _, err := c.Status(ctx); err != nil {
					errs <- err
					return
				}
			}
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatalf("concurrent client: %v", err)
	}

	stopServe()
	select {
	case err := <-served:
		if err != nil {
			t.Fatalf("Serve returned %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("Serve did not stop after cancel")
	}
	guard.mu.Lock()
	defer guard.mu.Unlock()
	if guard.kit.AsOfStateVersion != 7 || len(guard.applied) != 1 {
		t.Fatalf("guard did not receive calls: kit=%+v applied=%d", guard.kit, len(guard.applied))
	}
}

func TestRPC_ApplyRejectsLooseningVerbsStructurally(t *testing.T) {
	l, name := listenOrSkip(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	guard := &fakeGuard{}
	go func() { _ = guardapi.Serve(ctx, l, guard) }()

	// Bypass the typed Client and hand-craft a malicious frame.
	conn, err := guardapi.DialPipe(ctx, name)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	for _, verb := range []string{`{"edit":"lock.release"}`, `{"edit":"lock.shorten","until":"2026-12-08T10:00:00Z"}`, `{"edit":"gauntlet.loosen","rules":{}}`} {
		req := guardapi.Request{Version: guardapi.WireVersion, ID: 1, Op: guardapi.OpApply, Edits: []json.RawMessage{json.RawMessage(verb)}}
		if err := guardapi.WriteFrame(conn, req); err != nil {
			t.Fatal(err)
		}
		var resp guardapi.Response
		if err := guardapi.ReadFrame(conn, &resp); err != nil {
			t.Fatal(err)
		}
		if resp.OK || !strings.Contains(resp.Error, "non-tightening") {
			t.Fatalf("apply %s must be rejected, got %+v", verb, resp)
		}
	}
	// Garbage JSON keeps the connection usable.
	if err := writeRawFrame(conn, []byte(`{not json`)); err != nil {
		t.Fatal(err)
	}
	var resp guardapi.Response
	if err := guardapi.ReadFrame(conn, &resp); err != nil || resp.OK {
		t.Fatalf("malformed frame: resp=%+v err=%v", resp, err)
	}
	if err := guardapi.WriteFrame(conn, guardapi.Request{Version: guardapi.WireVersion, Op: guardapi.OpPing}); err != nil {
		t.Fatal(err)
	}
	if err := guardapi.ReadFrame(conn, &resp); err != nil || !resp.OK {
		t.Fatalf("ping after malformed: resp=%+v err=%v", resp, err)
	}
	guard.mu.Lock()
	defer guard.mu.Unlock()
	if len(guard.applied) != 0 {
		t.Fatalf("loosening edits reached the guard: %+v", guard.applied)
	}
}

func writeRawFrame(w io.Writer, body []byte) error {
	n := len(body)
	if _, err := w.Write([]byte{byte(n >> 24), byte(n >> 16), byte(n >> 8), byte(n)}); err != nil {
		return err
	}
	_, err := w.Write(body)
	return err
}

func TestPipeListener_CloseAndCancelUnblockAccept(t *testing.T) {
	l, _ := listenOrSkip(t)

	ctx, cancel := context.WithCancel(context.Background())
	got := make(chan error, 1)
	go func() {
		_, err := l.Accept(ctx)
		got <- err
	}()
	time.Sleep(50 * time.Millisecond)
	cancel()
	select {
	case err := <-got:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("Accept after cancel = %v, want context.Canceled", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("ctx cancel did not unblock Accept")
	}

	go func() {
		_, err := l.Accept(context.Background())
		got <- err
	}()
	time.Sleep(50 * time.Millisecond)
	if err := l.Close(); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-got:
		if !errors.Is(err, guardapi.ErrListenerClosed) {
			t.Fatalf("Accept after Close = %v, want ErrListenerClosed", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("Close did not unblock Accept")
	}
}

func TestPipe_DialMissingAndDuplicateListen(t *testing.T) {
	l, name := listenOrSkip(t)
	defer l.Close()

	if _, err := guardapi.ListenPipe(name); err == nil {
		t.Fatal("second ListenPipe on the same name must fail (FIRST_PIPE_INSTANCE)")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	if _, err := guardapi.DialPipe(ctx, name+"-missing"); !errors.Is(err, guardapi.ErrPipeNotFound) {
		t.Fatalf("dial missing pipe = %v, want ErrPipeNotFound", err)
	}
}

func TestPipeConn_CloseUnblocksRead(t *testing.T) {
	l, name := listenOrSkip(t)
	defer l.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	accepted := make(chan io.ReadWriteCloser, 1)
	go func() {
		c, err := l.Accept(ctx)
		if err == nil {
			accepted <- c
		}
	}()
	client, err := guardapi.DialPipe(ctx, name)
	if err != nil {
		t.Fatal(err)
	}
	server := <-accepted
	defer server.Close()

	readErr := make(chan error, 1)
	go func() {
		_, err := client.Read(make([]byte, 16))
		readErr <- err
	}()
	time.Sleep(50 * time.Millisecond)
	_ = client.Close()
	select {
	case err := <-readErr:
		if !errors.Is(err, guardapi.ErrPipeClosed) {
			t.Fatalf("read after close = %v, want ErrPipeClosed", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("Close did not unblock Read")
	}
	// The server side observes the hang-up as EOF.
	if _, err := server.Read(make([]byte, 1)); !errors.Is(err, io.EOF) {
		t.Fatalf("server read after client close = %v, want EOF", err)
	}
}
