import type { ArtifactKind, BrowserApprovalPrompt, ProvenanceSource, SpaceId, StreamRef, VerifyIssue, WorkerStatus } from '@liberty/domain';
import type { ArtifactSummary, LiberPort, ModelText, TurnTicket } from '@liberty/engine/ports';

export interface ArtifactTouchedEvent {
  readonly action: 'created' | 'updated';
  readonly artifactId: string;
  readonly title: string;
  readonly kind: ArtifactKind;
  readonly rev: number;
  readonly summary?: string;
}

export interface BrowserFrameEvent {
  readonly sessionId: string;
  readonly url: string;
  readonly title: string;
  readonly imageBase64: string;
  readonly approval?: BrowserApprovalPrompt;
}

export type BrowserOp = 'open' | 'snapshot' | 'click' | 'type' | 'select' | 'scroll' | 'wait' | 'back' | 'close';

export interface RuntimeBrowserInput {
  readonly op: BrowserOp;
  readonly sessionId?: string;
  readonly url?: string;
  readonly ref?: string;
  readonly selector?: string;
  readonly text?: string;
  readonly value?: string;
  readonly direction?: 'up' | 'down';
  readonly pixels?: number;
  readonly ms?: number;
  readonly clear?: boolean;
  readonly pressEnter?: boolean;
}

export interface RuntimeBrowserResult {
  readonly ok: boolean;
  readonly text: ModelText;
  readonly sessionId?: string;
}

export type RuntimeWebInput =
  | { readonly op: 'search'; readonly queries: readonly string[]; readonly maxPerQuery?: number }
  | { readonly op: 'fetch'; readonly urls: readonly string[]; readonly focus?: string };

export type RuntimeArtifactInput =
  | { readonly op: 'list'; readonly q?: string; readonly kind?: ArtifactKind; readonly spaceId?: SpaceId }
  | { readonly op: 'read'; readonly id: string }
  | {
      readonly op: 'write';
      readonly kind: ArtifactKind;
      readonly title: string;
      readonly body: string;
      readonly spaceId: SpaceId | null;
      readonly sources?: readonly ProvenanceSource[];
      readonly note?: string;
    }
  | {
      readonly op: 'patch';
      readonly id: string;
      readonly expectedRev: number;
      readonly title?: string;
      readonly hunks?: readonly { readonly find: string; readonly replace: string }[];
      readonly body?: string;
      readonly sources?: readonly ProvenanceSource[];
      readonly note?: string;
    };

export type RuntimeArtifactResult =
  | {
      readonly ok: true;
      readonly summary: string;
      readonly artifact?: ArtifactSummary;
      readonly body?: string;
      readonly action?: 'created' | 'updated';
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly issues?: readonly VerifyIssue[];
    };

export type RuntimeExecInput =
  | {
      readonly runtime: 'node' | 'python';
      readonly code: string;
      readonly spaceId?: SpaceId | null;
      readonly timeoutMs?: number;
    }
  | {
      readonly skillId: string;
      readonly input?: Readonly<Record<string, unknown>>;
      readonly spaceId?: SpaceId | null;
      readonly timeoutMs?: number;
    };

export interface RuntimeExecResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly artifactsTouched: readonly ArtifactTouchedEvent[];
  readonly proposalsEmitted: readonly string[];
  readonly savedFiles: readonly string[];
  readonly tainted: boolean;
  readonly error?: string;
}

export type ConnectorProvider = 'status' | 'gmail' | 'gcal' | 'github' | 'discord' | 'zitemaker' | 'mcp';

export interface RuntimeConnectorInput {
  readonly provider: ConnectorProvider;
  readonly op: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

export interface RuntimeConnectorResult {
  readonly ok: boolean;
  readonly text: ModelText;
}

export interface WorkerProgressEvent {
  readonly workerId: string;
  readonly label: string;
  readonly status: WorkerStatus;
  readonly detail?: string;
  readonly runId?: string;
}

export interface DelegateTaskSpec {
  readonly label: string;
  readonly goal: string;
  readonly focus?: string;
  readonly urls?: readonly string[];
  readonly spaceId?: SpaceId | null;
  readonly mode?: 'auto' | 'research';
  readonly maxHops?: number;
}

export interface RuntimeDelegateInput {
  readonly tasks: readonly DelegateTaskSpec[];
}

export interface DelegateWorkerOutcome {
  readonly workerId: string;
  readonly label: string;
  readonly status: 'done' | 'failed';
  readonly summary: string;
  readonly sources: readonly ProvenanceSource[];
  readonly runId?: string;
}

export interface RuntimeDelegateResult {
  readonly ok: boolean;
  readonly text: ModelText;
  readonly workers: readonly DelegateWorkerOutcome[];
  readonly sources: readonly ProvenanceSource[];
}

/** Server-provided capability host for web, connectors, browser, verified artifacts, sandboxed exec, and read-only subagent delegation. Zero DB/node imports in liber. */
export interface RuntimeHost {
  web(input: RuntimeWebInput, signal: AbortSignal): Promise<{ readonly ok: boolean; readonly text: ModelText; readonly sources: readonly ProvenanceSource[] }>;
  connector?(input: RuntimeConnectorInput, signal: AbortSignal): Promise<RuntimeConnectorResult>;
  browser?(input: RuntimeBrowserInput, signal: AbortSignal): Promise<RuntimeBrowserResult>;
  delegate?(input: RuntimeDelegateInput, signal: AbortSignal): Promise<RuntimeDelegateResult>;
  artifact(input: RuntimeArtifactInput, signal: AbortSignal): Promise<RuntimeArtifactResult>;
  exec(input: RuntimeExecInput, signal: AbortSignal): Promise<RuntimeExecResult>;
  dispose?(): Promise<void> | void;
}

export interface RuntimeHostCallbacks {
  readonly port: LiberPort;
  readonly userText: string;
  readonly spaceId: SpaceId | null;
  readonly stream?: StreamRef;
  readonly runId?: string;
  readonly pullSteering?: () => readonly string[];
  emitArtifact(ev: ArtifactTouchedEvent): void;
  emitBrowserFrame?(ev: BrowserFrameEvent): void;
  emitWorker?(ev: WorkerProgressEvent): void;
}

export type RuntimeHostFactory = (ticket: TurnTicket, callbacks: RuntimeHostCallbacks) => RuntimeHost;
