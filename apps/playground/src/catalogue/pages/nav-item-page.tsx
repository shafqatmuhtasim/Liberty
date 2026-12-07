import { NavItem, SpaceOrb } from "@liberty/ds";
import { GraduationCapIcon, LockSimpleIcon, TrayIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

const PLACES = ["Today", "Inbox", "Learn"] as const;

export function NavItemPage() {
  const [place, setPlace] = useState<(typeof PLACES)[number]>("Today");
  return (
    <>
      <Section
        title="Rows"
        note="One place in the sidebar, as words: 34px, with an icon or a space's orb, a name and, at the end, a count or a quiet state. The place you are in is a raised row with a hairline and ink in full, not a colour. Hover is a wash, on a fine pointer only."
        code={`<NavItem label="Learn" icon={<GraduationCapIcon />} />
<NavItem label="Inbox" icon={<TrayIcon />} badge={3} badgeLabel="3 need you" />
<NavItem label="Lockdown" icon={<LockSimpleIcon />} trailing="Off" />
<NavItem label="Minecraft" icon={<SpaceOrb space="minecraft" />} current />`}
      >
        <Stage tone="surface">
          <div className="flex w-56 flex-col gap-px rounded-lg bg-rail p-2">
            <NavItem label="Learn" icon={<GraduationCapIcon size={17} />} />
            <NavItem label="Inbox" icon={<TrayIcon size={17} />} badge={3} badgeLabel="3 need you" />
            <NavItem label="Lockdown" icon={<LockSimpleIcon size={17} />} trailing="Off" />
            <NavItem label="Minecraft" icon={<SpaceOrb space="minecraft" size="sm" lit />} current />
            <NavItem label="Startup" icon={<SpaceOrb space="startup" size="sm" />} held />
          </div>
        </Stage>
      </Section>

      <Section
        title="Tabs"
        note="The same places in a phone's bottom bar: the icon over its name, with the count on the corner. Each is at least 44px high."
        code={`<NavItem layout="tab" label="Today" icon={<SunHorizonIcon />} current />`}
      >
        <Stage tone="canvas">
          <SpecimenRow>
            {PLACES.map((name) => (
              <Specimen key={name} label={name === place ? "Current" : "Other"}>
                <NavItem
                  layout="tab"
                  label={name}
                  current={name === place}
                  icon={name === "Inbox" ? <TrayIcon size={22} /> : name === "Learn" ? <GraduationCapIcon size={22} /> : <LockSimpleIcon size={22} />}
                  onClick={() => {
                    setPlace(name);
                  }}
                />
              </Specimen>
            ))}
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "label", type: "string (required)", description: "The place, as visible words. It is also the accessible name." },
            { name: "icon / activeIcon", type: "ReactNode", description: "A Phosphor icon (17px for a row, 22px for a tab) or a SpaceOrb. activeIcon, in fill weight, shows while current." },
            { name: "current", type: "boolean", description: "The place you are in: a raised row, aria-current=page." },
            { name: "held", type: "boolean", description: "A place that waits while you are locked in: quieter ink." },
            { name: "badge / badgeLabel", type: "number / string", description: "A count, and how it is spoken after the name." },
            { name: "trailing", type: "ReactNode", description: "What sits at the end of a row: a quiet word such as Off, or a lamp." },
            { name: "layout", type: '"row" | "tab"', description: "A sidebar line, or a bottom-bar place. Default row." },
            { name: "surface", type: "BadgeSurface", description: "What the item sits on, so its badge is ringed in it. Default rail for a row and canvas for a tab." },
          ]}
        />
      </Section>
    </>
  );
}
