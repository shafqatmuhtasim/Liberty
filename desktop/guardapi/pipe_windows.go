//go:build windows

package guardapi

// Windows named-pipe transport built on raw kernel32 calls via package syscall only.
// liberty-guard imports this package, so it must never pull in package net (or anything
// that does); see TestLibertyGuard_ZeroNetworkImports.
//
// Every handle is opened with FILE_FLAG_OVERLAPPED so that a blocked ConnectNamedPipe,
// ReadFile or WriteFile can be cancelled from another goroutine with CancelIoEx. Each
// operation is *issued* while holding the owner's mutex and after checking `closed`, so
// Close can never miss an operation that started after it ran.

import (
	"context"
	"errors"
	"fmt"
	"io"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

const (
	pipeAccessDuplex          = 0x00000003
	fileFlagOverlapped        = 0x40000000
	fileFlagFirstPipeInstance = 0x00080000
	pipeTypeByte              = 0x00000000
	pipeReadmodeByte          = 0x00000000
	pipeWait                  = 0x00000000
	pipeRejectRemoteClients   = 0x00000008
	pipeUnlimitedInstances    = 255
	pipeBufferBytes           = MaxFrameBytes + 4

	securitySqosPresent    = 0x00100000
	securityIdentification = 0x00010000
	sddlRevision1          = 1
	errorIOPending         = syscall.Errno(997)
	errorOperationAborted  = syscall.Errno(995)
	errorPipeConnected     = syscall.Errno(535)
	errorNoData            = syscall.Errno(232)
	errorPipeBusy          = syscall.Errno(231)
	errorPipeNotConnected  = syscall.Errno(233)
	errorBrokenPipe        = syscall.Errno(109)
	errorSemTimeout        = syscall.Errno(121)
	errorAccessDenied      = syscall.Errno(5)
	errorFileNotFound      = syscall.Errno(2)
	dialBusyWaitMillis     = 100
	pipeSecurityDescriptor = "D:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;GA;;;OW)(A;;0x12019b;;;IU)"
)

// pipeSecurityDescriptor grants:
//   SY (LocalSystem), BA (Administrators), OW (the pipe's owner): full control.
//   IU (interactive users): read + write data, but NOT FILE_CREATE_PIPE_INSTANCE (0x4),
//   so a desktop process can talk to a SYSTEM guard yet cannot squat a rogue instance.

var (
	modkernel32 = syscall.NewLazyDLL("kernel32.dll")
	modadvapi32 = syscall.NewLazyDLL("advapi32.dll")

	procCreateNamedPipeW    = modkernel32.NewProc("CreateNamedPipeW")
	procConnectNamedPipe    = modkernel32.NewProc("ConnectNamedPipe")
	procDisconnectNamedPipe = modkernel32.NewProc("DisconnectNamedPipe")
	procWaitNamedPipeW      = modkernel32.NewProc("WaitNamedPipeW")
	procGetOverlappedResult = modkernel32.NewProc("GetOverlappedResult")
	procCreateEventW        = modkernel32.NewProc("CreateEventW")
	procLocalFree           = modkernel32.NewProc("LocalFree")
	procConvertSDDL         = modadvapi32.NewProc("ConvertStringSecurityDescriptorToSecurityDescriptorW")
)

func createEvent() (syscall.Handle, error) {
	// Manual-reset, initially non-signalled. ReadFile/WriteFile/ConnectNamedPipe reset it on issue.
	r, _, e := procCreateEventW.Call(0, 1, 0, 0)
	if r == 0 {
		return 0, fmt.Errorf("guardapi: CreateEventW: %w", e)
	}
	return syscall.Handle(r), nil
}

func getOverlappedResult(h syscall.Handle, ov *syscall.Overlapped, wait bool) (uint32, error) {
	var n uint32
	w := uintptr(0)
	if wait {
		w = 1
	}
	r, _, e := procGetOverlappedResult.Call(uintptr(h), uintptr(unsafe.Pointer(ov)), uintptr(unsafe.Pointer(&n)), w)
	if r == 0 {
		return n, e
	}
	return n, nil
}

func connectNamedPipe(h syscall.Handle, ov *syscall.Overlapped) error {
	r, _, e := procConnectNamedPipe.Call(uintptr(h), uintptr(unsafe.Pointer(ov)))
	if r == 0 {
		return e
	}
	return nil
}

func disconnectNamedPipe(h syscall.Handle) {
	_, _, _ = procDisconnectNamedPipe.Call(uintptr(h))
}

func waitNamedPipe(name *uint16, millis uint32) {
	_, _, _ = procWaitNamedPipeW.Call(uintptr(unsafe.Pointer(name)), uintptr(millis))
}

func newSecurityDescriptor() uintptr {
	s, err := syscall.UTF16PtrFromString(pipeSecurityDescriptor)
	if err != nil {
		return 0
	}
	var sd uintptr
	r, _, _ := procConvertSDDL.Call(uintptr(unsafe.Pointer(s)), sddlRevision1, uintptr(unsafe.Pointer(&sd)), 0)
	if r == 0 {
		return 0 // fall back to the default DACL rather than refusing to start
	}
	return sd
}

// PipeListener owns one pre-created, not-yet-connected pipe instance at all times, so a
// client dialing between two Accept calls finds the pipe busy (and waits) instead of missing.
type PipeListener struct {
	name   string
	name16 *uint16
	sd     uintptr

	acceptMu sync.Mutex // serializes Accept; Close takes it to wait for Accept to drain

	mu     sync.Mutex
	closed bool
	next   syscall.Handle
	done   chan struct{}
}

// ListenPipe creates the first instance of name with FILE_FLAG_FIRST_PIPE_INSTANCE, so it
// fails if any other process already owns that pipe name.
func ListenPipe(name string) (*PipeListener, error) {
	n16, err := syscall.UTF16PtrFromString(name)
	if err != nil {
		return nil, err
	}
	l := &PipeListener{name: name, name16: n16, sd: newSecurityDescriptor(), done: make(chan struct{})}
	h, err := l.createInstance(true)
	if err != nil {
		l.freeSD()
		if errors.Is(err, errorAccessDenied) {
			return nil, fmt.Errorf("guardapi: listen %s: pipe already owned by another process (is liberty-guard already running?): %w", name, err)
		}
		return nil, fmt.Errorf("guardapi: listen %s: %w", name, err)
	}
	l.next = h
	return l, nil
}

func (l *PipeListener) createInstance(first bool) (syscall.Handle, error) {
	flags := uintptr(pipeAccessDuplex | fileFlagOverlapped)
	if first {
		flags |= fileFlagFirstPipeInstance
	}
	var sa *syscall.SecurityAttributes
	if l.sd != 0 {
		sa = &syscall.SecurityAttributes{SecurityDescriptor: l.sd}
		sa.Length = uint32(unsafe.Sizeof(*sa))
	}
	r, _, e := procCreateNamedPipeW.Call(
		uintptr(unsafe.Pointer(l.name16)),
		flags,
		pipeTypeByte|pipeReadmodeByte|pipeWait|pipeRejectRemoteClients,
		pipeUnlimitedInstances,
		pipeBufferBytes,
		pipeBufferBytes,
		0,
		uintptr(unsafe.Pointer(sa)),
	)
	if syscall.Handle(r) == syscall.InvalidHandle {
		return syscall.InvalidHandle, fmt.Errorf("CreateNamedPipeW: %w", e)
	}
	return syscall.Handle(r), nil
}

func (l *PipeListener) freeSD() {
	if l.sd != 0 {
		_, _, _ = procLocalFree.Call(l.sd)
		l.sd = 0
	}
}

// Accept waits for a client. It unblocks with ctx.Err() when ctx is cancelled and with
// ErrListenerClosed when Close is called.
func (l *PipeListener) Accept(ctx context.Context) (io.ReadWriteCloser, error) {
	l.acceptMu.Lock()
	defer l.acceptMu.Unlock()

	ev, err := createEvent()
	if err != nil {
		return nil, err
	}
	defer syscall.CloseHandle(ev)

	for {
		ov := &syscall.Overlapped{HEvent: ev}

		l.mu.Lock()
		if l.closed {
			l.mu.Unlock()
			return nil, ErrListenerClosed
		}
		if l.next == syscall.InvalidHandle {
			h, err := l.createInstance(false)
			if err != nil {
				l.mu.Unlock()
				return nil, fmt.Errorf("guardapi: accept %s: %w", l.name, err)
			}
			l.next = h
		}
		h := l.next
		cerr := connectNamedPipe(h, ov)
		l.mu.Unlock()

		switch {
		case cerr == nil, errors.Is(cerr, errorPipeConnected):
			// Connected synchronously (client raced in before ConnectNamedPipe).
		case errors.Is(cerr, errorNoData):
			// Client connected and already hung up: recycle the instance.
			disconnectNamedPipe(h)
			continue
		case errors.Is(cerr, errorIOPending):
			stop := make(chan struct{})
			go func() {
				select {
				case <-ctx.Done():
					_ = syscall.CancelIoEx(h, ov)
				case <-l.done:
					_ = syscall.CancelIoEx(h, ov)
				case <-stop:
				}
			}()
			_, werr := getOverlappedResult(h, ov, true)
			close(stop)
			if werr != nil {
				if errors.Is(werr, errorOperationAborted) {
					l.mu.Lock()
					closed := l.closed
					if !closed {
						// Cancelled by ctx: replace the instance so the next Accept starts clean.
						if nh, err := l.createInstance(false); err == nil {
							l.next = nh
						} else {
							l.next = syscall.InvalidHandle
						}
						_ = syscall.CloseHandle(h)
					}
					l.mu.Unlock()
					if closed {
						return nil, ErrListenerClosed
					}
					return nil, ctx.Err()
				}
				if errors.Is(werr, errorNoData) {
					disconnectNamedPipe(h)
					continue
				}
				return nil, fmt.Errorf("guardapi: accept %s: %w", l.name, werr)
			}
		default:
			return nil, fmt.Errorf("guardapi: accept %s: ConnectNamedPipe: %w", l.name, cerr)
		}

		// h is now connected and owned by the returned conn; stage a fresh instance.
		l.mu.Lock()
		if l.closed {
			l.next = syscall.InvalidHandle
			l.mu.Unlock()
			_ = syscall.CloseHandle(h)
			return nil, ErrListenerClosed
		}
		if nh, err := l.createInstance(false); err == nil {
			l.next = nh
		} else {
			l.next = syscall.InvalidHandle
		}
		l.mu.Unlock()
		return newPipeConn(h)
	}
}

// Close stops accepting, unblocks any pending Accept, and releases the listening instance.
// Already-accepted connections are not affected.
func (l *PipeListener) Close() error {
	l.mu.Lock()
	if l.closed {
		l.mu.Unlock()
		return nil
	}
	l.closed = true
	close(l.done)
	if l.next != syscall.InvalidHandle {
		_ = syscall.CancelIoEx(l.next, nil)
	}
	l.mu.Unlock()

	l.acceptMu.Lock() // wait for an in-flight Accept to observe the cancellation
	defer l.acceptMu.Unlock()
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.next != syscall.InvalidHandle {
		_ = syscall.CloseHandle(l.next)
		l.next = syscall.InvalidHandle
	}
	l.freeSD()
	return nil
}

// DialPipe connects to name, waiting while every instance is busy until ctx ends.
// If no server owns the name it fails immediately with ErrPipeNotFound.
func DialPipe(ctx context.Context, name string) (io.ReadWriteCloser, error) {
	n16, err := syscall.UTF16PtrFromString(name)
	if err != nil {
		return nil, err
	}
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		h, err := syscall.CreateFile(
			n16,
			syscall.GENERIC_READ|syscall.GENERIC_WRITE,
			0,
			nil,
			syscall.OPEN_EXISTING,
			fileFlagOverlapped|securitySqosPresent|securityIdentification,
			0,
		)
		if err == nil {
			return newPipeConn(h)
		}
		switch {
		case errors.Is(err, errorFileNotFound):
			return nil, fmt.Errorf("%w: %s", ErrPipeNotFound, name)
		case errors.Is(err, errorPipeBusy), errors.Is(err, errorSemTimeout):
			wait := uint32(dialBusyWaitMillis)
			if dl, ok := ctx.Deadline(); ok {
				left := time.Until(dl)
				if left <= 0 {
					return nil, context.DeadlineExceeded
				}
				if left < time.Duration(wait)*time.Millisecond {
					wait = uint32(left/time.Millisecond) + 1
				}
			}
			waitNamedPipe(n16, wait)
		default:
			return nil, fmt.Errorf("guardapi: dial %s: %w", name, err)
		}
	}
}

// pipeConn is one connected end (client or server) of a byte-mode pipe instance.
type pipeConn struct {
	h      syscall.Handle
	rEv    syscall.Handle
	wEv    syscall.Handle
	rmu    sync.Mutex
	wmu    sync.Mutex
	mu     sync.Mutex
	closed bool
	ops    sync.WaitGroup
}

func newPipeConn(h syscall.Handle) (*pipeConn, error) {
	rEv, err := createEvent()
	if err != nil {
		_ = syscall.CloseHandle(h)
		return nil, err
	}
	wEv, err := createEvent()
	if err != nil {
		_ = syscall.CloseHandle(rEv)
		_ = syscall.CloseHandle(h)
		return nil, err
	}
	return &pipeConn{h: h, rEv: rEv, wEv: wEv}, nil
}

// do issues one overlapped operation under c.mu (so Close cannot miss it) and waits for it.
func (c *pipeConn) do(ev syscall.Handle, issue func(*syscall.Overlapped) error) (int, error) {
	ov := &syscall.Overlapped{HEvent: ev}
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return 0, ErrPipeClosed
	}
	err := issue(ov)
	if err != nil && !errors.Is(err, errorIOPending) {
		c.mu.Unlock()
		return 0, err
	}
	c.ops.Add(1)
	c.mu.Unlock()
	defer c.ops.Done()

	n, err := getOverlappedResult(c.h, ov, true)
	if err != nil && errors.Is(err, errorOperationAborted) {
		c.mu.Lock()
		closed := c.closed
		c.mu.Unlock()
		if closed {
			return int(n), ErrPipeClosed
		}
	}
	return int(n), err
}

func (c *pipeConn) Read(p []byte) (int, error) {
	if len(p) == 0 {
		return 0, nil
	}
	c.rmu.Lock()
	defer c.rmu.Unlock()
	if len(p) > pipeBufferBytes {
		p = p[:pipeBufferBytes]
	}
	for {
		n, err := c.do(c.rEv, func(ov *syscall.Overlapped) error {
			var done uint32
			return syscall.ReadFile(c.h, p, &done, ov)
		})
		if err != nil {
			if errors.Is(err, errorBrokenPipe) || errors.Is(err, errorPipeNotConnected) || errors.Is(err, errorNoData) {
				return n, io.EOF
			}
			return n, err
		}
		if n > 0 {
			return n, nil
		}
	}
}

func (c *pipeConn) Write(p []byte) (int, error) {
	c.wmu.Lock()
	defer c.wmu.Unlock()
	written := 0
	for written < len(p) {
		chunk := p[written:]
		if len(chunk) > pipeBufferBytes {
			chunk = chunk[:pipeBufferBytes]
		}
		n, err := c.do(c.wEv, func(ov *syscall.Overlapped) error {
			var done uint32
			return syscall.WriteFile(c.h, chunk, &done, ov)
		})
		written += n
		if err != nil {
			if errors.Is(err, errorBrokenPipe) || errors.Is(err, errorPipeNotConnected) || errors.Is(err, errorNoData) {
				return written, io.ErrClosedPipe
			}
			return written, err
		}
	}
	return written, nil
}

// Close cancels any blocked Read/Write, waits for them to return, then releases the handle.
func (c *pipeConn) Close() error {
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return nil
	}
	c.closed = true
	_ = syscall.CancelIoEx(c.h, nil)
	c.mu.Unlock()

	c.ops.Wait()
	err := syscall.CloseHandle(c.h)
	_ = syscall.CloseHandle(c.rEv)
	_ = syscall.CloseHandle(c.wEv)
	return err
}
