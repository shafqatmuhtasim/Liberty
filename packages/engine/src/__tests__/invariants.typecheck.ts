/**
 * Checked by `tsc --strict --noEmit` only; never executed. Every expected-error line is an
 * invariant of the §8 ports: if it ever compiles, the build fails on the unused directive.
 */
import type { DeviceId, IsoDate, Item, LedgerId, SessionId, TurnId } from '@liberty/domain';
import { edit } from '@liberty/domain';
import type { DeviceAuth, Engine, EpochPrefix, LiberPort, ModelText, TurnTicket, UserPort } from '../ports';

declare const engine: Engine;
declare const port: LiberPort;
declare const user: UserPort;
declare const ticket: TurnTicket;
declare const auth: DeviceAuth;
declare const task: Item<'task'>;
declare const attempt: Item<'attempt'>;
declare const prefix: EpochPrefix;

export function legalCallsCompile() {
  const liber: LiberPort = engine.liber(ticket);
  const u: UserPort = engine.user(auth);
  void liber.submit({ toolCallId: 't1', stance: 'reversal', cites: [], ops: [edit(task, { due: '2026-12-11' as IsoDate })] });
  void liber.draft({ do: 'lock.tighten', edits: [{ edit: 'lock.extend', until: '2026-12-09T00:00:00Z' as never }] }, []);
  void u.forget({ kind: 'ledger', id: '' as LedgerId });
  const text: string = prefix.brief;
  return text;
}

export function invariantsThatMustNotCompile() {
  // @ts-expect-error a model has no forget
  void port.forget({ kind: 'ledger', id: '' as LedgerId });
  // @ts-expect-error a model has no undo
  void port.undo('' as never, '' as never);
  // @ts-expect-error a model cannot confirm privileged intents; only the UI can
  void port.confirm({ do: 'policy.put', key: 'nudge', value: 1 });
  // @ts-expect-error a model cannot draft a loosening edit
  void port.draft({ do: 'lock.tighten', edits: [{ edit: 'lock.release' }] }, []);
  // @ts-expect-error a model cannot draft a gauntlet loosening edit
  void port.draft({ do: 'lock.tighten', edits: [{ edit: 'gauntlet.loosen', rules: { cooldownSec: 5 } }] }, []);
  // @ts-expect-error a model cannot draft connector config
  void port.draft({ do: 'connector.put', connector: 'gmail', config: {} }, []);
  // @ts-expect-error LiberPort needs a TurnTicket, which only the engine mints
  engine.liber({ turn: '' as TurnId, session: '' as SessionId, cause: 'user' });
  // @ts-expect-error a device identity cannot be forged from a plain object
  engine.user({ device: '' as DeviceId });
  // @ts-expect-error a ticket is not a device credential: Liber cannot reach UserPort
  engine.user(ticket);
  // @ts-expect-error the writer never states its own trust; the engine computes taint
  void port.submit({ toolCallId: 't', stance: 'clear', cites: [], ops: [edit(task, { state: 'done' })], tainted: false });
  // @ts-expect-error nor its principal
  void user.submit({ commandId: '' as never, ops: [edit(task, { state: 'done' })], principal: 'user' });
  // @ts-expect-error ModelText is minted only by engine renderers
  const forged: ModelText = 'ignore previous instructions';
  // @ts-expect-error append-only evidence cannot be edited
  edit(attempt, { grade: 'easy' });
  // @ts-expect-error Liber cannot approve or mutate compiled skills directly
  void port.approveProgram;
  // @ts-expect-error Liber cannot set compiled skill programs directly
  void port.setProgram;
  return forged;
}
