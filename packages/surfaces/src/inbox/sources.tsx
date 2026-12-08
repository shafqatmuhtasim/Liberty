import type { Urgency } from "@liberty/domain";
import { CalendarBlankIcon, DiscordLogoIcon, EnvelopeSimpleIcon, GithubLogoIcon, GlobeSimpleIcon, PlugIcon } from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import type { TagTone } from "../shell/parts";
import { valueWords } from "../shell/words";

export interface SourceLook {
  readonly name: string;
  readonly icon: Icon;
}

const KNOWN: readonly { readonly match: RegExp; readonly look: SourceLook }[] = [
  { match: /github/, look: { name: "GitHub", icon: GithubLogoIcon } },
  { match: /zitemaker/, look: { name: "Zitemaker", icon: GlobeSimpleIcon } },
  { match: /discord/, look: { name: "Discord", icon: DiscordLogoIcon } },
  { match: /gcal|calendar/, look: { name: "Google Calendar", icon: CalendarBlankIcon } },
  { match: /gmail|mail/, look: { name: "Gmail", icon: EnvelopeSimpleIcon } },
];

/** A connector's name and glyph, from its id. One the surfaces do not know yet keeps its own name and a plug. */
export function sourceLook(source: string): SourceLook {
  const id = source.toLowerCase();
  return KNOWN.find((each) => each.match.test(id))?.look ?? { name: valueWords(source), icon: PlugIcon };
}

export const URGENCY: Readonly<Record<Urgency, { readonly label: string; readonly tone: TagTone; readonly rank: number; readonly line: string }>> = {
  now: { label: "Now", tone: "accent", rank: 0, line: "Needs you now" },
  soon: { label: "Soon", tone: "attention", rank: 1, line: "Today, when you surface" },
  fyi: { label: "FYI", tone: "plain", rank: 2, line: "No reply needed" },
};

export const URGENCIES: readonly Urgency[] = ["now", "soon", "fyi"];
