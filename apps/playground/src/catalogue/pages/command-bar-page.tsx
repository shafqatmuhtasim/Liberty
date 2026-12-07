import { CommandBar, CommandBarField, CommandBarPanel } from "@liberty/ds";
import type { CommandGroup } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, Stage } from "../parts";

function groupsOf(choose: (label: string) => void): readonly CommandGroup[] {
  const item = (label: string, extra: { hint?: string; keywords?: readonly string[]; current?: boolean } = {}) => ({
    label,
    onSelect: () => {
      choose(label);
    },
    ...extra,
  });
  return [
    {
      heading: "Rooms",
      items: [item("Today", { current: true }), item("Inbox"), item("Spaces"), item("Life", { keywords: ["journal"] }), item("Learn")],
    },
    {
      heading: "Actions",
      items: [
        item("Start the focus timer", { hint: "F", keywords: ["timer", "pomodoro"] }),
        item("Cut today to two small things"),
        item("Open Liber", { hint: "Ctrl J", keywords: ["chat", "assistant"] }),
      ],
    },
  ];
}

const NOTHING = () => undefined;

export function CommandBarPage() {
  const [chosen, setChosen] = useState("nothing yet");
  return (
    <>
      <Section
        title="States"
        note="The bar in three moments: the empty query lists everything in groups, a query keeps what matches, and a query that matches nothing says so."
        code={`<CommandBarPanel
  label="Jump to"
  placeholder="Search Liberty"
  emptyText="Nothing matches that."
  groups={groups}
/>

<CommandBarPanel label="Jump to" query="li" groups={groups} placeholder="Search Liberty" emptyText="Nothing matches that." />`}
      >
        <Stage tone="sunken">
          <div className="grid items-start gap-8 lg:grid-cols-2">
            <Specimen label="Empty query">
              <div className="w-full max-w-palette">
                <CommandBarPanel label="Jump to, empty query" placeholder="Search Liberty" emptyText="Nothing matches that." groups={groupsOf(NOTHING)} />
              </div>
            </Specimen>
            <Specimen label="Filtered: li">
              <div className="w-full max-w-palette">
                <CommandBarPanel
                  label="Jump to, filtered"
                  placeholder="Search Liberty"
                  emptyText="Nothing matches that."
                  query="li"
                  groups={groupsOf(NOTHING)}
                />
              </div>
            </Specimen>
            <Specimen label="No results: zzz">
              <div className="w-full max-w-palette">
                <CommandBarPanel
                  label="Jump to, no results"
                  placeholder="Search Liberty"
                  emptyText="Nothing matches that."
                  query="zzz"
                  groups={groupsOf(NOTHING)}
                />
              </div>
            </Specimen>
          </div>
        </Stage>
      </Section>

      <Section
        title="Live"
        note="Click the field and the bar fades in over 40ms, which is as near instant as a pointer can tell. Focus it and press Enter, or press Ctrl K or Alt+Space anywhere on this site, and it is there at once. Arrow keys move, Enter chooses, Escape closes."
        code={`<CommandBar label="Jump to" placeholder="Search Liberty" groups={groups} hotkeys={false}>
  <CommandBarField>Search Liberty</CommandBarField>
</CommandBar>`}
      >
        <Stage>
          <div className="flex max-w-sm flex-col gap-4">
            <CommandBar label="Jump to" placeholder="Search Liberty" emptyText="Nothing matches that." groups={groupsOf(setChosen)} hotkeys={false}>
              <CommandBarField>Search Liberty</CommandBarField>
            </CommandBar>
            <p className="text-label text-ink-3" role="status">
              Chosen: {chosen}
            </p>
          </div>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "label", type: "string (required)", description: "Names the dialog for screen readers." },
            { name: "groups", type: "{ heading, items }[] (required)", description: "Each item has a label, an onSelect, and optionally keywords, a hint and current." },
            { name: "placeholder / emptyText", type: "string", description: "The field's hint and the line shown when nothing matches." },
            { name: "children", type: "ReactElement", description: "The trigger, usually a CommandBarField. Clicking it opens the bar with a 40ms fade; Enter on it opens it instantly." },
            { name: "open / defaultOpen / onOpenChange", type: "boolean / boolean / (open) => void", description: "Controlled or uncontrolled." },
            { name: "origin", type: '"keyboard" | "pointer"', description: "How a bar opened from outside should appear. A trigger or a shortcut sets it by itself." },
            { name: "trailing", type: "{ heading, label(text), onSelect(text), icon? }", description: "One more choice at the end whenever the field holds text, such as \"Tell Liber: …\". It ranks below every match, so Enter still runs the best match." },
            { name: "hotkeys", type: "boolean", description: "Listen for Ctrl K and Alt+Space. Default on. Turn it off on every bar but one." },
            { name: "CommandBarField", type: "{ shortcut?, size?: \"md\" | \"sm\" }", description: "The search field that is really a button. sm is 34px with a hairline, for a sidebar." },
            { name: "CommandBarPanel", type: "label, groups, query?", description: "The field and list without the dialog, for specimens." },
          ]}
        />
      </Section>
    </>
  );
}
