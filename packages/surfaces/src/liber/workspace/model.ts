/**
 * The wire shapes of `/api/v1/library/workspace`, and what the Library can say about them without a round trip.
 * The server decides whether anything may run; this only mirrors its answer and checks what it can see early.
 */
export type CapabilityState = "disabled" | "unavailable" | "untested" | "ready";

export interface FeatureStatus {
  readonly state: CapabilityState;
  readonly reason: string | null;
}

export interface CapabilityReport {
  readonly state: CapabilityState;
  readonly script: FeatureStatus;
  readonly render: FeatureStatus;
  readonly checkedAt: string | null;
}

export interface Limits {
  readonly wallMs: number;
  readonly cpuSeconds: number;
  readonly memoryBytes: number;
  readonly maxInputFiles: number;
  readonly maxInputBytes: number;
  readonly maxScriptBytes: number;
  readonly maxCsvLines: number;
  readonly maxOutputFiles: number;
  readonly maxOutputBytes: number;
  readonly maxLogBytes: number;
}

export interface WorkspaceView {
  readonly capability: CapabilityReport;
  readonly limits: Limits;
  readonly running: boolean;
}

export interface RunInput {
  readonly name: string;
  readonly content: string;
}

export interface RunOutputFile {
  readonly name: string;
  readonly sha256: string;
  readonly size: number;
  readonly base64: string;
}

export interface RunResult {
  readonly requestId: string | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
  readonly outputs: readonly RunOutputFile[];
}

export interface RunFailure {
  readonly code: string;
  readonly message: string;
}

/** A finished run that produced output, kept until a newer successful one replaces it. A failure never does. */
export interface KeptRun {
  readonly at: string;
  readonly inputs: readonly string[];
  readonly result: RunResult;
}

/** A v4 uuid for one run. `randomUUID` is missing on plain-http origins such as a Tailscale address, `getRandomValues` is not. */
export function newRunId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The server's file-name rule for inputs and outputs: a plain name, never a path. */
export const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export const STARTER_SCRIPT = `const fs = require("node:fs");

// Reads every file in /work/in, writes results to /work/out, and logs with console.log.
const [name] = fs.readdirSync("/work/in");
const [header, ...rows] = fs
  .readFileSync(\`/work/in/\${name}\`, "utf8")
  .trim()
  .split("\\n")
  .map((line) => line.split(","));

const totals = header.map((column, i) => \`\${column},\${rows.reduce((sum, row) => sum + (Number(row[i]) || 0), 0)}\`);
fs.writeFileSync("/work/out/totals.csv", \`column,total\\n\${totals.join("\\n")}\\n\`);
console.log(\`\${rows.length} rows\`);
`;

const STATE_WORDS: Readonly<Record<CapabilityState, string>> = {
  ready: "Ready",
  disabled: "Off",
  unavailable: "Not available on this server",
  untested: "Waiting for its safety check",
};

export const stateWord = (state: CapabilityState): string => STATE_WORDS[state];

const STATE_HELP: Readonly<Record<CapabilityState, string>> = {
  ready: "Scripts run in a sandbox with no network and no access to your files or the server.",
  disabled: "Script running is switched off on this server. Nothing you enter here is run.",
  unavailable: "This server cannot isolate scripts, so none is run.",
  untested: "The server runs scripts only after its safety check has passed. Run the check on the server, then check again.",
};

export const stateHelp = (state: CapabilityState): string => STATE_HELP[state];

const UNITS = ["B", "KB", "MB", "GB"] as const;

export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const shown = unit === 0 || value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${String(shown)} ${UNITS[unit] ?? "B"}`;
}

export const formatSeconds = (ms: number): string => `${String(Math.round(ms / 100) / 10)} s`;

const countLines = (text: string): number => text.split("\n").length - 1;

/** What is wrong with the files and script as they stand, using the server's own ceilings. Empty means it can be sent. */
export function problemsOf(script: string, inputs: readonly RunInput[], limits: Limits): string[] {
  const encoder = new TextEncoder();
  const problems: string[] = [];
  if (script.trim() === "") problems.push("Write a script first");
  if (encoder.encode(script).length > limits.maxScriptBytes) problems.push(`The script is over ${formatBytes(limits.maxScriptBytes)}`);
  if (inputs.length > limits.maxInputFiles) problems.push(`At most ${String(limits.maxInputFiles)} files`);
  const total = inputs.reduce((sum, f) => sum + encoder.encode(f.content).length, 0);
  if (total > limits.maxInputBytes) problems.push(`The files are over ${formatBytes(limits.maxInputBytes)} together`);
  for (const file of inputs) {
    if (!FILE_NAME.test(file.name)) problems.push(`${file.name} needs a plain name: letters, digits, dots, dashes`);
    if (file.content.includes("\0")) problems.push(`${file.name} is not a text file`);
    if (file.name.toLowerCase().endsWith(".csv") && countLines(file.content) > limits.maxCsvLines) problems.push(`${file.name} has more than ${String(limits.maxCsvLines)} lines`);
  }
  return [...new Set(problems)];
}

/** Adds a file, replacing one of the same name so a re-upload fixes a mistake. */
export const withFile = (inputs: readonly RunInput[], file: RunInput): RunInput[] => [...inputs.filter((f) => f.name.toLowerCase() !== file.name.toLowerCase()), file];

export const canRun = (view: WorkspaceView | null): boolean => view !== null && view.capability.script.state === "ready" && !view.running;

/** Decodes an output file to text for a preview, or null when it is not readable text or is too long to show. */
export function previewOf(file: RunOutputFile, maxChars = 4000): string | null {
  if (file.size > maxChars * 4) return null;
  let text: string;
  try {
    const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  if (text.includes("\0")) return null;
  return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
}

const FAILURE_WORDS: Readonly<Record<string, string>> = {
  disabled: "Script running is off.",
  unavailable: "This server cannot isolate scripts.",
  not_ready: "The safety check has not passed.",
  busy: "Another script is running. Try again in a moment.",
  cancelled: "The run was cancelled.",
  timeout: "The script took too long and was stopped.",
  resource_limit: "The script used more CPU, memory or disk than allowed and was stopped.",
  output_limit: "The script wrote more than allowed and was stopped.",
  output_rejected: "The script's output was refused.",
  script_failed: "The script failed.",
};

/** The headline for a failed run. The server's own message follows it, so nothing is lost. */
export const failureWord = (code: string): string => FAILURE_WORDS[code] ?? "The run could not finish.";

/** A failed call's code and message, whatever shape the server or the network gave. */
export function failureOf(status: number, body: unknown): RunFailure {
  const error = (typeof body === "object" && body !== null ? (body as { readonly error?: unknown }).error : null) ?? null;
  if (typeof error === "string") return { code: status === 400 ? "invalid" : "internal", message: error };
  return coded(error) ?? fallbackFailure(status);
}

function coded(error: unknown): RunFailure | null {
  if (typeof error !== "object" || error === null) return null;
  const { code, message } = error as { readonly code?: unknown; readonly message?: unknown };
  return typeof code === "string" && typeof message === "string" ? { code, message } : null;
}

const fallbackFailure = (status: number): RunFailure =>
  status === 401 ? { code: "unauthorized", message: "This device is not signed in to the server" } : { code: "internal", message: `The server refused this (${String(status)})` };
