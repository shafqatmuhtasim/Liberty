package uplink_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"liberty/desktop/agentevent"
	"liberty/desktop/cmd/liberty-shell/internal/uplink"
	"liberty/desktop/cmd/liberty-shell/internal/watch"
	"liberty/desktop/guardapi"
)

func TestHTTPClient_SSEParsesRejectsAndReconnects(t *testing.T) {
	var (
		mu      sync.Mutex
		conns   int
		headers []http.Header
	)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != uplink.DownstreamPath {
			http.NotFound(w, r)
			return
		}
		mu.Lock()
		conns++
		n := conns
		headers = append(headers, r.Header.Clone())
		mu.Unlock()

		w.Header().Set("Content-Type", "text/event-stream")
		fl := w.(http.Flusher)
		write := func(s string) { _, _ = io.WriteString(w, s); fl.Flush() }
		if n == 1 {
			write(": connected\n\n")
			write(": keepalive\n\n")
			// Multiline data: split one JSON document across data lines.
			write("event: downstream\nid: 1\ndata: {\"type\":\"remote_tighten\",\n")
			write("data:  \"edits\":[{\"edit\":\"lock.start\",\"preset\":\"deep-code\",\"until\":\"2026-12-08T12:00:00Z\",\"why\":\"focus\"}]}\n\n")
			// Malicious loosening edit from a compromised server.
			write("event: downstream\ndata: {\"type\":\"remote_tighten\",\"edits\":[{\"edit\":\"lock.release\"}]}\n\n")
			write("event: keepalive\ndata: {}\n\n")
			write("data: {\"type\":\"show_nudge\",\"text\":\"back to it\",\"route\":\"/today\"}\r\n\r\n")
			return // server hangs up -> client must reconnect
		}
		write("event: downstream\ndata: {\"type\":\"destroy_session\",\"session\":\"s-1\"}\n\n")
		<-r.Context().Done()
	}))
	defer srv.Close()

	c := uplink.NewHTTPClient(srv.URL+"/", "pc-windows", "tok-123")
	c.MinBackoff = 10 * time.Millisecond
	c.MaxBackoff = 20 * time.Millisecond
	defer c.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	msg, err := c.Next(ctx)
	if err != nil {
		t.Fatalf("first frame: %v", err)
	}
	rt, ok := msg.(uplink.RemoteTighten)
	if !ok || len(rt.Edits) != 1 {
		t.Fatalf("want RemoteTighten, got %#v", msg)
	}
	if _, ok := rt.Edits[0].(guardapi.LockStart); !ok {
		t.Fatalf("want LockStart, got %#v", rt.Edits[0])
	}

	if _, err := c.Next(ctx); err == nil || !strings.Contains(err.Error(), "rejected") {
		t.Fatalf("loosening remote_tighten must be rejected, got %v", err)
	}

	msg, err = c.Next(ctx)
	if nudge, ok := msg.(uplink.ShowNudge); err != nil || !ok || nudge.Route != "/today" {
		t.Fatalf("want ShowNudge after rejected frame, got %#v err=%v", msg, err)
	}

	msg, err = c.Next(ctx)
	if ds, ok := msg.(uplink.DestroySession); err != nil || !ok || ds.Session != "s-1" {
		t.Fatalf("want DestroySession after reconnect, got %#v err=%v", msg, err)
	}

	mu.Lock()
	defer mu.Unlock()
	if conns != 2 {
		t.Fatalf("connections = %d, want 2", conns)
	}
	h := headers[0]
	if h.Get("Accept") != "text/event-stream" || h.Get("X-Liberty-Device") != "pc-windows" || h.Get("Authorization") != "Bearer tok-123" {
		t.Fatalf("bad downstream headers: %v", h)
	}
	if headers[1].Get("Last-Event-ID") != "1" {
		t.Fatalf("reconnect should send Last-Event-ID, got %q", headers[1].Get("Last-Event-ID"))
	}
}

func TestHTTPClient_NextHonorsContextWhileServerDown(t *testing.T) {
	c := uplink.NewHTTPClient("http://127.0.0.1:1", "pc", "")
	c.MinBackoff = 5 * time.Millisecond
	ctx, cancel := context.WithTimeout(context.Background(), 150*time.Millisecond)
	defer cancel()
	start := time.Now()
	if _, err := c.Next(ctx); err != context.DeadlineExceeded {
		t.Fatalf("want DeadlineExceeded, got %v", err)
	}
	if time.Since(start) > 2*time.Second {
		t.Fatalf("Next ignored ctx")
	}
}

func TestHTTPClient_SendEncodesEveryUpstreamMember(t *testing.T) {
	var (
		mu     sync.Mutex
		bodies []map[string]any
		puts   []map[string]any
	)
	replicaOnUpstream := true
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Liberty-Device") != "pc-windows" || r.Header.Get("Content-Type") != "application/json" {
			http.Error(w, "bad headers", http.StatusBadRequest)
			return
		}
		var m map[string]any
		if err := json.NewDecoder(r.Body).Decode(&m); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		mu.Lock()
		defer mu.Unlock()
		switch {
		case r.Method == http.MethodPost && r.URL.Path == uplink.UpstreamPath:
			if m["type"] == "lock_replica" && !replicaOnUpstream {
				http.NotFound(w, r)
				return
			}
			bodies = append(bodies, m)
		case r.Method == http.MethodPut && r.URL.Path == uplink.ReplicaPath:
			puts = append(puts, m)
		default:
			http.NotFound(w, r)
			return
		}
		_, _ = io.WriteString(w, `{"ok":true}`)
	}))
	defer srv.Close()

	c := uplink.NewHTTPClient(srv.URL, "pc-windows", "")
	ctx := context.Background()
	at := time.Date(2026, 12, 8, 9, 30, 0, 0, time.UTC)
	until := at.Add(2 * time.Hour)
	msgs := []uplink.Upstream{
		uplink.SendAgent{Event: agentevent.AgentEvent{Agent: agentevent.ClaudeCode, Phase: agentevent.NeedsInput, Run: "abc", At: at}, Activity: "coding"},
		uplink.SendDrift{Category: watch.CategorySocial, Minutes: 12, Activity: "x"},
		uplink.SendAggregate{DayAggregate: watch.DayAggregate{Day: "2026-12-08", Seconds: map[watch.Category]int64{watch.CategoryCoding: 60}}},
		uplink.SendFirstUnlock{Day: "2026-12-08"},
		uplink.SendLateNight{Day: "2026-12-08"},
		uplink.SendLockReplica{Status: guardapi.Status{
			Locked:    &guardapi.LockView{Preset: "deep-code", StartedAt: at, Until: until, Why: "ship"},
			Integrity: guardapi.IntegrityOK,
			Enforcers: []guardapi.Health{{Name: "dry-run", Healthy: true, Detail: "x"}},
		}},
	}
	for _, m := range msgs {
		if err := c.Send(ctx, m); err != nil {
			t.Fatalf("send %T: %v", m, err)
		}
	}

	mu.Lock()
	got := fmt.Sprint(bodies)
	if len(bodies) != 6 {
		mu.Unlock()
		t.Fatalf("bodies = %d: %s", len(bodies), got)
	}
	wantTypes := []string{"agent", "drift", "aggregate", "first_unlock", "late_night", "lock_replica"}
	for i, w := range wantTypes {
		if bodies[i]["type"] != w {
			t.Fatalf("body[%d].type = %v, want %s", i, bodies[i]["type"], w)
		}
	}
	ev := bodies[0]["event"].(map[string]any)
	if ev["agent"] != "claude_code" || ev["state"] != "waiting" || ev["phase"] != "needs_input" || bodies[0]["activity"] != "coding" {
		t.Fatalf("agent wire shape: %v", bodies[0])
	}
	if bodies[1]["category"] != "social" || bodies[1]["minutes"] != float64(12) {
		t.Fatalf("drift wire shape: %v", bodies[1])
	}
	if bodies[2]["dayAggregate"].(map[string]any)["day"] != "2026-12-08" || bodies[3]["day"] != "2026-12-08" {
		t.Fatalf("aggregate/first_unlock wire shape: %v %v", bodies[2], bodies[3])
	}
	lock := bodies[5]["status"].(map[string]any)["lock"].(map[string]any)
	if lock["state"] != "locked" || lock["until"] != "2026-12-08T11:30:00.000Z" || lock["preset"] != "deep-code" {
		t.Fatalf("lock_replica wire shape: %v", bodies[5])
	}
	replicaOnUpstream = false
	mu.Unlock()

	// Older server without /desktop/upstream for replicas: fall back to PUT /lockdown/replica.
	if err := c.Send(ctx, uplink.SendLockReplica{Status: guardapi.Status{Integrity: guardapi.IntegrityOK}}); err != nil {
		t.Fatalf("replica fallback: %v", err)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(puts) != 1 || puts[0]["status"].(map[string]any)["lock"].(map[string]any)["state"] != "open" {
		t.Fatalf("replica PUT fallback: %v", puts)
	}
}
