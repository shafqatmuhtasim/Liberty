import { Swatch, Tooltip, toast } from "@liberty/ds";
import { DocSection } from "../shell/doc-section";
import { contrast, parseColor } from "./color";
import { colorTokens, colorValue } from "./tokens";

const GROUPS = [
  {
    title: "Surfaces",
    note: "A calm zinc ladder: the rail (zinc-50) for the sidebar, the canvas (zinc-25) for the room and the drawer, meeting the rail flush at one hairline, white raised cards, and pale sunken wells and selected rows (zinc-100).",
    names: ["rail", "canvas", "surface", "raised", "sunken", "sunken-active", "drawer"],
  },
  {
    title: "Ink",
    note: "Text and icons in charcoal, never pure black. ink-3 is the quietest that still passes 4.5:1 on every surface; ink-4 is for decorative strokes, never words; ink-art is a notch darker for words laid over a painted scene.",
    names: ["ink", "ink-2", "ink-3", "ink-4", "ink-muted", "ink-inverse", "ink-art"],
  },
  {
    title: "Lines",
    note: "Hairlines and washes are charcoal at a low alpha, so they sit correctly on whatever is under them. control-line is the resting outline of a check or a field, the lightest zinc that still reaches 3:1. focus is the one ring on every control.",
    names: ["line", "line-2", "control-line", "focus", "wash", "wash-2", "track"],
  },
  {
    title: "Meaning",
    note: "Colour is earned. Terracotta is the one hardware accent: a live fill, a mirror dot, a meter, and accent-text or attention-text, a darker terracotta, when it has to carry words. Emerald means live or done. The deep red is for the last confirm of something that cannot be taken back.",
    names: ["accent", "accent-hover", "accent-bright", "accent-soft", "accent-soft-hover", "accent-text", "positive", "positive-text", "live", "attention", "attention-text", "danger", "danger-hover", "danger-soft"],
  },
  {
    title: "Terracotta",
    note: "The accent's own ramp. 500 and 600 are lit metal, 700 and 800 the shade, and 900 is the one that carries words.",
    names: ["terra-100", "terra-150", "terra-300", "terra-500", "terra-600", "terra-700", "terra-800", "terra-900"],
  },
  {
    title: "Zinc",
    note: "A neutral with the faintest cool lean. 25 and 50 are the canvas and the rail, never yellow.",
    names: ["white", "zinc-25", "zinc-50", "zinc-75", "zinc-100", "zinc-125", "zinc-150", "zinc-200", "zinc-300", "zinc-400", "zinc-500", "zinc-600", "zinc-700", "zinc-800", "zinc-900"],
  },
  {
    title: "Chrome",
    note: "Translucent glass over scenery, the scrim behind a dialog, the charcoal toast and tooltip, and the soft dark floor under white type on a picture.",
    names: ["glass", "glass-strong", "scrim", "toast", "toast-ink", "toast-ink-2", "toast-wash", "toast-wash-hover", "rail-hover", "floor-clear", "floor-soft", "floor-deep"],
  },
  {
    title: "Instruments",
    note: "The parts that are made of something. The bevelled charcoal pill, the soft pill and the key cap, the recessed well, the meter's lit cells and needle, the dot matrix, the cupped check, the thumb of a segmented control.",
    names: ["charcoal-top", "charcoal-mid", "charcoal-bot", "charcoal-edge", "primary-top", "primary-mid", "primary-bot", "primary-edge", "primary-fg", "primary-veil", "soft-top", "soft-bot", "key-top", "key-bot", "well-top", "well-bot", "well-lip", "well-sheen", "thumb-top", "thumb-bot", "cup-top", "cup-bot", "check-done-top", "check-done-bot", "ok-top", "ok-bot"],
  },
  {
    title: "Meter and matrix",
    note: "Lit terracotta cells with a dot screen printed over them, and the grey of an unlit cell. In Lockdown the same names turn ember.",
    names: ["meter-hi", "meter-mid", "meter-lo", "meter-off-top", "meter-off-bot", "meter-part-off", "meter-dot", "meter-edge", "meter-glow", "needle", "needle-glow", "matrix-off", "matrix-on"],
  },
  {
    title: "Breaker",
    note: "Lockdown's slide switch: a machined plate, a black slot, a knurled metal knob and the ember lamp.",
    names: ["plate-top", "plate-bot", "slot-top", "slot-bot", "knob-top", "knob-mid", "knob-bot", "knob-knurl", "knob-knurl-shade", "led-off", "led-core", "led-on", "led-shade"],
  },
  {
    title: "Space orbs",
    note: "A light and a deep stop for each built-in space, and the specular, rim and edge that make them spheres. Any other space is the same two stops at its own hue.",
    names: ["orb-zitemaker-1", "orb-zitemaker-2", "orb-minecraft-1", "orb-minecraft-2", "orb-startup-1", "orb-startup-2", "orb-life-1", "orb-life-2", "orb-spec", "orb-rim", "orb-edge"],
  },
  {
    title: "Lockdown",
    note: "The same room after dark: set data-mode=lockdown and every semantic token re-binds. An obsidian ladder, with ember as its one warm light. The lock-* names are for the parts that are always dark whatever surrounds them.",
    names: ["obsidian-950", "obsidian-900", "obsidian-850", "obsidian-800", "obsidian-700", "obsidian-600", "obsidian-500", "obsidian-300", "obsidian-150", "obsidian-100", "obsidian-50", "ember-200", "ember-400", "ember-500", "ember-600"],
  },
  {
    title: "Lockdown parts",
    note: "A dark chip and the pale button that sit on Lockdown's ground in a light room too, and the veil that darkens a scene where you read.",
    names: ["lock-night", "lock-ink", "lock-ink-2", "lock-ink-3", "lock-floor", "lock-chip", "lock-line", "lock-wash", "lock-accent", "lock-button", "lock-button-hover", "lock-veil-edge", "lock-veil-from", "lock-veil-to"],
  },
  {
    title: "Increased contrast",
    note: "What the muted ink and the hairlines become for someone who asks for more contrast.",
    names: ["ink-3-more", "ink-4-more", "line-more", "line-2-more"],
  },
  {
    title: "Code",
    note: "Syntax colours for the code on these pages, made of terracotta, emerald and zinc.",
    names: ["code-keyword", "code-string", "code-property", "code-value", "code-comment"],
  },
] as const;

/** Where a token's ratio is measured: on the surface by default, on its own dark context otherwise. */
function contextOf(name: string): string {
  if (name.startsWith("lock-") || name.startsWith("obsidian-") || name.startsWith("ember-")) return "lock-floor";
  if (name.startsWith("toast-")) return "toast";
  if (name === "ink-inverse" || name === "primary-fg") return "ink";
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
