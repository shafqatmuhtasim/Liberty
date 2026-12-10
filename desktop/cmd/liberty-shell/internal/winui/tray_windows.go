//go:build windows

package winui

import (
	"context"
	"fmt"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	shell32  = syscall.NewLazyDLL("shell32.dll")
	gdi32    = syscall.NewLazyDLL("gdi32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")

	procRegisterClassExW       = user32.NewProc("RegisterClassExW")
	procCreateWindowExW        = user32.NewProc("CreateWindowExW")
	procDefWindowProcW         = user32.NewProc("DefWindowProcW")
	procDestroyWindow          = user32.NewProc("DestroyWindow")
	procGetMessageW            = user32.NewProc("GetMessageW")
	procTranslateMessage       = user32.NewProc("TranslateMessage")
	procDispatchMessageW       = user32.NewProc("DispatchMessageW")
	procPostMessageW           = user32.NewProc("PostMessageW")
	procPostQuitMessage        = user32.NewProc("PostQuitMessage")
	procRegisterHotKey         = user32.NewProc("RegisterHotKey")
	procUnregisterHotKey       = user32.NewProc("UnregisterHotKey")
	procCreatePopupMenu        = user32.NewProc("CreatePopupMenu")
	procAppendMenuW            = user32.NewProc("AppendMenuW")
	procTrackPopupMenu         = user32.NewProc("TrackPopupMenu")
	procDestroyMenu            = user32.NewProc("DestroyMenu")
	procGetCursorPos           = user32.NewProc("GetCursorPos")
	procSetForegroundWindow    = user32.NewProc("SetForegroundWindow")
	procShowWindow             = user32.NewProc("ShowWindow")
	procUpdateWindow           = user32.NewProc("UpdateWindow")
	procSetFocus               = user32.NewProc("SetFocus")
	procGetSystemMetrics       = user32.NewProc("GetSystemMetrics")
	procSendMessageW           = user32.NewProc("SendMessageW")
	procGetWindowTextLengthW   = user32.NewProc("GetWindowTextLengthW")
	procGetWindowTextW         = user32.NewProc("GetWindowTextW")
	procSetWindowLongPtrW      = user32.NewProc("SetWindowLongPtrW")
	procCallWindowProcW        = user32.NewProc("CallWindowProcW")
	procCreateIconIndirect     = user32.NewProc("CreateIconIndirect")
	procDestroyIcon            = user32.NewProc("DestroyIcon")
	procFillRect               = user32.NewProc("FillRect")
	procBeginPaint             = user32.NewProc("BeginPaint")
	procEndPaint               = user32.NewProc("EndPaint")
	procDrawTextW              = user32.NewProc("DrawTextW")
	procShellNotifyIconW       = shell32.NewProc("Shell_NotifyIconW")
	procGetModuleHandleW       = kernel32.NewProc("GetModuleHandleW")
	procCreateDIBSection       = gdi32.NewProc("CreateDIBSection")
	procCreateBitmap           = gdi32.NewProc("CreateBitmap")
	procDeleteObject           = gdi32.NewProc("DeleteObject")
	procCreateSolidBrush       = gdi32.NewProc("CreateSolidBrush")
	procCreateFontW            = gdi32.NewProc("CreateFontW")
	procSetBkMode              = gdi32.NewProc("SetBkMode")
	procSetTextColor           = gdi32.NewProc("SetTextColor")
	procSelectObject           = gdi32.NewProc("SelectObject")
	procSetBkColor             = gdi32.NewProc("SetBkColor")
)

const (
	wmDestroy        = 0x0002
	wmPaint          = 0x000F
	wmClose          = 0x0010
	wmActivate       = 0x0006
	wmSetFont        = 0x0030
	wmKeyDown        = 0x0100
	wmCommand        = 0x0111
	wmCtlColorEdit   = 0x0133
	wmLButtonUp      = 0x0202
	wmLButtonDblClk  = 0x0203
	wmRButtonUp      = 0x0205
	wmHotKey         = 0x0312
	wmApp            = 0x8000
	wmTrayCallback   = wmApp + 1
	wmRefreshTray    = wmApp + 2
	wmQuitTray       = wmApp + 3

	nimAdd           = 0x00000000
	nimModify        = 0x00000001
	nimDelete        = 0x00000002
	nifMessage       = 0x00000001
	nifIcon          = 0x00000002
	nifTip           = 0x00000004

	mfString         = 0x00000000
	mfGrayed         = 0x00000001
	mfChecked        = 0x00000008
	mfSeparator      = 0x00000800
	tpmRightButton   = 0x0002
	tpmBottomAlign   = 0x0020
	tpmReturnCmd     = 0x0100

	modAlt           = 0x0001
	modControl       = 0x0002
	modShift         = 0x0004
	modNoRepeat      = 0x4000
	vkSpace          = 0x20
	vkReturn         = 0x0D
	vkEscape         = 0x1B

	hotkeyIDCapture  = 1

	cmdOpenLiberty      = 1001
	cmdQuickCapture     = 1002
	cmdLockFocus        = 1003
	cmdLockWriting      = 1004
	cmdOpenLockdown     = 1005
	cmdOpenInbox        = 1006
	cmdElevateGuard     = 1007
	cmdInstallShortcuts = 1008
	cmdToggleAutoStart  = 1009
	cmdInstallHooks     = 1010
	cmdQuit             = 1099
)

type wndClassExW struct {
	cbSize        uint32
	style         uint32
	lpfnWndProc   uintptr
	cbClsExtra    int32
	cbWndExtra    int32
	hInstance     uintptr
	hIcon         uintptr
	hCursor       uintptr
	hbrBackground uintptr
	lpszMenuName  *uint16
	lpszClassName *uint16
	hIconSm       uintptr
}

type point struct {
	x int32
	y int32
}

type rect struct {
	left   int32
	top    int32
	right  int32
	bottom int32
}

type msg struct {
	hwnd    uintptr
	message uint32
	wParam  uintptr
	lParam  uintptr
	time    uint32
	pt      point
}

type notifyIconDataW struct {
	cbSize           uint32
	hWnd             uintptr
	uID              uint32
	uFlags           uint32
	uCallbackMessage uint32
	hIcon            uintptr
	szTip            [128]uint16
	dwState          uint32
	dwStateMask      uint32
	szInfo           [256]uint16
	uVersion         uint32
	szInfoTitle      [64]uint16
	dwInfoFlags      uint32
	guidItem         [16]byte
	hBalloonIcon     uintptr
}

type bitmapInfoHeader struct {
	biSize          uint32
	biWidth         int32
	biHeight        int32
	biPlanes        uint16
	biBitCount      uint16
	biCompression   uint32
	biSizeImage     uint32
	biXPelsPerMeter int32
	biYPelsPerMeter int32
	biClrUsed       uint32
	biClrImportant  uint32
}

type iconInfo struct {
	fIcon    int32
	xHotspot uint32
	yHotspot uint32
	hbmMask  uintptr
	hbmColor uintptr
}

// TrayConfig configures the native Windows system tray and global hotkey loop.
type TrayConfig struct {
	ServerURL string
	Device    string
	Token     string
	// Hotkey selects the global quick-capture chord: "alt+space" (default), "ctrl+shift+space", or "off".
	Hotkey             string
	QuitLabel          string
	OnQuit             func()
	OnElevateGuard     func() error
	OnInstallShortcuts func() error
	OnToggleAutoStart  func() (bool, error)
	IsAutoStart        func() bool
	OnInstallHooks     func() error
	Logf               func(format string, args ...any)
}

type trayRuntime struct {
	cfg      TrayConfig
	client   *ServerClient
	hwnd     uintptr
	hIcon    uintptr
	boundKey string

	mu      sync.RWMutex
	summary SystemSummary
	capture bool
}

var (
	activeTrayMu sync.Mutex
	activeTray   *trayRuntime
)

// RunTray hosts the Windows system tray icon, global hotkey, and native Quick Capture bar
// until ctx is cancelled or the user picks Quit from the tray menu.
func RunTray(ctx context.Context, cfg TrayConfig) error {
	if cfg.Logf == nil {
		cfg.Logf = func(string, ...any) {}
	}
	if cfg.Hotkey == "" {
		cfg.Hotkey = "alt+space"
	}

	errCh := make(chan error, 1)
	readyCh := make(chan uintptr, 1)

	rt := &trayRuntime{
		cfg:    cfg,
		client: NewServerClient(cfg.ServerURL, cfg.Device, cfg.Token),
	}

	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		errCh <- rt.runMessageLoop(ctx, readyCh)
	}()

	var hwnd uintptr
	select {
	case hwnd = <-readyCh:
	case err := <-errCh:
		return err
	case <-ctx.Done():
		return nil
	}

	// Poll server status in the background and signal the UI thread to update tooltip/icon.
	pollDone := make(chan struct{})
	go func() {
		defer close(pollDone)
		refresh := func() {
			qctx, cancel := context.WithTimeout(ctx, 5*time.Second)
			sum, err := rt.client.Status(qctx)
			cancel()
			if err != nil {
				return
			}
			rt.mu.Lock()
			rt.summary = sum
			rt.mu.Unlock()
			procPostMessageW.Call(hwnd, wmRefreshTray, 0, 0)
		}
		refresh()
		t := time.NewTicker(12 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				procPostMessageW.Call(hwnd, wmQuitTray, 0, 0)
				return
			case <-t.C:
				refresh()
			}
		}
	}()

	err := <-errCh
	<-pollDone
	return err
}

func (rt *trayRuntime) runMessageLoop(ctx context.Context, readyCh chan<- uintptr) error {
	hInst, _, _ := procGetModuleHandleW.Call(0)
	className, _ := syscall.UTF16PtrFromString(trayWindowClass)
	wndTitle, _ := syscall.UTF16PtrFromString("Liberty Tray")

	wc := wndClassExW{
		cbSize:        uint32(unsafe.Sizeof(wndClassExW{})),
		lpfnWndProc:   syscall.NewCallback(trayWndProc),
		hInstance:     hInst,
		lpszClassName: className,
	}
	procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))

	hwnd, _, err := procCreateWindowExW.Call(
		0,
		uintptr(unsafe.Pointer(className)),
		uintptr(unsafe.Pointer(wndTitle)),
		0,
		0, 0, 0, 0,
		0, 0, hInst, 0,
	)
	if hwnd == 0 {
		return fmt.Errorf("winui: CreateWindowExW failed: %w", err)
	}
	rt.hwnd = hwnd

	activeTrayMu.Lock()
	activeTray = rt
	activeTrayMu.Unlock()
	defer func() {
		activeTrayMu.Lock()
		if activeTray == rt {
			activeTray = nil
		}
		activeTrayMu.Unlock()
	}()

	rt.hIcon = LoadAppIcon(16)
	if rt.hIcon == 0 {
		rt.hIcon = createDotIcon(0x2A, 0x2A, 0x2F, 0xF5, 0xF5, 0xF7)
	}
	rt.addTrayIcon("Liberty · Open")
	defer rt.removeTrayIcon()

	// Register global quick-capture hotkey.
	rt.bindHotkey()
	defer procUnregisterHotKey.Call(hwnd, hotkeyIDCapture)

	readyCh <- hwnd

	var m msg
	for {
		ret, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(ret) <= 0 {
			break
		}
		procTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		procDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
		if ctx.Err() != nil {
			break
		}
	}
	return nil
}

func (rt *trayRuntime) bindHotkey() {
	want := strings.ToLower(strings.TrimSpace(rt.cfg.Hotkey))
	if want == "off" || want == "none" || want == "disabled" {
		return
	}
	tryChord := func(mods uint32, label string) bool {
		r, _, _ := procRegisterHotKey.Call(rt.hwnd, hotkeyIDCapture, uintptr(mods|modNoRepeat), vkSpace)
		if r != 0 {
			rt.boundKey = label
			rt.cfg.Logf("tray: global Quick Capture hotkey active (%s)", label)
			return true
		}
		return false
	}
	if want == "ctrl+shift+space" {
		if tryChord(modControl|modShift, "Ctrl+Shift+Space") {
			return
		}
	}
	if tryChord(modAlt, "Alt+Space") {
		return
	}
	if tryChord(modControl|modShift, "Ctrl+Shift+Space") {
		return
	}
	rt.cfg.Logf("tray: could not register global hotkey (Alt+Space and Ctrl+Shift+Space already claimed)")
}

func copyTip(dst *[128]uint16, text string) {
	u, _ := syscall.UTF16FromString(text)
	if len(u) > len(dst) {
		u = u[:len(dst)]
		u[len(u)-1] = 0
	}
	copy(dst[:], u)
}

func (rt *trayRuntime) addTrayIcon(tip string) {
	var nid notifyIconDataW
	nid.cbSize = uint32(unsafe.Sizeof(nid))
	nid.hWnd = rt.hwnd
	nid.uID = 1
	nid.uFlags = nifMessage | nifIcon | nifTip
	nid.uCallbackMessage = wmTrayCallback
	nid.hIcon = rt.hIcon
	copyTip(&nid.szTip, tip)
	procShellNotifyIconW.Call(nimAdd, uintptr(unsafe.Pointer(&nid)))
}

func (rt *trayRuntime) updateTrayVisual() {
	rt.mu.RLock()
	sum := rt.summary
	rt.mu.RUnlock()

	var tip string
	var nextIcon uintptr
	switch {
	case sum.Locked:
		left := int(time.Until(sum.LockUntil).Minutes())
		if left < 1 {
			left = 1
		}
		tip = fmt.Sprintf("Liberty · Locked (%s, %dm left)", sum.LockPreset, left)
		// Warm amber/crimson ring for locked state.
		nextIcon = createDotIcon(0xD9, 0x5B, 0x26, 0xFF, 0xF8, 0xF0)
	case len(workingAgents(sum.Agents)) > 0:
		wa := workingAgents(sum.Agents)
		tip = fmt.Sprintf("Liberty · %s working", wa[0].Agent)
		// Crisp emerald ring when a coding agent is active.
		nextIcon = createDotIcon(0x16, 0xA3, 0x4A, 0xF0, 0xFD, 0xF4)
	case !sum.OK:
		tip = "Liberty · Server offline"
		nextIcon = createDotIcon(0x71, 0x71, 0x7A, 0xE4, 0xE4, 0xE7)
	default:
		tip = "Liberty · Open"
		nextIcon = LoadAppIcon(16)
		if nextIcon == 0 {
			nextIcon = createDotIcon(0x18, 0x18, 0x1B, 0xFA, 0xFA, 0xFA)
		}
	}

	if nextIcon != 0 {
		if rt.hIcon != 0 {
			procDestroyIcon.Call(rt.hIcon)
		}
		rt.hIcon = nextIcon
	}

	var nid notifyIconDataW
	nid.cbSize = uint32(unsafe.Sizeof(nid))
	nid.hWnd = rt.hwnd
	nid.uID = 1
	nid.uFlags = nifIcon | nifTip
	nid.hIcon = rt.hIcon
	copyTip(&nid.szTip, tip)
	procShellNotifyIconW.Call(nimModify, uintptr(unsafe.Pointer(&nid)))
}

func (rt *trayRuntime) removeTrayIcon() {
	var nid notifyIconDataW
	nid.cbSize = uint32(unsafe.Sizeof(nid))
	nid.hWnd = rt.hwnd
	nid.uID = 1
	procShellNotifyIconW.Call(nimDelete, uintptr(unsafe.Pointer(&nid)))
	if rt.hIcon != 0 {
		procDestroyIcon.Call(rt.hIcon)
		rt.hIcon = 0
	}
}

func workingAgents(agents []AgentInfo) []AgentInfo {
	var out []AgentInfo
	for _, a := range agents {
		if a.State == "working" {
			out = append(out, a)
		}
	}
	return out
}

func (rt *trayRuntime) showContextMenu() {
	menu, _, _ := procCreatePopupMenu.Call()
	if menu == 0 {
		return
	}
	defer procDestroyMenu.Call(menu)

	addItem := func(flags uint32, id uintptr, label string) {
		p, _ := syscall.UTF16PtrFromString(label)
		procAppendMenuW.Call(menu, uintptr(flags), id, uintptr(unsafe.Pointer(p)))
	}
	addSep := func() {
		procAppendMenuW.Call(menu, mfSeparator, 0, 0)
	}

	rt.mu.RLock()
	sum := rt.summary
	rt.mu.RUnlock()

	captureLabel := "Quick Capture"
	if rt.boundKey != "" {
		captureLabel = fmt.Sprintf("Quick Capture (%s)", rt.boundKey)
	}

	statusLine := "Status: Server offline"
	if sum.OK {
		if sum.Locked {
			mins := max(1, int(time.Until(sum.LockUntil).Minutes()))
			statusLine = fmt.Sprintf("Locked: %s (%dm left)", sum.LockPreset, mins)
		} else if wa := workingAgents(sum.Agents); len(wa) > 0 {
			statusLine = fmt.Sprintf("Agent active: %s", wa[0].Agent)
		} else if sum.GuardLive {
			statusLine = "Status: Open · Guard connected"
		} else {
			statusLine = "Status: Open"
		}
	}

	addItem(mfString, cmdOpenLiberty, "Open Liberty")
	addItem(mfString, cmdQuickCapture, captureLabel)
	addSep()
	addItem(mfString, cmdLockFocus, "Lock in: Deep Code (90m)")
	addItem(mfString, cmdLockWriting, "Lock in: Writing (60m)")
	addItem(mfString, cmdOpenLockdown, "Open Lockdown")
	addItem(mfString, cmdOpenInbox, "Open Inbox")
	if rt.cfg.OnElevateGuard != nil || rt.cfg.OnInstallShortcuts != nil || rt.cfg.OnToggleAutoStart != nil || rt.cfg.OnInstallHooks != nil {
		addSep()
		if rt.cfg.OnElevateGuard != nil {
			addItem(mfString, cmdElevateGuard, "Enable Real OS Lockdown (Admin)")
		}
		if rt.cfg.OnInstallShortcuts != nil {
			addItem(mfString, cmdInstallShortcuts, "Create Desktop & Start Menu Shortcuts")
		}
		if rt.cfg.OnToggleAutoStart != nil {
			flags := uint32(mfString)
			if rt.cfg.IsAutoStart != nil && rt.cfg.IsAutoStart() {
				flags |= mfChecked
			}
			addItem(flags, cmdToggleAutoStart, "Start Liberty at Login")
		}
		if rt.cfg.OnInstallHooks != nil {
			addItem(mfString, cmdInstallHooks, "Install Coding Agent Hooks")
		}
	}
	addSep()
	addItem(mfString|mfGrayed, 0, statusLine)
	quitLabel := rt.cfg.QuitLabel
	if quitLabel == "" {
		quitLabel = "Quit Liberty"
	}
	addItem(mfString, cmdQuit, quitLabel)

	var pt point
	procGetCursorPos.Call(uintptr(unsafe.Pointer(&pt)))
	procSetForegroundWindow.Call(rt.hwnd)
	cmd, _, _ := procTrackPopupMenu.Call(
		menu,
		tpmRightButton|tpmBottomAlign|tpmReturnCmd,
		uintptr(pt.x),
		uintptr(pt.y),
		0,
		rt.hwnd,
		0,
	)
	rt.handleMenuCommand(cmd)
}

func (rt *trayRuntime) handleMenuCommand(cmd uintptr) {
	switch cmd {
	case cmdOpenLiberty:
		go func() {
			if err := OpenAppWindow(rt.cfg.ServerURL, "", false); err != nil {
				rt.cfg.Logf("tray: open liberty failed: %v", err)
			}
		}()
	case cmdQuickCapture:
		rt.triggerQuickCapture()
	case cmdLockFocus:
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
			defer cancel()
			if err := rt.client.QuickLock(ctx, "focus", 90, "Tray Deep Code lock"); err != nil {
				rt.cfg.Logf("tray: quick lock failed: %v", err)
				return
			}
			rt.cfg.Logf("tray: armed Deep Code lock for 90m")
			if sum, err := rt.client.Status(ctx); err == nil {
				rt.mu.Lock()
				rt.summary = sum
				rt.mu.Unlock()
				procPostMessageW.Call(rt.hwnd, wmRefreshTray, 0, 0)
			}
		}()
	case cmdLockWriting:
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
			defer cancel()
			if err := rt.client.QuickLock(ctx, "writing", 60, "Tray Writing lock"); err != nil {
				rt.cfg.Logf("tray: quick lock failed: %v", err)
				return
			}
			rt.cfg.Logf("tray: armed Writing lock for 60m")
			if sum, err := rt.client.Status(ctx); err == nil {
				rt.mu.Lock()
				rt.summary = sum
				rt.mu.Unlock()
				procPostMessageW.Call(rt.hwnd, wmRefreshTray, 0, 0)
			}
		}()
	case cmdOpenLockdown:
		go func() { _ = OpenAppWindow(rt.cfg.ServerURL, "lockdown", false) }()
	case cmdOpenInbox:
		go func() { _ = OpenAppWindow(rt.cfg.ServerURL, "inbox", false) }()
	case cmdElevateGuard:
		if rt.cfg.OnElevateGuard != nil {
			go func() {
				if err := rt.cfg.OnElevateGuard(); err != nil {
					rt.cfg.Logf("tray: elevate guard failed: %v", err)
					ShowErrorDialog("Liberty Lockdown", fmt.Sprintf("Could not start elevated OS Lockdown guard:\n\n%v", err))
				}
			}()
		}
	case cmdInstallShortcuts:
		if rt.cfg.OnInstallShortcuts != nil {
			go func() {
				if err := rt.cfg.OnInstallShortcuts(); err != nil {
					rt.cfg.Logf("tray: install shortcuts failed: %v", err)
					ShowErrorDialog("Liberty", fmt.Sprintf("Could not create shortcuts:\n\n%v", err))
				} else {
					ShowInfoDialog("Liberty", "Created Desktop and Start Menu shortcuts for Liberty.")
				}
			}()
		}
	case cmdToggleAutoStart:
		if rt.cfg.OnToggleAutoStart != nil {
			go func() {
				if _, err := rt.cfg.OnToggleAutoStart(); err != nil {
					rt.cfg.Logf("tray: toggle autostart failed: %v", err)
					ShowErrorDialog("Liberty", fmt.Sprintf("Could not update Windows login startup:\n\n%v", err))
				}
			}()
		}
	case cmdInstallHooks:
		if rt.cfg.OnInstallHooks != nil {
			go func() {
				if err := rt.cfg.OnInstallHooks(); err != nil {
					rt.cfg.Logf("tray: install hooks failed: %v", err)
					ShowErrorDialog("Liberty", fmt.Sprintf("Could not install coding agent hooks:\n\n%v", err))
				} else {
					ShowInfoDialog("Liberty", "Installed Liberty hooks into Claude Code (~/.claude/settings.json).")
				}
			}()
		}
	case cmdQuit:
		if rt.cfg.OnQuit != nil {
			rt.cfg.OnQuit()
		}
		procDestroyWindow.Call(rt.hwnd)
	}
}

func (rt *trayRuntime) triggerQuickCapture() {
	rt.mu.Lock()
	if rt.capture {
		rt.mu.Unlock()
		return
	}
	rt.capture = true
	rt.mu.Unlock()

	go func() {
		defer func() {
			rt.mu.Lock()
			rt.capture = false
			rt.mu.Unlock()
		}()
		text, submitted := ShowQuickCapture()
		if !submitted {
			return
		}
		trimmed := strings.TrimSpace(text)
		if trimmed == "" {
			_ = OpenAppWindow(rt.cfg.ServerURL, "", true)
			return
		}
		if strings.HasPrefix(trimmed, "/") {
			room := strings.ToLower(strings.TrimPrefix(trimmed, "/"))
			switch room {
			case "today", "space", "learn", "inbox", "lockdown", "settings":
				_ = OpenAppWindow(rt.cfg.ServerURL, room, false)
			case "spaces":
				_ = OpenAppWindow(rt.cfg.ServerURL, "space", false)
			case "lock":
				ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
				_ = rt.client.QuickLock(ctx, "focus", 90, "Quick capture /lock")
				cancel()
			default:
				_ = OpenAppWindow(rt.cfg.ServerURL, "", true)
			}
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
		defer cancel()
		if _, err := rt.client.QuickCaptureTask(ctx, trimmed); err != nil {
			rt.cfg.Logf("capture: task submit failed: %v", err)
			return
		}
		rt.cfg.Logf("capture: saved task %q", trimmed)
	}()
}

func trayWndProc(hwnd uintptr, umsg uint32, wParam, lParam uintptr) uintptr {
	activeTrayMu.Lock()
	rt := activeTray
	activeTrayMu.Unlock()

	if rt != nil && hwnd == rt.hwnd {
		switch umsg {
		case wmTrayCallback:
			switch uint32(lParam & 0xFFFF) {
			case wmLButtonUp, wmLButtonDblClk:
				rt.handleMenuCommand(cmdOpenLiberty)
				return 0
			case wmRButtonUp:
				rt.showContextMenu()
				return 0
			}
		case wmHotKey:
			if wParam == hotkeyIDCapture {
				rt.triggerQuickCapture()
				return 0
			}
		case wmRefreshTray:
			rt.updateTrayVisual()
			return 0
		case wmCopyData:
			// Another Liberty.exe was launched while this one has no window open: open it here.
			trayCopyData(lParam)
			return 1
		case wmQuitTray:
			procDestroyWindow.Call(hwnd)
			return 0
		case wmDestroy:
			procPostQuitMessage.Call(0)
			return 0
		}
	}
	ret, _, _ := procDefWindowProcW.Call(hwnd, uintptr(umsg), wParam, lParam)
	return ret
}

// createDotIcon synthesizes a crisp anti-aliased 16x16 Win32 HICON in memory with zero external .ico asset dependency.
func createDotIcon(bgR, bgG, bgB, fgR, fgG, fgB byte) uintptr {
	const size = 16
	bi := bitmapInfoHeader{
		biSize:        uint32(unsafe.Sizeof(bitmapInfoHeader{})),
		biWidth:       size,
		biHeight:      -size, // top-down DIB
		biPlanes:      1,
		biBitCount:    32,
		biCompression: 0, // BI_RGB
	}
	var bits unsafe.Pointer
	hColor, _, _ := procCreateDIBSection.Call(0, uintptr(unsafe.Pointer(&bi)), 0, uintptr(unsafe.Pointer(&bits)), 0, 0)
	if hColor == 0 || bits == nil {
		return 0
	}
	defer procDeleteObject.Call(hColor)

	px := unsafe.Slice((*byte)(bits), size*size*4)
	cx, cy := 7.5, 7.5
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			dx := float64(x) - cx
			dy := float64(y) - cy
			d2 := dx*dx + dy*dy
			off := (y*size + x) * 4
			switch {
			case d2 <= 2.4*2.4:
				// Crisp center glyph dot
				px[off+0] = fgB
				px[off+1] = fgG
				px[off+2] = fgR
				px[off+3] = 255
			case d2 <= 6.8*6.8:
				// Solid rounded badge
				px[off+0] = bgB
				px[off+1] = bgG
				px[off+2] = bgR
				px[off+3] = 255
			default:
				px[off+0] = 0
				px[off+1] = 0
				px[off+2] = 0
				px[off+3] = 0
			}
		}
	}

	hMask, _, _ := procCreateBitmap.Call(size, size, 1, 1, 0)
	if hMask == 0 {
		return 0
	}
	defer procDeleteObject.Call(hMask)

	ii := iconInfo{
		fIcon:    1,
		hbmMask:  hMask,
		hbmColor: hColor,
	}
	hIcon, _, _ := procCreateIconIndirect.Call(uintptr(unsafe.Pointer(&ii)))
	return hIcon
}
