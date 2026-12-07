import type { BoardCard, Energy, Filter, Message, Preset, Priority, RoomId, Signal, SpaceId, SpaceKey, StreamId } from "./types";

/** Made-up but product-shaped content: the plan, the day, signals, boards and what Liber says. */
export interface Room {
  name: string;
  /** The picture the room starts with. */
  scene: string;
  sub: string;
}

export const ROOMS: Readonly<Record<RoomId, Room>> = {
  today: { name: "Today", scene: "dawn", sub: "Daily companion" },
  zitemaker: { name: "Zitemaker", scene: "dusk", sub: "Agency" },
  minecraft: { name: "Minecraft", scene: "natural-cabin", sub: "Plugins" },
  startup: { name: "Startup", scene: "dusk", sub: "Not building yet" },
  life: { name: "Life", scene: "natural-oasis", sub: "Sleep, habits, journal" },
  learn: { name: "Learn", scene: "dawn", sub: "Two active tracks" },
  inbox: { name: "Inbox", scene: "paper", sub: "Everything that wants you" },
  lockdown: { name: "Lockdown", scene: "night", sub: "Off" },
};

export const ROOM_ORDER: readonly RoomId[] = ["today", "zitemaker", "minecraft", "startup", "life", "learn", "inbox", "lockdown"];
export const SPACE_RAIL: readonly SpaceKey[] = ["zitemaker", "minecraft", "startup", "life"];
export const BOARD_SPACES: readonly SpaceId[] = ["zitemaker", "minecraft", "startup"];
export const STREAM_IDS: readonly StreamId[] = ["today", "zitemaker", "minecraft", "startup", "life", "lockdown"];

export function streamFor(room: RoomId): StreamId {
  return STREAM_IDS.find((id) => id === room) ?? "today";
}

export const ROOM_TITLE: Readonly<Record<Exclude<RoomId, "today">, readonly [string, string]>> = {
  zitemaker: ["Zitemaker", "One draft waiting on you. Nothing else is on fire."],
  minecraft: ["Minecraft", "Red build, two tickets, one bug behind both."],
  startup: ["Startup", "One conversation down. Four to go before any code."],
  life: ["Life", "Three short nights. Be kind to tonight."],
  learn: ["Learn", "Two tracks, no dabbling."],
  inbox: ["Inbox", "Two things need you. The rest can sit."],
  lockdown: ["Lockdown", "For when you can’t trust the next hour."],
};

export const PRIORITIES: Readonly<Record<string, Priority>> = {
  plugin: { title: "Fix the vanishing shop signs", space: "minecraft", meta: "VaultShop 2.4, about 90 min", first: "Open ShopSignListener and read only the save method.", length: "about 90 min", tag: "Back from Saturday" },
  reply: { title: "Reply to Nadia about the landing page", space: "zitemaker", meta: "10 min, draft is ready", first: "Read the draft once. Change one line if you must.", length: "10 min" },
  gym: { title: "Gym, push day", space: "life", meta: "18:00, moved after your short night", first: "Put your shoes by the door." },
  pitch: { title: "Write down who the startup is for", space: "startup", meta: "30 min, only if energy holds", first: "One sentence. Ugly is fine.", length: "30 min" },
  trace: { title: "Read the one stack trace", space: "minecraft", meta: "10 min, no fixing required", first: "Open the failing test output.", length: "10 min" },
  walk: { title: "Eat something, then walk for 15 minutes", space: "life", meta: "Counts as a win today", first: "Stand up.", length: "15 min" },
};

export const PLAN: Readonly<Record<Energy, readonly string[]>> = {
  low: ["trace", "walk"],
  normal: ["plugin", "reply", "gym"],
  full: ["plugin", "reply", "gym", "pitch"],
};

export const ENERGY: readonly { value: Energy; label: string }[] = [
  { value: "low", label: "Low battery" },
  { value: "normal", label: "Normal" },
  { value: "full", label: "Full send" },
];

export const ENERGY_LINE: Readonly<Record<Energy, string>> = {
  low: "Low tank today. Two small things and nothing else.",
  normal: "Short night. Three things today, and the scary one goes first.",
  full: "You’ve got fuel. Four things, and the scary one still goes first.",
};

export interface DayItem {
  at: number;
  time: string;
  title: string;
  note?: string;
  space?: SpaceKey;
  gym?: boolean;
}

export const TIMELINE: readonly DayItem[] = [
  { at: 9.5, time: "09:30", title: "Slow start", note: "Coffee before X" },
  { at: 10, time: "10:00", title: "Deep work on VaultShop", space: "minecraft", note: "2 h 30" },
  { at: 12.5, time: "12:30", title: "Lunch" },
  { at: 14, time: "14:00", title: "Call with Nadia", space: "zitemaker", note: "30 min" },
  { at: 15, time: "15:00", title: "Review what the agents did" },
  { gym: true, at: 18, time: "18:00", title: "Gym", space: "life", note: "Push day" },
  { at: 23.5, time: "23:30", title: "Lights out", note: "Last night was 01:20" },
];

/** It is 08:41 on Monday 7 December, and stays so: the day does not move while you look at it. */
export const NOW = { time: "08:41", at: 8.68, date: "Monday, 7 December" } as const;

export const SIGNALS: readonly Signal[] = [
  { id: "ci", src: "github", icon: "github", source: "GitHub, vaultshop", time: "8m", title: "Tests failed on main", text: "persistsSignsAfterRestart expected 4 signs, found 0.", urgent: true, unread: true },
  { id: "ticket", src: "discord", icon: "discord", source: "Discord, #support", time: "31m", title: "2 new tickets", text: "“my shop signs vanish after every restart??”", urgent: true, unread: true },
  { id: "nadia", src: "gmail", icon: "mail", source: "Gmail, Nadia", time: "1h", title: "Can we move our call?", text: "“Would 4pm tomorrow work instead? Totally fine if not.”", unread: true },
  { id: "invoice", src: "zitemaker", icon: "briefcase", source: "Zitemaker dashboard", time: "3h", title: "Invoice 0042 was opened", text: "Viewed twice, not paid yet" },
  { id: "dentist", src: "gmail", icon: "calendar", source: "Calendar", time: "5h", title: "Dentist on Monday, 11:00", text: "Added from your confirmation email" },
];

export const FILTERS: readonly { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "urgent", label: "Needs you" },
  { value: "github", label: "GitHub" },
  { value: "discord", label: "Discord" },
  { value: "gmail", label: "Mail" },
];

export const MICRO: readonly { id: string; title: string; time: string }[] = [
  { id: "water", title: "Refill your water", time: "1 min" },
  { id: "answer", title: "Answer one Discord ticket", time: "2 min" },
  { id: "drill", title: "One question on Bukkit threads", time: "2 min" },
];

export const PRESETS: readonly { value: Preset; label: string }[] = [
  { value: "45", label: "45 min" },
  { value: "noon", label: "Until 12:30" },
  { value: "bed", label: "Until bedtime" },
];

/** What waits at the door while you are locked in: its name, and what it has been up to. */
export const HELD: readonly { name: string; note: string; hot?: boolean }[] = [
  { name: "X", note: "Tried twice", hot: true },
  { name: "YouTube", note: "Quiet" },
  { name: "Steam and games", note: "Quiet" },
  { name: "Adult sites", note: "Quiet" },
];

export const BLOCKED: readonly string[] = HELD.map((each) => each.name);

export const SENTENCE = "I am choosing the timeline over the shop signs I promised to fix today.";

export const SEED_CARDS: Readonly<Record<SpaceId, readonly BoardCard[]>> = {
  zitemaker: [
    { id: "z1", col: 0, title: "Landing page for Nadia’s studio", meta: "Draft due Tue" },
    { id: "z2", col: 0, title: "Send December invoices", meta: "3 clients" },
    { id: "z3", col: 1, title: "Pricing page copy", meta: "Waiting on you" },
    { id: "z4", col: 2, title: "Design system tokens", meta: "Shipped Nov 30" },
  ],
  minecraft: [
    { id: "m1", col: 0, title: "Update the changelog", meta: "VaultShop 2.4" },
    { id: "m2", col: 0, title: "Test on the 1.21 server", meta: "20 min" },
    { id: "m3", col: 1, title: "Signs vanish after restart", meta: "2 players reporting" },
    { id: "m4", col: 2, title: "Economy rounding fix", meta: "Merged yesterday" },
  ],
  startup: [
    { id: "s1", col: 0, title: "Book conversation two", meta: "Before Friday" },
    { id: "s2", col: 0, title: "Write the five questions", meta: "No pitching" },
    { id: "s3", col: 1, title: "Notes from Sam’s call", meta: "Half written" },
    { id: "s4", col: 2, title: "Pick one audience", meta: "Solo agency owners" },
  ],
};

export const SEED_CHATS: Readonly<Record<StreamId, readonly Message[]>> = {
  today: [
    {
      id: "t",
      who: "thought",
      status: "done",
      secs: 4,
      steps: [
        { id: "sleep", label: "Checked sleep log (5h 50m)", source: "Sleep log", status: "done" },
        { id: "ci", label: "Read GitHub test failure on main", source: "GitHub · vaultshop", status: "done" },
        { id: "plan", label: "Kept today to three things", detail: "The scary one goes first.", status: "done" },
      ],
    },
    { id: "a", who: "liber", text: "Morning. You were up until 01:20, so I kept today to three things." },
    { id: "b", who: "receipt", text: "Moved gym from 17:00 to 18:00", effect: "gym" },
    { id: "c", who: "user", text: "ugh the sign bug is lowkey scaring me" },
    {
      id: "e",
      who: "liber",
      text: "It’s probably one listener saving too early. The red test on main is the same bug, so one fix clears both.",
      cite: { id: "ci", label: "Tests failed on main" },
      chips: ["Shrink it to 5 min", "Not yet"],
    },
    { id: "f", who: "proposal", text: "Add “Signs vanish after restart” to Minecraft", source: "From a Discord message, so I’m asking first", status: "open" },
  ],
  zitemaker: [
    { id: "z-a", who: "liber", text: "Nadia asked to move the call. I drafted a reply. You’re the one who sends it." },
    { id: "z-b", who: "draft", to: "Nadia", text: "Hi Nadia, 4pm tomorrow works. I’ll bring the first landing page draft.", status: "draft" },
  ],
  minecraft: [
    { id: "m-a", who: "liber", text: "Tests are red on main, and it’s the same sign bug your players report. One bug, two alarms." },
    { id: "m-b", who: "block", kind: "release" },
  ],
  startup: [
    { id: "s-a", who: "liber", text: "Five conversations before any code. You have one done. Who’s second?" },
    { id: "s-b", who: "user", text: "priya said she could intro me" },
    { id: "s-c", who: "liber", text: "Then the next step is one message to Priya. Two lines is enough." },
  ],
  life: [
    { id: "l-a", who: "liber", text: "Three short nights this week. Nothing to fix today, just an earlier lights out." },
    { id: "l-b", who: "block", kind: "sleep" },
  ],
  lockdown: [{ id: "k-a", who: "liber", text: "Say when. I’ll hold everything noisy until it’s over, and Claude Code’s updates still come through." }],
};

/** What Liber and you have said once the switch is thrown: Claude Code's relay, a request to open X, and Liber's answer. */
export function lockedChat(until: string): readonly Message[] {
  return [
    { id: "k-a", who: "liber", text: `Locked until ${until}. Claude Code’s updates still come through, everything else waits.` },
    { id: "k-b", who: "relay", title: "Claude Code found it", text: "SignStore saves before the chunk loads. Drafting a fix now." },
    { id: "k-c", who: "user", text: "open X for 5 min, I need to check something" },
    { id: "k-d", who: "liber", text: "Check what, exactly? Say it and I’ll find it for you, no feed attached." },
    { id: "k-e", who: "liber", text: `You’re deep in a fix that’s nearly done. X will still be there at ${until}.` },
  ];
}
