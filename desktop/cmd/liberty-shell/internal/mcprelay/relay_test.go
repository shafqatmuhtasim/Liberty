package mcprelay_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"liberty/desktop/cmd/liberty-shell/internal/mcprelay"
)

func TestMcpRelay_InitializeListAndCallWithBearerToken(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer secret-turn-token" {
			http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
			return
		}
		var req map[string]any
		_ = json.NewDecoder(r.Body).Decode(&req)
		_ = json.NewEncoder(w).Encode(map[string]string{"text": "ok:" + req["name"].(string)})
	}))
	defer srv.Close()

	stdin := strings.NewReader(strings.Join([]string{
		`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}`,
		`{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}`,
		`{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"ls","arguments":{"path":"/spaces"}}}`,
	}, "\n") + "\n")

	var stdout bytes.Buffer
	tools := []mcprelay.ToolDef{{Name: "ls", Description: "List", InputSchema: json.RawMessage(`{"type":"object"}`)}}
	if err := mcprelay.Run(context.Background(), stdin, &stdout, srv.URL, "secret-turn-token", tools, srv.Client()); err != nil {
		t.Fatal(err)
	}

	lines := strings.Split(strings.TrimSpace(stdout.String()), "\n")
	if len(lines) != 3 {
		t.Fatalf("expected 3 JSON-RPC responses, got %d:\n%s", len(lines), stdout.String())
	}
	if !strings.Contains(lines[2], "ok:ls") {
		t.Fatalf("expected tools/call to return ok:ls, got %s", lines[2])
	}
}
