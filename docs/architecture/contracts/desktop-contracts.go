// Package desktop is a one-file review sketch of the Go module `liberty/desktop`
// (candidate 3). Each §banner names the real package; Go's `internal/` rule makes
// the boundaries compiler-enforced there:
//
//	desktop/agentevent                      shared by hook and shell
//	desktop/guardapi                        Warden + vocabulary + pipe codec
//	desktop/cmd/liberty-guard/internal/...  ratchet, gauntlet, snapshot, enforce
//	desktop/cmd/liberty-shell/internal/...  watch, uplink, agenthost, surfaces, bridge
//	desktop/cmd/liberty-hook                one file, depends on agentevent only
//
// Pure Go, CGO_ENABLED=0. The guard imports no network, LLM, or shell code.
package desktop

import (
	"context"
	"crypto/ed25519"
	"errors"
	"io"
	"sync"
	"time"
)

// ═══════════════════════════════════════════════════════════════════════════
// §1 desktop/agentevent
// ═══════════════════════════════════════════════════════════════════════════

type AgentName string

const (
	ClaudeCode  AgentName = "claude_code"
	Antigravity AgentName = "antigravity"
	Codex       AgentName = "codex"
)

type AgentPhase string

const (
	Working    AgentPhase = "working"
	NeedsInput AgentPhase = "needs_input"
	Completed  AgentPhase = "completed"
)

// RunKey is a hash of the agent's session id. It cannot be turned back into a path or a prompt.
type RunKey string

// AgentEvent has no free-text field on purpose: hook payloads contain prompts.
type AgentEvent struct {
	Agent AgentName
	Phase AgentPhase
	Run   RunKey
	At    time.Time
}

// ═══════════════════════════════════════════════════════════════════════════
// §2 desktop/cmd/liberty-hook — fail-open is the signature: nothing returns an error
// ═══════════════════════════════════════════════════════════════════════════

const hookBudget = 50 * time.Millisecond

// Deliver is best effort. No caller could act on a failure, so none is reported.
type Deliver func(ctx context.Context, ev AgentEvent)

// HookMain writes "{}" exactly once whatever happens; main() then calls os.Exit(0).
func HookMain(args []string, stdin io.Reader, stdout io.Writer, deliver Deliver) {
	defer func() {
		_ = recover()
		_, _ = io.WriteString(stdout, "{}\n")
	}()
	// TODO: ctx with hookBudget; read stdin on a goroutine so a stalled writer cannot exceed it
	//   ev, ok := parseHook(args...); ok → deliver over \\.\pipe\liberty-agents
	//   pipe absent (Liberty closed) → drop. No retry, no spool file.
	panic("not implemented")
}

func parseHook(agent AgentName, hookName string, payload io.Reader) (AgentEvent, bool) {
	// TODO: read ≤64 KiB; decode ONLY the session id
	//   claude_code: UserPromptSubmit→working, Notification→needs_input, Stop→completed
	//   antigravity: PreInvocation→working, Stop→completed   (hooks.json "timeout": 2)
	//   codex notify: agent-turn-complete→completed
	panic("not implemented")
}

// ═══════════════════════════════════════════════════════════════════════════
// §3 desktop/guardapi — the guard's whole public surface
//    Generated from packages/domain lockdown schemas; CI fails on drift.
// ═══════════════════════════════════════════════════════════════════════════

type (
	PresetID  string
	AttemptID string
)

type BlockRule struct {
	Kind  string // "domain" | "pack" | "executable"
	Value string
}

type Schedule struct {
	Preset   PresetID
	Days     []time.Weekday
	From, To string // local "HH:MM"
}

type GauntletRules struct {
	Cooldown, Roast, Hold time.Duration // defaults 45s / 30s / 10s
	Confession            string
	Intensity             int // 1..3
}

// Edit is sealed. Direction lives in the type, not in a flag a caller could set.
type Edit interface{ edit() }

// TighteningEdit is the only thing a remote (phone/VPS) path can decode.
type TighteningEdit interface {
	Edit
	tightens()
}

type (
	LockStart struct {
		Preset PresetID
		Until  time.Time
		Why    string
	}
	LockExtend struct{ Until time.Time }
	BlockAdd   struct {
		Preset PresetID
		Rule   BlockRule
	}
	AllowRemove struct {
		Preset PresetID
		Rule   BlockRule
	}
	ScheduleAdd struct{ Schedule Schedule }
	// GauntletTighten only raises thresholds (longer timers / higher intensity); safe over remote paths.
	GauntletTighten struct{ Rules GauntletRules }

	LockShorten struct{ Until time.Time }
	LockRelease struct{}
	BlockRemove struct {
		Preset PresetID
		Rule   BlockRule
	}
	AllowAdd struct {
		Preset PresetID
		Rule   BlockRule
	}
	ScheduleRemove struct{ Schedule Schedule }
	// GauntletLoosen lowers any threshold and is strictly local-keyboard gated.
	GauntletLoosen struct{ Rules GauntletRules }
)

func (LockStart) edit()          {}
func (LockStart) tightens()      {}
func (LockExtend) edit()         {}
func (LockExtend) tightens()     {}
func (BlockAdd) edit()           {}
func (BlockAdd) tightens()       {}
func (AllowRemove) edit()        {}
func (AllowRemove) tightens()    {}
func (ScheduleAdd) edit()        {}
func (ScheduleAdd) tightens()    {}
func (GauntletTighten) edit()    {}
func (GauntletTighten) tightens() {}
func (LockShorten) edit()        {}
func (LockRelease) edit()        {}
func (BlockRemove) edit()        {}
func (AllowAdd) edit()           {}
func (ScheduleRemove) edit()     {}
func (GauntletLoosen) edit()     {}

// Input is everything a human can do to a running gauntlet. There is no "skip".
type Input interface{ input() }

type (
	Poll      struct{}
	Type      struct{ Append string }
	Next      struct{}
	Hold      struct{ Down bool }
	NeverMind struct{} // valid in every stage
)

func (Poll) input()      {}
func (Type) input()      {}
func (Next) input()      {}
func (Hold) input()      {}
func (NeverMind) input() {}

type StageView struct {
	Stage         string // "cooldown" | "confession" | "roast" | "shame_hold"
	SecondsLeft   int
	Why           string
	MinutesLasted int
	Phrase        string
	Accepted      int
	RoastLines    []string
	Held, Needed  time.Duration
}

type GauntletView struct {
	Attempt    AttemptID
	Track      Track
	Escalation int
	Stage      StageView
}

type LockView struct {
	Preset           PresetID
	StartedAt, Until time.Time
	Why              string
}

type Status struct {
	Locked    *LockView // nil = open
	Gauntlet  *GauntletView
	Integrity Integrity
	Enforcers []Health
}

// RoastKit is pre-written so the gauntlet never waits on a model or a network.
// It lives beside the signed state, so forget() can replace it without touching policy.
type RoastKit struct {
	AsOfStateVersion uint64
	Lines            []string // empty = purge; the gauntlet falls back to built-in templates
}

// Warden has no SetPolicy and no Unlock. Apply is how you ask for ANY change;
// loosening while locked comes back as a gauntlet in Status.
// The caller's identity is bound to the Warden value by whoever hands it out
// (pipe server, break-glass console), never passed as an argument.
type Warden interface {
	Status(ctx context.Context) (Status, error)
	Apply(ctx context.Context, edits []Edit) (Status, error)
	Advance(ctx context.Context, attempt AttemptID, in Input) (Status, error)
	PutRoastKit(ctx context.Context, kit RoastKit) error
	Watch(ctx context.Context) (<-chan Status, error)
}

// DialGuard returns a Warden backed by \\.\pipe\liberty-guard. Framing is private:
// uint32 length (≤64 KiB) + versioned JSON; verbs are exactly Warden's methods.
// Symmetric peer check: client verifies server is LocalSystem (defeats pipe squatting);
// guard verifies connecting client PID/exe path is liberty-shell.exe.
func DialGuard(ctx context.Context) (Warden, error) {
	panic("not implemented")
}

// ═══════════════════════════════════════════════════════════════════════════
// §4 cmd/liberty-guard/internal/ratchet — owner of all lockdown configuration
// ═══════════════════════════════════════════════════════════════════════════

type Blockset struct {
	Domains, AllowDomains []string
	// Exact full executable paths (UseFilter+FilterFullPath); dev javaw.exe for Minecraft plugin builds is never matched.
	Executables []string
}

type preset struct {
	ID     PresetID
	Name   string
	Blocks Blockset
}

type config struct {
	Presets   map[PresetID]preset
	Schedules []Schedule
	Rules     GauntletRules
}

type lockSession struct {
	Preset           PresetID
	Why              string
	StartedAt, Until time.Time
	Blocks           Blockset // resolved copy: editing a preset elsewhere cannot thin a running lock
}

type foldedEarly struct {
	At            time.Time
	MinutesLasted int
	Track         Track
}

type state struct {
	Seq           uint64
	Config        config
	Active        *lockSession
	AttemptsToday int
	WallHighWater time.Time
	Unsynced      []foldedEarly // break-glass works offline; synced on reconnect
}

// MaxRemoteLockDuration caps phone/VPS-triggered LockStart/LockExtend edits so a
// compromised VPS or typo can never lock the PC indefinitely. Local PC locks are uncapped.
const MaxRemoteLockDuration = 24 * time.Hour

// clampRemoteTighten caps LockStart/LockExtend deadlines to now + MaxRemoteLockDuration. Pure.
func clampRemoteTighten(edits []TighteningEdit, now time.Time) []Edit {
	panic("not implemented")
}

// decide splits a request into what happens now and what must be earned. Pure.
func decide(s state, edits []Edit, now time.Time) (next state, owed []Edit) {
	// TODO:
	//   s.Active == nil → apply everything (full control while OFF)
	//   TighteningEdit → apply as a join, so replay is harmless:
	//       start-while-locked = union(blocks), max(until); extend = max(until);
	//       block.add = union; allow.remove = difference
	//   GauntletTune → apply if no field is weaker, else owe
	//   every other loosening → owe
	// invariant (property test): s.Active != nil ⇒ atLeastAsStrict(next, s)
	panic("not implemented")
}

func atLeastAsStrict(a, b state) bool {
	// TODO: blocks ⊇, allow ⊆, until ≥, schedules ⊇, gauntlet rules no weaker
	panic("not implemented")
}

// loosen has exactly one call site: warden.Advance on a `released` verdict.
// No grant token exists to be forged, stored, or replayed.
func loosen(s state, owed []Edit) state {
	panic("not implemented")
}

// ═══════════════════════════════════════════════════════════════════════════
// §5 cmd/liberty-guard/internal/gauntlet — pure state machine, guard-timed
// ═══════════════════════════════════════════════════════════════════════════

type Track string

const (
	TrackStandard   Track = "standard"
	TrackBreakGlass Track = "break_glass" // console only, 3× cooldown, no shell/webview/network needed
)

// mono excludes sleep: closing the lid does not run out a cooldown.
type mono time.Duration

type stage interface{ stage() }

type (
	cooldown   struct{ readyAt mono }
	confession struct {
		phrase   string
		accepted int
		lastAt   mono
	}
	roast struct {
		lines   []string
		readyAt mono
	}
	shameHold struct {
		held      time.Duration
		lastPulse mono
		down      bool
	}
)

func (cooldown) stage()   {}
func (confession) stage() {}
func (roast) stage()      {}
func (shameHold) stage()  {}

type gauntlet struct {
	id         AttemptID
	track      Track
	escalation int // grows with attempts today
	owed       []Edit
	stage      stage
}

type verdict int

const (
	pending verdict = iota
	released
	abandoned
)

func stepGauntlet(g gauntlet, in Input, now mono, rules GauntletRules, kit RoastKit) (gauntlet, verdict) {
	// TODO:
	//   NeverMind → abandoned, from any stage
	//   cooldown   (45s × escalation): Next && now ≥ readyAt → confession
	//   confession : Type must extend the phrase prefix, ≤3 runes per message and ≥40ms per rune
	//                (a paste is a jump; enforced here, not only by the textbox) → complete → roast
	//   roast      (30s): Next && now ≥ readyAt → shameHold      (lines from kit, else templates)
	//   shameHold  (10s): Hold{true} pulses ≤500ms apart accumulate; a gap or Hold{false} resets → released
	//   every other (stage, input) pair returns g unchanged: nothing advances by accident
	panic("not implemented")
}

// ═══════════════════════════════════════════════════════════════════════════
// §6 cmd/liberty-guard/internal/snapshot — signed, rollback-resistant, fail-closed
// ═══════════════════════════════════════════════════════════════════════════

type Integrity string

const (
	IntegrityOK        Integrity = "ok"
	IntegrityRecovered Integrity = "recovered"
)

type sealed struct {
	Body      []byte
	Signature []byte // Ed25519; private key sealed with machine-scope DPAPI and ACL'd to SYSTEM
}

func seal(key ed25519.PrivateKey, s state) (sealed, error)  { panic("not implemented") }
func unseal(key ed25519.PublicKey, x sealed) (state, error) { panic("not implemented") }

var errStaleSeq = errors.New("guard: snapshot sequence moved")

type snapshotStore interface {
	// Load TODO: newest of two generations with a valid signature and Seq ≥ the high-water
	//   mark in a SYSTEM-only registry value (an older "unlocked" file is rejected).
	//   Neither valid on a previously used install → FAIL CLOSED: lock built-in packs;
	//   break-glass stays available. Never-installed → open.
	Load() (state, Integrity, error)
	// Commit is compare-and-swap on Seq: write temp, fsync, rename, bump high-water.
	Commit(prevSeq uint64, next state) error
}

type clock interface {
	Mono() mono             // gauntlet timers (excludes sleep)
	Elapsed() time.Duration // lock expiry (includes sleep)
	Wall() time.Time
}

// trustedNow ignores wall-clock jumps that disagree with Elapsed while running,
// and never returns earlier than WallHighWater after a reboot.
func trustedNow(c clock, s state) time.Time { panic("not implemented") }

// ═══════════════════════════════════════════════════════════════════════════
// §7 cmd/liberty-guard/internal/enforce — level-triggered, crash-safe leases
// ═══════════════════════════════════════════════════════════════════════════

type Health struct {
	Name    string
	Healthy bool
	Detail  string
}

type lease struct {
	Seq   uint64
	Until time.Time
}

// enforcer has one verb. Install, update, repair, expiry, crash recovery and
// uninstall are all converge with a different `want`.
type enforcer interface {
	Name() string
	// converge makes Liberty's artifacts on this machine equal `want`, and touches
	// nothing it did not create. Empty want removes them all. Idempotent.
	converge(ctx context.Context, want Blockset, l lease) (Health, error)
}

// journal records the prior value BEFORE any mutation, so a crash mid-apply is reversible.
type journal interface {
	Intend(enforcer, key string, prior []byte) error
	Owned(enforcer string) (map[string][]byte, error)
	Forget(enforcer, key string) error
}

type browserPolicy struct{ j journal }

func (browserPolicy) Name() string { return "browser_policy" }
func (b browserPolicy) converge(ctx context.Context, want Blockset, l lease) (Health, error) {
	// TODO: Chrome/Edge/Brave HKLM URLBlocklist+Allowlist, IncognitoModeAvailability=1,
	//   DnsOverHttpsMode=off; Firefox policies.json. MERGE with existing admin entries.
	//   Running browser with stale policy → 10s Liber notice → graceful close → relaunch with restore.
	panic("not implemented")
}

type hostsFile struct{ j journal }

func (hostsFile) Name() string { return "hosts" }
func (h hostsFile) converge(ctx context.Context, want Blockset, l lease) (Health, error) {
	// TODO: rewrite only the marked "# liberty-guard" region; DnsFlushResolverCache
	panic("not implemented")
}

type imageFileOptions struct {
	j         journal
	shellPath string
}

func (imageFileOptions) Name() string { return "ifeo" }
func (i imageFileOptions) converge(ctx context.Context, want Blockset, l lease) (Health, error) {
	// TODO: lockdown-only IFEO with UseFilter+FilterFullPath → `liberty-shell.exe --denied`
	//   never leave a key outliving its lease; skip OS and Liberty binaries unconditionally
	panic("not implemented")
}

type processTrace struct{}

func (processTrace) Name() string { return "process_trace" }
func (processTrace) converge(ctx context.Context, want Blockset, l lease) (Health, error) {
	// TODO: fallback: Win32_ProcessStartTrace (go-ole) subscription, kill ≤250ms; sweep running matches
	panic("not implemented")
}

func reconcile(ctx context.Context, s state, now time.Time, all []enforcer) []Health {
	// TODO: want = s.Active.Blocks if active and now < Until, else Blockset{}
	//   run on boot, resume, every state change, and every 60s (the lease checker)
	//   one failing enforcer is reported unhealthy; the others still converge
	panic("not implemented")
}

type warden struct {
	mu        sync.Mutex
	store     snapshotStore
	enforcers []enforcer
	clock     clock
	live      *gauntlet // in memory only: a guard restart abandons it, which is the strict outcome
	kit       RoastKit
}

func (w *warden) apply(ctx context.Context, edits []Edit, track Track) (Status, error) {
	// TODO under mu:
	//   s := Load; next, owed := decide(s, edits, trustedNow)
	//   next ≠ s → Commit(s.Seq, next) THEN reconcile (crash in between: boot reconcile repairs)
	//   owed ≠ ∅ → replace any live gauntlet; AttemptsToday++ is committed first (restart can't reset it)
	panic("not implemented")
}

func (w *warden) advance(ctx context.Context, id AttemptID, in Input) (Status, error) {
	// TODO under mu:
	//   unknown/stale id → current Status
	//   g, v := stepGauntlet(...)
	//   abandoned → drop. released → next := loosen(s, g.owed); append foldedEarly; Commit; reconcile
	panic("not implemented")
}

// boundWarden is how a caller gets a Warden: the pipe server binds TrackStandard,
// `liberty-guard break-glass` binds TrackBreakGlass.
type boundWarden struct {
	w     *warden
	track Track
}

var _ Warden = boundWarden{}

func (b boundWarden) Status(ctx context.Context) (Status, error) { panic("not implemented") }
func (b boundWarden) Apply(ctx context.Context, edits []Edit) (Status, error) {
	return b.w.apply(ctx, edits, b.track)
}
func (b boundWarden) Advance(ctx context.Context, id AttemptID, in Input) (Status, error) {
	return b.w.advance(ctx, id, in)
}
func (b boundWarden) PutRoastKit(ctx context.Context, kit RoastKit) error { panic("not implemented") }
func (b boundWarden) Watch(ctx context.Context) (<-chan Status, error)    { panic("not implemented") }

// Uninstall refuses while locked; the only way out is the same gauntlet.
func Uninstall(ctx context.Context, w *warden) error {
	// TODO: Active != nil → error; else reconcile(empty), verify journal empty, remove service
	panic("not implemented")
}

// ═══════════════════════════════════════════════════════════════════════════
// §8 cmd/liberty-shell/internal/watch — raw activity cannot leave the PC
// ═══════════════════════════════════════════════════════════════════════════

type Category string

// rawSample is unexported: no other package can name it, let alone upload it.
type rawSample struct {
	exe, title string
	at         time.Time
	idle       time.Duration
}

type DayAggregate struct {
	Day     string
	Seconds map[Category]int64 // upsert REPLACES (device, day): resending never double counts
}

type intervalLog interface {
	append(s rawSample, c Category) error
	aggregate(day string) (DayAggregate, error)
	purge(olderThan time.Time) error // 14 days
}

func watchWindows(ctx context.Context, sink func(rawSample)) error {
	// TODO: SetWinEventHook(foreground) + GetLastInputInfo; event driven, no polling loop
	panic("not implemented")
}

func watchTranscripts(ctx context.Context, dirs []string, sink func(AgentEvent)) error {
	// TODO: ReadDirectoryChangesW fallback when hooks are missing; dedupe on (agent, run, phase)
	panic("not implemented")
}

// ═══════════════════════════════════════════════════════════════════════════
// §9 cmd/liberty-shell/internal/uplink — one outbound socket, two sealed unions
// ═══════════════════════════════════════════════════════════════════════════

// Upstream is the complete list of what may leave this PC.
type Upstream interface{ upstream() }

type (
	SendAggregate struct{ DayAggregate DayAggregate }
	SendAgent     struct {
		Event    AgentEvent
		Activity string
	}
	SendDrift struct {
		Category Category
		Minutes  int
		Activity string
	}
	SendFirstUnlock struct{ Day string }
	SendLateNight   struct{ Day string }
	SendLockReplica struct{ Status Status }
	SendRuntime     struct{ Event RuntimeEvent }
)

func (SendAggregate) upstream()   {}
func (SendAgent) upstream()       {}
func (SendDrift) upstream()       {}
func (SendFirstUnlock) upstream() {}
func (SendLateNight) upstream()   {}
func (SendLockReplica) upstream() {}
func (SendRuntime) upstream()     {}

type Downstream interface{ downstream() }

type (
	RunTurn        struct{ Spec TurnSpec }
	CancelTurn     struct{ Turn string }
	DestroySession struct{ Session RuntimeSession } // after forget() cuts a session
	// RemoteTighten cannot carry a loosening edit: a compromised VPS cannot even OPEN a gauntlet.
	RemoteTighten   struct{ Edits []TighteningEdit }
	ReplaceRoastKit struct{ Kit RoastKit }
	ShowNudge       struct{ Text, Route string }
)

func (RunTurn) downstream()         {}
func (CancelTurn) downstream()      {}
func (DestroySession) downstream()  {}
func (RemoteTighten) downstream()   {}
func (ReplaceRoastKit) downstream() {}
func (ShowNudge) downstream()       {}

type uplink interface {
	Send(ctx context.Context, m Upstream) error
	Next(ctx context.Context) (Downstream, error)
}

// ═══════════════════════════════════════════════════════════════════════════
// §10 cmd/liberty-shell/internal/agenthost — contained `agy acp`
//     ACP wire types stay inside this package; the server sees TurnSpec/RuntimeEvent.
// ═══════════════════════════════════════════════════════════════════════════

type RuntimeSession string

type TurnSpec struct {
	Turn      string
	Session   RuntimeSession
	System    string
	Prompt    []string // already cleared for a model by the server
	ToolURL   string   // Liberty MCP (Streamable HTTP, or via mcp-relay)
	ToolToken string   // valid for this turn only
	Tools     []string // the only tool names allowed to appear
}

type RuntimeEvent interface{ runtimeEvent() }

type (
	TextDelta   struct{ Turn, Text string }
	ForeignTool struct{ Turn, Name string }
	TurnEnd     struct{ Turn, Reason string }
)

func (TextDelta) runtimeEvent()   {}
func (ForeignTool) runtimeEvent() {}
func (TurnEnd) runtimeEvent()     {}

type Containment struct {
	DenyHookVerified bool
	HTTPMCP          bool
}

type agentHost interface {
	// Preflight runs a canary prompt that tries fs, shell and a global MCP tool. Any success → unavailable.
	Preflight(ctx context.Context) (Containment, error)
	Run(ctx context.Context, spec TurnSpec, emit func(RuntimeEvent)) error
	// Destroy kills the process tree and wipes the session sandbox and agent-side transcripts. Idempotent.
	Destroy(ctx context.Context, s RuntimeSession) error
}

type acpHost struct{ sandboxRoot string }

func (h acpHost) Preflight(ctx context.Context) (Containment, error) { panic("not implemented") }
func (h acpHost) Run(ctx context.Context, spec TurnSpec, emit func(RuntimeEvent)) error {
	// TODO: empty dir per session, HOME redirected inside it
	//   write .agents/hooks.json: PreToolUse matcher "*" denies all but spec.Tools
	//   spawn unmodified `agy acp` in a Job Object (kill-on-close)
	//   initialize with fs and terminal client capabilities DISABLED
	//   session/request_permission → deny unless the tool is in spec.Tools
	//   a tool_call outside spec.Tools → kill, emit ForeignTool, mark host untrusted until Preflight passes
	panic("not implemented")
}
func (h acpHost) Destroy(ctx context.Context, s RuntimeSession) error { panic("not implemented") }

// ═══════════════════════════════════════════════════════════════════════════
// §11 cmd/liberty-shell — surfaces, web bridge, subcommands
// ═══════════════════════════════════════════════════════════════════════════

type surfaces interface {
	ShowMain(route string)
	ToggleSpotlight() // pre-warmed hidden WebView2 window; p95 ≤ 50ms
	Toast(text, route string)
}

// serveBridge exposes exactly Warden to the SPA, only for the pinned VPS origin
// (the go:embed offline fallback is served ON that origin, so IndexedDB survives).
func serveBridge(ctx context.Context, origin string, message []byte, w Warden) ([]byte, error) {
	panic("not implemented")
}

func runDenied(ctx context.Context, target string, w Warden) error {
	// TODO: show which lock and until when. NEVER launches target.
	//   no active lock → stale IFEO: poke guard to reconcile, ask user to relaunch
	//   guard unreachable → stay denied, point to break-glass
	panic("not implemented")
}

func runMCPRelay(ctx context.Context, stdin io.Reader, stdout io.Writer, endpoint, token string) error {
	panic("not implemented")
}

// ═══════════════════════════════════════════════════════════════════════════
// §12 caller's view (the call site in rationale.md)
// ═══════════════════════════════════════════════════════════════════════════

func exampleLockThenWobble(ctx context.Context, w Warden, until time.Time) error {
	if _, err := w.Apply(ctx, []Edit{LockStart{Preset: "deep-code", Until: until, Why: "ship the plugin"}}); err != nil {
		return err
	}
	// Loosening is the same call. The answer is a gauntlet, not a change.
	st, err := w.Apply(ctx, []Edit{BlockRemove{Preset: "deep-code", Rule: BlockRule{Kind: "domain", Value: "x.com"}}})
	if err != nil || st.Gauntlet == nil {
		return err
	}
	_, err = w.Advance(ctx, st.Gauntlet.Attempt, NeverMind{})
	return err
}
