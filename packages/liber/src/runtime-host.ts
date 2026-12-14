import type { ArtifactKind, ProvenanceSource, SpaceId, VerifyIssue } from '@liberty/domain';
import type { ArtifactSummary, LiberPort, ModelText, TurnTicket } from '@liberty/engine/ports';

export interface ArtifactTouchedEvent {
  readonly action: 'created' | 'updated';
  readonly artifactId: string;
  readonly title: string;
  readonly kind: ArtifactKind;
  readonly rev: number;
  readonly summary?: string;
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

export interface RuntimeExecInput {
  readonly runtime: 'node' | 'python';
  readonly code: string;
  readonly spaceId?: SpaceId | null;
  readonly timeoutMs?: number;
}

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

/** Server-provided capability host for web, connectors, verified artifacts, and sandboxed exec. Zero DB/node imports in liber. */
export interface RuntimeHost {
  web(input: RuntimeWebInput, signal: AbortSignal): Promise<{ readonly ok: boolean; readonly text: ModelText; readonly sources: readonly ProvenanceSource[] }>;
  connector?(input: RuntimeConnectorInput, signal: AbortSignal): Promise<RuntimeConnectorResult>;
  artifact(input: RuntimeArtifactInput, signal: AbortSignal): Promise<RuntimeArtifactResult>;
  exec(input: RuntimeExecInput, signal: AbortSignal): Promise<RuntimeExecResult>;
  dispose?(): Promise<void> | void;
}

export interface RuntimeHostCallbacks {
  readonly port: LiberPort;
  readonly userText: string;
  readonly spaceId: SpaceId | null;
  emitArtifact(ev: ArtifactTouchedEvent): void;
}

export type RuntimeHostFactory = (ticket: TurnTicket, callbacks: RuntimeHostCallbacks) => RuntimeHost;
