import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Text contrast over the real banner pixels (spec section 3).
 *
 * For each picture, the banner title and subline are screenshotted twice: once as drawn, and once with
 * the glyph fill made transparent (the glow under light ink stays, because it is part of what the text
 * reads against). Pixels that differ between the two are the glyphs. At each glyph pixel the text colour
 * is blended over the background pixel and the WCAG ratio is taken. The gate is the worst single
 * glyph pixel, and the 5th percentile is printed beside it. Large text (the title) must reach 3:1, the subline 4.5:1.
 */

/** The seven scenes, by picker name, with the ink each declares in src/scenery/images.ts. */
const PICTURES = [
  ["Dawn", "dark"], ["Golden hour", "dark"], ["Paper", "dark"], ["Night", "light"], ["Cabin", "light"], ["Falls", "light"], ["Oasis", "light"],
] as const;

const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } } as const;
const LARGE_MIN = 3;
const BODY_MIN = 4.5;
const rows: string[] = [];

async function measure(page: Page, selector: string) {
  const target = page.locator(selector).first();
  const box = await target.boundingBox();
  if (!box) throw new Error(`no box for ${selector}`);
  const clip = { x: Math.floor(box.x), y: Math.floor(box.y), width: Math.ceil(box.width), height: Math.ceil(box.height) };
  const color = await target.evaluate((el) => getComputedStyle(el).color);
  const withText = (await page.screenshot({ clip, animations: "disabled", caret: "hide" })).toString("base64");
  await target.evaluate((el) => el.style.setProperty("color", "transparent"));
  const without = (await page.screenshot({ clip, animations: "disabled", caret: "hide" })).toString("base64");
  await target.evaluate((el) => el.style.removeProperty("color"));

  return page.evaluate(
    async ({ withText, without, color }) => {
      const pixels = async (b64: string) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("no 2d context");
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height).data;
      };
      const a = await pixels(withText);
      const b = await pixels(without);
      // Let the browser resolve any colour syntax (rgb, oklab, color-mix) to sRGB and alpha.
      const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      if (!probe) throw new Error("no 2d context");
      probe.fillStyle = color;
      probe.fillRect(0, 0, 1, 1);
      const ink = probe.getImageData(0, 0, 1, 1).data;
      const at = (data: Uint8ClampedArray, i: number) => data[i] ?? 0;
      const alpha = at(ink, 3) / 255;
      const lin = (c: number) => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      const lum = (R: number, G: number, B: number) => 0.2126 * lin(R) + 0.7152 * lin(G) + 0.0722 * lin(B);
      const blend = (c: number, under: number) => c * alpha + under * (1 - alpha);
      const ratios: number[] = [];
      for (let i = 0; i < a.length; i += 4) {
        const diff = Math.abs(at(a, i) - at(b, i)) + Math.abs(at(a, i + 1) - at(b, i + 1)) + Math.abs(at(a, i + 2) - at(b, i + 2));
        if (diff < 60) continue;
        const [br, bg, bb] = [at(b, i), at(b, i + 1), at(b, i + 2)];
        const l1 = lum(blend(at(ink, 0), br), blend(at(ink, 1), bg), blend(at(ink, 2), bb));
        const l2 = lum(br, bg, bb);
        ratios.push((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05));
      }
      ratios.sort((x, y) => x - y);
      return { p5: ratios[Math.floor(ratios.length * 0.05)] ?? 0, min: ratios[0] ?? 0, glyphPixels: ratios.length };
    },
    { withText, without, color },
  );
}

for (const [sizeName, size] of Object.entries(SIZES)) {
  test(`banner text over every picture reaches WCAG, ${sizeName}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    await page.clock.setFixedTime(new Date("2026-12-07T08:41:00"));
    await page.goto("/#/today");
    const title = page.getByRole("heading", { level: 1, name: "Good morning." });
    await expect(title).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const failures: string[] = [];

    for (const [name, ink] of PICTURES) {
      const image = { name, ink };
      const picker = page.getByRole("button", { name: "Scenery", exact: true });
      if (await picker.count()) {
        await picker.click();
        await page.getByRole("radio", { name: image.name, exact: true }).first().click();
        await page.keyboard.press("Escape");
      } else {
        // A phone has no scenery pill: the command bar changes it, and the popover takes the name.
        await page.keyboard.press("Control+k");
        await page.keyboard.type("scenery");
        await page.keyboard.press("Enter");
        await page.getByRole("radio", { name: image.name, exact: true }).first().click();
        await page.keyboard.press("Escape");
      }
      await page.waitForLoadState("networkidle");
      await page.evaluate(async () => {
        await Promise.all([...document.images].map((img) => img.decode().catch(() => undefined)));
      });
      await page.waitForTimeout(900);

      const t = await measure(page, "h1");
      const s = await measure(page, "h1 + p");
      const d = await measure(page, "p:has(> time)");
      const tPass = t.min >= LARGE_MIN;
      const sPass = s.min >= BODY_MIN;
      const dPass = d.min >= BODY_MIN;
      rows.push(
        `${sizeName.padEnd(8)}${image.name.padEnd(9)}${image.ink.padEnd(7)}title min ${t.min.toFixed(2)} (p5 ${t.p5.toFixed(2)}) ${tPass ? "pass" : "FAIL"}   subline min ${s.min.toFixed(2)} (p5 ${s.p5.toFixed(2)}) ${sPass ? "pass" : "FAIL"}   date min ${d.min.toFixed(2)} ${dPass ? "pass" : "FAIL"}`,
      );
      if (!tPass) failures.push(`${image.name} title ${t.min.toFixed(2)} < ${LARGE_MIN}`);
      if (!sPass) failures.push(`${image.name} subline ${s.min.toFixed(2)} < ${BODY_MIN}`);
      if (!dPass) failures.push(`${image.name} date ${d.min.toFixed(2)} < ${BODY_MIN}`);
    }
    console.log(`\nScenery text contrast, ${sizeName} (worst glyph pixel)\n${rows.filter((r) => r.startsWith(sizeName)).join("\n")}`);
    expect(failures).toEqual([]);
  });
}

test("Lockdown's clock and its lines reach WCAG over the night", async ({ page }) => {
  await page.setViewportSize(SIZES.desktop);
  await page.clock.setFixedTime(new Date("2026-12-07T09:41:00"));
  await page.goto("/#/today");
  await page.getByRole("button", { name: /^Lockdown/ }).first().click();
  await page.getByRole("switch", { name: "Lockdown breaker" }).click();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    await Promise.all([...document.images].map((img) => img.decode().catch(() => undefined)));
  });
  await page.waitForTimeout(900);
  await page.mouse.move(0, 0);
  const clock = await measure(page, '[role="timer"][aria-label="Time left locked in"]');
  const line = await measure(page, 'section[aria-label="Lockdown"] > p');
  console.log(`\nLockdown over night: clock min ${clock.min.toFixed(2)}, line min ${line.min.toFixed(2)}`);
  expect(clock.min).toBeGreaterThanOrEqual(LARGE_MIN);
  expect(line.min).toBeGreaterThanOrEqual(BODY_MIN);
});
