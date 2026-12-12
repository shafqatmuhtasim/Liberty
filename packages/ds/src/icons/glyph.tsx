import { IconContext } from "@phosphor-icons/react";
import type { Icon as PhosphorIcon } from "@phosphor-icons/react";
import { createContext, use } from "react";
import type { ComponentProps, FunctionComponent, ReactNode } from "react";

/** The size every icon is drawn at: one viewBox unit is one display pixel here. */
const DRAWN_PX = 20;

/** The display size a control gives the icons inside it, when an icon is not given a size of its own. */
const IconSizeContext = createContext<number | undefined>(undefined);

/**
 * Sizes the icons inside a control.
 */
export function IconScale({ size, children }: { size: number; children: ReactNode }) {
  return (
    <IconSizeContext value={size}>
      <IconContext.Provider value={{ size, weight: "regular" }}>{children}</IconContext.Provider>
    </IconSizeContext>
  );
}

export interface IconProps extends Omit<ComponentProps<"svg">, "children" | "viewBox" | "fill" | "stroke" | "strokeWidth" | "role" | "aria-label"> {
  /** Display size in px. Defaults to the size the surrounding control sets, else 20. */
  size?: number;
  /** Switches to Phosphor fill weight for active rooms, selected items, and jewel identity tiles. */
  filled?: boolean;
  /** Names the icon for screen readers when it stands alone. Without it the icon is decoration beside words. */
  label?: string;
}

export type IconComponent = FunctionComponent<IconProps>;

/**
 * Wraps one Phosphor icon with Liberty's uniform sizing, accessible labelling, and regular/fill weight toggle.
 */
export function phosphor(name: string, Source: PhosphorIcon): IconComponent {
  function PhosphorGlyph({ size, filled = false, label, className, ...props }: IconProps) {
    const scale = use(IconSizeContext);
    const px = size ?? scale ?? DRAWN_PX;
    return (
      <Source
        size={px}
        weight={filled ? "fill" : "regular"}
        data-icon={name}
        data-filled={filled ? "" : undefined}
        {...(label ? { role: "img", "aria-label": label, alt: label } : { "aria-hidden": true })}
        className={className ? `shrink-0 ${className}` : "shrink-0"}
        {...props}
      />
    );
  }
  PhosphorGlyph.displayName = `${name.replace(/(^|-)([a-z])/g, (_, __, c: string) => c.toUpperCase())}Icon`;
  return PhosphorGlyph;
}

/**
 * Builds one custom SVG icon from its drawn parts when a brand mark or custom glyph is needed.
 */
export function glyph(name: string, outline: ReactNode, solid?: ReactNode): IconComponent {
  function Glyph({ size, filled = false, label, className, ...props }: IconProps) {
    const scale = use(IconSizeContext);
    const px = size ?? scale ?? DRAWN_PX;
    const showSolid = filled && solid !== undefined;
    const paint = showSolid
      ? { fill: "currentColor" }
      : { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
    return (
      <svg
        viewBox="0 0 20 20"
        width={px}
        height={px}
        data-icon={name}
        data-filled={showSolid ? "" : undefined}
        {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
        {...paint}
        className={className ? `shrink-0 ${className}` : "shrink-0"}
        {...props}
      >
        {label ? <title>{label}</title> : null}
        {showSolid ? solid : outline}
      </svg>
    );
  }
  Glyph.displayName = `${name.replace(/(^|-)([a-z])/g, (_, __, c: string) => c.toUpperCase())}Icon`;
  return Glyph;
}
