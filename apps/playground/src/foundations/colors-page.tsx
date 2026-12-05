import { Swatch, Tooltip, toast } from "@liberty/ds";
import { DocSection } from "../shell/doc-section";
import { contrast, parseColor } from "./color";
import { colorTokens, colorValue } from "./tokens";

const GROUPS = [
  {
    title: "Ink",
    note: "Text and icons, in a deep cobalt rather than black. ink-3 is the quietest that still reads on every surface; ink-4 is for strokes, never words.",
    names: ["ink", "ink-2", "ink-3", "ink-4", "ink-muted", "ink-inverse", "ink-hover"],
  },
  {
    title: "Surfaces",
    note: "Paper, in layers: the canvas behind the frame, the page panel, white raised cards and pale sunken wells.",
    names: ["canvas", "surface", "raised", "sunken", "sunken-active", "drawer"],
  },
  {
    title: "Lines",
    note: "Hairlines and washes are cobalt at a low alpha, so they sit correctly on whatever is under them. control-line is the resting ring of a check or a field, the lightest cobalt that still reaches 3:1.",
    names: ["line", "line-2", "control-line", "wash", "wash-2", "track"],
  },
  {
    title: "Meaning",
    note: "Two inks. Cobalt is the brand, now, focus and done, so positive is the same cobalt. Pink means it needs you, as a dot or a fill with ink type on it, and as deep pink for words and for what cannot be undone.",
    names: ["accent", "accent-hover", "accent-soft", "accent-soft-hover", "positive", "attention", "attention-text", "danger", "danger-hover"],
  },
  {
    title: "Chrome",
    note: "Translucent glass over scenery, the scrim behind a dialog, the deep cobalt toast and tooltip, and the soft cobalt-night floor under white type on a picture.",
    names: ["glass", "glass-strong", "scrim", "toast", "toast-ink-2", "toast-wash", "toast-wash-hover", "rail-hover", "floor-clear", "floor-soft", "floor-deep"],
  },
  {
    title: "Lockdown",
    note: "Its own small set, a deep cobalt night with pink as its accent, used only under data-mode=lockdown. A state, not a theme.",
    names: ["lock-ink", "lock-ink-2", "lock-ink-3", "lock-floor", "lock-chip", "lock-line", "lock-wash", "lock-accent", "lock-veil-from", "lock-veil-to"],
  },
  {
    title: "Lockdown buttons",
    note: "The light button that sits on the dark takeover.",
    names: ["lock-button", "lock-button-hover"],
  },
  {
    title: "Controls and marks",
    note: "The Lockdown breaker, a pink grip on its knob, and the cobalt tint of a chart bar.",
    names: ["breaker-from", "breaker-to", "knob-from", "knob-to", "grip", "mark"],
  },
  {
    title: "Increased contrast",
    note: "What the muted ink and the hairlines become for someone who asks for more contrast.",
    names: ["ink-3-more", "ink-4-more", "line-more", "line-2-more"],
  },
  {
    title: "Code",
    note: "Syntax colours for the code on these pages, made of the two inks and their shades.",
    names: ["code-keyword", "code-string", "code-property", "code-value", "code-comment"],
  },
] as const;

/** Where a token's ratio is measured: on the surface by default, on its own dark context otherwise. */
function contextOf(name: string): string {
  if (name.startsWith("lock-")) return "lock-floor";
  if (name.startsWith("toast-")) return "toast";
  if (name === "ink-inverse") return "accent";
  if (name === "attention") return "ink";
  return "surface";
}

function ratioOf(name: string): string {
  const fg = parseColor(colorValue(name) ?? "");
  const bg = parseColor(colorValue(contextOf(name)) ?? "");
  return fg && bg ? contrast(fg, bg).toFixed(2) : "n/a";
}

function Entry({ name }: { name: string }) {
  const value = colorValue(name) ?? "";
  const tip = `${name} · ${value} · ${ratioOf(name)}:1 on ${contextOf(name)}`;
  return (
    <li className="flex min-w-0 flex-col gap-2.5">
      <Tooltip label={tip} side="top">
        <Swatch
          token={name}
          label={`Copy ${name}, ${value}`}
          onClick={() => {
            void navigator.clipboard.writeText(value).then(() => {
              toast(`Copied ${value}`);
            });
          }}
        />
      </Tooltip>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-label font-medium text-ink">{name}</span>
        <span className="text-caption break-words text-ink-3 tabular-nums">{value}</span>
      </div>
    </li>
  );
}

export function ColorsPage() {
  const known = new Set<string>(GROUPS.flatMap((group) => group.names));
  const rest = colorTokens.map((token) => token.name).filter((name) => !known.has(name));
  const groups = rest.length > 0 ? [...GROUPS, { title: "More", note: "Tokens not yet placed in a group.", names: rest }] : GROUPS;

  return (
    <>
      {groups.map((group) => (
        <DocSection key={group.title} title={group.title} description={group.note}>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4 md:grid-cols-7">
            {group.names.map((name) => (
              <Entry key={name} name={name} />
            ))}
          </ul>
        </DocSection>
      ))}
    </>
  );
}
