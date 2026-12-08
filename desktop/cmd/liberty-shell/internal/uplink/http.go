package uplink

// HTTP/SSE implementation of Client against the Liberty server:
//   GET  /api/v1/desktop/downstream  (text/event-stream, one Downstream JSON per event)
//   POST /api/v1/desktop/upstream    (one Upstream JSON per request)
//   PUT  /api/v1/lockdown/replica    (fallback for lock replicas on servers without /desktop/upstream)
//
// Every downstream frame goes through DecodeDownstream, so a remote_tighten carrying a
// loosening verb is rejected here and never reaches liberty-guard.

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"liberty/desktop/agentevent"
	"liberty/desktop/guardapi"
)

const (
	DownstreamPath = "/api/v1/desktop/downstream"
	UpstreamPath   = "/api/v1/desktop/upstream"
	ReplicaPath    = "/api/v1/lockdown/replica"

	DefaultMinBackoff = 500 * time.Millisecond
	DefaultMaxBackoff = 10 * time.Second

	maxSSEEventBytes = 1 << 20
)

// HTTPClient is safe for concurrent Send calls; Next must be called from one goroutine.
type HTTPClient struct {
	Server string // e.g. http://127.0.0.1:4180
	Device string // X-Liberty-Device
	Token  string // optional bearer token

	// HTTP is used for upstream requests (default: 15s timeout). Stream is used for the SSE
	// connection and must not have an overall timeout (default: no timeout).
	HTTP   *http.Client
	Stream *http.Client

	MinBackoff time.Duration
	MaxBackoff time.Duration
	Logf       func(format string, args ...any)

	mu          sync.Mutex // guards the stream state below (Next is single-consumer)
	body        io.ReadCloser
	reader      *bufio.Reader
	cancelConn  context.CancelFunc
	lastEventID string
	backoff     time.Duration
}

var _ Client = (*HTTPClient)(nil)

func NewHTTPClient(server, device, token string) *HTTPClient {
	return &HTTPClient{Server: strings.TrimRight(server, "/"), Device: device, Token: token}
}

func (c *HTTPClient) logf(format string, args ...any) {
	if c.Logf != nil {
		c.Logf(format, args...)
	}
}

func (c *HTTPClient) httpClient() *http.Client {
	if c.HTTP != nil {
		return c.HTTP
	}
	return &http.Client{Timeout: 15 * time.Second}
}

func (c *HTTPClient) streamClient() *http.Client {
	if c.Stream != nil {
		return c.Stream
	}
	return &http.Client{}
}

func (c *HTTPClient) url(path string) string { return strings.TrimRight(c.Server, "/") + path }

func (c *HTTPClient) setHeaders(req *http.Request) {
	req.Header.Set("X-Liberty-Device", c.Device)
	if c.Token != "" {
		req.Header.Set("Authorization", "Bearer "+c.Token)
	}
}

// Close drops the current SSE connection (Next will reconnect if called again).
func (c *HTTPClient) Close() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.dropLocked()
	return nil
}

func (c *HTTPClient) dropLocked() {
	if c.cancelConn != nil {
		c.cancelConn()
		c.cancelConn = nil
	}
	if c.body != nil {
		_ = c.body.Close()
		c.body = nil
	}
	c.reader = nil
}

// Next blocks until the next downstream message. It (re)connects with capped exponential
// backoff and only returns an error when ctx ends or a received frame is rejected
// (malformed, unknown, or a loosening edit dressed as remote_tighten). After a rejected
// frame the stream stays open; call Next again to continue.
func (c *HTTPClient) Next(ctx context.Context) (Downstream, error) {
	c.mu.Lock()
	defer c.mu.Unlock()

	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if c.reader == nil {
			if err := c.connectLocked(ctx); err != nil {
				if ctx.Err() != nil {
					return nil, ctx.Err()
				}
				c.logf("uplink: downstream connect failed: %v", err)
				if err := c.sleepBackoffLocked(ctx); err != nil {
					return nil, err
				}
				continue
			}
		}

		data, err := c.readEventLocked(ctx)
		if err != nil {
			c.dropLocked()
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			c.logf("uplink: downstream stream ended: %v", err)
			if err := c.sleepBackoffLocked(ctx); err != nil {
				return nil, err
			}
			continue
		}
		msg, derr := DecodeDownstream(data)
		if derr != nil {
			return nil, derr
		}
		return msg, nil
	}
}

func (c *HTTPClient) connectLocked(ctx context.Context) error {
	connCtx, cancel := context.WithCancel(context.Background())
	req, err := http.NewRequestWithContext(connCtx, http.MethodGet, c.url(DownstreamPath), nil)
	if err != nil {
		cancel()
		return err
	}
	c.setHeaders(req)
	req.Header.Set("Accept", "text/event-stream")
	req.Header.Set("Cache-Control", "no-cache")
	if c.lastEventID != "" {
		req.Header.Set("Last-Event-ID", c.lastEventID)
	}

	// The connection outlives this call, so tie it to ctx only while connecting.
	stop := context.AfterFunc(ctx, cancel)
	resp, err := c.streamClient().Do(req)
	stop()
	if err != nil {
		cancel()
		return err
	}
	if resp.StatusCode != http.StatusOK {
		snippet, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		_ = resp.Body.Close()
		cancel()
		return fmt.Errorf("GET %s: %s: %s", DownstreamPath, resp.Status, strings.TrimSpace(string(snippet)))
	}
	if ct := resp.Header.Get("Content-Type"); ct != "" && !strings.HasPrefix(ct, "text/event-stream") {
		_ = resp.Body.Close()
		cancel()
		return fmt.Errorf("GET %s: unexpected content-type %q", DownstreamPath, ct)
	}
	c.body = resp.Body
	c.reader = bufio.NewReader(resp.Body)
	c.cancelConn = cancel
	c.logf("uplink: downstream connected to %s as %s", c.Server, c.Device)
	return nil
}

func (c *HTTPClient) sleepBackoffLocked(ctx context.Context) error {
	minB, maxB := c.MinBackoff, c.MaxBackoff
	if minB <= 0 {
		minB = DefaultMinBackoff
	}
	if maxB <= 0 {
		maxB = DefaultMaxBackoff
	}
	if c.backoff < minB {
		c.backoff = minB
	}
	d := c.backoff
	c.backoff *= 2
	if c.backoff > maxB {
		c.backoff = maxB
	}
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}

// readEventLocked reads SSE lines until an event with data is complete. Comments
// (": keepalive") and events named keepalive/ping only prove liveness. Reading is
// unblocked by ctx through the connection's cancel func.
func (c *HTTPClient) readEventLocked(ctx context.Context) ([]byte, error) {
	if cancel := c.cancelConn; cancel != nil {
		stop := context.AfterFunc(ctx, cancel)
		defer stop()
	}

	var (
		data      bytes.Buffer
		hasData   bool
		eventName string
	)
	for {
		line, err := c.reader.ReadString('\n')
		if err != nil {
			if err == io.EOF && line == "" {
				return nil, io.ErrUnexpectedEOF
			}
			if err != io.EOF {
				return nil, err
			}
		}
		line = strings.TrimRight(line, "\r\n")

		if line == "" {
			if hasData && eventName != "keepalive" && eventName != "ping" {
				c.backoff = 0
				return data.Bytes(), nil
			}
			data.Reset()
			hasData, eventName = false, ""
			continue
		}
		if strings.HasPrefix(line, ":") {
			c.backoff = 0 // keepalive comment: the connection is healthy
			continue
		}
		field, value, _ := strings.Cut(line, ":")
		value = strings.TrimPrefix(value, " ")
		switch field {
		case "data":
			if hasData {
				data.WriteByte('\n')
			}
			data.WriteString(value)
			hasData = true
			if data.Len() > maxSSEEventBytes {
				return nil, errors.New("sse event exceeds 1 MiB")
			}
		case "event":
			eventName = value
		case "id":
			if !strings.ContainsRune(value, 0) {
				c.lastEventID = value
			}
		}
	}
}

// Send posts one sealed Upstream message. Lock replicas fall back to PUT /api/v1/lockdown/replica
// when the server does not know /api/v1/desktop/upstream yet (404/405).
func (c *HTTPClient) Send(ctx context.Context, m Upstream) error {
	body, err := EncodeUpstream(m)
	if err != nil {
		return err
	}
	status, err := c.do(ctx, http.MethodPost, UpstreamPath, body)
	if err != nil {
		return err
	}
	if rep, ok := m.(SendLockReplica); ok && (status == http.StatusNotFound || status == http.StatusMethodNotAllowed) {
		payload, err := json.Marshal(struct {
			Status ReplicaStatus `json:"status"`
		}{ReplicaFromStatus(rep.Status)})
		if err != nil {
			return err
		}
		if status, err = c.do(ctx, http.MethodPut, ReplicaPath, payload); err != nil {
			return err
		}
	}
	if status < 200 || status > 299 {
		return fmt.Errorf("uplink: upstream %T rejected: HTTP %d", m, status)
	}
	return nil
}

func (c *HTTPClient) do(ctx context.Context, method, path string, body []byte) (int, error) {
	req, err := http.NewRequestWithContext(ctx, method, c.url(path), bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	c.setHeaders(req)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	resp, err := c.httpClient().Do(req)
	if err != nil {
		return 0, fmt.Errorf("uplink: %s %s: %w", method, path, err)
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 64<<10))
	_ = resp.Body.Close()
	return resp.StatusCode, nil
}

// ReplicaStatus is the server's LockdownStatus shape (packages/domain lockdown.ts).
type ReplicaStatus struct {
	Lock      ReplicaLock        `json:"lock"`
	Gauntlet  *ReplicaGauntlet   `json:"gauntlet"`
	Integrity guardapi.Integrity `json:"integrity"`
	Enforcers []ReplicaHealth    `json:"enforcers"`
}

type ReplicaLock struct {
	State     string            `json:"state"` // "open" | "locked"
	Preset    guardapi.PresetID `json:"preset,omitempty"`
	StartedAt string            `json:"startedAt,omitempty"`
	Until     string            `json:"until,omitempty"`
	Why       string            `json:"why,omitempty"`
}

type ReplicaGauntlet struct {
	Attempt    guardapi.AttemptID `json:"attempt"`
	Track      guardapi.Track     `json:"track"`
	Escalation int                `json:"escalation"`
	Stage      map[string]any     `json:"stage"`
}

type ReplicaHealth struct {
	Name    string `json:"name"`
	Healthy bool   `json:"healthy"`
}

func instant(t time.Time) string {
	if t.IsZero() {
		return ""
	}
	return t.UTC().Format("2006-01-02T15:04:05.000Z")
}

// ReplicaFromStatus maps the guard's Status onto the server/domain LockdownStatus shape.
func ReplicaFromStatus(st guardapi.Status) ReplicaStatus {
	out := ReplicaStatus{
		Lock:      ReplicaLock{State: "open"},
		Integrity: st.Integrity,
		Enforcers: make([]ReplicaHealth, 0, len(st.Enforcers)),
	}
	if out.Integrity == "" {
		out.Integrity = guardapi.IntegrityOK
	}
	if st.Locked != nil {
		out.Lock = ReplicaLock{
			State:     "locked",
			Preset:    st.Locked.Preset,
			StartedAt: instant(st.Locked.StartedAt),
			Until:     instant(st.Locked.Until),
			Why:       st.Locked.Why,
		}
	}
	if g := st.Gauntlet; g != nil {
		stage := map[string]any{"stage": g.Stage.Stage}
		switch g.Stage.Stage {
		case "cooldown":
			stage["secondsLeft"] = g.Stage.SecondsLeft
			stage["why"] = g.Stage.Why
			stage["minutesLasted"] = g.Stage.MinutesLasted
		case "confession":
			stage["phrase"] = g.Stage.Phrase
			stage["accepted"] = g.Stage.Accepted
		case "roast":
			lines := g.Stage.RoastLines
			if lines == nil {
				lines = []string{}
			}
			stage["lines"] = lines
			stage["secondsLeft"] = g.Stage.SecondsLeft
		case "shame_hold":
			stage["heldMs"] = g.Stage.Held.Milliseconds()
			stage["neededMs"] = g.Stage.Needed.Milliseconds()
		}
		out.Gauntlet = &ReplicaGauntlet{Attempt: g.Attempt, Track: g.Track, Escalation: g.Escalation, Stage: stage}
	}
	for _, h := range st.Enforcers {
		out.Enforcers = append(out.Enforcers, ReplicaHealth{Name: h.Name, Healthy: h.Healthy})
	}
	return out
}

// agentWireState maps the sanitized hook phase onto the server's agent presence states.
func agentWireState(p agentevent.AgentPhase) string {
	switch p {
	case agentevent.Working:
		return "working"
	case agentevent.NeedsInput:
		return "waiting"
	case agentevent.Completed:
		return "done"
	default:
		return "idle"
	}
}

// EncodeUpstream renders the sealed Upstream union as the server's tagged JSON.
func EncodeUpstream(m Upstream) ([]byte, error) {
	switch v := m.(type) {
	case SendAgent:
		type wireAgent struct {
			Agent agentevent.AgentName  `json:"agent"`
			State string                `json:"state"`
			Phase agentevent.AgentPhase `json:"phase"`
			Run   agentevent.RunKey     `json:"run,omitempty"`
			At    string                `json:"at,omitempty"`
		}
		return json.Marshal(struct {
			Type     string    `json:"type"`
			Event    wireAgent `json:"event"`
			Activity string    `json:"activity"`
		}{"agent", wireAgent{v.Event.Agent, agentWireState(v.Event.Phase), v.Event.Phase, v.Event.Run, instant(v.Event.At)}, v.Activity})
	case SendDrift:
		return json.Marshal(struct {
			Type string `json:"type"`
			SendDrift
		}{"drift", v})
	case SendAggregate:
		return json.Marshal(struct {
			Type string `json:"type"`
			SendAggregate
		}{"aggregate", v})
	case SendFirstUnlock:
		return json.Marshal(struct {
			Type string `json:"type"`
			SendFirstUnlock
		}{"first_unlock", v})
	case SendLateNight:
		return json.Marshal(struct {
			Type string `json:"type"`
			SendLateNight
		}{"late_night", v})
	case SendLockReplica:
		return json.Marshal(struct {
			Type   string        `json:"type"`
			Status ReplicaStatus `json:"status"`
		}{"lock_replica", ReplicaFromStatus(v.Status)})
	default:
		return nil, fmt.Errorf("uplink: unknown upstream message %T", m)
	}
}
