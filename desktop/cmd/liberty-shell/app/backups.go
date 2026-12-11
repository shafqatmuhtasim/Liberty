package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"time"
)

const (
	backupCheckEvery = 3 * time.Hour
	backupsKept      = 30
)

var backupName = regexp.MustCompile(`^liberty-\d{4}-\d{2}-\d{2}\.tar\.age$`)

func backupDir() string {
	return filepath.Join(filepath.Dir(libertyLogDir()), "backups")
}

// keepBackupCopies downloads each new encrypted nightly backup from a remote server, so losing the
// server never loses the data. The files stay encrypted; the key to open them is backup-key.txt.
func keepBackupCopies(ctx context.Context, serverURL, token string, logf func(string, ...any)) {
	timer := time.NewTimer(2 * time.Minute)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		if name, err := fetchLatestBackup(ctx, serverURL, token); err != nil {
			logf("backup copy: %v", err)
		} else if name != "" {
			logf("backup copy: saved %s", name)
		}
		timer.Reset(backupCheckEvery)
	}
}

func fetchLatestBackup(ctx context.Context, serverURL, token string) (string, error) {
	client := &http.Client{Timeout: 5 * time.Minute}
	get := func(path string) (*http.Response, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, serverURL+path, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("x-liberty-device", "pc-windows")
		if token != "" {
			req.Header.Set("authorization", "Bearer "+token)
		}
		return client.Do(req)
	}

	resp, err := get("/api/v1/backups")
	if err != nil {
		return "", err
	}
	var list struct {
		Latest *string `json:"latest"`
	}
	err = json.NewDecoder(resp.Body).Decode(&list)
	_ = resp.Body.Close()
	if err != nil {
		return "", fmt.Errorf("list: %w", err)
	}
	if list.Latest == nil || !backupName.MatchString(*list.Latest) {
		return "", nil
	}
	name := *list.Latest
	dir := backupDir()
	dest := filepath.Join(dir, name)
	if _, err := os.Stat(dest); err == nil {
		return "", nil
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}

	resp, err = get("/api/v1/backups/" + name)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("download %s: HTTP %d", name, resp.StatusCode)
	}
	part := dest + ".part"
	f, err := os.OpenFile(part, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return "", err
	}
	_, copyErr := io.Copy(f, resp.Body)
	closeErr := f.Close()
	if copyErr != nil || closeErr != nil {
		_ = os.Remove(part)
		return "", fmt.Errorf("download %s: %v %v", name, copyErr, closeErr)
	}
	if err := os.Rename(part, dest); err != nil {
		return "", err
	}
	pruneBackups(dir)
	return name, nil
}

func pruneBackups(dir string) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	var names []string
	for _, e := range entries {
		if backupName.MatchString(e.Name()) {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)
	for len(names) > backupsKept {
		_ = os.Remove(filepath.Join(dir, names[0]))
		names = names[1:]
	}
}
