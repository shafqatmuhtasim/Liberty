import { IconContext } from "@phosphor-icons/react";
import { createContext, use } from "react";
import type { ComponentProps, FunctionComponent, ReactNode } from "react";

/** The size every icon is drawn at: one viewBox unit is one display pixel here. */
const DRAWN_PX = 20;

/** The display size a control gives the icons inside it, when an icon is not given a size of its own. */
const IconSizeContext = createContext<number | undefined>(undefined);

/**
 * Sizes the icons inside a control. It also sizes any Phosphor icon still passed into the same slot, so a
 * control can take either while the app moves over to the drawn set.
 */
export function IconScale({ size, children }: { size: number; children: ReactNode }) {
  return (
    <IconSizeContext value={size}>
      <IconContext.Provider value={{ size, weight: "regular" }}>{children}</IconContext.Provider>
    </IconSizeContext>
  );
}

export interface IconProps extends Omit<ComponentProps<"svg">, "children" | "viewBox" | "fill" | "stroke" | "strokeWidth" | "role" | "aria-label"> {
  /** Display size in px. Defaults to the size the surrounding control sets, else 20, the size the icons are drawn at. */
  size?: number;
  /** The solid twin, for the room or item you are on. Icons drawn without a twin ignore it (see FILLABLE_ICON_NAMES). */
  filled?: boolean;
  /** Names the icon for screen readers when it stands alone. Without it the icon is decoration beside words. */
  label?: string;
}

export type IconComponent = FunctionComponent<IconProps>;

/**
 * Builds one icon from its drawn parts: the outline (a 1.5 stroke on the 20 grid) and, for some, a solid twin
 * that is one even-odd path, so an icon inlined twice never shares an id.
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
