package main

import (
	"bytes"
	"context"
	"strings"
	"testing"
	"time"

	"liberty/desktop/agentevent"
)

func TestHookMainAlwaysPrintsEmptyObjectAndSanitizes(t *testing.T) {
	var got []agentevent.AgentEvent
	deliver := func(_ context.Context, ev agentevent.AgentEvent) {
		got = append(got, ev)
	}

	var out bytes.Buffer
	secretPrompt := `{"session_id":"sess-42","prompt":"SUPER SECRET DIARY TEXT","cwd":"C:\\Users\\Private"}`
	hookMain([]string{"claude_code", "UserPromptSubmit"}, strings.NewReader(secretPrompt), &out, deliver)

	if out.String() != "{}\n" {
		t.Fatalf("stdout = %q, want %q", out.String(), "{}\n")
	}
	if len(got) != 1 {
		t.Fatalf("delivered = %d, want 1", len(got))
	}
	if got[0].Agent != agentevent.ClaudeCode || got[0].Phase != agentevent.Working {
		t.Fatalf("unexpected event: %+v", got[0])
	}
	if got[0].Run == "" || strings.Contains(string(got[0].Run), "sess-42") {
		t.Fatalf("run key was not hashed: %q", got[0].Run)
	}
}

func TestHookMainFailOpenOnBadArgsAndPanic(t *testing.T) {
	var out bytes.Buffer
	hookMain(nil, strings.NewReader("{bad json"), &out, func(context.Context, agentevent.AgentEvent) {
		panic("boom")
	})
	if out.String() != "{}\n" {
		t.Fatalf("stdout = %q, want %q", out.String(), "{}\n")
	}
}

func TestHookMainDoesNotHangOnStalledStdin(t *testing.T) {
	pr, pw := newBlockingPipe()
	defer pw.Close()

	start := time.Now()
	var out bytes.Buffer
	hookMain([]string{"antigravity", "Stop"}, pr, &out, func(context.Context, agentevent.AgentEvent) {})
	elapsed := time.Since(start)

	if out.String() != "{}\n" {
		t.Fatalf("stdout = %q, want %q", out.String(), "{}\n")
	}
	if elapsed > 200*time.Millisecond {
		t.Fatalf("stalled stdin took %v, expected <= 200ms", elapsed)
	}
}

type blockingReader struct{ ch chan struct{} }

func newBlockingPipe() (*blockingReader, *blockingReader) {
	b := &blockingReader{ch: make(chan struct{})}
	return b, b
}
func (b *blockingReader) Read([]byte) (int, error) {
	<-b.ch
	return 0, context.Canceled
}
func (b *blockingReader) Close() error {
	select {
	case <-b.ch:
	default:
		close(b.ch)
	}
	return nil
}
