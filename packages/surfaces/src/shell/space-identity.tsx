import { Button, Field, IconButton, LibertyIcon, SPACE_ICON_NAMES, SpaceMark, cn, spaceInitial } from "@liberty/ds";
import type { SpaceIconName } from "@liberty/ds";
import type { SpaceId } from "@liberty/domain";
import { create } from "@liberty/domain";
import { useEffect, useRef, useState } from "react";
import { useCommit } from "./actions";
import { SPACE_HUES } from "./space-look";

const ICON_WORD: Readonly<Record<SpaceIconName, string>> = {
  code: "Code",
  cube: "Cube",
  rocket: "Rocket",
  heart: "Heart",
  globe: "Globe",
  terminal: "Terminal",
  layers: "Layers",
  star: "Star",
};

/** The letter, or one of the eight drawn icons, and one of the hues: what a Space wears in every list. */
export function SpaceLookPicker({
  name,
  icon,
  hue,
  onIconChange,
  onHueChange,
}: {
  name: string;
  icon: SpaceIconName | null;
  hue: number;
  onIconChange: (icon: SpaceIconName | null) => void;
  onHueChange: (hue: number) => void;
}) {
  const letter = spaceInitial(name) || "A";
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-1.5">
      <p className="text-caption font-medium text-ink-3">Mark</p>
      <div role="radiogroup" aria-label="Mark" className="-ms-1 flex flex-wrap items-center gap-0.5">
        <IconButton
          role="radio"
          aria-checked={icon === null}
          pressed={icon === null}
          label="First letter"
          icon={<span className="text-label leading-none font-strong">{letter}</span>}
          onClick={() => {
            onIconChange(null);
          }}
        />
        {SPACE_ICON_NAMES.map((each) => (
          <IconButton
            key={each}
            role="radio"
            aria-checked={icon === each}
            pressed={icon === each}
            label={ICON_WORD[each]}
            icon={<LibertyIcon name={each} />}
            onClick={() => {
              onIconChange(each);
            }}
          />
        ))}
      </div>
      <p className="text-caption font-medium text-ink-3">Colour</p>
      <div role="radiogroup" aria-label="Colour" className="-ms-1 flex flex-wrap items-center gap-0.5">
        {SPACE_HUES.map((each) => (
          <IconButton
            key={each.hue}
            role="radio"
            aria-checked={hue === each.hue}
            pressed={hue === each.hue}
            label={each.name}
            icon={<SpaceMark name={name || letter} {...(icon === null ? {} : { icon })} hue={each.hue} size="xs" />}
            onClick={() => {
              onHueChange(each.hue);
            }}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * A new Space in one short form: its name beside a live preview of its mark, the mark and the colour, and Create.
 * Used wherever a Space can begin: the first day on Today, the Spaces directory, and its empty state.
 */
export function SpaceCreator({
  onCreated,
  onCancel,
  focus = false,
  primary = false,
  className,
}: {
  onCreated?: (id: SpaceId) => void;
  onCancel?: () => void;
  /** Put the caret in the name at once, because the person just asked for this form. */
  focus?: boolean;
  /** Create is the one primary action here (an empty directory); elsewhere it stays secondary. */
  primary?: boolean;
  className?: string;
}) {
  const commit = useCommit();
  const field = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [icon, setIcon] = useState<SpaceIconName | null>(null);
  const [hue, setHue] = useState<number>(SPACE_HUES[4]?.hue ?? 240);
  const called = name.trim();

  useEffect(() => {
    if (focus) field.current?.focus();
  }, [focus]);

  return (
    <form
      aria-label="New space"
      className={cn("flex flex-col gap-3", className)}
      onSubmit={(event) => {
        event.preventDefault();
        if (!called) return;
        const op = create("space", null, { name: called, accentHue: hue, texture: "plain", icon, effect: null, layout: [] });
        void commit(`Made ${called}`, op);
        setName("");
        setIcon(null);
        onCreated?.(op.id);
      }}
    >
      <div className="flex items-center gap-3">
        <SpaceMark name={called || "Space"} {...(icon === null ? {} : { icon })} hue={hue} size="md" />
        <Field
          ref={field}
          label="Space name"
          placeholder="Name it, such as Thesis or Home"
          autoComplete="off"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          className="flex-1"
        />
      </div>
      <SpaceLookPicker name={called} icon={icon} hue={hue} onIconChange={setIcon} onHueChange={setHue} />
      <div className="flex items-center gap-2">
        <Button type="submit" variant={primary ? "primary" : "secondary"} size="sm" disabled={!called}>
          Create
        </Button>
        {onCancel ? (
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
