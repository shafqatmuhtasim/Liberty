// Package winui provides Liberty's native Windows OS layer (pure Go, CGO_ENABLED=0):
// standalone chromeless desktop window launcher, system tray indicator, global hotkey,
// and an instant native Quick Capture popup that posts straight to the Liberty server.
package winui

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// ServerClient talks to the local or remote Liberty HTTP API for quick actions from the tray and hotkey bar.
type ServerClient struct {
	BaseURL string
	Device  string
	Token   string
	HTTP    *http.Client
}

func NewServerClient(baseURL, device, token string) *ServerClient {
	return &ServerClient{
		BaseURL: strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		Device:  device,
		Token:   token,
		HTTP:    &http.Client{Timeout: 8 * time.Second},
	}
}

func (c *ServerClient) httpClient() *http.Client {
	if c.HTTP != nil {
		return c.HTTP
	}
	return &http.Client{Timeout: 8 * time.Second}
}

func (c *ServerClient) setHeaders(req *http.Request) {
	dev := c.Device
	if dev == "" {
		dev = "pc-windows"
	}
	req.Header.Set("X-Liberty-Device", dev)
	req.Header.Set("Accept", "application/json")
	if c.Token != "" {
		req.Header.Set("Authorization", "Bearer "+c.Token)
	}
}

// SystemSummary is the compact status slice rendered in the tray tooltip and context menu.
type SystemSummary struct {
	OK         bool
	Locked     bool
	LockPreset string
	LockUntil  time.Time
	GuardLive  bool
	Agents     []AgentInfo
}

type AgentInfo struct {
	Agent   string `json:"agent"`
	State   string `json:"state"`
	Summary string `json:"summary"`
}

// NewUUIDv4 generates a standards-compliant RFC 4122 UUIDv4 using crypto/rand.
func NewUUIDv4() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%08x-%04x-%04x-%04x-%012x",
		b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

// QuickCaptureTask creates a live task directly via POST /api/v1/submit in <50ms.
// If title starts with "micro:" or "m:", it creates a micro task for While-you-wait.
func (c *ServerClient) QuickCaptureTask(ctx context.Context, raw string) (string, error) {
	text := strings.TrimSpace(raw)
	if text == "" {
		return "", fmt.Errorf("winui: task text is empty")
	}
	size := "normal"
	lower := strings.ToLower(text)
	switch {
	case strings.HasPrefix(lower, "micro:"):
		size = "micro"
		text = strings.TrimSpace(text[len("micro:"):])
	case strings.HasPrefix(lower, "m:"):
		size = "micro"
		text = strings.TrimSpace(text[len("m:"):])
	}
	if text == "" {
		return "", fmt.Errorf("winui: task text is empty")
	}

	taskID := NewUUIDv4()
	payload := map[string]any{
		"commandId": NewUUIDv4(),
		"ops": []map[string]any{
			{
				"op":      "create",
				"id":      taskID,
				"kind":    "task",
				"spaceId": nil,
				"fields": map[string]any{
					"title":  text,
					"state":  "todo",
					"size":   size,
					"due":    nil,
					"parent": nil,
				},
			},
		},
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+"/api/v1/submit", bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	c.setHeaders(req)
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.httpClient().Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		snippet, _ := io.ReadAll(io.LimitReader(resp.Body, 256))
		return "", fmt.Errorf("submit HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(snippet)))
	}
	return taskID, nil
}

// QuickLock starts a monotone focus/writing/bedtime lock via POST /api/v1/lockdown/tighten.
func (c *ServerClient) QuickLock(ctx context.Context, preset string, minutes int, why string) error {
	if preset == "" {
		preset = "focus"
	}
	if minutes <= 0 {
		minutes = 90
	}
	if why == "" {
		why = fmt.Sprintf("Tray lock (%dm)", minutes)
	}
	until := time.Now().UTC().Add(time.Duration(minutes) * time.Minute).Format(time.RFC3339)
	payload := map[string]any{
		"edits": []map[string]any{
			{
				"edit":   "lock.start",
				"preset": preset,
				"until":  until,
				"why":    why,
			},
		},
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+"/api/v1/lockdown/tighten", bytes.NewReader(body))
	if err != nil {
		return err
	}
	c.setHeaders(req)
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.httpClient().Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		snippet, _ := io.ReadAll(io.LimitReader(resp.Body, 256))
		return fmt.Errorf("tighten HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(snippet)))
	}
	return nil
}

// Status queries /api/v1/system and /api/v1/lockdown/status for live tray state.
func (c *ServerClient) Status(ctx context.Context) (SystemSummary, error) {
	var out SystemSummary

	reqSys, err := http.NewRequestWithContext(ctx, http.MethodGet, c.BaseURL+"/api/v1/system", nil)
	if err != nil {
		return out, err
	}
	c.setHeaders(reqSys)
	respSys, err := c.httpClient().Do(reqSys)
	if err != nil {
		return out, err
	}
	defer respSys.Body.Close()
	if respSys.StatusCode == http.StatusOK {
		var sys struct {
			OK       bool `json:"ok"`
			Lockdown struct {
				GuardConnected bool `json:"guardConnected"`
			} `json:"lockdown"`
			Agents []AgentInfo `json:"agents"`
		}
		if err := json.NewDecoder(io.LimitReader(respSys.Body, 1<<20)).Decode(&sys); err == nil {
			out.OK = sys.OK
			out.GuardLive = sys.Lockdown.GuardConnected
			out.Agents = sys.Agents
		}
	}

	reqLock, err := http.NewRequestWithContext(ctx, http.MethodGet, c.BaseURL+"/api/v1/lockdown/status", nil)
	if err != nil {
		return out, nil
	}
	c.setHeaders(reqLock)
	respLock, err := c.httpClient().Do(reqLock)
	if err != nil {
		return out, nil
	}
	defer respLock.Body.Close()
	if respLock.StatusCode == http.StatusOK {
		var lock struct {
			Lock struct {
				State  string `json:"state"`
				Preset string `json:"preset"`
				Until  string `json:"until"`
			} `json:"lock"`
		}
		if err := json.NewDecoder(io.LimitReader(respLock.Body, 1<<20)).Decode(&lock); err == nil {
			if lock.Lock.State == "locked" {
				out.Locked = true
				out.LockPreset = lock.Lock.Preset
				if t, perr := time.Parse(time.RFC3339, lock.Lock.Until); perr == nil {
					out.LockUntil = t
				}
			}
		}
	}
	return out, nil
}
