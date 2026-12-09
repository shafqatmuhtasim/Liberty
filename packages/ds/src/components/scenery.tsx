import { ToggleGroup } from "radix-ui";
import { useEffect } from "react";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { cn } from "../lib/cn";
import { EXIT_MS } from "../lib/timing";
import { useLayers } from "../lib/use-layers";
import { Button } from "./button";

/** dark: the picture is feathered into the canvas under dark type. light: a crisp window with white type. */
export type SceneryInk = "dark" | "light";

export interface SceneryProps extends Omit<ComponentProps<"div">, "children"> {
  /** The picture, as a URL. */
  src: string;
  /** A small blurred copy of the picture, shown under it while it loads. */
  blurSrc?: string;
  /** Where the picture sits vertically in the banner, as a CSS position such as "68%". */
  position?: string;
  /** Where the picture is held from side to side on a narrow banner, as a CSS position such as "100%". A narrow banner crops the picture, and this keeps the subject in view. */
  focus?: string;
  /** How far the picture is enlarged on a narrow banner, 1 or more. The title and its fade cover the foot of the picture, so a subject that lives there needs to be lifted into the clear. */
  zoom?: number;
  ink: SceneryInk;
  /** Lockdown's night: with light ink, the room is darkened where you read and opens toward the horizon. */
  veil?: boolean;
  /** The bar along the top: pills and controls. */
  top?: ReactNode;
  /** The head at the bottom: a SceneryTitle, and any control that sits beside it. */
  head?: ReactNode;
}

interface Art {
  id: string;
  src: string;
  blurSrc: string | undefined;
  position: string;
  focus: string;
  zoom: number;
  ink: SceneryInk;
  veil: boolean;
}

/**
 * One picture and its overlay. A layer that is replaced stays opaque underneath until the new one has faded in.
 * With dark ink the picture is feathered out by a mask (no hard edge) and a breath of canvas sits over where the
 * reading starts. With light ink it is a crisp window with a soft dark floor, and optionally Lockdown's night veil.
 */
function ArtLayer({ art, onFaded }: { art: Art; onFaded: () => void }) {
  const image = art.blurSrc ? `url("${art.src}"), url("${art.blurSrc}")` : `url("${art.src}")`;
  const style = {
    "--art-image": image,
    "--art-at": `50% ${art.position}`,
    "--art-at-narrow": `${art.focus} ${art.position}`,
    "--art-size": art.zoom > 1 ? `auto ${art.zoom * 100}%` : "cover",
  } as CSSProperties;
  const light = art.ink === "light";
  return (
    <div
      aria-hidden="true"
      style={style}
      onTransitionEnd={(event) => {
        if (event.propertyName === "opacity") onFaded();
      }}
      className={cn("scenery-in absolute inset-0 overflow-hidden", light && "rounded-lg after:absolute after:inset-0 after:rounded-[inherit] after:shadow-edge after:content-['']")}
    >
      <i
        className={cn(
          "absolute inset-0 bg-(image:--art-image) bg-cover bg-position-(--art-at) bg-no-repeat @max-scenery-narrow:bg-position-(--art-at-narrow) @max-scenery-narrow:bg-size-(--art-size)",
          !light && "scenery-feather",
        )}
      />
      <i
        className={cn(
          "absolute inset-0",
          light ? "scenery-floor @max-scenery-narrow:scenery-floor-narrow" : "scenery-breath @max-scenery-narrow:scenery-breath-narrow",
        )}
      />
      {art.veil ? <i className="absolute inset-0 scenery-veil" /> : null}
    </div>
  );
}

/**
 * The banner across the top of a room: a painted place, full strength at the top and feathered into the
 * canvas before any card starts, so nothing sits on a dark or busy patch. With dark ink the type over it is
 * dark; with light ink it is a crisp rounded window with a soft dark floor and white type. The height is a
 * third of the width of what holds it, from 326 to 430px. A new picture crossfades in over the old in 520ms, and the old one stays under it until
 * then, so changing again halfway never shows a gap. It is decoration: a title in it should say
 * what the page is.
 */
export function Scenery({ src, blurSrc, position = "50%", focus = "50%", zoom = 1, ink, veil = false, top, head, className, ...props }: SceneryProps) {
  const art: Art = { id: `${src}|${focus}|${zoom}|${position}|${ink}|${veil}`, src, blurSrc, position, focus, zoom, ink, veil };
  const { layers, release } = useLayers(art, (each) => each.id);
  const settled = layers.length === 1;

  // The pictures under the newest go once it has faded in. This is for when that never reports.
  useEffect(() => {
    if (settled) return;
    const timer = window.setTimeout(() => {
      release((each) => each.id === art.id);
    }, EXIT_MS * 4);
    return () => {
      window.clearTimeout(timer);
    };
  }, [settled, release, art.id]);

  return (
    <div className={cn("@container", className)} {...props}>
      <div
        data-ink={ink}
        className={cn(
          "group/scenery relative flex scenery-height flex-col justify-between @max-scenery-narrow:h-(--scenery-narrow)",
          ink === "light" ? "mx-2 mt-2 px-2 pt-2 pb-5.5" : "px-4 pt-4 pb-1",
        )}
      >
        {layers.map(({ item, open }) => (
          <ArtLayer
            key={item.id}
            art={item}
            onFaded={() => {
              if (open) release((each) => each.id === item.id);
            }}
          />
        ))}
        <div className="relative z-10 flex flex-wrap items-center gap-x-2.5 gap-y-2">{top}</div>
        <div className="relative flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-5 @max-scenery-narrow:px-2">{head}</div>
      </div>
    </div>
  );
}

export interface SceneryTitleProps extends Omit<ComponentProps<"div">, "title"> {
  title: ReactNode;
  /** The heading level. Default h1: the title is what the page is. */
  as?: "h1" | "h2" | "h3";
  /** One line in Inter under the title. */
  subtitle?: ReactNode;
}

/**
 * The room's greeting or title in Inter at medium weight, with one line under it. It follows the
 * ink of the banner it sits in: dark type, or white type with a soft glow.
 */
export function SceneryTitle({ title, subtitle, as: Heading = "h1", className, ...props }: SceneryTitleProps) {
  return (
    <div className={cn("min-w-0", className)} {...props}>
      <Heading
        className={cn(
          "text-title-lg font-medium text-ink @max-scenery-narrow:text-title",
          "group-data-[ink=light]/scenery:text-ink-inverse group-data-[ink=light]/scenery:glow-title",
        )}
      >
        {title}
      </Heading>
      {subtitle ? (
        <p
          className={cn(
            "mt-2 max-w-105 text-body text-ink-art",
            "group-data-[ink=light]/scenery:text-ink-inverse/92 group-data-[ink=light]/scenery:glow-subtitle",
          )}
        >
          {subtitle}
        </p>
      ) : null}
    </div>
  );
}

export interface SceneryChoice {
  id: string;
  /** Names the thumbnail for screen readers and as a tooltip. */
  name: string;
  src: string;
  /** Where the thumbnail crops the picture, as a CSS position. Default centre. */
  position?: string;
}

export interface SceneryGroup {
  /** The set's name, such as Natural. */
  title: string;
  choices: readonly SceneryChoice[];
}

export interface SceneryPickerProps extends Omit<ComponentProps<"div">, "children" | "onChange"> {
  groups: readonly SceneryGroup[];
  /** The id of the chosen picture. */
  value: string;
  onValueChange: (id: string) => void;
  /** Called with the set's title when its action is pressed. Without it the action is not shown. */
  onUseEverywhere?: (group: SceneryGroup) => void;
  /** The words of that action. */
  everywhereLabel?: string;
}

/**
 * Thumbnails grouped by set, each set with a ghost action to use it on every room. The chosen one
 * is ringed in ink with a gap the colour of the surface. Each set is a radio group: arrow keys move
 * the choice within it. Made to sit inside a Popover under a Popover.Header, four across; given a
 * settings card's room it lays each set five across, so the largest set fills one row with no orphan.
 */
export function SceneryPicker({ groups, value, onValueChange, onUseEverywhere, everywhereLabel = "Use on every room", className, ...props }: SceneryPickerProps) {
  return (
    <div className={cn("@container/picker flex flex-col", className)} {...props}>
      {groups.map((group) => {
        const chosen = group.choices.some((choice) => choice.id === value) ? value : "";
        return (
          <div key={group.title} className="px-1 pt-0.5 pb-2">
            <div className="mb-1 flex items-center justify-between ps-1.5 text-label text-ink-3">
              <span>{group.title}</span>
              {onUseEverywhere ? (
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label={`${everywhereLabel}: ${group.title}`}
                  onClick={() => {
                    onUseEverywhere(group);
                  }}
                >
                  {everywhereLabel}
                </Button>
              ) : null}
            </div>
            <ToggleGroup.Root
              type="single"
              aria-label={`${group.title} scenery`}
              value={chosen}
              onValueChange={(next) => {
                if (next) onValueChange(next);
              }}
              className="grid grid-cols-4 gap-2 px-1 @min-picker-wide/picker:grid-cols-5"
            >
              {group.choices.map((choice) => (
                <ToggleGroup.Item
                  key={choice.id}
                  value={choice.id}
                  aria-label={choice.name}
                  title={choice.name}
                  style={{ "--thumb": `url("${choice.src}")`, "--thumb-at": choice.position ?? "center" } as CSSProperties}
                  className={cn(
                    "aspect-4/3 rounded-xs bg-(image:--thumb) bg-cover bg-position-(--thumb-at) bg-no-repeat shadow-edge",
                    "detent-card",
                    "data-[state=on]:shadow-chosen",
                  )}
                />
              ))}
            </ToggleGroup.Root>
          </div>
        );
      })}
    </div>
  );
}
