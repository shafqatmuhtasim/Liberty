package guardapi

import (
	"context"
	"errors"
	"io"
)

// DefaultPipeName is where liberty-guard serve listens and liberty-shell dials.
const DefaultPipeName = PipeNameGuard

var (
	// ErrPipeNotFound means no server currently owns the pipe name (guard not running).
	ErrPipeNotFound = errors.New("guardapi: named pipe not found (is liberty-guard serve running?)")
	// ErrListenerClosed is returned by Accept after Close.
	ErrListenerClosed = errors.New("guardapi: pipe listener closed")
	// ErrPipeClosed is returned by Read/Write after the connection was closed locally.
	ErrPipeClosed = errors.New("guardapi: pipe connection closed")
	// ErrUnsupported is returned by the pipe transport on non-Windows platforms.
	ErrUnsupported = errors.New("guardapi: named pipes are only supported on windows")
)

// Listener is the accept side of a byte-stream transport. *PipeListener implements it;
// tests may substitute an in-memory listener.
type Listener interface {
	Accept(ctx context.Context) (io.ReadWriteCloser, error)
	Close() error
}

var _ Listener = (*PipeListener)(nil)
