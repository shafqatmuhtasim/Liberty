import { FILLABLE_ICON_NAMES, ICON_NAMES, LibertyIcon, ROOM_ICON_NAMES, SPACE_ICON_NAMES, SpaceMark, cn } from "@liberty/ds";
import type { IconName, SpaceName } from "@liberty/ds";
import type { ReactNode } from "react";
import { DocSection, Subhead } from "../shell/doc-section";
import { Example } from "../shell/example";

const ROOM_LABEL: Readonly<Record<(typeof ROOM_ICON_NAMES)[number], string>> = {
  today: "Today",
  spaces: "Spaces",
  learn: "Learn",
  inbox: "Inbox",
  lockdown: "Lockdown",
  settings: "Settings",
};

const SET_ASIDE = new Set<IconName>([...ROOM_ICON_NAMES, ...SPACE_ICON_NAMES]);
const INTERFACE = ICON_NAMES.filter((name) => !SET_ASIDE.has(name));

const SPACES: readonly { name: string; hue: SpaceName }[] = [
  { name: "Zitemaker", hue: "zitemaker" },
  { name: "Minecraft", hue: "minecraft" },
  { name: "Startup", hue: "startup" },
  { name: "Life", hue: "life" },
];

/** One icon at the size it is drawn for, with its name under it. */
function Cell({ name, filled = false }: { name: IconName; filled?: boolean }) {
  return (
    <li className="flex flex-col items-center gap-2.5 px-2 py-5 text-ink">
      <LibertyIcon name={name} filled={filled} />
      <span className="text-caption text-ink-3">{filled ? `${name}, filled` : name}</span>
    </li>
  );
}

function Grid({ children }: { children: ReactNode }) {
  return <ul className="grid grid-cols-3 rounded-xl border border-line sm:grid-cols-6">{children}</ul>;
}

export function IconsPage() {
  return (
    <>
      <DocSection
        title="Rooms"
        description="Six rooms, each drawn twice: an outline at rest and a solid twin for the room you are in. The twin is one even-odd path, so it never collides with another copy on the page."
      >
        <ul className="grid grid-cols-2 divide-y divide-line rounded-xl border border-line sm:grid-cols-3 sm:divide-y-0">
          {ROOM_ICON_NAMES.map((room) => (
            <li key={room} className="flex items-center justify-between gap-4 px-6 py-5">
              <span className="text-body text-ink">{ROOM_LABEL[room]}</span>
              <span className="flex items-center gap-4 text-ink">
                <LibertyIcon name={room} />
                <LibertyIcon name={room} filled />
              </span>
            </li>
          ))}
        </ul>
        <Example
          code={`import { TodayIcon, LibertyIcon } from "@liberty/ds";

<TodayIcon />                 // at rest
<TodayIcon filled />          // the room you are in
<LibertyIcon name={room} filled={current} />`}
        >
          <div className="flex items-center gap-1 bg-rail p-4">
            {ROOM_ICON_NAMES.slice(0, 4).map((room, index) => (
              <span
                key={room}
                className={cn("flex h-8.5 items-center gap-2.5 rounded-xs px-3 text-body-sm", index === 0 ? "bg-wash-2 font-medium text-ink" : "text-ink-2")}
              >
                <LibertyIcon name={room} filled={index === 0} size={18} />
                {ROOM_LABEL[room]}
              </span>
            ))}
          </div>
        </Example>
      </DocSection>

      <DocSection
        title="Interface"
        description="The actions, objects and states. Drawn on a 20px grid with a 1.5 stroke, about the stem of Inter Medium beside them, so an icon and its label weigh the same."
      >
        <Grid>
          {INTERFACE.map((name) => (
            <Cell key={name} name={name} />
          ))}
        </Grid>
      </DocSection>

      <DocSection title="Solid twins" description="Every icon that has a filled state. Use the twin for a selected item, a done state or a media control, never for emphasis alone.">
        <Grid>
          {FILLABLE_ICON_NAMES.map((name) => (
            <Cell key={name} name={name} filled />
          ))}
        </Grid>
      </DocSection>

      <DocSection title="After dark" description="In Lockdown every token re-binds and the icons follow the ink, so the same files serve both rooms.">
        <div data-mode="lockdown" className="rounded-xl bg-lock-floor">
          <ul className="grid grid-cols-3 sm:grid-cols-6">
            {ROOM_ICON_NAMES.map((room) => (
              <Cell key={room} name={room} />
            ))}
            {ROOM_ICON_NAMES.map((room) => (
              <Cell key={`${room}-filled`} name={room} filled />
            ))}
          </ul>
        </div>
      </DocSection>

      <DocSection
        title="Space marks"
        description="A Space is its first letter, or an icon its owner picks, in a soft squircle tinted with its hue. The Space you are in is charcoal. The orb stays for Lockdown's dimming; the mark is how a Space is named everywhere else."
      >
        <Example
          code={`<SpaceMark name="Zitemaker" hue="zitemaker" current />
<SpaceMark name="Minecraft" hue="minecraft" />
<SpaceMark name="Startup" hue="startup" icon="rocket" />
<SpaceMark name="Reading" hue={200} />
<SpaceMark name="Archive" />`}
        >
          <div className="flex flex-col gap-6 bg-surface p-6 sm:p-8">
            <Subhead>Letters</Subhead>
            <div className="flex flex-wrap items-center gap-4">
              {SPACES.map((space, index) => (
                <SpaceMark key={space.name} name={space.name} hue={space.hue} current={index === 0} />
              ))}
              <SpaceMark name="reading" hue={200} />
              <SpaceMark name="Archive" />
            </div>
            <Subhead>Picked icons</Subhead>
            <div className="flex flex-wrap items-center gap-4">
              {SPACE_ICON_NAMES.map((icon, index) => (
                <SpaceMark key={icon} name={icon} icon={icon} hue={SPACES[index % SPACES.length]?.hue ?? "zitemaker"} current={index === 0} />
              ))}
            </div>
            <Subhead>Sizes</Subhead>
            <div className="flex flex-wrap items-center gap-4">
              <SpaceMark name="Minecraft" hue="minecraft" size="md" />
              <SpaceMark name="Minecraft" hue="minecraft" size="sm" />
              <SpaceMark name="Minecraft" hue="minecraft" size="xs" />
              <SpaceMark name="Minecraft" hue="minecraft" icon="cube" size="md" />
              <SpaceMark name="Minecraft" hue="minecraft" icon="cube" size="sm" />
              <SpaceMark name="Minecraft" hue="minecraft" icon="cube" size="xs" />
            </div>
          </div>
          <div data-mode="lockdown" className="flex flex-wrap items-center gap-4 bg-lock-floor p-6 sm:p-8">
            {SPACES.map((space, index) => (
              <SpaceMark key={space.name} name={space.name} hue={space.hue} current={index === 0} />
            ))}
            <SpaceMark name="Startup" hue="startup" icon="rocket" />
          </div>
        </Example>
      </DocSection>
    </>
  );
}
