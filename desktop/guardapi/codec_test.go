package guardapi_test

import (
	"bytes"
	"encoding/json"
	"testing"
	"time"

	"liberty/desktop/guardapi"
)

func TestFrameRoundtripAndSizeLimit(t *testing.T) {
	var buf bytes.Buffer
	req := guardapi.WireRequest{Version: guardapi.WireVersion, Method: "status"}
	if err := guardapi.WriteFrame(&buf, req); err != nil {
		t.Fatal(err)
	}
	var got guardapi.WireRequest
	if err := guardapi.ReadFrame(&buf, &got); err != nil {
		t.Fatal(err)
	}
	if got.Method != "status" || got.Version != guardapi.WireVersion {
		t.Fatalf("unexpected frame: %+v", got)
	}

	oversized := map[string]string{"pad": string(make([]byte, guardapi.MaxFrameBytes+10))}
	if err := guardapi.WriteFrame(&buf, oversized); err != guardapi.ErrFrameTooLarge {
		t.Fatalf("expected ErrFrameTooLarge, got %v", err)
	}
}

func TestEncodeDecodeEditAndInput(t *testing.T) {
	now := time.Date(2026, 12, 8, 9, 0, 0, 0, time.UTC)
	edits := []guardapi.Edit{
		guardapi.LockStart{Preset: "deep-code", Until: now.Add(time.Hour), Why: "ship"},
		guardapi.LockRelease{},
		guardapi.BlockAdd{Preset: "deep-code", Rule: guardapi.BlockRule{Kind: "domain", Value: "x.com"}},
	}
	for _, e := range edits {
		raw, err := guardapi.EncodeEdit(e)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := guardapi.DecodeEdit(raw); err != nil {
			t.Fatalf("failed decoding %s: %v", string(raw), err)
		}
	}

	inputs := []guardapi.Input{
		guardapi.Poll{},
		guardapi.Type{Append: "ab"},
		guardapi.Next{},
		guardapi.Hold{Down: true},
		guardapi.NeverMind{},
	}
	for _, in := range inputs {
		raw, err := guardapi.EncodeInput(in)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := guardapi.DecodeInput(raw); err != nil {
			t.Fatalf("failed decoding input %s: %v", string(raw), err)
		}
	}

	if _, err := guardapi.DecodeInput(json.RawMessage(`{"kind":"skip"}`)); err == nil {
		t.Fatalf("skip input must not exist")
	}
}

func TestGauntletRulesAcceptsTypeScriptSeconds(t *testing.T) {
	raw := []byte(`[{"edit":"gauntlet.tighten","rules":{"cooldownSec":60,"roastSec":45,"holdSec":15,"confession":"hold fast","intensity":3}}]`)
	edits, err := guardapi.DecodeTighteningEdits(raw)
	if err != nil {
		t.Fatal(err)
	}
	gt, ok := edits[0].(guardapi.GauntletTighten)
	if !ok {
		t.Fatalf("expected GauntletTighten, got %T", edits[0])
	}
	if gt.Rules.Cooldown != 60*time.Second || gt.Rules.Roast != 45*time.Second || gt.Rules.Hold != 15*time.Second || gt.Rules.Intensity != 3 {
		t.Fatalf("unexpected rules: %+v", gt.Rules)
	}
}
