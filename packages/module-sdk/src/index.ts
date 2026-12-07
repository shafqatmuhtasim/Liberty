import type {
  AnyOp,
  BlockSpec,
  CalendarSpan,
  ConnectorId,
  ExternalFacts,
  ExternalText,
  ItemReader,
  KindDef,
  NonEmpty,
  OutboundMessage,
  SpaceId,
  TriggerSpec,
  UrgencyRule,
} from '@liberty/domain';

export type {
  AnyOp,
  BlockSpec,
  CalendarSpan,
  ConnectorId,
  ExternalFacts,
  ExternalText,
  Item,
  ItemId,
  ItemReader,
  KindDef,
  NonEmpty,
  OutboundMessage,
  Predicate,
  SpaceId,
  TriggerSpec,
  UrgencyRule,
} from '@liberty/domain';
export { archive, authored, bound, create, edit, f, measured, sealExternalText } from '@liberty/domain';

/** Stands in for React.FC<P>: the SDK stays free of any UI runtime. */
export type Component<P> = (props: P) => unknown;

export interface ModuleContract {
  readonly id: string;
  readonly version: string;
  /** Stored as "<id>/<name>". */
  readonly kinds?: Readonly<Record<string, KindDef>>;
  /** Unified visual surface: bound/measured blocks render BOTH in chat AND pinned live on Spaces via BlockFrame. */
  readonly blocks?: Readonly<Record<string, BlockSpec>>;
  readonly pages?: Readonly<Record<string, { readonly title: string; readonly rail: boolean }>>;
  readonly commands?: Readonly<Record<string, { readonly title: string }>>;
  readonly effects?: Readonly<Record<string, { readonly title: string }>>;
  /** Templates; inert until confirmed in UI. */
  readonly triggers?: Readonly<Record<string, TriggerSpec>>;
  readonly connectors?: readonly string[];
}

const MODULE_ID = /^[a-z][a-z0-9-]*$/;
const SURFACE_NAME = /^[a-z][a-z0-9_]*$/;
/** `body` is the reserved CAS preimage and label key for an item's body. */
const RESERVED_FIELDS: ReadonlySet<string> = new Set(['body']);

function contractIssues(c: ModuleContract): string[] {
  const issues: string[] = [];
  if (!MODULE_ID.test(c.id)) issues.push(`id "${c.id}" must match ${MODULE_ID}`);
  if (c.version.trim() === '') issues.push('version is empty');
  for (const surface of ['kinds', 'blocks', 'pages', 'commands', 'effects', 'triggers'] as const) {
    for (const name of Object.keys(c[surface] ?? {})) {
      if (!SURFACE_NAME.test(name)) issues.push(`${surface}.${name} must match ${SURFACE_NAME}`);
    }
  }
  for (const [name, def] of Object.entries(c.kinds ?? {})) {
    for (const field of Object.keys(def.fields)) {
      if (RESERVED_FIELDS.has(field)) issues.push(`kinds.${name}.${field} is reserved`);
    }
  }
  for (const name of c.connectors ?? []) {
    if (!SURFACE_NAME.test(name)) issues.push(`connectors.${name} must match ${SURFACE_NAME}`);
  }
  return issues;
}

/** Throws at import time on a malformed contract, so a bad module fails the build's first test run. */
export function defineModule<const M extends ModuleContract>(contract: M): M {
  const issues = contractIssues(contract);
  if (issues.length > 0) throw new TypeError(`module ${contract.id}: ${issues.join('; ')}`);
  return contract;
}

export interface ModuleBlockProps {
  readonly space: SpaceId | null;
  readonly params: Readonly<Record<string, unknown>>;
  readonly live: boolean;
  readonly read: ItemReader;
  submit(...ops: NonEmpty<AnyOp>): void;
}
interface WebSurfaces {
  blocks: Component<ModuleBlockProps>;
  pages: Component<{ readonly read: ItemReader }>;
  /** Submitted as the user's gesture. */
  commands: (input: string, read: ItemReader) => NonEmpty<AnyOp> | null;
  effects: { readonly fragmentShader: string; readonly uniforms: readonly string[] };
}
/** Declared but unimplemented = build error. There is no second list to update. */
export type WebImpl<M extends ModuleContract> = {
  readonly [S in keyof M & keyof WebSurfaces]: { readonly [N in keyof M[S]]: WebSurfaces[S] };
};
export type ServerImpl<M extends ModuleContract> = M extends { readonly connectors: readonly (infer N extends string)[] }
  ? { readonly connectors: { readonly [K in N]: ConnectorDef } }
  : Record<string, never>;

export interface ExternalDelta {
  readonly externalId: string;
  readonly revision: string;
  /** Repo, channel, label → mapped to a Space by user config. */
  readonly routeKey: string;
  readonly sender: ExternalText;
  readonly subject: ExternalText;
  /** → mirror_raw (TTL); the Main model can never read it. */
  readonly raw: ExternalText;
  readonly facts: ExternalFacts;
  /** Calendar rows. */
  readonly event: CalendarSpan | null;
  readonly deleted: boolean;
}
export interface ConnectorContext {
  readonly config: unknown;
  secret(name: string): Promise<string>;
  readonly signal: AbortSignal;
}
declare const confirmedTag: unique symbol;
/** Minted only by the engine after a UI confirmation. A connector cannot send anything else. */
export type ConfirmedOutbound = OutboundMessage & { readonly [confirmedTag]: true };
export interface ConnectorDef {
  readonly id: ConnectorId;
  sync(ctx: ConnectorContext, cursor: string | null): Promise<{ readonly deltas: readonly ExternalDelta[]; readonly cursor: string }>;
  webhook?(ctx: ConnectorContext, request: { readonly headers: Readonly<Record<string, string>>; readonly body: Uint8Array }): Promise<readonly ExternalDelta[]>;
  readonly urgencyRules: readonly UrgencyRule[];
  spaceMapping(config: unknown): ReadonlyMap<string, SpaceId>;
  send?(ctx: ConnectorContext, message: ConfirmedOutbound): Promise<void>;
}
