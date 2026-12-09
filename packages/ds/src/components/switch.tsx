import { Switch as RadixSwitch } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export type SwitchSize = "sm" | "md";

const SIZE: Readonly<Record<SwitchSize, { readonly track: string; readonly thumb: string }>> = {
  sm: {
    track: "h-(--size-switch-sm-height) w-(--size-switch-sm-width)",
    thumb: "size-(--size-switch-sm-thumb) group-data-[state=checked]/switch:translate-x-(--switch-thumb-travel-sm)",
  },
  md: {
    track: "h-(--size-switch-height) w-(--size-switch-width)",
    thumb: "size-(--size-switch-thumb) group-data-[state=checked]/switch:translate-x-(--switch-thumb-travel)",
  },
};

export interface SwitchProps
  extends Omit<ComponentProps<typeof RadixSwitch.Root>, "children" | "aria-label" | "asChild" | "checked" | "defaultChecked" | "onCheckedChange"> {
  /** What turning it on does, for example "Use Antigravity ACP". Spoken with its state. */
  label: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** sm sits in a dense row; md, the default, beside a setting's name. */
  size?: SwitchSize;
}

/**
 * A precision toggle, machined rather than glossy. Off, it is a recessed well like the cup of a check, its thumb a
 * lit white key resting at the start. On, the charcoal of the primary pill fades up under the thumb (pale metal in
 * Lockdown) and the thumb travels to the end on the weighted 260ms detent, so it lands softly and never bounces;
 * pressed, the thumb gives a little. Only the thumb's translate, its scale and the fill's opacity move, so flipping
 * it back mid-way retargets from where it is. role="switch" with Space and Enter, and a 40px hit area.
 */
export function Switch({ label, checked, defaultChecked, onCheckedChange, size = "md", className, ...props }: SwitchProps) {
  const look = SIZE[size];
  return (
    <RadixSwitch.Root
      aria-label={label}
      {...(checked === undefined ? {} : { checked })}
      {...(defaultChecked === undefined ? {} : { defaultChecked })}
      {...(onCheckedChange ? { onCheckedChange } : {})}
      className={cn(
        "group/switch relative inline-flex shrink-0 items-center rounded-full material-well",
        "after:absolute after:-inset-x-1.5 after:-inset-y-2.5 after:content-['']",
        "disabled:opacity-50",
        look.track,
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 rounded-full material-done opacity-0",
          "transition-opacity duration-press ease-out",
          "group-data-[state=checked]/switch:opacity-100 group-data-[state=checked]/switch:duration-switch group-data-[state=checked]/switch:ease-detent",
        )}
      />
      <RadixSwitch.Thumb
        className={cn(
          "pointer-events-none relative ms-(--switch-thumb-inset) block rounded-full material-thumb",
          "transition-[translate,scale] duration-switch ease-detent motion-reduce:transition-none",
          "group-active/switch:scale-(--press-scale-small) group-data-[force=pressed]/switch:scale-(--press-scale-small)",
          look.thumb,
        )}
      />
    </RadixSwitch.Root>
  );
}
