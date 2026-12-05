import type { Skill, SpaceId } from "./types";

export const COLUMNS: readonly string[] = ["To do", "Doing", "Done"];

export interface SpaceFacts {
  decisions: readonly (readonly [string, string])[];
  people: readonly (readonly [string, string])[];
}

export const SPACE_FACTS: Readonly<Record<SpaceId, SpaceFacts>> = {
  zitemaker: {
    decisions: [["No more rushed fixed-price jobs", "Decided 28 Nov, after the March overrun"], ["One revision round included", "Decided 14 Nov"]],
    people: [["Nadia", "Prefers calls after 15:00. Replies fast on email."], ["Rafi", "Does illustration. Pay on delivery."]],
  },
  minecraft: {
    decisions: [["Drop 1.19 support in 3.0", "Decided 21 Nov"], ["Free updates for all 2.x buyers", "Decided 2 Oct"]],
    people: [["Mika", "Beta server owner. Best bug reports you get."], ["Tom", "Helps in #support on weekends."]],
  },
  startup: {
    decisions: [["No code until five conversations", "Decided 19 Nov"], ["Solo agency owners first", "Decided 26 Nov"]],
    people: [["Sam", "Runs a two-person studio. Said “I’d pay for this” once."], ["Priya", "Intro to three more owners, if you ask."]],
  },
};

export const RELEASE: readonly (readonly [string, string])[] = [
  ["r1", "Reproduce the sign bug"],
  ["r2", "Fix and add a test"],
  ["r3", "Test on the 1.21 server"],
  ["r4", "Write the changelog"],
  ["r5", "Upload and announce"],
];

export const ROADMAP: readonly (readonly [string, string])[] = [
  ["Now", "Talk to five owners who have this problem"],
  ["Next", "Clickable prototype, no backend"],
  ["Later", "Waitlist, only if three of five ask"],
];

export const HABITS: readonly (readonly [string, string])[] = [
  ["Asleep before midnight", "11001010011000"],
  ["Gym", "10101001010100"],
  ["One deep work block", "11101111011110"],
  ["No X before noon", "01101110111010"],
];

export const NIGHTS: readonly (readonly [string, number | null])[] = [
  ["Sat", 7.4],
  ["Sun", 6.9],
  ["Mon", 5.8],
  ["Tue", 7.1],
  ["Wed", null],
  ["Thu", 6.2],
  ["Fri", 5.5],
];

export const SKILLS: readonly Skill[] = [
  { id: "threads", label: "Threads", x: 96, y: 62, level: 4 },
  { id: "locks", label: "Locks", x: 330, y: 50, level: 3 },
  { id: "scheduler", label: "Bukkit scheduler", x: 196, y: 168, level: 2 },
  { id: "async", label: "Async events", x: 420, y: 184, level: 1 },
  { id: "futures", label: "CompletableFuture", x: 286, y: 286, level: 0 },
];

export const EDGES: readonly (readonly [string, string])[] = [
  ["threads", "scheduler"],
  ["locks", "scheduler"],
  ["locks", "async"],
  ["scheduler", "futures"],
  ["async", "futures"],
];

export const DRILLS: Readonly<Record<string, readonly string[]>> = {
  threads: ["Two threads add to the same ArrayList. What can go wrong?", "What does add() change besides the element slot?", "If both read size as 3, where do both write?"],
  locks: ["When would you pick a ReadWriteLock over synchronized?", "How often are signs read compared with written?", "Can two readers hold it at once? Why does that help?"],
  scheduler: ["Your async task writes the sign file. Which thread should read the world, and why?", "Which thread is the Bukkit API safe to call from?", "What does your task touch that the main thread also touches?"],
  async: ["An async chat event wants to teleport the player. What do you do?", "Is teleport safe off the main thread?", "How would you hand that one line back to the main thread?"],
  futures: ["What does thenApplyAsync change compared with thenApply?", "Which thread runs the function in each case?", "What if the future is already complete?"],
};

export const REVEAL = "Read the world on the main thread, copy what you need, then write the file off-thread from that copy.";

export const LOOPS: readonly (readonly [string, string])[] = [
  ["Late scrolling on X", "Two slips this week, both after 00:30"],
  ["Gaming instead of starting", "None since Sunday"],
];
