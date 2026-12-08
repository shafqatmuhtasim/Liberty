// Package watch records raw Windows activity strictly on-device and aggregates
// daily category totals + thresholded drift signals.
// `rawSample` is unexported: no other package can name it, let alone upload it.
package watch

import (
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type Category string

const (
	CategoryCoding Category = "coding"
	CategoryWork   Category = "work"
	CategorySocial Category = "social"
	CategoryGaming Category = "gaming"
	CategoryAdult  Category = "adult"
	CategoryIdle   Category = "idle"
	CategoryOther  Category = "other"
)

// rawSample is unexported by design: window titles and exe paths NEVER leave this package.
type rawSample struct {
	exe   string
	title string
	at    time.Time
	idle  time.Duration
}

type DayAggregate struct {
	Day     string             `json:"day"`
	Seconds map[Category]int64 `json:"seconds"`
}

type DriftSignal struct {
	Category Category `json:"category"`
	Minutes  int      `json:"minutes"`
}

const (
	IdleThreshold       = 3 * time.Minute
	RetentionWindow     = 14 * 24 * time.Hour
	DriftThresholdMins  = 15
)

type entry struct {
	sample   rawSample
	category Category
	dur      time.Duration
}

// Tracker owns the 14-day local interval log and drift detector.
type Tracker struct {
	mu           sync.Mutex
	entries      []entry
	driftCat     Category
	driftAccum   time.Duration
	lastDriftHit time.Time
}

func NewTracker() *Tracker {
	return &Tracker{}
}

// Observe records one foreground interval locally and returns a DriftSignal if
// continuous distracting activity crosses the 15-minute threshold.
func (t *Tracker) Observe(exe, title string, at time.Time, idle, duration time.Duration) *DriftSignal {
	s := rawSample{exe: exe, title: title, at: at, idle: idle}
	cat := classify(s)
	if duration <= 0 {
		return nil
	}

	t.mu.Lock()
	defer t.mu.Unlock()

	t.entries = append(t.entries, entry{sample: s, category: cat, dur: duration})
	t.purgeLocked(at.Add(-RetentionWindow))

	if cat == CategorySocial || cat == CategoryGaming || cat == CategoryAdult {
		if t.driftCat == cat {
			t.driftAccum += duration
		} else {
			t.driftCat = cat
			t.driftAccum = duration
		}
		mins := int(t.driftAccum / time.Minute)
		if mins >= DriftThresholdMins && at.Sub(t.lastDriftHit) >= 15*time.Minute {
			t.lastDriftHit = at
			return &DriftSignal{Category: cat, Minutes: mins}
		}
	} else if cat != CategoryIdle {
		t.driftCat = ""
		t.driftAccum = 0
	}
	return nil
}

// Aggregate sums all intervals for a UTC calendar day ("YYYY-MM-DD").
// Upserting this on the server REPLACES (device, day), so resends never double-count.
func (t *Tracker) Aggregate(day string) DayAggregate {
	t.mu.Lock()
	defer t.mu.Unlock()

	totals := map[Category]int64{
		CategoryCoding: 0,
		CategoryWork:   0,
		CategorySocial: 0,
		CategoryGaming: 0,
		CategoryAdult:  0,
		CategoryIdle:   0,
		CategoryOther:  0,
	}
	for _, e := range t.entries {
		if e.sample.at.UTC().Format("2006-01-02") == day {
			totals[e.category] += int64(e.dur.Seconds())
		}
	}
	return DayAggregate{Day: day, Seconds: totals}
}

func (t *Tracker) Purge(olderThan time.Time) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.purgeLocked(olderThan)
}

func (t *Tracker) purgeLocked(olderThan time.Time) {
	kept := t.entries[:0]
	for _, e := range t.entries {
		if !e.sample.at.Before(olderThan) {
			kept = append(kept, e)
		}
	}
	t.entries = kept
}

func classify(s rawSample) Category {
	if s.idle >= IdleThreshold {
		return CategoryIdle
	}
	exe := strings.ToLower(filepath.Base(strings.ReplaceAll(s.exe, `\`, `/`)))
	title := strings.ToLower(s.title)

	switch exe {
	case "code.exe", "cursor.exe", "idea64.exe", "windowsterminal.exe", "pwsh.exe", "wt.exe", "t3 code (beta).exe", "antigravity.exe":
		return CategoryCoding
	case "steam.exe", "epicgameslauncher.exe", "riotclientservices.exe", "minecraft.exe":
		return CategoryGaming
	}

	if strings.Contains(title, "youtube") || strings.Contains(title, "reddit") || strings.Contains(title, "x.com") || strings.Contains(title, "twitter") || strings.Contains(title, "tiktok") || strings.Contains(title, "instagram") {
		return CategorySocial
	}
	if strings.Contains(title, "github") || strings.Contains(title, "figma") || strings.Contains(title, "linear") || strings.Contains(title, "notion") || strings.Contains(title, "docs") || strings.Contains(title, "localhost") {
		return CategoryWork
	}
	return CategoryOther
}
