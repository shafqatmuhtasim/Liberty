import { Button, JewelTile, ShieldIcon, ToneTag } from "@liberty/ds";
import { Rows, Well } from "../parts";
import type { GrantWire } from "./types";
import { expiryWords, grantWords } from "./words";

export interface GrantsListProps {
  readonly grants: readonly GrantWire[];
  readonly now: number;
  readonly busy: boolean;
  readonly onRevoke: (id: string) => void;
}

/** Standing permissions the owner has given. Only active ones are listed; each can be taken back at once. */
export function GrantsList({ grants, now, busy, onRevoke }: GrantsListProps) {
  const active = grants.filter((g) => g.active);
  if (active.length === 0) return <Well>No standing permissions. Every action asks first.</Well>;
  return (
    <Rows label="Standing permissions">
      {active.map((grant) => (
        <li key={grant.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="flex min-w-0 items-start gap-3">
            <JewelTile tone="emerald" size="md">
              <ShieldIcon filled />
            </JewelTile>
            <div className="min-w-0">
              <p className="text-body-sm text-ink">
                {grant.account.label} · {grant.operation}
              </p>
              <p className="text-caption break-words text-ink-3">{grantWords(grant)}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ToneTag>{expiryWords(grant.expiresAt, now).replace("Expires", "Ends")}</ToneTag>
            <Button size="xs" disabled={busy} onClick={() => onRevoke(grant.id)} aria-label={`Revoke permission for ${grant.account.label} ${grant.operation}`}>
              Revoke
            </Button>
          </div>
        </li>
      ))}
    </Rows>
  );
}
