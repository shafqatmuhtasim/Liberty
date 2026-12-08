package uplink_test

import (
	"testing"

	"liberty/desktop/cmd/liberty-shell/internal/uplink"
)

func TestDecodeDownstream_AllowsTightenAndRejectsLoosen(t *testing.T) {
	good := []byte(`{"type":"remote_tighten","edits":[{"edit":"lock.start","preset":"deep-code","until":"2026-12-08T12:00:00Z","why":"focus"}]}`)
	msg, err := uplink.DecodeDownstream(good)
	if err != nil {
		t.Fatalf("expected valid remote_tighten, got %v", err)
	}
	rt, ok := msg.(uplink.RemoteTighten)
	if !ok || len(rt.Edits) != 1 {
		t.Fatalf("expected RemoteTighten with 1 edit, got %#v", msg)
	}

	evil := []byte(`{"type":"remote_tighten","edits":[{"edit":"lock.release"}]}`)
	if _, err := uplink.DecodeDownstream(evil); err == nil {
		t.Fatalf("compromised VPS sending lock.release via remote_tighten MUST be rejected")
	}

	roast := []byte(`{"type":"replace_roast_kit","kit":{"asOfStateVersion":9,"lines":[]}}`)
	if _, err := uplink.DecodeDownstream(roast); err != nil {
		t.Fatalf("expected valid replace_roast_kit purge, got %v", err)
	}
}
