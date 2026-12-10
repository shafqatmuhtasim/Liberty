//go:build windows

package winui

import (
	"fmt"
	"path/filepath"
	"runtime"
	"syscall"
	"unsafe"
)

var (
	advapi32 = syscall.NewLazyDLL("advapi32.dll")
	ole32    = syscall.NewLazyDLL("ole32.dll")

	procLoadImageW      = user32.NewProc("LoadImageW")
	procMessageBoxW     = user32.NewProc("MessageBoxW")
	procShellExecuteW   = shell32.NewProc("ShellExecuteW")
	procCreateMutexW    = kernel32.NewProc("CreateMutexW")
	procCloseHandle     = kernel32.NewProc("CloseHandle")
	procRegOpenKeyExW   = advapi32.NewProc("RegOpenKeyExW")
	procRegQueryValueEx = advapi32.NewProc("RegQueryValueExW")
	procRegSetValueExW  = advapi32.NewProc("RegSetValueExW")
	procRegDeleteValueW = advapi32.NewProc("RegDeleteValueW")
	procRegCloseKey     = advapi32.NewProc("RegCloseKey")
	procCoInitializeEx  = ole32.NewProc("CoInitializeEx")
	procCoUninitialize  = ole32.NewProc("CoUninitialize")
	procCoCreateInst    = ole32.NewProc("CoCreateInstance")
)

const (
	imageIcon          = 1
	lrDefaultColor     = 0x0000
	mbOk               = 0x00000000
	mbIconError        = 0x00000010
	mbIconInfo         = 0x00000040
	swHide             = 0
	errorAlreadyExists = 183

	hkeyCurrentUser = uintptr(0x80000001)
	keyQueryValue   = 0x0001
	keySetValue     = 0x0002
	regSZ           = 1

	coinitApartmentThreaded = 0x2
	clsctxInprocServer      = 0x1
)

const runKeyPath = `Software\Microsoft\Windows\CurrentVersion\Run`
const runValueName = "Liberty"

type guid struct {
	data1 uint32
	data2 uint16
	data3 uint16
	data4 [8]byte
}

var (
	clsidShellLink = guid{0x00021401, 0x0000, 0x0000, [8]byte{0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46}}
	iidIShellLinkW = guid{0x000214F9, 0x0000, 0x0000, [8]byte{0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46}}
	iidIPersistFil = guid{0x0000010B, 0x0000, 0x0000, [8]byte{0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46}}
)

type comObj struct {
	vtbl *uintptr
}

func vtblFn(obj uintptr, slot uintptr) uintptr {
	vtbl := *(*uintptr)(unsafe.Pointer(obj))
	return *(*uintptr)(unsafe.Pointer(vtbl + slot*unsafe.Sizeof(uintptr(0))))
}

// LoadAppIcon loads the embedded executable icon resource (ID 1) at the requested square size.
// Returns 0 if the binary does not have an embedded .syso icon resource.
func LoadAppIcon(size int) uintptr {
	hInst, _, _ := procGetModuleHandleW.Call(0)
	hIcon, _, _ := procLoadImageW.Call(hInst, 1, imageIcon, uintptr(size), uintptr(size), lrDefaultColor)
	return hIcon
}

// AcquireSingleInstance creates a named Windows mutex. Returns alreadyRunning=true when another
// instance holds the mutex, along with the handle (which the caller should release on exit).
func AcquireSingleInstance(name string) (handle uintptr, alreadyRunning bool, err error) {
	p, err := syscall.UTF16PtrFromString(name)
	if err != nil {
		return 0, false, err
	}
	h, _, lastErr := procCreateMutexW.Call(0, 0, uintptr(unsafe.Pointer(p)))
	if h == 0 {
		return 0, false, fmt.Errorf("CreateMutexW: %w", lastErr)
	}
	if errno, ok := lastErr.(syscall.Errno); ok && errno == errorAlreadyExists {
		procCloseHandle.Call(h)
		return 0, true, nil
	}
	return h, false, nil
}

// ReleaseHandle closes a Win32 kernel handle.
func ReleaseHandle(h uintptr) {
	if h != 0 {
		procCloseHandle.Call(h)
	}
}

// ShowErrorDialog displays a native Windows modal error dialog (used only when headless startup fails).
func ShowErrorDialog(title, message string) {
	t, _ := syscall.UTF16PtrFromString(title)
	m, _ := syscall.UTF16PtrFromString(message)
	procMessageBoxW.Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), mbOk|mbIconError)
}

// ShowInfoDialog displays a native Windows modal info dialog.
func ShowInfoDialog(title, message string) {
	t, _ := syscall.UTF16PtrFromString(title)
	m, _ := syscall.UTF16PtrFromString(message)
	procMessageBoxW.Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), mbOk|mbIconInfo)
}

// ElevateRun invokes Windows UAC ("runas") natively via ShellExecuteW with zero PowerShell.
func ElevateRun(exePath, args, workDir string) error {
	verb, _ := syscall.UTF16PtrFromString("runas")
	file, err := syscall.UTF16PtrFromString(exePath)
	if err != nil {
		return err
	}
	params, err := syscall.UTF16PtrFromString(args)
	if err != nil {
		return err
	}
	dir, err := syscall.UTF16PtrFromString(workDir)
	if err != nil {
		return err
	}
	r, _, callErr := procShellExecuteW.Call(
		0,
		uintptr(unsafe.Pointer(verb)),
		uintptr(unsafe.Pointer(file)),
		uintptr(unsafe.Pointer(params)),
		uintptr(unsafe.Pointer(dir)),
		swHide,
	)
	if r <= 32 {
		return fmt.Errorf("UAC elevation declined or failed (code %d): %w", r, callErr)
	}
	return nil
}

// IsAutoStartEnabled reports whether Liberty is registered in HKCU\...\Run.
func IsAutoStartEnabled() bool {
	sub, _ := syscall.UTF16PtrFromString(runKeyPath)
	val, _ := syscall.UTF16PtrFromString(runValueName)
	var hKey uintptr
	r, _, _ := procRegOpenKeyExW.Call(hkeyCurrentUser, uintptr(unsafe.Pointer(sub)), 0, keyQueryValue, uintptr(unsafe.Pointer(&hKey)))
	if r != 0 {
		return false
	}
	defer procRegCloseKey.Call(hKey)
	var typ, size uint32
	r, _, _ = procRegQueryValueEx.Call(hKey, uintptr(unsafe.Pointer(val)), 0, uintptr(unsafe.Pointer(&typ)), 0, uintptr(unsafe.Pointer(&size)))
	return r == 0 && size > 0
}

// SetAutoStart toggles Liberty auto-start at Windows login via native Win32 Registry APIs.
func SetAutoStart(enabled bool, exePath string) error {
	sub, _ := syscall.UTF16PtrFromString(runKeyPath)
	val, _ := syscall.UTF16PtrFromString(runValueName)
	var hKey uintptr
	r, _, _ := procRegOpenKeyExW.Call(hkeyCurrentUser, uintptr(unsafe.Pointer(sub)), 0, keySetValue, uintptr(unsafe.Pointer(&hKey)))
	if r != 0 {
		return fmt.Errorf("RegOpenKeyExW failed with code %d", r)
	}
	defer procRegCloseKey.Call(hKey)

	if !enabled {
		r, _, _ = procRegDeleteValueW.Call(hKey, uintptr(unsafe.Pointer(val)))
		// ERROR_FILE_NOT_FOUND (2) is fine when disabling.
		if r != 0 && r != 2 {
			return fmt.Errorf("RegDeleteValueW failed with code %d", r)
		}
		return nil
	}

	abs, err := filepath.Abs(exePath)
	if err != nil {
		abs = exePath
	}
	cmd := fmt.Sprintf(`"%s" --background`, abs)
	utf16, err := syscall.UTF16FromString(cmd)
	if err != nil {
		return err
	}
	byteLen := uint32(len(utf16) * 2)
	r, _, _ = procRegSetValueExW.Call(
		hKey,
		uintptr(unsafe.Pointer(val)),
		0,
		regSZ,
		uintptr(unsafe.Pointer(&utf16[0])),
		uintptr(byteLen),
	)
	if r != 0 {
		return fmt.Errorf("RegSetValueExW failed with code %d", r)
	}
	return nil
}

// CreateShortcut creates a standard Windows .lnk shortcut using pure Win32 COM (IShellLinkW + IPersistFile).
// Zero PowerShell, zero VBScript, zero child processes.
func CreateShortcut(lnkPath, targetPath, args, workDir, iconPath, description string) error {
	errCh := make(chan error, 1)
	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()

		hr, _, _ := procCoInitializeEx.Call(0, coinitApartmentThreaded)
		// S_OK (0) or S_FALSE (1) means we must call CoUninitialize; RPC_E_CHANGED_MODE (0x80010106) means already initialized.
		if hr == 0 || hr == 1 {
			defer procCoUninitialize.Call()
		}

		var sl uintptr
		hr, _, _ = procCoCreateInst.Call(
			uintptr(unsafe.Pointer(&clsidShellLink)),
			0,
			clsctxInprocServer,
			uintptr(unsafe.Pointer(&iidIShellLinkW)),
			uintptr(unsafe.Pointer(&sl)),
		)
		if int32(hr) < 0 || sl == 0 {
			errCh <- fmt.Errorf("CoCreateInstance(IShellLinkW) failed: 0x%x", uint32(hr))
			return
		}
		defer syscall.SyscallN(vtblFn(sl, 2), sl) // Release

		callStr := func(slot uintptr, s string) error {
			p, err := syscall.UTF16PtrFromString(s)
			if err != nil {
				return err
			}
			r, _, _ := syscall.SyscallN(vtblFn(sl, slot), sl, uintptr(unsafe.Pointer(p)))
			if int32(r) < 0 {
				return fmt.Errorf("IShellLinkW slot %d failed: 0x%x", slot, uint32(r))
			}
			return nil
		}

		if err := callStr(20, targetPath); err != nil { // SetPath
			errCh <- err
			return
		}
		if args != "" {
			if err := callStr(11, args); err != nil { // SetArguments
				errCh <- err
				return
			}
		}
		if workDir != "" {
			if err := callStr(9, workDir); err != nil { // SetWorkingDirectory
				errCh <- err
				return
			}
		}
		if description != "" {
			if err := callStr(7, description); err != nil { // SetDescription
				errCh <- err
				return
			}
		}
		if iconPath != "" {
			p, err := syscall.UTF16PtrFromString(iconPath)
			if err != nil {
				errCh <- err
				return
			}
			r, _, _ := syscall.SyscallN(vtblFn(sl, 17), sl, uintptr(unsafe.Pointer(p)), 0) // SetIconLocation
			if int32(r) < 0 {
				errCh <- fmt.Errorf("IShellLinkW.SetIconLocation failed: 0x%x", uint32(r))
				return
			}
		}

		var pf uintptr
		r, _, _ := syscall.SyscallN(vtblFn(sl, 0), sl, uintptr(unsafe.Pointer(&iidIPersistFil)), uintptr(unsafe.Pointer(&pf))) // QueryInterface
		if int32(r) < 0 || pf == 0 {
			errCh <- fmt.Errorf("QueryInterface(IPersistFile) failed: 0x%x", uint32(r))
			return
		}
		defer syscall.SyscallN(vtblFn(pf, 2), pf) // Release

		pLnk, err := syscall.UTF16PtrFromString(lnkPath)
		if err != nil {
			errCh <- err
			return
		}
		r, _, _ = syscall.SyscallN(vtblFn(pf, 6), pf, uintptr(unsafe.Pointer(pLnk)), 1) // Save(lnkPath, TRUE)
		if int32(r) < 0 {
			errCh <- fmt.Errorf("IPersistFile.Save(%s) failed: 0x%x", lnkPath, uint32(r))
			return
		}
		errCh <- nil
	}()
	return <-errCh
}
