// Command liberty-guard is the offline-proof Windows Lockdown enforcement service.
// Pure Go (CGO_ENABLED=0) with ZERO network, HTTP, or LLM imports.
package main

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"liberty/desktop/cmd/liberty-guard/internal/enforce"
	"liberty/desktop/cmd/liberty-guard/internal/gauntlet"
	"liberty/desktop/cmd/liberty-guard/internal/snapshot"
	"liberty/desktop/cmd/liberty-guard/internal/warden"
)

type systemClock struct {
	start time.Time
}

func newSystemClock() systemClock {
	return systemClock{start: time.Now()}
}

func (c systemClock) Mono() gauntlet.Mono      { return gauntlet.Mono(time.Since(c.start)) }
func (c systemClock) Elapsed() time.Duration   { return time.Since(c.start) }
func (c systemClock) Wall() time.Time          { return time.Now().UTC() }

type fileHighWater struct {
	path string
}

func (f fileHighWater) Get() (uint64, bool, error) {
	raw, err := os.ReadFile(f.path)
	if os.IsNotExist(err) {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, err
	}
	v, err := strconv.ParseUint(strings.TrimSpace(string(raw)), 10, 64)
	if err != nil {
		return 0, true, err
	}
	return v, true, nil
}

func (f fileHighWater) Set(seq uint64) error {
	if err := os.MkdirAll(filepath.Dir(f.path), 0o700); err != nil {
		return err
	}
	tmp := f.path + ".tmp"
	if err := os.WriteFile(tmp, []byte(strconv.FormatUint(seq, 10)), 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, f.path)
}

func loadOrCreateKey(path string) (ed25519.PrivateKey, error) {
	raw, err := os.ReadFile(path)
	if err == nil && len(raw) == ed25519.PrivateKeySize {
		return ed25519.PrivateKey(raw), nil
	}
	if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, err
	}
	if err := os.WriteFile(path, priv, 0o600); err != nil {
		return nil, err
	}
	return priv, nil
}

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: liberty-guard <status|version>")
		os.Exit(2)
	}
	switch os.Args[1] {
	case "version":
		fmt.Println("liberty-guard 0.1.0 (pure-go, zero-net)")
	case "status":
		dir := os.Getenv("LIBERTY_GUARD_DIR")
		if dir == "" {
			dir = filepath.Join(os.TempDir(), "liberty-guard")
		}
		priv, err := loadOrCreateKey(filepath.Join(dir, "guard.key"))
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		clk := newSystemClock()
		store := snapshot.NewStore(dir, priv, fileHighWater{path: filepath.Join(dir, "highwater")}, clk.Wall)
		journal := enforce.NewFileJournal(filepath.Join(dir, "journal.json"))
		w, err := warden.New(context.Background(), store, journal, nil, clk)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		st, err := w.Bound("standard").Status(context.Background())
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		enc, _ := json.MarshalIndent(st, "", "  ")
		fmt.Println(string(enc))
	default:
		fmt.Fprintf(os.Stderr, "unknown command %q\n", os.Args[1])
		os.Exit(2)
	}
}
