import { useItems } from "@liberty/client";
import { Button, CalendarIcon, Card, GlobeIcon, Mark, SearchIcon, Tile } from "@liberty/ds";
import type { ComponentType } from "react";
import { DiscordLogo, GmailLogo, GoogleCalendarLogo } from "./brand-logos";
import type { LogoProps } from "./brand-logos";
import { textDraft, tokenKey } from "./chat-draft";
import type { ChatDraft } from "./chat-draft";
import { useShell } from "./context";
import { useSystemStatus } from "./system";
import type { SystemStatus } from "./system";

export type StarterKind = "plan" | "find" | "research";

export interface StarterSpace {
  readonly id: string;
  readonly name: string;
}

/** The words a starter puts in the composer for you to finish. Nothing here is sent. */
export function starterDraft(kind: StarterKind, space?: StarterSpace): ChatDraft {
  if (kind === "find") return textDraft("Find the tasks, documents and conversations about ");
  if (kind === "research") return textDraft("/research ");
  if (!space) return textDraft("Plan my day around my open priorities and upcoming events.");
  return [
    { type: "text", text: "Plan my day around " },
    { type: "token", key: tokenKey("ref"), token: { kind: "ref", ref: { kind: "space", id: space.id, label: space.name } } },
    { type: "text", text: " and leave the evening free." },
  ];
}

/**
 * What the Connect line says, or null when there is nothing to nudge: before the server has answered, or once both
 * email and calendar are live.
 */
export function connectorNudge(system: SystemStatus | null): string | null {
  if (system === null) return null;
  const live = new Set(system.connectors.filter((connector) => connector.mode === "live").map((connector) => connector.id));
  const email = live.has("gmail");
  const calendar = live.has("gcal");
  if (email && calendar) return null;
  if (email) return "Connect your calendar so Liber can plan around it";
  if (calendar) return "Connect your email so Liber can plan around it";
  return "Connect your email and calendar so Liber can plan around them";
}

/** Liber's mark and the one question a new chat asks. */
export function NewChatIntro() {
  return (
    <div className="arrive flex flex-col items-center px-4 pb-4.5 text-center">
      <span aria-hidden="true" className="block w-8 text-accent">
        <Mark brand="liber" />
      </span>
      <h2 className="mt-3.5 text-heading text-balance text-ink">What should we work on?</h2>
    </div>
  );
}

const STARTERS: readonly { readonly kind: StarterKind; readonly title: string; readonly hint: string; readonly icon: ComponentType<{ size?: number }> }[] = [
  { kind: "plan", title: "Plan", hint: "Your day or a Space", icon: CalendarIcon },
  { kind: "find", title: "Find", hint: "Tasks, docs and chats", icon: SearchIcon },
  { kind: "research", title: "Research", hint: "The web, with a report", icon: GlobeIcon },
];

/** Three ways to begin. Each fills the composer with words you can change; a narrow column stacks them as rows. */
export function StarterCards({ onStart }: { onStart: (kind: StarterKind) => void }) {
  return (
    <div className="@container px-4">
      <ul aria-label="Ways to begin" className="grid grid-cols-1 gap-2 @md:grid-cols-3 @md:gap-3">
        {STARTERS.map(({ kind, title, hint, icon: Icon }) => (
          <li key={kind} className="flex min-w-0">
            <Tile
              variant="starter"
              onClick={() => {
                onStart(kind);
              }}
              className="flex items-center gap-3 @md:flex-col @md:items-start @md:gap-0"
            >
              <span className="inline-grid shrink-0 text-ink-2 @md:mb-4.5">
                <Icon size={18} />
              </span>
              <span className="text-control text-ink">{title}</span>
              <span className="ms-auto text-end text-label text-pretty text-ink-3 @md:ms-0 @md:text-start">{hint}</span>
            </Tile>
          </li>
        ))}
      </ul>
    </div>
  );
}

const NUDGE_LOGOS: readonly { readonly id: string; readonly Logo: ComponentType<LogoProps> }[] = [
  { id: "gmail", Logo: GmailLogo },
  { id: "gcal", Logo: GoogleCalendarLogo },
  { id: "discord", Logo: DiscordLogo },
];

/** One quiet line under the starters while email or calendar is not connected yet. */
export function ConnectorNudge({ system, onConnect }: { system: SystemStatus | null; onConnect: () => void }) {
  const line = connectorNudge(system);
  if (line === null) return null;
  return (
    <div className="arrive mt-8 flex flex-wrap items-center justify-center gap-3 px-4 text-center">
      <span aria-hidden="true" className="flex ps-1.5">
        {NUDGE_LOGOS.map(({ id, Logo }) => (
          <Card key={id} padding="none" className="-ms-1.5 grid size-6.5 place-items-center">
            <Logo size={15} />
          </Card>
        ))}
      </span>
      <p className="text-label text-pretty text-ink-3">{line}</p>
      <Button variant="ghost" size="xs" onClick={onConnect}>
        Connect
      </Button>
    </div>
  );
}

/** Under the new chat composer: the three starters and, while there is something to connect, the nudge. */
export function NewChatOffers({ onStart, onConnect }: { onStart: (draft: ChatDraft) => void; onConnect: () => void }) {
  const { spaceId } = useShell();
  const spaces = useItems("space");
  const system = useSystemStatus();
  const space = spaces.find((each) => each.id === spaceId) ?? spaces[0];
  return (
    <div className="arrive">
      <StarterCards
        onStart={(kind) => {
          onStart(starterDraft(kind, space ? { id: space.id, name: space.fields.name } : undefined));
        }}
      />
      <ConnectorNudge system={system} onConnect={onConnect} />
    </div>
  );
}
