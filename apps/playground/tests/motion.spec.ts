import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Motion is interruptible and never leaves a control stuck (the motion grammar, spec section 6).
 *
 * Each control is hammered faster than its own animation can finish. After the last press the page is left alone
 * and then must be at rest: the state is the one the last press asked for, no finite animation or transition is
 * still running, and nothing is left half-way (a hold fill part drawn, a drawer half open). Then the whole app is
 * run under prefers-reduced-motion: reduce, where every infinite ambient animation must be paused or gone.
 */

const SETTLE_MS = 900;

/** Finite animations and transitions still running, by what they animate. Infinite ones (a live ping) are ambient. */
async function running(page: Page) {
  return page.evaluate(() =>
    document
      .getAnimations()
      .filter((animation) => animation.playState === "running" || animation.pending)
      .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
      // A counter's digit ticking over is the number itself changing: data, not a control left half-way.
      .filter((animation) => !("animationName" in animation && animation.animationName === "tick-in"))
      .map((animation) => {
        const target = (animation.effect as KeyframeEffect | null)?.target as Element | null;
        const name = "animationName" in animation ? String(animation.animationName) : "transition";
        return `${target?.tagName.toLowerCase() ?? "?"}: ${"transitionProperty" in animation ? String(animation.transitionProperty) : name}`;
      }),
  );
}

async function infinite(page: Page) {
  return page.evaluate(() =>
    document
      .getAnimations()
      .filter((animation) => animation.playState === "running" && animation.effect?.getComputedTiming().iterations === Infinity)
      .map((animation) => ("animationName" in animation ? String(animation.animationName) : "?")),
  );
}

test.describe("rapid toggles leave nothing stuck", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("Check: seven fast presses end on the seventh, with the tick settled", async ({ page }) => {
    await page.goto("/#/component/check");
    const live = page.locator('section[aria-label="Live"]');
    const check = live.getByRole("checkbox", { name: "Call the dentist" });
    for (let i = 0; i < 7; i++) await check.click({ delay: 0 });
    await page.waitForTimeout(SETTLE_MS);
    await expect(check).toBeChecked();
    expect(await running(page)).toEqual([]);
    const tick = check.locator("svg");
    await expect(tick).toHaveCSS("opacity", "1");
    await expect(tick).toHaveCSS("filter", "none");
    await check.click();
    await page.waitForTimeout(SETTLE_MS);
    await expect(check).not.toBeChecked();
    await expect(tick).toHaveCSS("opacity", "0");
    expect(await running(page)).toEqual([]);
  });

  test("Segmented: a thumb thrown back and forth lands under the last choice", async ({ page }) => {
    await page.goto("/#/today");
    const group = page.getByRole("radiogroup", { name: "Energy today" }).first();
    const choices = ["Low battery", "Full send", "Normal", "Low battery", "Full send", "Normal", "Full send"];
    for (const name of choices) await group.getByRole("radio", { name }).click({ delay: 0 });
    await page.waitForTimeout(SETTLE_MS);
    const full = group.getByRole("radio", { name: "Full send" });
    await expect(full).toBeChecked();
    expect(await group.getByRole("radio", { checked: true }).count()).toBe(1);
    expect(await running(page)).toEqual([]);
    // The thumb rests exactly under the chosen option.
    const thumb = await group.locator('span[aria-hidden="true"]').first().boundingBox();
    const under = await full.boundingBox();
    expect(Math.abs((thumb?.x ?? 0) - (under?.x ?? 99))).toBeLessThanOrEqual(1);
    await expect(page.getByText("0 of 4")).toBeVisible();
  });

  test("SlideSwitch: five fast throws end on, a sixth ends off, and the knob is at rest", async ({ page }) => {
    await page.goto("/#/component/slide-switch");
    const live = page.locator('section[aria-label="Weight"]');
    const toggle = live.getByRole("switch", { name: "Lockdown breaker, live" });
    for (let i = 0; i < 5; i++) await toggle.click({ delay: 0 });
    await page.waitForTimeout(SETTLE_MS);
    await expect(toggle).toBeChecked();
    expect(await running(page)).toEqual([]);
    const knob = toggle.locator("span[aria-hidden=true]").last();
    const rest = await knob.evaluate((node) => getComputedStyle(node).translate);
    expect(rest).not.toBe("none");
    await toggle.click();
    await page.waitForTimeout(SETTLE_MS);
    await expect(toggle).not.toBeChecked();
    expect(await knob.evaluate((node) => getComputedStyle(node).translate)).toBe("none");
    expect(await running(page)).toEqual([]);
    // And with the keyboard, which has no animation to wait for.
    await toggle.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("End");
    await expect(toggle).toBeChecked();
  });

  test("Drawer: closed and opened five times over, it ends open, visible and reachable", async ({ page }) => {
    await page.goto("/#/today");
    const drawer = page.getByRole("complementary", { name: "Liber", exact: true });
    for (let i = 0; i < 5; i++) {
      await page.getByRole("button", { name: "Hide Liber", exact: true }).click({ delay: 0 });
      await page.locator("main").getByRole("button", { name: "Liber", exact: true }).click({ delay: 0, timeout: 2000 }).catch(() => undefined);
    }
    await page.waitForTimeout(SETTLE_MS);
    await expect(drawer).toHaveAttribute("data-state", "open");
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveCSS("opacity", "1");
    expect(await drawer.evaluate((node) => (node as HTMLElement).inert)).toBe(false);
    await page.getByRole("textbox", { name: "Message Liber" }).focus();
    await expect(page.getByRole("textbox", { name: "Message Liber" })).toBeFocused();
    expect(await running(page)).toEqual([]);
    // One more close, then it is inert and nothing in it can be reached.
    await page.getByRole("button", { name: "Hide Liber", exact: true }).click();
    await page.waitForTimeout(SETTLE_MS);
    const closed = page.locator('aside[aria-label="Liber"]');
    await expect(closed).toHaveAttribute("data-state", "closed");
    expect(await closed.evaluate((node) => (node as HTMLElement).inert)).toBe(true);
    await expect(closed).toBeHidden();
  });

  test("HoldButton: ten short presses never confirm, and the fill is empty again after each", async ({ page }) => {
    await page.goto("/#/component/hold-button");
    const live = page.locator('section[aria-label="Live"]');
    const hold = live.getByRole("button", { name: "Hold to confirm" });
    const box = await hold.boundingBox();
    if (!box) throw new Error("no hold button");
    for (let i = 0; i < 10; i++) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(90);
      await page.mouse.up();
    }
    await page.waitForTimeout(SETTLE_MS);
    await expect(hold).not.toHaveAttribute("data-holding", "");
    await expect(live.getByText(/^Confirmed/)).toHaveText("Confirmed 0 times.");
    const fill = hold.locator('[data-motion="essential"]');
    await expect(fill).toHaveCSS("clip-path", "inset(0px 100% 0px 0px)");
    expect(await running(page)).toEqual([]);
    // Keyboard: down, up, down, up in a row.
    await hold.focus();
    for (let i = 0; i < 4; i++) {
      await page.keyboard.down("Space");
      await page.keyboard.up("Space");
    }
    await page.waitForTimeout(SETTLE_MS);
    await expect(fill).toHaveCSS("clip-path", "inset(0px 100% 0px 0px)");
    await expect(live.getByText(/^Confirmed/)).toHaveText("Confirmed 0 times.");
  });
});

test.describe("reduced motion", () => {
  test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });

  test("no infinite ambient animation runs, in Today or in Lockdown, while with motion there are some", async ({ page, browser }) => {
    // The control: with motion allowed the same screen has live things moving.
    const moving = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
    await moving.goto("/#/today");
    await expect(moving.getByRole("heading", { level: 1, name: "Good morning." })).toBeVisible();
    await moving.waitForTimeout(800);
    expect((await infinite(moving)).length).toBeGreaterThan(1);
    await moving.close();

    await page.goto("/#/today");
    await expect(page.getByRole("heading", { level: 1, name: "Good morning." })).toBeVisible();
    await page.waitForTimeout(800);
    expect(await infinite(page)).toEqual([]);
    await page.getByRole("button", { name: /^Lockdown/ }).first().click();
    await page.getByRole("switch", { name: "Lockdown breaker" }).click();
    await page.waitForTimeout(800);
    expect(await infinite(page)).toEqual([]);
  });

  test("Liber's bloom and the shimmer resolve to still, readable words while it works", async ({ page }) => {
    await page.goto("/#/today");
    const drawer = page.getByRole("complementary", { name: "Liber", exact: true });
    await drawer.getByRole("textbox", { name: "Message Liber" }).fill("what is the plan");
    await drawer.getByRole("textbox", { name: "Message Liber" }).press("Enter");
    const working = drawer.locator('[data-status="working"]').first();
    await expect(working.getByRole("button", { name: "Thinking" })).toBeVisible();
    expect(await infinite(page)).toEqual([]);
    const label = working.locator("li [data-active]");
    await expect(label).toHaveCSS("background-image", "none");
    await expect(label).not.toHaveCSS("color", "rgba(0, 0, 0, 0)");
    await expect(working.locator("[data-motion-mark] > svg").first()).toHaveCSS("opacity", "1");
    // The run still finishes.
    await expect(drawer.getByText("Here’s the shape of it.")).toBeVisible({ timeout: 5000 });
  });

  test("the dot matrix holds still", async ({ page }) => {
    await page.goto("/#/today");
    const matrix = page.getByRole("img", { name: "Claude Code activity, last two minutes" });
    await expect(matrix).toBeVisible();
    const draw = () => matrix.locator("canvas").evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL());
    const before = await draw();
    await page.waitForTimeout(1800);
    expect(await draw()).toBe(before);
  });

  test("transitions become a short fade, the check still ticks, and the switch moves at once", async ({ page }) => {
    await page.goto("/#/component/check");
    const check = page.locator('section[aria-label="Live"]').getByRole("checkbox", { name: "Call the dentist" });
    await check.click();
    await expect(check).toBeChecked();
    const durations = await check.locator("svg").evaluate((node) => ({ property: getComputedStyle(node).transitionProperty, duration: getComputedStyle(node).transitionDuration }));
    expect(durations.property).not.toContain("transform");
    expect(durations.duration).toMatch(/^0\.12s/);
    await page.goto("/#/component/slide-switch");
    const toggle = page.locator('section[aria-label="Weight"]').getByRole("switch", { name: "Lockdown breaker, live" });
    await toggle.click();
    await expect(toggle).toBeChecked();
    const knob = toggle.locator("span[aria-hidden=true]").last();
    expect(await knob.evaluate((node) => getComputedStyle(node).transitionProperty)).not.toContain("translate");
  });

  test("rapid toggles still leave nothing stuck", async ({ page }) => {
    await page.goto("/#/today");
    const group = page.getByRole("radiogroup", { name: "Energy today" }).first();
    for (const name of ["Low battery", "Full send", "Normal", "Low battery"]) await group.getByRole("radio", { name }).click({ delay: 0 });
    await page.waitForTimeout(SETTLE_MS);
    await expect(group.getByRole("radio", { name: "Low battery" })).toBeChecked();
    expect(await running(page)).toEqual([]);
    const hold = await page.goto("/#/component/hold-button").then(() => page.locator('section[aria-label="Live"]').getByRole("button", { name: "Hold to confirm" }));
    await hold.focus();
    for (let i = 0; i < 3; i++) {
      await page.keyboard.down("Enter");
      await page.keyboard.up("Enter");
    }
    await page.waitForTimeout(SETTLE_MS);
    await expect(hold.locator('[data-motion="essential"]')).toHaveCSS("clip-path", "inset(0px 100% 0px 0px)");
  });
});
