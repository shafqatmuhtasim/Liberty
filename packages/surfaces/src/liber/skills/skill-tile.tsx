import { IconScale, SpaceMark, SparkIcon, Tile } from "@liberty/ds";
import type { ReactNode } from "react";
import { GmailLogo, GoogleCalendarLogo } from "../../shell/brand-logos";
import { spaceHue, spaceIcon } from "../../shell/space-look";
import type { SkillAttribution } from "./catalog-scope";

/** Honest footer attribution: Space mesh tile, live connector logo, or quiet sparkle + area. */
export function SkillAttributionBadge({ attribution }: { readonly attribution: SkillAttribution }) {
  switch (attribution.kind) {
    case "space":
      return (
        <span className="inline-flex min-w-0 items-center gap-2 text-label text-ink-2">
          <SpaceMark name={attribution.space.fields.name} icon={spaceIcon(attribution.space)} hue={spaceHue(attribution.space)} size="xs" />
          <span className="truncate">{attribution.label}</span>
        </span>
      );
    case "connector":
      return (
        <span className="inline-flex min-w-0 items-center gap-2 text-label text-ink-2">
          {attribution.connector === "gmail" ? <GmailLogo size={16} /> : <GoogleCalendarLogo size={16} />}
          <span className="truncate">{attribution.label}</span>
        </span>
      );
    case "area":
      return (
        <span className="inline-flex min-w-0 items-center gap-2 text-label text-ink-2">
          <span aria-hidden="true" className="inline-flex shrink-0 text-ink-3">
            <SparkIcon size={16} />
          </span>
          <span className="truncate">{attribution.label}</span>
        </span>
      );
  }
}

export interface SkillTileProps {
  readonly icon: ReactNode;
  readonly title: string;
  readonly description: string;
  readonly attribution: SkillAttribution;
  /** Top-trailing interactive sibling (Switch for installed skills, Add IconButton for catalog skills). */
  readonly control: ReactNode;
  readonly badge?: ReactNode;
  readonly onOpen: () => void;
}

/**
 * Clickable skill card with a non-nested sibling control (Switch or Add button),
 * 2-line description preview, and honest footer attribution.
 */
export function SkillTile({ icon, title, description, attribution, control, badge, onOpen }: SkillTileProps) {
  return (
    // The open button is the card's own surface, under the text: its focus ring follows the corners and
    // the switch or add button stays its sibling rather than its child.
    <div className="relative flex min-h-37.5 min-w-0 flex-col">
      <div className="absolute inset-0">
        <Tile variant="starter" aria-label={`Open ${title}`} onClick={onOpen} className="h-full" />
      </div>
      <div className="pointer-events-none relative flex flex-1 flex-col px-4 pt-4 pb-3.5">
        <div className="flex min-h-7.5 items-center gap-2.5">
          <span aria-hidden="true" className="inline-flex shrink-0 text-ink-2">
            <IconScale size={18}>{icon}</IconScale>
          </span>
          <span className="min-w-0 flex-1 truncate text-subhead text-ink">{title}</span>
          <div className="pointer-events-auto relative shrink-0">{control}</div>
        </div>
        <p className="mt-1.5 mb-4 line-clamp-2 min-h-10.5 text-body-sm text-ink-3">{description}</p>
        <div className="mt-auto flex min-w-0 items-center justify-between gap-2">
          <SkillAttributionBadge attribution={attribution} />
          {badge}
        </div>
      </div>
    </div>
  );
}
