export type ClassValue =
  | string
  | number
  | false
  | null
  | undefined
  | readonly ClassValue[]
  | Readonly<Record<string, boolean | null | undefined>>;

/**
 * Joins class names, skipping falsy values. Arrays nest and an object keeps the keys whose value
 * is truthy. There is deliberately no conflict resolution (no tailwind-merge): primitives own
 * their look and callers may only pass layout classes, so two classes never fight over a property.
 */
export function cn(...inputs: readonly ClassValue[]): string {
  const out: string[] = [];
  for (const input of inputs) {
    if (!input && input !== 0) continue;
    if (typeof input === "string") {
      out.push(input);
    } else if (typeof input === "number") {
      out.push(String(input));
    } else if (Array.isArray(input)) {
      const nested = cn(...(input as readonly ClassValue[]));
      if (nested) out.push(nested);
    } else {
      for (const [key, on] of Object.entries(input as Readonly<Record<string, boolean | null | undefined>>)) {
        if (on) out.push(key);
      }
    }
  }
  return out.join(" ");
}
