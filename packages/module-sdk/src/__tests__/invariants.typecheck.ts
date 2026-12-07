/**
 * Checked by `tsc --strict --noEmit` only; never executed. Every expected-error
 * line is an invariant: if it ever compiles, the build fails on the unused directive.
 */
import type {
  Component,
  ConfirmedOutbound,
  ConnectorContext,
  ConnectorDef,
  ItemReader,
  ModuleBlockProps,
  OutboundMessage,
  ServerImpl,
  WebImpl,
} from '../index';
import { bound, defineModule, f } from '../index';

const releases = defineModule({
  id: 'releases',
  version: '1',
  blocks: { checklist: bound({ spaceId: f.ref('space') }, (p, read) => read.list('task', p.spaceId)) },
});
const github = defineModule({
  id: 'github',
  version: '1',
  blocks: { pulls: bound({}, () => []) },
  pages: { overview: { title: 'GitHub', rail: true } },
  connectors: ['github'],
});

declare const Checklist: Component<ModuleBlockProps>;
declare const Page: Component<{ readonly read: ItemReader }>;
declare const connector: ConnectorDef;
declare const message: OutboundMessage;
declare const ctx: ConnectorContext;

export const releasesWeb: WebImpl<typeof releases> = { blocks: { checklist: Checklist } };
export const githubWeb: WebImpl<typeof github> = { blocks: { pulls: Checklist }, pages: { overview: Page } };
export const githubServer: ServerImpl<typeof github> = { connectors: { github: connector } };
export const releasesServer: ServerImpl<typeof releases> = {};

export function invariantsThatMustNotCompile() {
  // @ts-expect-error a declared block must be implemented
  const missingBlock: WebImpl<typeof releases> = { blocks: {} };
  // @ts-expect-error a declared page must be implemented
  const missingPage: WebImpl<typeof github> = { blocks: { pulls: Checklist } };
  // @ts-expect-error an undeclared block cannot be smuggled in
  const extraBlock: WebImpl<typeof releases> = { blocks: { checklist: Checklist, other: Checklist } };
  // @ts-expect-error a declared connector must be implemented
  const missingConnector: ServerImpl<typeof github> = { connectors: {} };
  // @ts-expect-error a module without connectors implements none
  const strayConnector: ServerImpl<typeof releases> = { connectors: { github: connector } };
  // @ts-expect-error only the engine mints a confirmed outbound message
  const forged: ConfirmedOutbound = message;
  // @ts-expect-error a connector's send only accepts confirmed messages
  void connector.send?.(ctx, message);
  return [missingBlock, missingPage, extraBlock, missingConnector, strayConnector, forged];
}
