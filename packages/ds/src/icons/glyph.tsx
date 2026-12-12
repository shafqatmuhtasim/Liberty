import { createContext, createElement, use } from "react";
import type { ComponentProps, FunctionComponent, ReactNode } from "react";

/** The size an icon is drawn at when nothing says otherwise. */
const DEFAULT_PX = 20;

/** Every icon is drawn on Hugeicons' 24 grid at one stroke, with round caps and joins. */
const STROKE = 1.75;

/** The stroke of a bold icon: a tick or a plus at 8 to 14px, where 1.75 on the 24 grid would hairline. */
const STROKE_BOLD = 2.6;

/** The display size a control gives the icons inside it, when an icon is not given a size of its own. */
const IconSizeContext = createContext<number | undefined>(undefined);

/**
 * Sizes the icons inside a control.
 */
export function IconScale({ size, children }: { size: number; children: ReactNode }) {
  return <IconSizeContext value={size}>{children}</IconSizeContext>;
}

/**
 * The size a control wants its icon or logo drawn at: the one asked for, else the one the surrounding control gives its icons
 * with IconScale, else undefined (the caller picks its own default).
 */
export function useIconSize(size?: number): number | undefined {
  const scaled = use(IconSizeContext);
  return size ?? scaled;
}

export interface IconProps extends Omit<ComponentProps<"svg">, "children" | "viewBox" | "fill" | "stroke" | "strokeWidth" | "role" | "aria-label"> {
  /** Display size in px. Defaults to the size the surrounding control sets, else 20. */
  size?: number;
  /** The icon in its on state. The same outline for most; the few that need a solid shape to mean something (play, stop, star, heart, pin) fill in. */
  filled?: boolean;
  /** A heavier stroke, for the tiny ticks and crosses inside a control (8 to 14px). */
  bold?: boolean;
  /** Names the icon for screen readers when it stands alone. Without it the icon is decoration beside words. */
  label?: string;
}

export type IconComponent = FunctionComponent<IconProps>;

/** One Hugeicons icon: a list of [tag, attributes] on a 24 grid. */
export type IconSource = ReadonlyArray<readonly [string, { readonly [attribute: string]: string | number }]>;

const pascal = (name: string) => name.replace(/(^|-)([a-z])/g, (_, __, c: string) => c.toUpperCase());

/**
 * Wraps one Hugeicons icon with Liberty's uniform sizing, accessible labelling and stroke. `solid` marks an icon whose
 * `filled` state is a solid shape rather than the same outline.
 */
export function icon(name: string, source: IconSource, solid = false): IconComponent {
  function Glyph({ size, filled = false, bold = false, label, className, ...props }: IconProps) {
    const px = useIconSize(size) ?? DEFAULT_PX;
    const solidNow = solid && filled;
    return (
      <svg
        viewBox="0 0 24 24"
        width={px}
        height={px}
        fill="none"
        data-icon={name}
        data-filled={filled ? "" : undefined}
        {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
        className={className ? `shrink-0 ${className}` : "shrink-0"}
        {...props}
      >
        {label ? <title>{label}</title> : null}
        {source.map(([tag, attributes], index) => {
          const { key: _key, ...rest } = attributes;
          return createElement(tag, {
            ...rest,
            key: index,
            ...("strokeWidth" in rest ? { strokeWidth: bold ? STROKE_BOLD : STROKE } : {}),
            ...(solidNow && rest.fill !== "none" ? { fill: "currentColor" } : {}),
          });
        })}
      </svg>
    );
  }
  Glyph.displayName = `${pascal(name)}Icon`;
  return Glyph;
}
