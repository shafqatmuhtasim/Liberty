//go:build windows

package winui

import (
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"syscall"
	"unsafe"

	"github.com/jchv/go-webview2/pkg/edge"
)

// Liberty's own window: a native Win32 window owned by Liberty.exe with the WebView2 runtime (the Edge engine that
// ships with Windows) embedded in it. Because the window belongs to Liberty.exe, the taskbar, Alt+Tab and Task Manager
// show Liberty and its icon, not the browser. One window per machine: a second Liberty.exe, the tray and Quick Capture
// all bring this window forward and, for a deep link, point it at the room asked for.

const (
	appWindowClass  = "LibertyAppWindow"
	trayWindowClass = "LibertyTrayHostWindow"

	wmMove          = 0x0003
	wmSize          = 0x0005
	wmGetMinMaxInfo = 0x0024
	wmSetIcon       = 0x0080
	wmCopyData      = 0x004A
	wmAppNavigate   = wmApp + 20

	wsOverlappedWindow = 0x00CF0000
	wsClipChildren     = 0x02000000
	swShowNormal       = 1
	swRestore          = 9
	cwUseDefault       = 0x80000000
	iconSmall          = 0
	iconBig            = 1

	// dwData of a WM_COPYDATA handoff from another Liberty.exe.
	copyDataFocus = 0x4C420001 // bring the window forward
	copyDataOpen  = 0x4C420002 // open this URL (a deep link, or the first window)

	// The window's size at 96 DPI, scaled to the screen.
	appWidth     = 1380
	appHeight    = 880
	appMinWidth  = 720
	appMinHeight = 520
)

var (
	procFindWindowW               = user32.NewProc("FindWindowW")
	procGetWindowThreadProcessID  = user32.NewProc("GetWindowThreadProcessId")
	procAllowSetForegroundWindow  = user32.NewProc("AllowSetForegroundWindow")
	procIsIconic                  = user32.NewProc("IsIconic")
	procGetDpiForSystem           = user32.NewProc("GetDpiForSystem")
	procSetProcessDpiAwarenessCtx = user32.NewProc("SetProcessDpiAwarenessContext")
	procLoadCursorW               = user32.NewProc("LoadCursorW")
)

type copyDataStruct struct {
	dwData uintptr
	cbData uint32
	lpData uintptr
}

type minMaxInfo struct {
	reserved     point
	maxSize      point
	maxPosition  point
	minTrackSize point
	maxTrackSize point
}

type appWindow struct {
	hwnd     uintptr
	chromium *edge.Chromium
	ready    bool
}

var (
	appMu      sync.Mutex
	app        *appWindow // the window in this process, from creation until it is destroyed
	opening    bool       // a window is being created on its own thread
	pendingURL string     // a deep link that arrived while the window was busy

	appClassOnce sync.Once
	appClassErr  error
)

// EnableDPIAwareness makes Liberty.exe per-monitor DPI aware, so its window and the page in it render crisply on a
// scaled display instead of being stretched as a bitmap. Call it first, before any window exists.
func EnableDPIAwareness() {
	const perMonitorAwareV2 = ^uintptr(3) // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 (-4)
	if procSetProcessDpiAwarenessCtx.Find() == nil {
		procSetProcessDpiAwarenessCtx.Call(perMonitorAwareV2)
	}
}

// OpenAppWindow shows Liberty: it brings the open window forward (and points it at room or Spotlight when asked),
// hands off to a Liberty.exe that is already running, or opens Liberty's own window. Only when WebView2 is missing
// does it fall back to a browser app window.
func OpenAppWindow(serverURL, room string, spotlight bool) error {
	target := AppURL(serverURL, room, spotlight)
	deepLink := room != "" || spotlight
	if showInProcess(target, deepLink) {
		return nil
	}
	if handOffToRunningInstance(target, deepLink) {
		return nil
	}
	if err := openNativeWindow(target); err != nil {
		appMu.Lock()
		opening = false
		appMu.Unlock()
		if fallbackErr := openBrowserAppWindow(target); fallbackErr != nil {
			return errors.Join(err, fallbackErr)
		}
	}
	return nil
}

// showInProcess brings this process's window forward, or queues the link for one being opened. It reports whether
// there was a window to show; when there was not, it claims the right to open one.
func showInProcess(target string, deepLink bool) bool {
	appMu.Lock()
	if opening || (app != nil && !app.ready) {
		if deepLink {
			pendingURL = target
		}
		appMu.Unlock()
		return true
	}
	if app != nil {
		hwnd := app.hwnd
		if deepLink {
			pendingURL = target
		}
		appMu.Unlock()
		if deepLink {
			procPostMessageW.Call(hwnd, wmAppNavigate, 0, 0)
		}
		bringToFront(hwnd)
		return true
	}
	opening = true
	appMu.Unlock()
	return false
}

// handOffToRunningInstance asks another Liberty.exe to show Liberty: its window if one is open, else its tray, which
// opens the window in that process. It reports whether another instance took it.
func handOffToRunningInstance(target string, deepLink bool) bool {
	self := uint32(os.Getpid())
	if hwnd := findWindow(appWindowClass); hwnd != 0 && windowProcess(hwnd) != self {
		releaseOpening()
		if deepLink {
			sendCopyData(hwnd, copyDataOpen, target)
		} else {
			sendCopyData(hwnd, copyDataFocus, "")
		}
		return true
	}
	if hwnd := findWindow(trayWindowClass); hwnd != 0 && windowProcess(hwnd) != self {
		releaseOpening()
		sendCopyData(hwnd, copyDataOpen, target)
		return true
	}
	return false
}

func releaseOpening() {
	appMu.Lock()
	opening = false
	appMu.Unlock()
}

// openNativeWindow creates Liberty's window on a thread of its own, which then runs the window's message loop until
// the window is closed. It returns once the page is loading, or with the reason WebView2 could not start.
func openNativeWindow(target string) error {
	appClassOnce.Do(registerAppClass)
	if appClassErr != nil {
		return appClassErr
	}
	done := make(chan error, 1)
	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()

		w, err := createAppWindow(target)
		if err != nil {
			done <- err
			return
		}
		appMu.Lock()
		w.ready = true
		opening = false
		next := pendingURL
		pendingURL = ""
		appMu.Unlock()
		done <- nil
		if next != "" {
			w.chromium.Navigate(next)
		}

		var m msg
		for {
			ret, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
			if int32(ret) <= 0 {
				break
			}
			procTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
			procDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
		}

		appMu.Lock()
		if app == w {
			app = nil
		}
		appMu.Unlock()
	}()
	return <-done
}

func registerAppClass() {
	hInst, _, _ := procGetModuleHandleW.Call(0)
	className, _ := syscall.UTF16PtrFromString(appWindowClass)
	wc := wndClassExW{
		cbSize:        uint32(unsafe.Sizeof(wndClassExW{})),
		lpfnWndProc:   syscall.NewCallback(appWndProc),
		hInstance:     hInst,
		hIcon:         LoadAppIcon(32),
		hCursor:       loadArrowCursor(),
		hbrBackground: canvasBrush(),
		hIconSm:       LoadAppIcon(16),
		lpszClassName: className,
	}
	if atom, _, err := procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc))); atom == 0 {
		appClassErr = err
	}
}

func createAppWindow(target string) (*appWindow, error) {
	hInst, _, _ := procGetModuleHandleW.Call(0)
	className, _ := syscall.UTF16PtrFromString(appWindowClass)
	title, _ := syscall.UTF16PtrFromString("Liberty")

	width, height := scaled(appWidth), scaled(appHeight)
	x, y := uintptr(cwUseDefault), uintptr(cwUseDefault)
	screenW, _, _ := procGetSystemMetrics.Call(0) // SM_CXSCREEN
	screenH, _, _ := procGetSystemMetrics.Call(1) // SM_CYSCREEN
	if int(screenW) > width && int(screenH) > height {
		x, y = uintptr((int(screenW)-width)/2), uintptr((int(screenH)-height)/2)
	}

	w := &appWindow{}
	appMu.Lock()
	app = w
	appMu.Unlock()
	fail := func(err error) (*appWindow, error) {
		appMu.Lock()
		if app == w {
			app = nil
		}
		appMu.Unlock()
		return nil, err
	}

	hwnd, _, err := procCreateWindowExW.Call(
		0,
		uintptr(unsafe.Pointer(className)),
		uintptr(unsafe.Pointer(title)),
		wsOverlappedWindow|wsClipChildren,
		x, y, uintptr(width), uintptr(height),
		0, 0, hInst, 0,
	)
	if hwnd == 0 {
		return fail(err)
	}
	w.hwnd = hwnd
	if big := LoadAppIcon(scaled(32)); big != 0 {
		procSendMessageW.Call(hwnd, wmSetIcon, iconBig, big)
	}
	if small := LoadAppIcon(scaled(16)); small != 0 {
		procSendMessageW.Call(hwnd, wmSetIcon, iconSmall, small)
	}
	procShowWindow.Call(hwnd, swShowNormal)
	procUpdateWindow.Call(hwnd)

	chromium := edge.NewChromium()
	chromium.DataPath = webViewDataDir()
	chromium.SetPermission(edge.CoreWebView2PermissionKindClipboardRead, edge.CoreWebView2PermissionStateAllow)
	chromium.SetPermission(edge.CoreWebView2PermissionKindMicrophone, edge.CoreWebView2PermissionStateAllow)
	chromium.MessageCallback = onPageMessage
	w.chromium = chromium
	if !chromium.Embed(hwnd) {
		procDestroyWindow.Call(hwnd)
		return fail(errors.New("winui: the WebView2 runtime could not start"))
	}
	if settings, err := chromium.GetSettings(); err == nil {
		_ = settings.PutAreDefaultContextMenusEnabled(true) // copy, paste and spelling on right-click
		_ = settings.PutAreDevToolsEnabled(false)
		_ = settings.PutIsStatusBarEnabled(false)
	}
	chromium.Resize()
	chromium.Init(externalLinksScript)
	chromium.Navigate(target)
	chromium.Focus()
	bringToFront(hwnd)
	return w, nil
}

func appWndProc(hwnd uintptr, umsg uint32, wParam, lParam uintptr) uintptr {
	appMu.Lock()
	w := app
	appMu.Unlock()
	if w == nil || w.hwnd != hwnd || w.chromium == nil {
		ret, _, _ := procDefWindowProcW.Call(hwnd, uintptr(umsg), wParam, lParam)
		return ret
	}
	switch umsg {
	case wmSize:
		w.chromium.Resize()
		return 0
	case wmMove:
		_ = w.chromium.NotifyParentWindowPositionChanged()
		return 0
	case wmActivate:
		if wParam&0xFFFF != 0 {
			w.chromium.Focus()
		}
		return 0
	case wmGetMinMaxInfo:
		info := (*minMaxInfo)(unsafe.Pointer(lParam))
		info.minTrackSize = point{x: int32(scaled(appMinWidth)), y: int32(scaled(appMinHeight))}
		return 0
	case wmAppNavigate:
		appMu.Lock()
		next := pendingURL
		pendingURL = ""
		appMu.Unlock()
		if next != "" {
			w.chromium.Navigate(next)
		}
		return 0
	case wmCopyData:
		kind, payload := readCopyData(lParam)
		if kind == copyDataOpen && payload != "" {
			w.chromium.Navigate(payload)
		}
		bringToFront(hwnd)
		return 1
	case wmDestroy:
		procPostQuitMessage.Call(0)
		return 0
	}
	ret, _, _ := procDefWindowProcW.Call(hwnd, uintptr(umsg), wParam, lParam)
	return ret
}

// trayCopyData handles a handoff that reached the tray because this process had no window open.
func trayCopyData(lParam uintptr) {
	kind, payload := readCopyData(lParam)
	if kind != copyDataOpen || payload == "" {
		return
	}
	go func() {
		if showInProcess(payload, true) {
			return
		}
		if err := openNativeWindow(payload); err != nil {
			releaseOpening()
			_ = openBrowserAppWindow(payload)
		}
	}()
}

// The page asks Liberty.exe to open links that leave Liberty in the default browser, not inside the app window.
const externalLinksScript = `(() => {
  const outside = (value) => {
    try {
      const link = new URL(value, location.href);
      const web = link.protocol === "http:" || link.protocol === "https:";
      return (web && link.origin !== location.origin) || link.protocol === "mailto:" ? link.href : null;
    } catch { return null; }
  };
  const send = (href) => window.chrome.webview.postMessage(JSON.stringify({ liberty: "open-external", href }));
  document.addEventListener("click", (event) => {
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
    const href = anchor ? outside(anchor.href) : null;
    if (!href) return;
    event.preventDefault();
    send(href);
  }, true);
  const open = window.open.bind(window);
  window.open = (value, ...rest) => {
    const href = value ? outside(String(value)) : null;
    if (href) { send(href); return null; }
    return open(value, ...rest);
  };
})();`

func onPageMessage(message string) {
	var m struct {
		Liberty string `json:"liberty"`
		Href    string `json:"href"`
	}
	if json.Unmarshal([]byte(message), &m) != nil || m.Liberty != "open-external" {
		return
	}
	link, err := url.Parse(m.Href)
	if err != nil || (link.Scheme != "http" && link.Scheme != "https" && link.Scheme != "mailto") {
		return
	}
	verb, _ := syscall.UTF16PtrFromString("open")
	file, _ := syscall.UTF16PtrFromString(link.String())
	procShellExecuteW.Call(0, uintptr(unsafe.Pointer(verb)), uintptr(unsafe.Pointer(file)), 0, 0, swShowNormal)
}

func bringToFront(hwnd uintptr) {
	if iconic, _, _ := procIsIconic.Call(hwnd); iconic != 0 {
		procShowWindow.Call(hwnd, swRestore)
	}
	procSetForegroundWindow.Call(hwnd)
}

func findWindow(class string) uintptr {
	name, _ := syscall.UTF16PtrFromString(class)
	hwnd, _, _ := procFindWindowW.Call(uintptr(unsafe.Pointer(name)), 0)
	return hwnd
}

func windowProcess(hwnd uintptr) uint32 {
	var pid uint32
	procGetWindowThreadProcessID.Call(hwnd, uintptr(unsafe.Pointer(&pid)))
	return pid
}

// sendCopyData passes a URL to a window in another Liberty.exe, first letting that process take the foreground.
func sendCopyData(hwnd uintptr, kind uintptr, payload string) {
	procAllowSetForegroundWindow.Call(uintptr(windowProcess(hwnd)))
	data := []byte(payload)
	cds := copyDataStruct{dwData: kind, cbData: uint32(len(data))}
	if len(data) > 0 {
		cds.lpData = uintptr(unsafe.Pointer(&data[0]))
	}
	procSendMessageW.Call(hwnd, wmCopyData, 0, uintptr(unsafe.Pointer(&cds)))
	runtime.KeepAlive(data)
}

func readCopyData(lParam uintptr) (uintptr, string) {
	if lParam == 0 {
		return 0, ""
	}
	cds := (*copyDataStruct)(unsafe.Pointer(lParam))
	if cds.cbData == 0 || cds.lpData == 0 || cds.cbData > 8192 {
		return cds.dwData, ""
	}
	return cds.dwData, string(unsafe.Slice((*byte)(unsafe.Pointer(cds.lpData)), cds.cbData))
}

func loadArrowCursor() uintptr {
	cursor, _, _ := procLoadCursorW.Call(0, 32512) // IDC_ARROW
	return cursor
}

// canvasBrush paints the frame Liberty's canvas colour (zinc-25, #FDFDFD) until the page's first paint.
func canvasBrush() uintptr {
	brush, _, _ := procCreateSolidBrush.Call(0x00FDFDFD)
	return brush
}

func scaled(px int) int {
	dpi := uintptr(96)
	if procGetDpiForSystem.Find() == nil {
		if d, _, _ := procGetDpiForSystem.Call(); d != 0 {
			dpi = d
		}
	}
	return px * int(dpi) / 96
}

func webViewDataDir() string {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		base = os.TempDir()
	}
	dir := filepath.Join(base, "Liberty", "webview2")
	_ = os.MkdirAll(dir, 0o700)
	return dir
}
