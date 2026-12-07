import type { Proposal, Receipt, StateVersion } from '@liberty/domain';
import type { LocalVault } from '../vault';

export function clientCompileTimeProofs(vault: LocalVault, proposal: Proposal, receipt: Receipt) {
  // @ts-expect-error proposals carry text and are never persisted on device (Option B)
  void vault.write([{ e: 'proposal', v: proposal }], 0 as StateVersion);

  // @ts-expect-error receipts are RAM-only and cannot be written to IndexedDB vault
  void vault.write([{ e: 'receipt', v: receipt }], 0 as StateVersion);
}
