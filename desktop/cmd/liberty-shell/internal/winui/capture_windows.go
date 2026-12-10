//go:build windows

package winui

import (
	"runtime"
	"sync"
	"syscall"
	"unsafe"
)

const (
	wsPopup         = 0x80000000
	wsBorder        = 0x00800000
	wsVisible       = 0x10000000
	wsChild         = 0x40000000
	wsExTopmost     = 0x00000008
	wsExToolWindow  = 0x00000080
	esAutoHScroll   = 0x0080
	smCxScreen      = 0
	smCyScreen      = 1
	swShow          = 5
	waInactive      = 0
	transparentMode = 1
	dtSingleLine    = 0x0020
	dtVCenter       = 0x0004
	gwlpWndProc     = -4
)

type paintStruct struct {
	hdc         uintptr
	fErase      int32
	rcPaint     rect
	fRestore    int32
	fIncUpdate  int32
	rgbReserved [32]byte
}

type captureDialog struct {
	hwnd        uintptr
	editHwnd    uintptr
	origEditWnd uintptr
	bgBrush     uintptr
	editBrush   uintptr
	titleFont   uintptr
	inputFont   uintptr
	text        string
	submitted   bool
}

var (
	captureMu sync.Mutex
	activeCap *captureDialog
)

// ShowQuickCapture displays an instant (<20ms) native floating Win32 Quick Capture bar centered near
// the top of the primary monitor. Press Enter to submit, Esc or click outside to cancel.
func ShowQuickCapture() (string, bool) {
	resultCh := make(chan struct {
		text string
		ok   bool
	}, 1)

	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		txt, ok := runCaptureModal()
		resultCh <- struct {
			text string
			ok   bool
		}{txt, ok}
	}()

	res := <-resultCh
	return res.text, res.ok
}

func runCaptureModal() (string, bool) {
	hInst, _, _ := procGetModuleHandleW.Call(0)
	className, _ := syscall.UTF16PtrFromString("LibertyQuickCaptureBar")
	winTitle, _ := syscall.UTF16PtrFromString("Liberty Quick Capture")

	dlg := &captureDialog{}
	// Charcoal card (#161619 -> BGR 0x00191616) and inset field (#222226 -> BGR 0x00262222).
	dlg.bgBrush, _, _ = procCreateSolidBrush.Call(0x00191616)
	dlg.editBrush, _, _ = procCreateSolidBrush.Call(0x00262222)
	defer func() {
		if dlg.bgBrush != 0 {
			procDeleteObject.Call(dlg.bgBrush)
		}
		if dlg.editBrush != 0 {
			procDeleteObject.Call(dlg.editBrush)
		}
		if dlg.titleFont != 0 {
			procDeleteObject.Call(dlg.titleFont)
		}
		if dlg.inputFont != 0 {
			procDeleteObject.Call(dlg.inputFont)
		}
	}()

	wc := wndClassExW{
		cbSize:        uint32(unsafe.Sizeof(wndClassExW{})),
		lpfnWndProc:   syscall.NewCallback(captureWndProc),
		hInstance:     hInst,
		hbrBackground: dlg.bgBrush,
		lpszClassName: className,
	}
	procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))

	const width, height = 580, 96
	screenW, _, _ := procGetSystemMetrics.Call(smCxScreen)
	screenH, _, _ := procGetSystemMetrics.Call(smCyScreen)
	x := int32(screenW)/2 - width/2
	y := int32(screenH)/4 - height/2
	if y < 64 {
		y = 64
	}

	captureMu.Lock()
	activeCap = dlg
	captureMu.Unlock()
	defer func() {
		captureMu.Lock()
		if activeCap == dlg {
			activeCap = nil
		}
		captureMu.Unlock()
	}()

	hwnd, _, _ := procCreateWindowExW.Call(
		wsExTopmost|wsExToolWindow,
		uintptr(unsafe.Pointer(className)),
		uintptr(unsafe.Pointer(winTitle)),
		wsPopup|wsBorder|wsVisible,
		uintptr(x), uintptr(y), width, height,
		0, 0, hInst, 0,
	)
	if hwnd == 0 {
		return "", false
	}
	dlg.hwnd = hwnd

	fontFace, _ := syscall.UTF16PtrFromString("Segoe UI")
	dlg.titleFont, _, _ = procCreateFontW.Call(
		uintptr(uint32(^uint32(12)+1)), 0, 0, 0, 600, 0, 0, 0, 0, 0, 0, 5, 0, uintptr(unsafe.Pointer(fontFace)),
	)
	dlg.inputFont, _, _ = procCreateFontW.Call(
		uintptr(uint32(^uint32(20)+1)), 0, 0, 0, 400, 0, 0, 0, 0, 0, 0, 5, 0, uintptr(unsafe.Pointer(fontFace)),
	)

	editClass, _ := syscall.UTF16PtrFromString("EDIT")
	emptyStr, _ := syscall.UTF16PtrFromString("")
	editHwnd, _, _ := procCreateWindowExW.Call(
		0,
		uintptr(unsafe.Pointer(editClass)),
		uintptr(unsafe.Pointer(emptyStr)),
		wsChild|wsVisible|esAutoHScroll,
		18, 42, width-36, 36,
		hwnd, 101, hInst, 0,
	)
	dlg.editHwnd = editHwnd
	if editHwnd != 0 {
		if dlg.inputFont != 0 {
			procSendMessageW.Call(editHwnd, wmSetFont, dlg.inputFont, 1)
		}
		idx := int32(gwlpWndProc)
		prev, _, _ := procSetWindowLongPtrW.Call(editHwnd, uintptr(idx), syscall.NewCallback(captureEditWndProc))
		dlg.origEditWnd = prev
	}

	procShowWindow.Call(hwnd, swShow)
	procUpdateWindow.Call(hwnd)
	procSetForegroundWindow.Call(hwnd)
	if editHwnd != 0 {
		procSetFocus.Call(editHwnd)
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
	return dlg.text, dlg.submitted
}

func readEditText(hwnd uintptr) string {
	n, _, _ := procGetWindowTextLengthW.Call(hwnd)
	if n == 0 {
		return ""
	}
	buf := make([]uint16, n+1)
	procGetWindowTextW.Call(hwnd, uintptr(unsafe.Pointer(&buf[0])), n+1)
	return syscall.UTF16ToString(buf)
}

func captureEditWndProc(hwnd uintptr, umsg uint32, wParam, lParam uintptr) uintptr {
	captureMu.Lock()
	dlg := activeCap
	captureMu.Unlock()

	if dlg != nil && hwnd == dlg.editHwnd {
		if umsg == wmKeyDown {
			if wParam == vkReturn {
				dlg.text = readEditText(hwnd)
				dlg.submitted = true
				procDestroyWindow.Call(dlg.hwnd)
				return 0
			}
			if wParam == vkEscape {
				dlg.submitted = false
				procDestroyWindow.Call(dlg.hwnd)
				return 0
			}
		}
		ret, _, _ := procCallWindowProcW.Call(dlg.origEditWnd, hwnd, uintptr(umsg), wParam, lParam)
		return ret
	}
	ret, _, _ := procDefWindowProcW.Call(hwnd, uintptr(umsg), wParam, lParam)
	return ret
}

func captureWndProc(hwnd uintptr, umsg uint32, wParam, lParam uintptr) uintptr {
	captureMu.Lock()
	dlg := activeCap
	captureMu.Unlock()

	if dlg != nil && hwnd == dlg.hwnd {
		switch umsg {
		case wmPaint:
			var ps paintStruct
			hdc, _, _ := procBeginPaint.Call(hwnd, uintptr(unsafe.Pointer(&ps)))
			full := rect{0, 0, 580, 96}
			procFillRect.Call(hdc, uintptr(unsafe.Pointer(&full)), dlg.bgBrush)
			procSetBkMode.Call(hdc, transparentMode)
			procSetTextColor.Call(hdc, 0x00A1A1AA) // muted zinc label
			if dlg.titleFont != 0 {
				procSelectObject.Call(hdc, dlg.titleFont)
			}
			hint, _ := syscall.UTF16PtrFromString("LIBERTY QUICK CAPTURE   ·   Enter to add task   ·   /room   ·   Esc to close")
			hdr := rect{18, 12, 562, 34}
			procDrawTextW.Call(hdc, uintptr(unsafe.Pointer(hint)), ^uintptr(0), uintptr(unsafe.Pointer(&hdr)), dtSingleLine|dtVCenter)
			procEndPaint.Call(hwnd, uintptr(unsafe.Pointer(&ps)))
			return 0
		case wmCtlColorEdit:
			procSetTextColor.Call(wParam, 0x00FAFAFA) // bright off-white text
			procSetBkColor.Call(wParam, 0x00262222)
			return dlg.editBrush
		case wmActivate:
			if uint32(wParam&0xFFFF) == waInactive {
				procDestroyWindow.Call(hwnd)
				return 0
			}
		case wmKeyDown:
			if wParam == vkEscape {
				dlg.submitted = false
				procDestroyWindow.Call(hwnd)
				return 0
			}
		case wmClose:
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
