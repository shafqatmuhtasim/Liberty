// Package enforce implements level-triggered, crash-safe enforcers and pre-mutation journaling.
// Pure Go, zero network imports.
package enforce

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"liberty/desktop/cmd/liberty-guard/internal/ratchet"
	"liberty/desktop/guardapi"
)

const (
	HostsMarkerStart = "# liberty-guard:start"
	HostsMarkerEnd   = "# liberty-guard:end"
)

type Lease struct {
	Seq   uint64
	Until time.Time
}

// Enforcer has one verb: Converge. Install, update, repair, expiry, crash recovery,
// and uninstall are all Converge with a different `want`.
type Enforcer interface {
	Name() string
	Converge(ctx context.Context, want ratchet.Blockset, lease Lease) (guardapi.Health, error)
}

// Journal records prior machine state BEFORE any mutation so a crash mid-apply is reversible.
type Journal interface {
	Intend(enforcer, key string, prior []byte) error
	Owned(enforcer string) (map[string][]byte, error)
	Forget(enforcer, key string) error
	AllOwned() (map[string]map[string][]byte, error)
}

// FileJournal persists journal entries atomically (temp -> fsync -> rename) as JSON.
type FileJournal struct {
	mu   sync.Mutex
	path string
}

func NewFileJournal(path string) *FileJournal {
	return &FileJournal{path: path}
}

func (j *FileJournal) Intend(enforcer, key string, prior []byte) error {
	j.mu.Lock()
	defer j.mu.Unlock()
	data, err := j.loadLocked()
	if err != nil {
		return err
	}
	if data[enforcer] == nil {
		data[enforcer] = map[string][]byte{}
	}
	// Preserve the original pre-Liberty value if already recorded.
	if _, exists := data[enforcer][key]; !exists {
		cp := make([]byte, len(prior))
		copy(cp, prior)
		data[enforcer][key] = cp
	}
	return j.saveLocked(data)
}

func (j *FileJournal) Owned(enforcer string) (map[string][]byte, error) {
	j.mu.Lock()
	defer j.mu.Unlock()
	data, err := j.loadLocked()
	if err != nil {
		return nil, err
	}
	out := make(map[string][]byte, len(data[enforcer]))
	for k, v := range data[enforcer] {
		cp := make([]byte, len(v))
		copy(cp, v)
		out[k] = cp
	}
	return out, nil
}

func (j *FileJournal) Forget(enforcer, key string) error {
	j.mu.Lock()
	defer j.mu.Unlock()
	data, err := j.loadLocked()
	if err != nil {
		return err
	}
	if data[enforcer] != nil {
		delete(data[enforcer], key)
		if len(data[enforcer]) == 0 {
			delete(data, enforcer)
		}
	}
	return j.saveLocked(data)
}

func (j *FileJournal) AllOwned() (map[string]map[string][]byte, error) {
	j.mu.Lock()
	defer j.mu.Unlock()
	data, err := j.loadLocked()
	if err != nil {
		return nil, err
	}
	out := make(map[string]map[string][]byte, len(data))
	for enf, entries := range data {
		if len(entries) == 0 {
			continue
		}
		m := make(map[string][]byte, len(entries))
		for k, v := range entries {
			cp := make([]byte, len(v))
			copy(cp, v)
			m[k] = cp
		}
		out[enf] = m
	}
	return out, nil
}

func (j *FileJournal) loadLocked() (map[string]map[string][]byte, error) {
	raw, err := os.ReadFile(j.path)
	if errors.Is(err, os.ErrNotExist) {
		return map[string]map[string][]byte{}, nil
	}
	if err != nil {
		return nil, err
	}
	if len(bytes.TrimSpace(raw)) == 0 {
		return map[string]map[string][]byte{}, nil
	}
	var data map[string]map[string][]byte
	if err := json.Unmarshal(raw, &data); err != nil {
		return nil, fmt.Errorf("enforce: decode journal: %w", err)
	}
	if data == nil {
		data = map[string]map[string][]byte{}
	}
	return data, nil
}

func (j *FileJournal) saveLocked(data map[string]map[string][]byte) error {
	if err := os.MkdirAll(filepath.Dir(j.path), 0o700); err != nil {
		return err
	}
	raw, err := json.Marshal(data)
	if err != nil {
		return err
	}
	tmp := j.path + ".tmp"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	if _, err := f.Write(raw); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	return os.Rename(tmp, j.path)
}

// Reconcile converges every enforcer independently. One failing enforcer is reported
// unhealthy while all other enforcers still converge.
func Reconcile(ctx context.Context, s ratchet.State, now time.Time, all []Enforcer) []guardapi.Health {
	var want ratchet.Blockset
	var lease Lease
	lease.Seq = s.Seq
	if s.Active != nil && now.Before(s.Active.Until) {
		want = s.Active.Blocks.Clone()
		lease.Until = s.Active.Until
	}
	return ReconcileWant(ctx, want, lease, all)
}

// ReconcileWant converges every enforcer to an explicit desired Blockset.
func ReconcileWant(ctx context.Context, want ratchet.Blockset, lease Lease, all []Enforcer) []guardapi.Health {
	out := make([]guardapi.Health, 0, len(all))
	for _, enf := range all {
		h, err := enf.Converge(ctx, want, lease)
		if err != nil {
			out = append(out, guardapi.Health{
				Name:    enf.Name(),
				Healthy: false,
				Detail:  err.Error(),
			})
			continue
		}
		if h.Name == "" {
			h.Name = enf.Name()
		}
		out = append(out, h)
	}
	return out
}

// HostsEnforcer manages ONLY the marked `# liberty-guard:start` .. `# liberty-guard:end`
// region inside a hosts file, leaving all pre-existing user entries untouched.
type HostsEnforcer struct {
	Path     string
	Journal  Journal
	FlushDNS func(ctx context.Context) error
}

func (h *HostsEnforcer) Name() string { return "hosts" }

func (h *HostsEnforcer) Converge(ctx context.Context, want ratchet.Blockset, _ Lease) (guardapi.Health, error) {
	if err := ctx.Err(); err != nil {
		return guardapi.Health{Name: h.Name(), Healthy: false, Detail: err.Error()}, err
	}

	raw, err := os.ReadFile(h.Path)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return guardapi.Health{Name: h.Name(), Healthy: false, Detail: err.Error()}, err
	}

	effective := effectiveDomains(want.Domains, want.AllowDomains)
	base := stripMarkedRegion(string(raw))

	var desired string
	if len(effective) == 0 {
		desired = base
	} else {
		var b strings.Builder
		b.WriteString(base)
		if len(base) > 0 && !strings.HasSuffix(base, "\n") {
			b.WriteByte('\n')
		}
		b.WriteString(HostsMarkerStart)
		b.WriteByte('\n')
		for _, d := range effective {
			b.WriteString("0.0.0.0 ")
			b.WriteString(d)
			b.WriteByte('\n')
			b.WriteString(":: ")
			b.WriteString(d)
			b.WriteByte('\n')
		}
		b.WriteString(HostsMarkerEnd)
		b.WriteByte('\n')
		desired = b.String()
	}

	if string(raw) != desired {
		if len(effective) > 0 && h.Journal != nil {
			if err := h.Journal.Intend(h.Name(), h.Path, raw); err != nil {
				return guardapi.Health{Name: h.Name(), Healthy: false, Detail: err.Error()}, err
			}
		}
		if err := atomicWriteFile(h.Path, []byte(desired), 0o644); err != nil {
			return guardapi.Health{Name: h.Name(), Healthy: false, Detail: err.Error()}, err
		}
		if h.FlushDNS != nil {
			if err := h.FlushDNS(ctx); err != nil {
				return guardapi.Health{Name: h.Name(), Healthy: false, Detail: err.Error()}, err
			}
		}
	}

	if len(effective) == 0 && h.Journal != nil {
		if err := h.Journal.Forget(h.Name(), h.Path); err != nil {
			return guardapi.Health{Name: h.Name(), Healthy: false, Detail: err.Error()}, err
		}
	}

	return guardapi.Health{Name: h.Name(), Healthy: true}, nil
}

func effectiveDomains(blocked, allowed []string) []string {
	allowSet := make(map[string]struct{}, len(allowed)*2)
	for _, a := range allowed {
		n := normalizeDomain(a)
		if n == "" {
			continue
		}
		allowSet[n] = struct{}{}
		allowSet[strings.TrimPrefix(n, "www.")] = struct{}{}
	}

	seen := make(map[string]struct{}, len(blocked)*2)
	out := make([]string, 0, len(blocked)*2)
	add := func(d string) {
		if d == "" {
			return
		}
		if _, isAllowed := allowSet[d]; isAllowed {
			return
		}
		if _, isAllowed := allowSet[strings.TrimPrefix(d, "www.")]; isAllowed {
			return
		}
		if _, ok := seen[d]; ok {
			return
		}
		seen[d] = struct{}{}
		out = append(out, d)
	}

	for _, raw := range blocked {
		d := normalizeDomain(raw)
		if d == "" {
			continue
		}
		add(d)
		if !strings.HasPrefix(d, "www.") {
			add("www." + d)
		}
	}
	slices.Sort(out)
	return out
}

func normalizeDomain(raw string) string {
	d := strings.ToLower(strings.TrimSpace(raw))
	d = strings.TrimPrefix(d, "https://")
	d = strings.TrimPrefix(d, "http://")
	if idx := strings.IndexByte(d, '/'); idx >= 0 {
		d = d[:idx]
	}
	d = strings.TrimSuffix(d, ".")
	if d == "" || strings.ContainsAny(d, " \t\r\n") {
		return ""
	}
	return d
}

func stripMarkedRegion(content string) string {
	lines := strings.Split(strings.ReplaceAll(content, "\r\n", "\n"), "\n")
	out := make([]string, 0, len(lines))
	inRegion := false
	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if trimmed == HostsMarkerStart {
			inRegion = true
			continue
		}
		if trimmed == HostsMarkerEnd {
			inRegion = false
			continue
		}
		if !inRegion {
			out = append(out, line)
		}
	}
	res := strings.Join(out, "\n")
	if content == "" {
		return ""
	}
	return res
}

func atomicWriteFile(path string, data []byte, perm os.FileMode) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	tmp := path + ".tmp"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, perm)
	if err != nil {
		return err
	}
	if _, err := f.Write(data); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

var protectedBasenames = map[string]struct{}{
	"liberty-guard.exe": {},
	"liberty-shell.exe": {},
	"liberty-hook.exe":  {},
	"explorer.exe":      {},
	"svchost.exe":       {},
	"csrss.exe":         {},
	"lsass.exe":         {},
	"wininit.exe":       {},
	"services.exe":      {},
	"smss.exe":          {},
}

// IsProtectedSystemBinary unconditionally prevents blocking critical Windows or Liberty executables.
func IsProtectedSystemBinary(fullPath string) bool {
	norm := normalizeWinPath(fullPath)
	if norm == "" {
		return true
	}
	if strings.Contains(norm, `\windows\system32\`) || strings.Contains(norm, `\windows\syswow64\`) {
		return true
	}
	base := norm
	if idx := strings.LastIndexByte(norm, '\\'); idx >= 0 {
		base = norm[idx+1:]
	}
	_, protected := protectedBasenames[base]
	return protected
}

// MatchesExecutable checks whether candidatePath matches a blocked executable by EXACT full path.
// Basename-only entries are ignored so dev javaw.exe (Minecraft plugin builds) is never accidentally blocked.
func MatchesExecutable(blockedPaths []string, candidatePath string) bool {
	cand := normalizeWinPath(candidatePath)
	if cand == "" || !isFullPath(cand) || IsProtectedSystemBinary(cand) {
		return false
	}
	for _, b := range blockedPaths {
		bn := normalizeWinPath(b)
		if !isFullPath(bn) || IsProtectedSystemBinary(bn) {
			continue
		}
		if bn == cand {
			return true
		}
	}
	return false
}

func normalizeWinPath(p string) string {
	s := strings.TrimSpace(strings.ReplaceAll(p, "/", `\`))
	if s == "" {
		return ""
	}
	// Clean repeated backslashes while preserving drive letter or UNC prefix.
	for strings.Contains(s, `\\`) && !strings.HasPrefix(s, `\\`) {
		s = strings.ReplaceAll(s, `\\`, `\`)
	}
	return strings.ToLower(s)
}

func isFullPath(norm string) bool {
	if len(norm) >= 3 && norm[0] >= 'a' && norm[0] <= 'z' && norm[1] == ':' && norm[2] == '\\' {
		return true
	}
	return strings.HasPrefix(norm, `\\`)
}

// MemoryEnforcer is the safe dry-run enforcer for development (`liberty-guard serve` without
// --enforce). It records what it WOULD block and always reports healthy, without touching the
// hosts file or needing Administrator rights.
type MemoryEnforcer struct {
	mu        sync.Mutex
	want      ratchet.Blockset
	lease     Lease
	converges int
}

func (m *MemoryEnforcer) Name() string { return "dry-run" }

func (m *MemoryEnforcer) Converge(ctx context.Context, want ratchet.Blockset, lease Lease) (guardapi.Health, error) {
	if err := ctx.Err(); err != nil {
		return guardapi.Health{}, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.want = want.Clone()
	m.lease = lease
	m.converges++
	domains := effectiveDomains(want.Domains, want.AllowDomains)
	return guardapi.Health{
		Name:    m.Name(),
		Healthy: true,
		Detail:  fmt.Sprintf("dry-run: would block %d domains and %d apps", len(domains), len(want.Executables)),
	}, nil
}

// Blocked returns the effective domains and executables from the last Converge.
func (m *MemoryEnforcer) Blocked() (domains, executables []string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return effectiveDomains(m.want.Domains, m.want.AllowDomains), append([]string(nil), m.want.Executables...)
}
