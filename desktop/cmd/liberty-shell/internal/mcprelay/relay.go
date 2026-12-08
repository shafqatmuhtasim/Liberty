// Package mcprelay implements the pure-Go stdio MCP server (`liberty-shell mcp-relay`)
// required by Spike 1 (`agy acp 1.5.24` does not advertise HTTP MCP).
package mcprelay

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

type ToolDef struct {
	Name        string          `json:"name"`
	Description string          `json:"description"`
	InputSchema json.RawMessage `json:"inputSchema"`
}

type rpcRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      any             `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type rpcResponse struct {
	JSONRPC string    `json:"jsonrpc"`
	ID      any       `json:"id,omitempty"`
	Result  any       `json:"result,omitempty"`
	Error   *rpcError `json:"error,omitempty"`
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

// Run serves newline-delimited JSON-RPC 2.0 MCP requests on stdin/stdout, forwarding
// `tools/call` to the single-turn HTTP endpoint with a Bearer token.
func Run(ctx context.Context, stdin io.Reader, stdout io.Writer, endpoint, token string, tools []ToolDef, httpClient *http.Client) error {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 30 * time.Second}
	}
	enc := json.NewEncoder(stdout)
	scanner := bufio.NewScanner(stdin)
	scanner.Buffer(make([]byte, 0, 64*1024), 512*1024)

	for scanner.Scan() {
		if err := ctx.Err(); err != nil {
			return err
		}
		line := bytes.TrimSpace(scanner.Bytes())
		if len(line) == 0 {
			continue
		}
		var req rpcRequest
		if err := json.Unmarshal(line, &req); err != nil {
			continue
		}

		switch req.Method {
		case "initialize":
			_ = enc.Encode(rpcResponse{
				JSONRPC: "2.0",
				ID:      req.ID,
				Result: map[string]any{
					"protocolVersion": "2024-11-05",
					"capabilities":    map[string]any{"tools": map[string]any{}},
					"serverInfo":      map[string]any{"name": "liberty-shell", "version": "0.1.0"},
				},
			})
		case "notifications/initialized":
			continue
		case "tools/list":
			_ = enc.Encode(rpcResponse{
				JSONRPC: "2.0",
				ID:      req.ID,
				Result:  map[string]any{"tools": tools},
			})
		case "tools/call":
			var params struct {
				Name      string         `json:"name"`
				Arguments map[string]any `json:"arguments"`
			}
			if err := json.Unmarshal(req.Params, &params); err != nil {
				_ = enc.Encode(rpcResponse{JSONRPC: "2.0", ID: req.ID, Error: &rpcError{Code: -32602, Message: "invalid params"}})
				continue
			}
			text, isErr := forwardToolCall(ctx, httpClient, endpoint, token, params.Name, params.Arguments, fmt.Sprint(req.ID))
			_ = enc.Encode(rpcResponse{
				JSONRPC: "2.0",
				ID:      req.ID,
				Result: map[string]any{
					"content": []map[string]string{{"type": "text", "text": text}},
					"isError": isErr,
				},
			})
		default:
			if req.ID != nil {
				_ = enc.Encode(rpcResponse{
					JSONRPC: "2.0",
					ID:      req.ID,
					Error:   &rpcError{Code: -32601, Message: "method not found: " + req.Method},
				})
			}
		}
	}
	return scanner.Err()
}

func forwardToolCall(ctx context.Context, client *http.Client, endpoint, token, name string, args map[string]any, callID string) (string, bool) {
	body, err := json.Marshal(map[string]any{
		"name":       name,
		"args":       args,
		"toolCallId": callID,
	})
	if err != nil {
		return err.Error(), true
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return err.Error(), true
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Authorization", "Bearer "+token)

	resp, err := client.Do(httpReq)
	if err != nil {
		return err.Error(), true
	}
	defer resp.Body.Close()

	var out struct {
		Text  string `json:"text"`
		Error string `json:"error"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return fmt.Sprintf("invalid relay response (%d)", resp.StatusCode), true
	}
	if resp.StatusCode >= 400 {
		if out.Error != "" {
			return out.Error, true
		}
		return fmt.Sprintf("relay HTTP %d", resp.StatusCode), true
	}
	return out.Text, false
}
