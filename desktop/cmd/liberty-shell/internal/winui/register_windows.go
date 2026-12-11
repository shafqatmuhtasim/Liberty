//go:build windows

package winui

import (
	"fmt"
	"syscall"
	"unsafe"
)

var (
	procRegCreateKeyExW = advapi32.NewProc("RegCreateKeyExW")
	procRegDeleteKeyW   = advapi32.NewProc("RegDeleteKeyW")
)

const (
	keyAllAccess = 0xF003F
	regDWORD     = 4
)

// uninstallKeyPath is where Windows lists per-user apps in Settings > Apps, with their Uninstall button.
const uninstallKeyPath = `Software\Microsoft\Windows\CurrentVersion\Uninstall\Liberty`

// RegisterApp lists Liberty in Settings > Apps for this user, so it can be found and uninstalled like any other app.
func RegisterApp(exePath, rootDir, iconPath string) error {
	sub, _ := syscall.UTF16PtrFromString(uninstallKeyPath)
	var hKey uintptr
	r, _, _ := procRegCreateKeyExW.Call(hkeyCurrentUser, uintptr(unsafe.Pointer(sub)), 0, 0, 0, keyAllAccess, 0, uintptr(unsafe.Pointer(&hKey)), 0)
	if r != 0 {
		return fmt.Errorf("RegCreateKeyExW failed with code %d", r)
	}
	defer procRegCloseKey.Call(hKey)

	strings := []struct{ name, value string }{
		{"DisplayName", "Liberty"},
		{"Publisher", "Liberty"},
		{"DisplayIcon", iconPath},
		{"InstallLocation", rootDir},
		{"UninstallString", fmt.Sprintf(`"%s" --uninstall`, exePath)},
		{"QuietUninstallString", fmt.Sprintf(`"%s" --uninstall --quiet`, exePath)},
	}
	for _, each := range strings {
		if err := setString(hKey, each.name, each.value); err != nil {
			return err
		}
	}
	for _, name := range []string{"NoModify", "NoRepair"} {
		if err := setDWORD(hKey, name, 1); err != nil {
			return err
		}
	}
	return nil
}

// UnregisterApp removes Liberty from Settings > Apps. Missing is fine.
func UnregisterApp() error {
	sub, _ := syscall.UTF16PtrFromString(uninstallKeyPath)
	r, _, _ := procRegDeleteKeyW.Call(hkeyCurrentUser, uintptr(unsafe.Pointer(sub)))
	if r != 0 && r != 2 {
		return fmt.Errorf("RegDeleteKeyW failed with code %d", r)
	}
	return nil
}

func setString(hKey uintptr, name, value string) error {
	n, _ := syscall.UTF16PtrFromString(name)
	data, err := syscall.UTF16FromString(value)
	if err != nil {
		return err
	}
	r, _, _ := procRegSetValueExW.Call(hKey, uintptr(unsafe.Pointer(n)), 0, regSZ, uintptr(unsafe.Pointer(&data[0])), uintptr(len(data)*2))
	if r != 0 {
		return fmt.Errorf("RegSetValueExW %s failed with code %d", name, r)
	}
	return nil
}

func setDWORD(hKey uintptr, name string, value uint32) error {
	n, _ := syscall.UTF16PtrFromString(name)
	r, _, _ := procRegSetValueExW.Call(hKey, uintptr(unsafe.Pointer(n)), 0, regDWORD, uintptr(unsafe.Pointer(&value)), 4)
	if r != 0 {
		return fmt.Errorf("RegSetValueExW %s failed with code %d", name, r)
	}
	return nil
}

var (
	procSHGetKnownFolderPath = shell32.NewProc("SHGetKnownFolderPath")
	procCoTaskMemFree        = ole32.NewProc("CoTaskMemFree")

	folderDesktop  = guid{0xB4BFCC3A, 0xDB2C, 0x424C, [8]byte{0xB0, 0x29, 0x7F, 0xE9, 0x9A, 0x87, 0xC6, 0x41}}
	folderPrograms = guid{0xA77F5D77, 0x2E2B, 0x44C3, [8]byte{0xA6, 0xA2, 0xAB, 0xA6, 0x01, 0x05, 0x4A, 0x51}}
)

// knownFolder asks Windows where a shell folder really is, so a Desktop moved into OneDrive still gets the shortcut.
func knownFolder(id *guid) string {
	var p *uint16
	r, _, _ := procSHGetKnownFolderPath.Call(uintptr(unsafe.Pointer(id)), 0, 0, uintptr(unsafe.Pointer(&p)))
	if p != nil {
		defer procCoTaskMemFree.Call(uintptr(unsafe.Pointer(p)))
	}
	if r != 0 || p == nil {
		return ""
	}
	return syscall.UTF16ToString(unsafe.Slice(p, 32768))
}

func desktopFolder() string  { return knownFolder(&folderDesktop) }
func programsFolder() string { return knownFolder(&folderPrograms) }
