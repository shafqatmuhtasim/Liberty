import { Button } from "@liberty/ds";
import { Tag } from "../../shell/parts";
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
  if (active.length === 0) return <p className="text-body-sm text-ink-3">No standing permissions. Every action asks first.</p>;
  return (
    <ul className="grid gap-2" aria-label="Standing permissions">
      {active.map((grant) => (
        <li key={grant.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xs bg-raised p-3 border border-line">
          <div className="min-w-0">
            <p className="text-body-sm text-ink">
              {grant.account.label} · {grant.operation}
            </p>
            <p className="text-caption break-words text-ink-3">{grantWords(grant)}</p>
          </div>
          <div className="flex items-center gap-2">
            <Tag>{expiryWords(grant.expiresAt, now).replace("Expires", "Ends")}</Tag>
            <Button size="xs" disabled={busy} onClick={() => onRevoke(grant.id)} aria-label={`Revoke permission for ${grant.account.label} ${grant.operation}`}>
              Revoke
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}
