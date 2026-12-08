package guardapi

// Framed request/response RPC between liberty-shell (client) and liberty-guard (server)
// over any byte stream (in production: \\.\pipe\liberty-guard). One request frame is
// answered by exactly one response frame, in order. Zero network imports.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sync"
	"sync/atomic"
)

type Op string

const (
	OpPing            Op = "ping"
	OpStatus          Op = "status"
	OpApply           Op = "apply"          // tightening edits only (decoded with DecodeTighteningEdits)
	OpGauntletStart   Op = "gauntlet_start" // any edits; loosening while locked opens a gauntlet
	OpGauntletStep    Op = "gauntlet_step"  // one human input for a running gauntlet
	OpReplaceRoastKit Op = "replace_roast_kit"
)

// Request is the only frame a client may send. Edits stay raw JSON on the wire and are
// decoded by the server according to Op, so "apply" can never carry a loosening verb.
type Request struct {
	Version  int               `json:"v"`
	ID       uint64            `json:"id,omitempty"`
	Op       Op                `json:"op"`
	Edits    []json.RawMessage `json:"edits,omitempty"`
	Attempt  AttemptID         `json:"attempt,omitempty"`
	Input    json.RawMessage   `json:"input,omitempty"`
	RoastKit *RoastKit         `json:"roastKit,omitempty"`
}

type Response struct {
	Version int     `json:"v"`
	ID      uint64  `json:"id,omitempty"`
	OK      bool    `json:"ok"`
	Status  *Status `json:"status,omitempty"`
	Error   string  `json:"error,omitempty"`
}

// Handler is what the guard exposes over the pipe. It deliberately mirrors the sealed
// edit split: ApplyTighten only ever sees TighteningEdit values.
type Handler interface {
	Status(ctx context.Context) (Status, error)
	ApplyTighten(ctx context.Context, edits []TighteningEdit) (Status, error)
	StartGauntlet(ctx context.Context, edits []Edit) (Status, error)
	StepGauntlet(ctx context.Context, attempt AttemptID, in Input) (Status, error)
	ReplaceRoastKit(ctx context.Context, kit RoastKit) error
}

// RemoteError is a failure reported by the server (as opposed to a transport failure).
type RemoteError struct{ Message string }

func (e *RemoteError) Error() string { return "guardapi: guard rejected request: " + e.Message }

// ServeConn answers requests on conn until the peer hangs up or the stream breaks.
// A peer hang-up returns nil. conn is always closed on return.
func ServeConn(conn io.ReadWriteCloser, handler Handler) error {
	return serveConn(context.Background(), conn, handler)
}

func serveConn(ctx context.Context, conn io.ReadWriteCloser, handler Handler) error {
	defer conn.Close()
	for {
		var req Request
		if err := ReadFrame(conn, &req); err != nil {
			if errors.Is(err, io.EOF) || errors.Is(err, ErrPipeClosed) {
				return nil
			}
			var syntax *json.SyntaxError
			var typ *json.UnmarshalTypeError
			if errors.As(err, &syntax) || errors.As(err, &typ) {
				// The whole frame was consumed, so the stream is still aligned: answer and continue.
				if werr := WriteFrame(conn, Response{Version: WireVersion, Error: "malformed request: " + err.Error()}); werr != nil {
					return werr
				}
				continue
			}
			return err
		}
		resp := dispatch(ctx, handler, req)
		if err := WriteFrame(conn, resp); err != nil {
			return err
		}
	}
}

func dispatch(ctx context.Context, h Handler, req Request) (resp Response) {
	resp = Response{Version: WireVersion, ID: req.ID}
	defer func() {
		if r := recover(); r != nil {
			resp = Response{Version: WireVersion, ID: req.ID, Error: fmt.Sprintf("internal error: %v", r)}
		}
	}()
	if req.Version != WireVersion {
		resp.Error = ErrBadVersion.Error()
		return resp
	}

	var (
		st  Status
		err error
	)
	switch req.Op {
	case OpPing:
		resp.OK = true
		return resp
	case OpStatus:
		st, err = h.Status(ctx)
	case OpApply:
		var edits []TighteningEdit
		edits, err = decodeTightening(req.Edits)
		if err == nil {
			st, err = h.ApplyTighten(ctx, edits)
		}
	case OpGauntletStart:
		var edits []Edit
		edits, err = decodeAny(req.Edits)
		if err == nil {
			st, err = h.StartGauntlet(ctx, edits)
		}
	case OpGauntletStep:
		var in Input
		if req.Attempt == "" {
			err = errors.New("gauntlet_step requires attempt")
		} else if in, err = DecodeInput(req.Input); err == nil {
			st, err = h.StepGauntlet(ctx, req.Attempt, in)
		}
	case OpReplaceRoastKit:
		if req.RoastKit == nil {
			err = errors.New("replace_roast_kit requires roastKit")
		} else if err = h.ReplaceRoastKit(ctx, *req.RoastKit); err == nil {
			st, err = h.Status(ctx)
		}
	default:
		err = fmt.Errorf("unknown op %q", req.Op)
	}
	if err != nil {
		resp.Error = err.Error()
		return resp
	}
	resp.OK = true
	resp.Status = &st
	return resp
}

func decodeTightening(raw []json.RawMessage) ([]TighteningEdit, error) {
	arr, err := json.Marshal(raw)
	if err != nil {
		return nil, err
	}
	return DecodeTighteningEdits(arr)
}

func decodeAny(raw []json.RawMessage) ([]Edit, error) {
	if len(raw) == 0 {
		return nil, errors.New("guardapi: empty edits batch")
	}
	out := make([]Edit, 0, len(raw))
	for i, item := range raw {
		e, err := DecodeEdit(item)
		if err != nil {
			return nil, fmt.Errorf("guardapi: edit[%d]: %w", i, err)
		}
		out = append(out, e)
	}
	return out, nil
}

// Serve accepts connections until ctx is cancelled or the listener fails, serving each
// on its own goroutine. On return the listener and every live connection are closed.
func Serve(ctx context.Context, l Listener, handler Handler) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()

	var (
		mu    sync.Mutex
		conns = map[io.ReadWriteCloser]struct{}{}
		wg    sync.WaitGroup
	)
	go func() {
		<-ctx.Done()
		_ = l.Close()
		mu.Lock()
		for c := range conns {
			_ = c.Close()
		}
		mu.Unlock()
	}()

	var result error
	for {
		conn, err := l.Accept(ctx)
		if err != nil {
			if ctx.Err() == nil && !errors.Is(err, ErrListenerClosed) {
				result = err
			}
			break
		}
		mu.Lock()
		if ctx.Err() != nil {
			mu.Unlock()
			_ = conn.Close()
			break
		}
		conns[conn] = struct{}{}
		mu.Unlock()
		wg.Add(1)
		go func() {
			defer wg.Done()
			_ = serveConn(ctx, conn, handler)
			mu.Lock()
			delete(conns, conn)
			mu.Unlock()
		}()
	}
	cancel()
	wg.Wait()
	return result
}

// DialFunc opens a fresh connection to the guard.
type DialFunc func(ctx context.Context) (io.ReadWriteCloser, error)

// Client is a goroutine-safe RPC client. It dials lazily, serializes calls over one
// connection, and transparently redials once if a reused connection turned out stale
// (e.g. the guard restarted).
type Client struct {
	dial   DialFunc
	mu     sync.Mutex
	conn   io.ReadWriteCloser
	nextID atomic.Uint64
}

// NewClient returns a client for the named pipe (DefaultPipeName when empty).
func NewClient(pipeName string) *Client {
	if pipeName == "" {
		pipeName = DefaultPipeName
	}
	return NewClientWithDialer(func(ctx context.Context) (io.ReadWriteCloser, error) {
		return DialPipe(ctx, pipeName)
	})
}

func NewClientWithDialer(dial DialFunc) *Client { return &Client{dial: dial} }

func (c *Client) Close() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.conn == nil {
		return nil
	}
	err := c.conn.Close()
	c.conn = nil
	return err
}

func (c *Client) Ping(ctx context.Context) error {
	_, err := c.call(ctx, Request{Op: OpPing})
	return err
}

func (c *Client) Status(ctx context.Context) (Status, error) {
	return c.callStatus(ctx, Request{Op: OpStatus})
}

// Apply forwards tightening edits. The guard treats them as remote edits (24h lock cap)
// and never opens a gauntlet for them.
func (c *Client) Apply(ctx context.Context, edits []TighteningEdit) (Status, error) {
	raw := make([]json.RawMessage, 0, len(edits))
	for _, e := range edits {
		b, err := EncodeEdit(e)
		if err != nil {
			return Status{}, err
		}
		raw = append(raw, b)
	}
	return c.callStatus(ctx, Request{Op: OpApply, Edits: raw})
}

// StartGauntlet submits any edits from the local keyboard; loosening while locked comes back
// as Status.Gauntlet.
func (c *Client) StartGauntlet(ctx context.Context, edits []Edit) (Status, error) {
	raw := make([]json.RawMessage, 0, len(edits))
	for _, e := range edits {
		b, err := EncodeEdit(e)
		if err != nil {
			return Status{}, err
		}
		raw = append(raw, b)
	}
	return c.callStatus(ctx, Request{Op: OpGauntletStart, Edits: raw})
}

func (c *Client) StepGauntlet(ctx context.Context, attempt AttemptID, in Input) (Status, error) {
	raw, err := EncodeInput(in)
	if err != nil {
		return Status{}, err
	}
	return c.callStatus(ctx, Request{Op: OpGauntletStep, Attempt: attempt, Input: raw})
}

func (c *Client) ReplaceRoastKit(ctx context.Context, kit RoastKit) error {
	k := kit
	_, err := c.call(ctx, Request{Op: OpReplaceRoastKit, RoastKit: &k})
	return err
}

func (c *Client) callStatus(ctx context.Context, req Request) (Status, error) {
	resp, err := c.call(ctx, req)
	if err != nil {
		return Status{}, err
	}
	if resp.Status == nil {
		return Status{}, errors.New("guardapi: response missing status")
	}
	return *resp.Status, nil
}

func (c *Client) call(ctx context.Context, req Request) (Response, error) {
	req.Version = WireVersion
	req.ID = c.nextID.Add(1)

	c.mu.Lock()
	defer c.mu.Unlock()

	for attempt := 0; ; attempt++ {
		reused := c.conn != nil
		if c.conn == nil {
			conn, err := c.dial(ctx)
			if err != nil {
				return Response{}, err
			}
			c.conn = conn
		}
		resp, err := roundTrip(ctx, c.conn, req)
		if err == nil {
			if resp.ID != 0 && resp.ID != req.ID {
				_ = c.conn.Close()
				c.conn = nil
				return Response{}, fmt.Errorf("guardapi: response id %d for request %d", resp.ID, req.ID)
			}
			if !resp.OK {
				return resp, &RemoteError{Message: resp.Error}
			}
			return resp, nil
		}
		_ = c.conn.Close()
		c.conn = nil
		if ctx.Err() != nil {
			return Response{}, ctx.Err()
		}
		if !reused || attempt > 0 {
			return Response{}, err
		}
	}
}

// roundTrip writes one request and reads one response; ctx cancellation closes conn to
// unblock the I/O.
func roundTrip(ctx context.Context, conn io.ReadWriteCloser, req Request) (Response, error) {
	stop := make(chan struct{})
	defer close(stop)
	go func() {
		select {
		case <-ctx.Done():
			_ = conn.Close()
		case <-stop:
		}
	}()
	if err := WriteFrame(conn, req); err != nil {
		return Response{}, err
	}
	var resp Response
	if err := ReadFrame(conn, &resp); err != nil {
		return Response{}, err
	}
	return resp, nil
}
