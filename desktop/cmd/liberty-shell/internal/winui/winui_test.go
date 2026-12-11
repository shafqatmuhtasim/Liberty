package winui

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestAppURLDeepLinks(t *testing.T) {
	if got := AppURL("http://127.0.0.1:4180/", "", false); got != "http://127.0.0.1:4180" {
		t.Fatalf("plain URL = %q", got)
	}
	if got := AppURL("http://127.0.0.1:4180", "lockdown", false); got != "http://127.0.0.1:4180?room=lockdown" {
		t.Fatalf("room URL = %q", got)
	}
	if got := AppURL("http://127.0.0.1:4180", "", true); got != "http://127.0.0.1:4180?spotlight=1" {
		t.Fatalf("spotlight URL = %q", got)
	}
}

func TestServerClientQuickCaptureAndLock(t *testing.T) {
	var capturedBody map[string]any
	var lockBody map[string]any
	var gotDevice, gotAuth string

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotDevice = r.Header.Get("X-Liberty-Device")
		gotAuth = r.Header.Get("Authorization")
		switch r.URL.Path {
		case "/api/v1/submit":
			_ = json.NewDecoder(r.Body).Decode(&capturedBody)
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"kind":"committed"}`))
		case "/api/v1/lockdown/tighten":
			_ = json.NewDecoder(r.Body).Decode(&lockBody)
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"result":"applied"}`))
		case "/api/v1/system":
			_, _ = w.Write([]byte(`{"ok":true,"lockdown":{"guardConnected":true},"agents":[{"agent":"claude","state":"working","summary":"Testing"}]}`))
		case "/api/v1/lockdown/status":
			until := time.Now().UTC().Add(45 * time.Minute).Format(time.RFC3339)
			_, _ = w.Write([]byte(`{"lock":{"state":"locked","preset":"focus","until":"` + until + `"}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	client := NewServerClient(srv.URL, "pc-win-test", "tok-123")

	taskID, err := client.QuickCaptureTask(context.Background(), "micro: Check Stripe webhook")
	if err != nil {
		t.Fatalf("QuickCaptureTask error: %v", err)
	}
	if len(taskID) != 36 {
		t.Fatalf("expected UUIDv4 task id, got %q", taskID)
	}
	if gotDevice != "pc-win-test" || gotAuth != "Bearer tok-123" {
		t.Fatalf("unexpected headers: device=%q auth=%q", gotDevice, gotAuth)
	}
	ops := capturedBody["ops"].([]any)
	first := ops[0].(map[string]any)
	fields := first["fields"].(map[string]any)
	if fields["title"] != "Check Stripe webhook" || fields["size"] != "micro" {
		t.Fatalf("unexpected captured task fields: %#v", fields)
	}

	if err := client.QuickLock(context.Background(), "focus", 90, "Tray test"); err != nil {
		t.Fatalf("QuickLock error: %v", err)
	}
	edits := lockBody["edits"].([]any)
	edit0 := edits[0].(map[string]any)
	if edit0["edit"] != "lock.start" || edit0["preset"] != "focus" {
		t.Fatalf("unexpected lock edit: %#v", edit0)
	}

	sum, err := client.Status(context.Background())
	if err != nil {
		t.Fatalf("Status error: %v", err)
	}
	if !sum.OK || !sum.Locked || sum.LockPreset != "focus" || !sum.GuardLive || len(sum.Agents) != 1 {
		t.Fatalf("unexpected status summary: %+v", sum)
	}
	if !strings.Contains(NewUUIDv4(), "-") {
		t.Fatalf("UUIDv4 malformed")
	}
}

func TestCreateShortcutNativeCOM(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("windows only")
	}
	dir := t.TempDir()
	lnk := filepath.Join(dir, "LibertyTest.lnk")
	target := filepath.Join(os.Getenv("SystemRoot"), "System32", "notepad.exe")
	if err := CreateShortcut(lnk, target, "--background", dir, target, "Liberty Personal OS"); err != nil {
		t.Fatalf("CreateShortcut failed: %v", err)
	}
	raw, err := os.ReadFile(lnk)
	if err != nil {
		t.Fatalf("read .lnk failed: %v", err)
	}
	// Windows Shell Link (.lnk) binary header always begins with HeaderSize = 0x0000004C.
	if len(raw) < 76 || raw[0] != 0x4C || raw[1] != 0x00 || raw[2] != 0x00 || raw[3] != 0x00 {
		t.Fatalf("invalid .lnk header: len=%d magic=%x", len(raw), raw[:min(4, len(raw))])
	}
}

func TestPlanInstall(t *testing.T) {
	exe := `E:\Liberty\Liberty.exe`
	cases := []struct {
		name string
		meta InstallMeta
		want InstallStep
	}{
		{"first launch", InstallMeta{}, InstallFull},
		{"launched before this change", InstallMeta{RootDir: `E:\Liberty`, ExePath: exe}, InstallFull},
		{"installed from this file", InstallMeta{ExePath: exe, Installed: true}, InstallNothing},
		{"same file, other case", InstallMeta{ExePath: `e:\liberty\LIBERTY.EXE`, Installed: true}, InstallNothing},
		{"moved", InstallMeta{ExePath: `D:\Old\Liberty.exe`, Installed: true}, InstallRepoint},
	}
	for _, c := range cases {
		if got := PlanInstall(c.meta, exe); got != c.want {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
	}
}
