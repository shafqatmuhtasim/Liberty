import { RailItem } from "@liberty/ds";
import { HouseSimpleIcon, TrayIcon, SidebarSimpleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

const ROOMS = ["today", "inbox", "drawer"] as const;
type Room = (typeof ROOMS)[number];

export function RailItemPage() {
  const [room, setRoom] = useState<Room>("today");
  return (
    <>
      <Section
        title="States"
        note="The rail sits on the canvas. Each place is a 38px tile: a quiet tile with an ink glyph, firmer on hover, and charcoal with a pale glyph for the room you are in. A space can be its own luminous orb. A tool takes no tile."
        code={`<RailItem label="Inbox" icon={<TrayIcon />} />
<RailItem
  label="Today"
  icon={<HouseSimpleIcon />}
  activeIcon={<HouseSimpleIcon weight="fill" />}
  current
/>
<RailItem label="Inbox" icon={<TrayIcon />} badge={3} badgeLabel="3 urgent" />`}
      >
        <Stage tone="canvas">
          <SpecimenRow>
            <Specimen label="Rest">
              <RailItem label="Inbox" icon={<TrayIcon />} />
            </Specimen>
            <Specimen label="Hover">
              <RailItem label="Inbox" icon={<TrayIcon />} data-force="hover" />
            </Specimen>
            <Specimen label="Pressed">
              <RailItem label="Inbox" icon={<TrayIcon />} data-force="pressed" />
            </Specimen>
            <Specimen label="Active">
              <RailItem label="Today" icon={<HouseSimpleIcon />} activeIcon={<HouseSimpleIcon weight="fill" />} current />
            </Specimen>
            <Specimen label="Focus">
              <RailItem label="Inbox" icon={<TrayIcon />} data-force="focus" />
            </Specimen>
            <Specimen label="Badge">
              <RailItem label="Inbox" icon={<TrayIcon />} badge={3} badgeLabel="3 urgent" />
            </Specimen>
            <Specimen label="A letter">
              <RailItem label="Zitemaker">Z</RailItem>
            </Specimen>
            <Specimen label="A tool">
              <RailItem label="Show or hide Liber" icon={<SidebarSimpleIcon />} tile={false} />
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Live"
        note="Press Enter or click to move the current room. Hover or focus for the tooltip."
        code={`<RailItem
  label="Show Liber"
  shortcut="Ctrl J"
  tile={false}
  icon={<SidebarSimpleIcon />}
  pressed={open}
  onClick={() => setOpen((value) => !value)}
/>`}
      >
        <Stage tone="canvas">
          <div className="flex w-fit flex-col gap-1.25">
            <RailItem
              label="Today"
              icon={<HouseSimpleIcon />}
              activeIcon={<HouseSimpleIcon weight="fill" />}
              current={room === "today"}
              onClick={() => setRoom("today")}
            />
            <RailItem
              label="Inbox"
              icon={<TrayIcon />}
              activeIcon={<TrayIcon weight="fill" />}
              current={room === "inbox"}
              badge={3}
              badgeLabel="3 urgent"
              onClick={() => setRoom("inbox")}
            />
            <RailItem
              label={room === "drawer" ? "Hide Liber" : "Show Liber"}
              shortcut="Ctrl J"
              tile={false}
              icon={<SidebarSimpleIcon />}
              pressed={room === "drawer"}
              onClick={() => setRoom((value) => (value === "drawer" ? "today" : "drawer"))}
            />
          </div>
          <p className="mt-4 text-label text-ink-3" role="status">
            Current: {room}
          </p>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "label", type: "string (required)", description: "The accessible name and the tooltip text." },
            { name: "icon / activeIcon", type: "ReactNode", description: "Phosphor icons. activeIcon, in fill weight, shows while current." },
            { name: "children", type: "ReactNode", description: "The glyph of the tile, such as the letter of a space, in place of the icon." },
            { name: "orb", type: "SpaceOrbSpec", description: "A space as its own luminous orb instead of a lettered tile." },
            { name: "tile", type: "boolean", description: "A place is a 38px tile. A tool is a bare icon on a round wash. Default true." },
            { name: "current", type: "boolean", description: "The page you are on: a charcoal tile, or a lit orb, aria-current=page." },
            { name: "pressed", type: "boolean", description: "A toggle that is on, or the chosen tile in a set. Sets aria-pressed; a pressed tile turns charcoal." },
            { name: "badge / badgeLabel", type: "number / string", description: "A count in the corner, and how it is spoken after the name." },
            { name: "shortcut", type: "string", description: "Shown in the tooltip." },
            { name: "tooltipSide", type: '"top" | "right" | "bottom" | "left"', description: "Default right." },
            { name: "tooltip", type: "boolean", description: "Show the label as a tooltip. Turn it off for a grid of choices in a popover, so one Escape closes it. Default true." },
          ]}
        />
      </Section>
    </>
  );
}
