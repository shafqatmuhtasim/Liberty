package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestFetchLatestBackupSavesOnceAndPrunes(t *testing.T) {
	t.Setenv("LOCALAPPDATA", t.TempDir())
	downloads := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("authorization") != "Bearer tok" {
			http.Error(w, "no", http.StatusUnauthorized)
			return
		}
		switch r.URL.Path {
		case "/api/v1/backups":
			_, _ = w.Write([]byte(`{"latest":"liberty-2026-12-11.tar.age","count":1}`))
		case "/api/v1/backups/liberty-2026-12-11.tar.age":
			downloads++
			_, _ = w.Write([]byte("sealed"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	dir := backupDir()
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	for i := 1; i <= backupsKept; i++ {
		name := filepath.Join(dir, "liberty-2025-01-"+twoDigits(i)+".tar.age")
		if err := os.WriteFile(name, []byte("old"), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	name, err := fetchLatestBackup(context.Background(), srv.URL, "tok")
	if err != nil || name != "liberty-2026-12-11.tar.age" {
		t.Fatalf("first fetch = %q, %v", name, err)
	}
	data, err := os.ReadFile(filepath.Join(dir, name))
	if err != nil || string(data) != "sealed" {
		t.Fatalf("saved = %q, %v", data, err)
	}
	if _, err := os.Stat(filepath.Join(dir, "liberty-2025-01-01.tar.age")); !os.IsNotExist(err) {
		t.Fatalf("oldest copy should be pruned, stat err = %v", err)
	}

	name, err = fetchLatestBackup(context.Background(), srv.URL, "tok")
	if err != nil || name != "" || downloads != 1 {
		t.Fatalf("second fetch = %q, %v, downloads = %d", name, err, downloads)
	}
}

func twoDigits(n int) string {
	return string([]byte{byte('0' + n/10), byte('0' + n%10)})
}
