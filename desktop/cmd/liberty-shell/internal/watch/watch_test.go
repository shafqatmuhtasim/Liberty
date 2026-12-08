package watch_test

import (
	"testing"
	"time"

	"liberty/desktop/cmd/liberty-shell/internal/watch"
)

func TestTracker_AggregatesPurgesAndDetectsDrift(t *testing.T) {
	tr := watch.NewTracker()
	base := time.Date(2026, 12, 8, 9, 0, 0, 0, time.UTC)

	if sig := tr.Observe(`C:\Program Files\VSCode\Code.exe`, "liberty - VS Code", base, 0, 20*time.Minute); sig != nil {
		t.Fatalf("coding must not trigger drift, got %+v", sig)
	}
	if sig := tr.Observe(`C:\Program Files\Google\Chrome\chrome.exe`, "YouTube - Funny Cats", base.Add(25*time.Minute), 0, 10*time.Minute); sig != nil {
		t.Fatalf("10m social below 15m threshold, got %+v", sig)
	}
	sig := tr.Observe(`C:\Program Files\Google\Chrome\chrome.exe`, "X.com / Home", base.Add(35*time.Minute), 0, 6*time.Minute)
	if sig == nil || sig.Category != watch.CategorySocial || sig.Minutes < 15 {
		t.Fatalf("expected social drift >=15m, got %+v", sig)
	}

	// Idle >= 3m classifies as idle regardless of foreground app.
	tr.Observe(`C:\Program Files\VSCode\Code.exe`, "liberty", base.Add(45*time.Minute), 5*time.Minute, 5*time.Minute)

	agg := tr.Aggregate("2026-12-08")
	if agg.Seconds[watch.CategoryCoding] != 1200 {
		t.Fatalf("expected 1200s coding, got %d", agg.Seconds[watch.CategoryCoding])
	}
	if agg.Seconds[watch.CategorySocial] != 960 {
		t.Fatalf("expected 960s social, got %d", agg.Seconds[watch.CategorySocial])
	}
	if agg.Seconds[watch.CategoryIdle] != 300 {
		t.Fatalf("expected 300s idle, got %d", agg.Seconds[watch.CategoryIdle])
	}

	// Purging older than 14 days drops expired entries.
	tr.Purge(base.Add(15 * 24 * time.Hour))
	after := tr.Aggregate("2026-12-08")
	if after.Seconds[watch.CategoryCoding] != 0 {
		t.Fatalf("expected purged entries to be gone, got %d", after.Seconds[watch.CategoryCoding])
	}
}
