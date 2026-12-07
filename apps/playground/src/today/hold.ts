/**
 * How long the unlock hold takes. Ten seconds, always, unless the address carries ?hold=<ms>: that is for the
 * automated checks, which cannot wait ten seconds in every run. Nothing in the app sets it.
 */
export function holdMs(): number | undefined {
  const raw = new URLSearchParams(window.location.search).get("hold");
  const value = raw === null ? Number.NaN : Number(raw);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}
