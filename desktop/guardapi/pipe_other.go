//go:build !windows

package guardapi

import (
	"context"
	"io"
)

// PipeListener exists on every platform so callers compile everywhere; it can only be
// constructed on Windows.
type PipeListener struct{}

func ListenPipe(name string) (*PipeListener, error) { return nil, ErrUnsupported }

func (*PipeListener) Accept(context.Context) (io.ReadWriteCloser, error) {
	return nil, ErrUnsupported
}

func (*PipeListener) Close() error { return nil }

func DialPipe(context.Context, string) (io.ReadWriteCloser, error) { return nil, ErrUnsupported }
