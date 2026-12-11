package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
)

// remoteServer points Liberty.exe at a Liberty server running elsewhere (e.g. over Tailscale)
// instead of starting one on this PC. Lockdown, the tray and coding-agent events stay local.
type remoteServer struct {
	URL   string `json:"url"`
	Token string `json:"token,omitempty"`
}

func remoteServerPath() string {
	return filepath.Join(filepath.Dir(libertyLogDir()), "server.json")
}

// loadRemoteServer reads LIBERTY_SERVER (and LIBERTY_TOKEN) first, then %LOCALAPPDATA%\Liberty\server.json.
// An empty URL means "run the server on this PC".
func loadRemoteServer() remoteServer {
	if u := strings.TrimSpace(os.Getenv("LIBERTY_SERVER")); u != "" {
		return remoteServer{URL: strings.TrimRight(u, "/"), Token: os.Getenv("LIBERTY_TOKEN")}
	}
	data, err := os.ReadFile(remoteServerPath())
	if err != nil {
		return remoteServer{}
	}
	var r remoteServer
	if json.Unmarshal(data, &r) != nil {
		return remoteServer{}
	}
	r.URL = strings.TrimRight(strings.TrimSpace(r.URL), "/")
	return r
}
