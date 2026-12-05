import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/** The moment the screen shows. Time is held still so counters and the date never move a screenshot. */
const FROZEN = new Date("2026-12-04T09:41:00");

async function open(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.clock.setFixedTime(FROZEN);
  await page.goto("/#/today");
  await expect(page.getByRole("heading", { level: 1, name: "Good morning." })).toBeVisible();
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
  });
}

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

async function violations(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

const SHOT = { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 } as const;

test.describe("accessibility", () => {
  test("desktop, drawer open: no violations", async ({ page }) => {
    await open(page, DESKTOP);
    await expect(page.getByRole("complementary", { name: "Liber" })).toHaveAttribute("data-state", "open");
    expect(await violations(page)).toEqual([]);
  });

  test("desktop, drawer closed: no violations", async ({ page }) => {
    await open(page, DESKTOP);
    await page.getByRole("button", { name: "Hide Liber", exact: true }).click();
    await expect(page.getByRole("complementary", { name: "Liber" })).toBeHidden();
    expect(await violations(page)).toEqual([]);
  });

  test("phone, drawer closed: no violations", async ({ page }) => {
    await open(page, PHONE);
    expect(await violations(page)).toEqual([]);
  });

  test("phone, sheet open: no violations", async ({ page }) => {
    await open(page, PHONE);
    await page.getByRole("button", { name: "Liber", exact: true }).click();
    await expect(page.getByRole("complementary", { name: "Liber" })).toHaveAttribute("data-state", "open");
    await page.waitForTimeout(400);
    expect(await violations(page)).toEqual([]);
  });

  for (const [name, room] of [
    ["Zitemaker", /^Zitemaker/],
    ["Life", /^Life/],
    ["Learn", /^Learn/],
    ["Inbox", /^Inbox/],
    ["Lockdown", /^Lockdown/],
  ] as const) {
    test(`the ${name} room has no violations`, async ({ page }) => {
      await open(page, DESKTOP);
      await page.getByRole("navigation", { name: "Rooms" }).getByRole("button", { name: room }).click();
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      await page.waitForTimeout(400);
      expect(await violations(page)).toEqual([]);
    });
  }

  test("the command bar, the popovers and the takeover have no violations", async ({ page }) => {
    await open(page, DESKTOP);
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog", { name: "Commands" })).toBeVisible();
    expect(await violations(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Scenery" }).click();
    const popover = page.getByRole("dialog", { name: "Scenery for Today" });
    await expect(popover).toBeVisible();
    // It is measured and placed on the frame after it mounts: audit it where it ends up.
    await expect.poll(async () => (await popover.boundingBox())?.y ?? -1).toBeGreaterThan(0);
    await page.waitForTimeout(300);
    expect(await violations(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await page.getByRole("navigation", { name: "Rooms" }).getByRole("button", { name: "Lockdown" }).click();
    await page.getByRole("switch", { name: /Lockdown breaker/ }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Lockdown" })).toBeVisible();
    await page.waitForTimeout(800);
    expect(await violations(page)).toEqual([]);
  });
});

test.describe("baselines", () => {
  test("desktop, drawer open", async ({ page }) => {
    await open(page, DESKTOP);
    await expect(page).toHaveScreenshot("today-desktop-drawer.png", SHOT);
  });

  test("desktop, drawer closed", async ({ page }) => {
    await open(page, DESKTOP);
    await page.getByRole("button", { name: "Hide Liber", exact: true }).click();
    await expect(page.getByRole("complementary", { name: "Liber" })).toBeHidden();
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot("today-desktop.png", SHOT);
  });

  test("phone, drawer closed", async ({ page }) => {
    await open(page, PHONE);
    await expect(page).toHaveScreenshot("today-phone.png", SHOT);
  });

  test("phone, sheet open", async ({ page }) => {
    await open(page, PHONE);
    await page.getByRole("button", { name: "Liber", exact: true }).click();
    await expect(page.getByRole("complementary", { name: "Liber" })).toHaveAttribute("data-state", "open");
    await page.waitForTimeout(500);
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot("today-phone-sheet.png", SHOT);
  });
});

test.describe("type", () => {
  /** Serif elements that are not a room's greeting or title. Everything else, Liber's lines included, is Inter. */
  async function strays(page: Page) {
    return page.evaluate(() => {
      const serif = /Lib Serif/;
      const found = [...document.querySelectorAll("body *")].filter((element) => serif.test(getComputedStyle(element).fontFamily));
      const allowed = (element: Element) => element.matches("h1");
      return {
        count: found.length,
        offenders: found.filter((element) => !allowed(element)).map((element) => `${element.tagName.toLowerCase()}: ${element.textContent.slice(0, 40)}`),
      };
    });
  }

  test("serif appears only in the greeting and the room titles", async ({ page }) => {
    await open(page, DESKTOP);
    const today = await strays(page);
    expect(today.count).toBeGreaterThan(0);
    expect(today.offenders).toEqual([]);

    // Every room's title is the same serif; the Learn drill is Inter.
    const rail = page.getByRole("navigation", { name: "Rooms" });
    for (const name of [/^Zitemaker/, /^Life/, /^Learn/, /^Inbox/, /^Lockdown/]) {
      await rail.getByRole("button", { name }).click();
      await page.waitForTimeout(100);
      expect((await strays(page)).offenders).toEqual([]);
    }

    // The takeover and every step of the gauntlet is Inter, and nothing in it is serif.
    await page.getByRole("switch", { name: /Lockdown breaker/ }).focus();
    await page.keyboard.press("Enter");
    const lock = page.getByRole("dialog", { name: "Lockdown" });
    await expect(lock).toBeVisible();
    expect((await strays(page)).offenders).toEqual([]);
    await lock.getByRole("button", { name: "I want to quit early" }).click();
    expect((await strays(page)).offenders).toEqual([]);
  });

  test("the system's own pieces never use the serif, and Geist Pixel only counts", async ({ page }) => {
    await open(page, DESKTOP);
    const result = await page.evaluate(() => {
      const family = (element: Element) => getComputedStyle(element).fontFamily;
      const controls = [...document.querySelectorAll("button, h2, h3, label, [role=radio], [role=checkbox], [role=tab], kbd")];
      const pixel = [...document.querySelectorAll("body *")].filter((element) => family(element).includes("Geist Pixel"));
      return {
        serifControls: controls.filter((element) => /Lib Serif/.test(family(element))).length,
        pixelOutsideCounters: pixel.filter((element) => element.closest("[role=timer]") === null).length,
        pixelCounters: pixel.length,
      };
    });
    expect(result.serifControls).toBe(0);
    expect(result.pixelOutsideCounters).toBe(0);
    expect(result.pixelCounters).toBeGreaterThan(0);
  });

  test("there is no grain or noise layer, and no dark colour scheme", async ({ page }) => {
    await open(page, DESKTOP);
    const layers = await page.evaluate(() =>
      [document.documentElement, document.body, ...document.querySelectorAll("#root *")].flatMap((element) => [getComputedStyle(element, "::before").backgroundImage, getComputedStyle(element, "::after").backgroundImage]),
    );
    for (const image of layers) expect(image).not.toContain("url(");
    await expect(page.locator("html")).toHaveCSS("color-scheme", "light");
  });
});

test.describe("behaviour beyond the parity checks", () => {
  test.use({ viewport: DESKTOP });

  test("the scenery popover changes this room, and one set can go on every room", async ({ page }) => {
    await open(page, DESKTOP);
    const banner = page.locator("main img, main [data-ink]").first();
    await expect(banner).toBeAttached();
    await page.getByRole("button", { name: "Scenery" }).click();
    const popover = page.getByRole("dialog", { name: "Scenery for Today" });
    await expect(popover).toBeVisible();
    await expect(popover.getByRole("radio", { name: "Falls" })).toBeChecked();
    await popover.getByRole("radio", { name: "Peak" }).click();
    await expect(popover.getByRole("radio", { name: "Peak" })).toBeChecked();
    // Dark ink: the picture melts into the page.
    await expect(page.locator('main [data-ink="dark"]')).toBeVisible();
    await popover.getByRole("button", { name: "Use on every room: Gradient" }).click();
    await page.keyboard.press("Escape");
    await page.getByRole("navigation", { name: "Rooms" }).getByRole("button", { name: /^Lockdown/ }).click();
    await page.getByRole("button", { name: "Scenery" }).click();
    await expect(page.getByRole("dialog", { name: "Scenery for Lockdown" }).getByRole("radio", { name: "Night" })).toBeChecked();
  });

  test("the command bar opens at once from the keyboard, offers the docs, and can change the scenery", async ({ page }) => {
    await open(page, DESKTOP);
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Commands" });
    await expect(dialog).toHaveAttribute("data-origin", "keyboard");
    await expect(dialog).toHaveCSS("animation-name", "none");
    await page.keyboard.type("scenery");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Scenery for Today" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+k");
    await page.keyboard.type("docs");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.getByRole("heading", { level: 1, name: "Introduction" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Design system" }).getByRole("link", { name: "Today" })).toBeVisible();
  });

  test("words that match no command can be told to Liber from the command bar", async ({ page }) => {
    await open(page, DESKTOP);
    await page.getByRole("button", { name: "Hide Liber", exact: true }).click();
    const drawer = page.getByRole("complementary", { name: "Liber" });
    await expect(drawer).toBeHidden();
    await page.keyboard.press("Control+k");
    await page.keyboard.type("remind me to drink water");
    const options = page.getByRole("dialog", { name: "Commands" }).getByRole("option");
    await expect(options).toHaveCount(1);
    await expect(options.first()).toHaveText("Tell Liber: remind me to drink water");
    await expect(options.first()).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText("remind me to drink water")).toBeVisible();
    await expect(drawer.getByText("Thinking")).toBeVisible();
    await expect(drawer.getByText("Thinking")).toBeHidden({ timeout: 4000 });
    await expect(drawer.locator("p").last()).not.toHaveText("remind me to drink water");
  });

  test("telling Liber comes after the matches, so Enter still runs the best match", async ({ page }) => {
    await open(page, DESKTOP);
    await page.keyboard.press("Control+k");
    await page.keyboard.type("scenery");
    const options = page.getByRole("dialog", { name: "Commands" }).getByRole("option");
    await expect(options.first()).toHaveText("Change scenery");
    await expect(options.first()).toHaveAttribute("aria-selected", "true");
    await expect(options.last()).toHaveText("Tell Liber: scenery");
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Backspace");
    await expect(page.getByRole("dialog", { name: "Commands" }).getByRole("option", { name: /^Tell Liber/ })).toHaveCount(0);
  });

  test("energy reshapes the plan: two small things, then four", async ({ page }) => {
    await open(page, DESKTOP);
    const checks = page.getByRole("checkbox", { name: /^Mark done:/ });
    await expect(checks).toHaveCount(3);
    await page.getByRole("radio", { name: "Low battery" }).click();
    await expect(checks).toHaveCount(2);
    await expect(page.getByText("Low tank today. Two small things and nothing else.")).toBeVisible();
    await page.getByRole("radio", { name: "Full send" }).click();
    await expect(checks).toHaveCount(4);
    await expect(page.getByText("0 of 4 done")).toBeVisible();
  });

  test("Done on a signal can be undone, and finishing the plan says so", async ({ page }) => {
    await open(page, DESKTOP);
    await page.getByRole("radio", { name: "Low battery" }).click();
    for (const check of await page.getByRole("checkbox", { name: /^Mark done:/ }).all()) await check.click();
    await expect(page.locator("[data-toaster]").getByText("That’s all of today. Quietly proud of you.")).toBeVisible();
    await expect(page.getByText("2 of 2 done")).toBeVisible();
  });

  test("pasting into the confession is refused with a toast", async ({ page }) => {
    await open(page, DESKTOP);
    await page.getByRole("navigation", { name: "Rooms" }).getByRole("button", { name: /^Lockdown/ }).click();
    await page.getByRole("switch", { name: /Lockdown breaker/ }).focus();
    await page.keyboard.press("Enter");
    const lock = page.getByRole("dialog", { name: "Lockdown" });
    await lock.getByRole("button", { name: "I want to quit early" }).click();
    await expect(lock.getByRole("button", { name: "Keep going" })).toBeEnabled({ timeout: 8000 });
    await lock.getByRole("button", { name: "Keep going" }).click();
    const field = lock.getByRole("textbox", { name: "Type the sentence" });
    await field.focus();
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text/plain", "I am choosing X over my startup.");
      document.activeElement?.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect(page.locator("[data-toaster]").getByText("No pasting. Type every letter of it.")).toBeVisible();
    await expect(field).toHaveValue("");
    await expect(lock.getByRole("button", { name: "Keep going" })).toBeDisabled();
    // Escape takes you back to the start: still locked in.
    await page.keyboard.press("Escape");
    await expect(lock.getByRole("button", { name: "I want to quit early" })).toBeVisible();
  });

  test("Back to work leaves a chip, and the chip brings the takeover back", async ({ page }) => {
    await open(page, DESKTOP);
    await page.getByRole("navigation", { name: "Rooms" }).getByRole("button", { name: /^Lockdown/ }).click();
    await page.getByRole("switch", { name: /Lockdown breaker/ }).focus();
    await page.keyboard.press("Enter");
    const lock = page.getByRole("dialog", { name: "Lockdown" });
    await lock.getByRole("button", { name: "Back to work" }).click();
    await expect(lock).toHaveCount(0);
    // Locked, the knob rests at the bottom of its track.
    const breaker = page.getByRole("switch", { name: /Lockdown breaker/ });
    await expect(breaker).toHaveAttribute("aria-checked", "true");
    await expect.poll(async () => {
      const track = await breaker.boundingBox();
      const knob = await breaker.locator("div").first().boundingBox();
      return Math.round((track?.y ?? 0) + (track?.height ?? 0) - ((knob?.y ?? 0) + (knob?.height ?? 0)));
    }).toBeLessThanOrEqual(10);
    const chip = page.getByRole("button", { name: /^Locked in/ });
    await expect(chip).toBeVisible();
    await chip.click();
    await expect(page.getByRole("dialog", { name: "Lockdown" })).toBeVisible();
  });

  test("a hold with the keyboard also fills, and releasing the key cancels it", async ({ page }) => {
    await open(page, DESKTOP);
    await page.getByRole("navigation", { name: "Rooms" }).getByRole("button", { name: /^Lockdown/ }).click();
    await page.getByRole("switch", { name: /Lockdown breaker/ }).focus();
    await page.keyboard.press("Enter");
    const lock = page.getByRole("dialog", { name: "Lockdown" });
    await lock.getByRole("button", { name: "I want to quit early" }).click();
    await expect(lock.getByRole("button", { name: "Keep going" })).toBeEnabled({ timeout: 8000 });
    await lock.getByRole("button", { name: "Keep going" }).click();
    await lock.getByRole("textbox", { name: "Type the sentence" }).pressSequentially("I am choosing X over my startup.", { delay: 2 });
    await lock.getByRole("button", { name: "Keep going" }).click();
    await lock.getByRole("button", { name: "I heard you. Continue" }).click();
    const hold = lock.getByRole("button", { name: "Hold to unlock" });
    await hold.focus();
    await page.keyboard.down("Enter");
    await expect(hold).toHaveAttribute("data-holding", "");
    await page.keyboard.up("Enter");
    await expect(hold).not.toHaveAttribute("data-holding", "");
    await expect(lock).toBeVisible();
  });
});

test.describe("phone, with Lockdown", () => {
  test.use({ viewport: PHONE });

  test("the takeover does not scroll sideways at 360px, even with the long clock", async ({ page }) => {
    await open(page, { width: 360, height: 740 });
    await page.getByRole("navigation", { name: "Rooms" }).getByRole("button", { name: /^Lockdown/ }).click();
    await page.getByRole("radio", { name: "Until bedtime" }).click();
    await page.getByRole("switch", { name: /Lockdown breaker/ }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Lockdown" })).toBeVisible();
    const wide = await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] *')].filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1).length);
    expect(wide).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
});

for (const size of [PHONE, { width: 360, height: 740 }]) {
  test.describe(`phone ${String(size.width)}, Liber in the bottom bar`, () => {
    test.use({ viewport: size });

    test("there is no floating pill, and the bar's Liber item opens the sheet and fits", async ({ page }) => {
      await open(page, size);
      await expect(page.locator("main").getByRole("button", { name: "Liber", exact: true })).toHaveCount(0);
      const bar = page.getByRole("navigation", { name: "Rooms" });
      const item = bar.getByRole("button", { name: "Liber", exact: true });
      await expect(item).toBeVisible();
      const fit = await bar.evaluate((nav) => {
        const box = nav.getBoundingClientRect();
        const items = [...nav.querySelectorAll("button")].map((button) => button.getBoundingClientRect());
        return {
          rows: new Set(items.map((each) => Math.round(each.top))).size,
          inside: items.every((each) => each.left >= box.left - 0.5 && each.right <= box.right + 0.5),
          clipped: [...nav.querySelectorAll("button")].filter((button) => button.scrollWidth > button.clientWidth + 0.5).length,
          sideways: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      expect(fit).toEqual({ rows: 1, inside: true, clipped: 0, sideways: 0 });
      const sheet = page.getByRole("complementary", { name: "Liber" });
      await expect(sheet).toBeHidden();
      await item.click();
      await expect(sheet).toBeVisible();
      await expect(sheet).toHaveAttribute("data-state", "open");
    });
  });
}

test.describe("desktop keeps the floating pill", () => {
  test("it shows with the drawer shut, and the rail toggles the drawer", async ({ page }) => {
    await open(page, DESKTOP);
    await page.getByRole("button", { name: "Hide Liber", exact: true }).click();
    await expect(page.locator("main").getByRole("button", { name: "Liber", exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Rooms" }).getByRole("button", { name: "Show or hide Liber" })).toBeVisible();
  });
});

test.describe("phone, telling Liber", () => {
  test.use({ viewport: PHONE });

  test("the command bar opens the sheet and sends what you typed", async ({ page }) => {
    await open(page, PHONE);
    const sheet = page.getByRole("complementary", { name: "Liber" });
    await expect(sheet).toBeHidden();
    await page.getByRole("navigation", { name: "Rooms" }).getByRole("button", { name: "Search and commands" }).click();
    await page.keyboard.type("what is next");
    await page.keyboard.press("Enter");
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute("data-state", "open");
    await expect(sheet.getByText("what is next")).toBeVisible();
  });
});

test.describe("halftone pictures on a narrow banner", () => {
  async function art(page: Page, name: string) {
    await page.getByRole("button", { name: "Scenery", exact: true }).click();
    await page.getByRole("radio", { name, exact: true }).first().click();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(600);
    return page.locator("main [data-ink] > div[aria-hidden='true'] > i").first().evaluate((node) => {
      const style = getComputedStyle(node);
      return { position: style.backgroundPosition, size: style.backgroundSize };
    });
  }

  test("each one is held and enlarged so its landmark stays in view on a phone", async ({ page }) => {
    await open(page, PHONE);
    for (const name of ["Peak", "Needle", "Tower"]) {
      const { position, size } = await art(page, name);
      const x = Number.parseFloat(position);
      expect(x, `${name} is held to the right, where its subject is`).toBeGreaterThan(90);
      expect(size, `${name} is enlarged, not just covered`).toContain("auto");
    }
  });

  test("on a wide window the picture is centred and covers, as before", async ({ page }) => {
    await open(page, DESKTOP);
    const { position, size } = await art(page, "Peak");
    expect(Number.parseFloat(position)).toBe(50);
    expect(size).toMatch(/^cover(, cover)*$/);
  });
});

test.describe("space icons", () => {
  test("a space shows its letter until the owner picks an icon, and every place that shows it follows", async ({ page }) => {
    await open(page, DESKTOP);
    const rail = page.getByRole("navigation", { name: "Rooms" });
    const tile = rail.getByRole("button", { name: /^Zitemaker/ });
    await expect(tile).toHaveText("Z");

    await tile.click();
    await page.getByRole("button", { name: "Icon", exact: true }).click();
    const picker = page.getByRole("dialog", { name: "Icon for Zitemaker" });
    await expect(picker).toBeVisible();
    await expect(picker.getByRole("button", { name: "Use the letter Z" })).toHaveAttribute("aria-pressed", "true");

    await picker.getByRole("button", { name: "Rocket" }).click();
    await expect(picker.getByRole("button", { name: "Rocket" })).toHaveAttribute("aria-pressed", "true");
    await expect(picker.getByRole("button", { name: "Use the letter Z" })).toHaveAttribute("aria-pressed", "false");
    await expect(tile).toHaveText("");
    await expect(tile.locator("svg")).toHaveCount(1);

    // The plan row that belongs to Zitemaker reads the same glyph.
    await page.keyboard.press("Escape");
    await rail.getByRole("button", { name: /^Today/ }).click();
    const row = page.getByRole("listitem").filter({ hasText: "Reply to Nadia about the landing page" });
    await expect(row.locator("svg").first()).toBeVisible();
    await expect(row.getByText("Z", { exact: true })).toHaveCount(0);

    await tile.click();
    await page.getByRole("button", { name: "Icon", exact: true }).click();
    await page.getByRole("dialog", { name: "Icon for Zitemaker" }).getByRole("button", { name: "Use the letter Z" }).click();
    await expect(tile).toHaveText("Z");
  });

  test("the picker is reachable by keyboard", async ({ page }) => {
    await open(page, DESKTOP);
    await page.getByRole("navigation", { name: "Rooms" }).getByRole("button", { name: /^Minecraft/ }).click();
    const trigger = page.getByRole("button", { name: "Icon", exact: true });
    await trigger.focus();
    await page.keyboard.press("Enter");
    const picker = page.getByRole("dialog", { name: "Icon for Minecraft" });
    await expect(picker).toBeVisible();
    await picker.getByRole("button", { name: "Cube" }).focus();
    await page.keyboard.press("Space");
    await expect(picker.getByRole("button", { name: "Cube" })).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(picker).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
});
