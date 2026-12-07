package guardapi_test

import (
	"testing"

	"liberty/desktop/guardapi"
)

func TestDecodeTighteningEdits_AcceptsAllTighteningVerbs(t *testing.T) {
	payload := []byte(`[
		{"edit":"lock.start","preset":"deep-code","until":"2026-12-08T12:00:00Z","why":"ship"},
		{"edit":"lock.extend","until":"2026-12-08T14:00:00Z"},
		{"edit":"block.add","preset":"deep-code","rule":{"kind":"domain","value":"tiktok.com"}},
		{"edit":"allow.remove","preset":"deep-code","rule":{"kind":"domain","value":"reddit.com"}},
		{"edit":"schedule.add","schedule":{"preset":"deep-code","days":[1,2,3],"from":"09:00","to":"12:00"}},
		{"edit":"gauntlet.tighten","rules":{"cooldown":60000000000,"roast":45000000000,"hold":15000000000,"intensity":3}}
	]`)

	edits, err := guardapi.DecodeTighteningEdits(payload)
	if err != nil {
		t.Fatalf("expected all tightening verbs to decode, got error: %v", err)
	}
	if len(edits) != 6 {
		t.Fatalf("expected 6 edits, got %d", len(edits))
	}
}

func TestDecodeTighteningEdits_RejectsEveryLooseningVerb(t *testing.T) {
	forbidden := []struct {
		name string
		json string
	}{
		{"lock.release", `[{"edit":"lock.release"}]`},
		{"lock.shorten", `[{"edit":"lock.shorten","until":"2026-12-08T10:00:00Z"}]`},
		{"block.remove", `[{"edit":"block.remove","preset":"deep-code","rule":{"kind":"domain","value":"x.com"}}]`},
		{"allow.add", `[{"edit":"allow.add","preset":"deep-code","rule":{"kind":"domain","value":"x.com"}}]`},
		{"schedule.remove", `[{"edit":"schedule.remove","schedule":{"preset":"deep-code","from":"09:00","to":"12:00"}}]`},
		{"gauntlet.loosen", `[{"edit":"gauntlet.loosen","rules":{"cooldown":1000000000}}]`},
		{"unknown", `[{"edit":"admin.bypass"}]`},
		{"empty_batch", `[]`},
	}

	for _, tc := range forbidden {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := guardapi.DecodeTighteningEdits([]byte(tc.json)); err == nil {
				t.Fatalf("expected %s to be rejected by remote tightening decoder, but it succeeded", tc.name)
			}
		})
	}
}
