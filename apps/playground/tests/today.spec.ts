import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/** The moment the screen shows. Time is held still so counters and the date never move a screenshot. */
const FROZEN = new Date("2026-12-07T08:41:00");
const THROWN = new Date("2026-12-07T09:41:00");
const LATER = new Date("2026-12-07T10:15:00");

async function settle(page: Page) {
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
  });
}

/** Today, at 08:41 on Monday 7 December, with a hold of 3 seconds so the whole gauntlet can be walked. */
async function open(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.clock.setFixedTime(FROZEN);
  await page.goto("/?hold=3000#/today");
  await expect(page.getByRole("heading", { level: 1, name: "Good morning." })).toBeVisible();
  await settle(page);
}

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

const rooms = (page: Page) => page.getByRole("navigation", { name: "Rooms" });

/** Throws the Lockdown switch at 09:41 and moves the clock on to 10:15, as in the study. */
async function lockIn(page: Page) {
  await rooms(page).getByRole("button", { name: /^Lockdown/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Lockdown" })).toBeVisible();
  await page.clock.setFixedTime(THROWN);
  await page.waitForTimeout(1100);
  await page.getByRole("switch", { name: "Lockdown breaker" }).click();
  await expect(page.getByRole("switch", { name: "Lockdown breaker" })).toBeChecked();
  await page.clock.setFixedTime(LATER);
  await page.waitForTimeout(1300);
}

/** Walks the gauntlet as far as a stage, with the cool-off waited out. */
async function toStage(page: Page, stage: "cooldown" | "confess" | "roast" | "hold") {
  const lock = page.getByRole("group", { name: "Unlock gauntlet" });
  await lock.getByRole("button", { name: "I want to quit early" }).click();
  if (stage === "cooldown") return lock;
  await expect(lock.getByRole("button", { name: "Keep going" })).toBeEnabled({ timeout: 8000 });
  await lock.getByRole("button", { name: "Keep going" }).click();
  if (stage === "confess") return lock;
  await lock.getByRole("textbox", { name: "Type the sentence" }).pressSequentially("I am choosing the timeline over the shop signs I promised to fix today.", { delay: 2 });
  await lock.getByRole("button", { name: "Keep going" }).click();
  if (stage === "roast") return lock;
  await lock.getByRole("button", { name: "I heard you. Continue" }).click();
  return lock;
}

async function violations(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

const SHOT = { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 } as const;

test.describe("accessibility", () => {
  test("desktop, drawer open: no violations", async ({ page }) => {
    await open(page, DESKTOP);
    await expect(page.getByRole("complementary", { name: "Liber", exact: true })).toHaveAttribute("data-state", "open");
    expect(await violations(page)).toEqual([]);
  });

  test("desktop, drawer closed: no violations", async ({ page }) => {
    await open(page, DESKTOP);
    await page.getByRole("button", { name: "Hide Liber", exact: true }).click();
    await expect(page.getByRole("complementary", { name: "Liber", exact: true })).toBeHidden();
    expect(await violations(page)).toEqual([]);
  });

  test("phone, drawer closed: no violations", async ({ page }) => {
    await open(page, PHONE);
    expect(await violations(page)).toEqual([]);
  });

  test("phone, sheet open: no violations", async ({ page }) => {
    await open(page, PHONE);
    await page.getByRole("button", { name: "Ramble to Liber" }).click();
    await expect(page.getByRole("complementary", { name: "Liber", exact: true })).toHaveAttribute("data-state", "open");
    await page.waitForTimeout(400);
    expect(await violations(page)).toEqual([]);
  });

  for (const [name, room] of [
    ["Zitemaker", /^Zitemaker/],
    ["Minecraft", /^Minecraft/],
    ["Startup", /^Startup/],
    ["Life", /^Life/],
    ["Learn", /^Learn/],
    ["Inbox", /^Inbox/],
  ] as const) {
    test(`the ${name} room has no violations`, async ({ page }) => {
      await open(page, DESKTOP);
      await page.getByRole("button", { name: room }).first().click();
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      await page.waitForTimeout(600);
      expect(await violations(page)).toEqual([]);
    });
  }

  test("Lockdown has no violations: before the switch, locked, and at every station of the gauntlet", async ({ page }) => {
    await open(page, DESKTOP);
    await rooms(page).getByRole("button", { name: /^Lockdown/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Lockdown" })).toBeVisible();
    await page.waitForTimeout(700);
    expect(await violations(page), "before the switch").toEqual([]);
    await lockIn(page);
    expect(await violations(page), "locked").toEqual([]);
    const lock = page.getByRole("group", { name: "Unlock gauntlet" });
    await lock.getByRole("button", { name: "I want to quit early" }).click();
    await page.waitForTimeout(400);
    expect(await violations(page), "cool down").toEqual([]);
    await expect(lock.getByRole("button", { name: "Keep going" })).toBeEnabled({ timeout: 8000 });
    await lock.getByRole("button", { name: "Keep going" }).click();
    await page.waitForTimeout(400);
    expect(await violations(page), "confess").toEqual([]);
    await lock.getByRole("textbox", { name: "Type the sentence" }).pressSequentially("I am choosing the timeline over the shop signs I promised to fix today.", { delay: 2 });
    await lock.getByRole("button", { name: "Keep going" }).click();
    await page.waitForTimeout(400);
    expect(await violations(page), "Liber's turn").toEqual([]);
    await lock.getByRole("button", { name: "I heard you. Continue" }).click();
    await page.waitForTimeout(400);
    expect(await violations(page), "hold").toEqual([]);
  });

  test("the command bar, the popovers and the sheet have no violations", async ({ page }) => {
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
    await page.getByRole("button", { name: /^Claude Code/ }).click();
    await expect(page.getByRole("dialog", { name: "Coding agents" })).toBeVisible();
    await page.waitForTimeout(300);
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
    await expect(page.getByRole("complementary", { name: "Liber", exact: true })).toBeHidden();
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot("today-desktop.png", SHOT);
  });

  test("desktop, the window is narrow with the drawer open", async ({ page }) => {
    await open(page, { width: 1100, height: 760 });
    await expect(page).toHaveScreenshot("today-desktop-narrow.png", SHOT);
  });

  test("phone, drawer closed", async ({ page }) => {
    await open(page, PHONE);
    await expect(page).toHaveScreenshot("today-phone.png", SHOT);
  });

  test("phone, sheet open", async ({ page }) => {
    await open(page, PHONE);
    await page.getByRole("button", { name: "Ramble to Liber" }).click();
    await expect(page.getByRole("complementary", { name: "Liber", exact: true })).toHaveAttribute("data-state", "open");
    await page.waitForTimeout(500);
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot("today-phone-sheet.png", SHOT);
  });

  test("Lockdown, before the switch", async ({ page }) => {
    await open(page, DESKTOP);
    await rooms(page).getByRole("button", { name: /^Lockdown/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Lockdown" })).toBeVisible();
    await page.waitForTimeout(800);
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot("lockdown-ready.png", SHOT);
  });

  test("Lockdown, locked, with the gauntlet at Confess", async ({ page }) => {
    await open(page, DESKTOP);
    await lockIn(page);
    await toStage(page, "confess");
    await page.getByRole("textbox", { name: "Type the sentence" }).pressSequentially("I am choosing the timeline over", { delay: 2 });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot("lockdown-confess.png", { ...SHOT, mask: [page.locator("[role=timer]")] });
  });
});

test.describe("behaviour beyond the parity checks", () => {
  test.use({ viewport: DESKTOP });

  test("Today reads Study 1 v2: the greeting, the day, the sleep, three things and the two cards", async ({ page }) => {
    await open(page, DESKTOP);
    await expect(page.getByText("Monday, 7 December")).toBeVisible();
    await expect(page.getByText("Short night. Three things today, and the scary one goes first.")).toBeVisible();
    const sleep = page.getByRole("meter", { name: /sleep/i });
    await expect(sleep).toHaveAttribute("aria-valuetext", "5 hours 50 minutes of 8");
    await expect(page.getByRole("heading", { level: 2, name: "Three things" })).toBeVisible();
    await expect(page.getByText("0 of 3")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /^Mark done:/ })).toHaveCount(3);
    await expect(page.getByRole("button", { name: "Start", exact: true })).toBeVisible();
    await expect(page.getByRole("img", { name: "Claude Code activity, last two minutes" })).toBeVisible();
    await expect(page.getByRole("article", { name: "Mirror of Tests failed on main" })).toBeVisible();
    // The sidebar has the rooms and the four spaces as orbs.
    const spaces = page.getByRole("navigation", { name: "Spaces" });
    await expect(spaces.getByRole("button")).toHaveText(["Zitemaker", "Minecraft", "Startup", "Life"]);
  });

  test("the Mirror Card holds only what came from outside, and Liber's comment links back to it", async ({ page }) => {
    await open(page, DESKTOP);
    const card = page.getByRole("article", { name: "Mirror of Tests failed on main" });
    const text = await card.innerText();
    expect(text).toContain("persistsSignsAfterRestart expected 4 signs, found 0.");
    expect(text).toContain("Mirror");
    // Nothing of Liber's own is in the copy: no commentary, no advice, no first-person voice.
    for (const word of ["Liber", "I’ll", "I'll", "probably", "one fix", "same bug", "Shrink"]) expect(text).not.toContain(word);
    // Liber's comment lives in its chat, and the chip under it goes back to the card.
    const drawer = page.getByRole("complementary", { name: "Liber", exact: true });
    await expect(drawer.getByText("The red test on main is the same bug")).toBeVisible();
    await drawer.getByRole("button", { name: "Tests failed on main" }).click();
    await expect(card).toBeFocused();
  });

  test("the scenery popover changes this room, and one set can go on every room, but Lockdown keeps its night", async ({ page }) => {
    await open(page, DESKTOP);
    await expect(page.locator('main [data-ink="dark"]')).toBeVisible();
    await page.getByRole("button", { name: "Scenery" }).click();
    const popover = page.getByRole("dialog", { name: "Scenery for Today" });
    await expect(popover).toBeVisible();
    await expect(popover.getByRole("radio", { name: "Dawn" })).toBeChecked();
    await popover.getByRole("radio", { name: "Falls" }).click();
    await expect(popover.getByRole("radio", { name: "Falls" })).toBeChecked();
    // A photograph is a crisp window with white type.
    await expect(page.locator('main [data-ink="light"]')).toBeVisible();
    await popover.getByRole("radio", { name: "Paper" }).click();
    await expect(page.locator('main [data-ink="dark"]')).toBeVisible();
    await popover.getByRole("button", { name: "Use on every room: Natural" }).click();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Inbox/ }).first().click();
    await page.getByRole("button", { name: "Scenery" }).click();
    await expect(page.getByRole("dialog", { name: "Scenery for Inbox" }).locator('[role="radio"][aria-checked="true"]')).toHaveCount(1);
    await page.keyboard.press("Escape");
    await rooms(page).getByRole("button", { name: /^Lockdown/ }).click();
    // Lockdown has no picker and always has its night.
    await expect(page.getByRole("button", { name: "Scenery" })).toHaveCount(0);
    await expect(page.locator('[data-app="today"]')).toHaveAttribute("data-mode", "lockdown");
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
    await page.keyboard.press("Alt+Space");
    await expect(page.getByRole("dialog", { name: "Commands" })).toBeVisible();
    await page.keyboard.type("docs");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.getByRole("heading", { level: 1, name: "Introduction" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Design system" }).getByRole("link", { name: "Today" })).toBeVisible();
  });

  test("words that match no command can be told to Liber from the command bar", async ({ page }) => {
    await open(page, DESKTOP);
    await page.getByRole("button", { name: "Hide Liber", exact: true }).click();
    const drawer = page.getByRole("complementary", { name: "Liber", exact: true });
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
  });

  test("sending runs Liber through live steps, then folds them into how long it took", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto("/#/today");
    const drawer = page.getByRole("complementary", { name: "Liber", exact: true });
    const seeded = drawer.getByRole("button", { name: "Thought for 4s · 3 steps" });
    await expect(seeded).toHaveAttribute("aria-expanded", "false");
    await seeded.click();
    await expect(drawer.getByText("Read GitHub test failure on main")).toBeVisible();
    await seeded.click();

    const composer = drawer.getByRole("textbox", { name: "Message Liber" });
    await composer.fill("what is the plan");
    await composer.press("Enter");
    const run = drawer.locator("[data-status]").filter({ has: page.getByRole("button", { name: /steps|Thinking/ }) }).last();
    const steps = run.getByRole("listitem");
    const statuses = () => steps.evaluateAll((items) => items.map((item) => item.getAttribute("data-status")));
    await expect(run.getByRole("button", { name: "Thinking" })).toHaveAttribute("aria-expanded", "true");
    await expect.poll(statuses).toEqual(["active", "pending", "pending"]);
    await expect.poll(statuses).toEqual(["done", "active", "pending"]);
    await expect.poll(statuses).toEqual(["done", "done", "active"]);
    await expect(run.getByRole("button", { name: "Thought for 2s · 3 steps" })).toHaveAttribute("aria-expanded", "false", { timeout: 4000 });
    await expect(drawer.getByText("Here’s the shape of it.")).toBeVisible();
  });

  test("a second line while Liber works settles the first run and starts its own", async ({ page }) => {
    await open(page, DESKTOP);
    const drawer = page.getByRole("complementary", { name: "Liber", exact: true });
    const composer = drawer.getByRole("textbox", { name: "Message Liber" });
    await composer.fill("what is the plan");
    await composer.press("Enter");
    await composer.fill("how was my sleep");
    await composer.press("Enter");
    await expect(drawer.getByText("Here’s the shape of it.")).toBeVisible();
    await expect(drawer.locator('[data-status="working"]')).toHaveCount(1);
    await expect(drawer.getByText("Friday was the short one.")).toBeVisible({ timeout: 4000 });
    await expect(drawer.locator('[data-status="working"]')).toHaveCount(0);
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
    await expect(page.getByText("0 of 2")).toBeVisible();
    await page.getByRole("radio", { name: "Full send" }).click();
    await expect(checks).toHaveCount(4);
    await expect(page.getByText("0 of 4")).toBeVisible();
  });

  test("finishing the plan says so, and a done thing is muted, never struck through", async ({ page }) => {
    await open(page, DESKTOP);
    await page.getByRole("radio", { name: "Low battery" }).click();
    for (const check of await page.getByRole("checkbox", { name: /^Mark done:/ }).all()) await check.click();
    await expect(page.locator("[data-toaster]").getByText("That’s all of today. Quietly proud of you.")).toBeVisible();
    await expect(page.getByText("2 of 2")).toBeVisible();
    const decoration = await page.getByText("Read the one stack trace").first().evaluate((node) => getComputedStyle(node).textDecorationLine);
    expect(decoration).toBe("none");
  });

  test("Shrink it to 5 min answers with a first step, and Undo takes a receipt back", async ({ page }) => {
    await open(page, DESKTOP);
    await page.getByRole("button", { name: "Shrink it to 5 min" }).click();
    await expect(page.getByText("First five minutes").first()).toBeVisible({ timeout: 4000 });
    const receipt = page.getByText("Moved gym from 17:00 to 18:00");
    await receipt.locator("xpath=..").getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Gym is back at 17:00").or(page.getByText("Undone"))).toBeVisible();
  });

  test("the switch throws the lock: the room, the rail and the clock all follow", async ({ page }) => {
    await open(page, DESKTOP);
    await rooms(page).getByRole("button", { name: /^Lockdown/ }).click();
    const room = page.getByRole("region", { name: "Lockdown" });
    await expect(page.getByRole("switch", { name: "Lockdown breaker" })).not.toBeChecked();
    // Before it is thrown the preset shows as a clock and nothing is held back.
    await expect(room.getByRole("radio", { name: "Until 12:30" })).toBeChecked();
    await expect(room.getByRole("list", { name: "What goes dark" })).toBeVisible();
    await lockIn(page);
    await expect(room.getByText(/Opens by itself at 12:30/)).toBeVisible();
    await expect(room.getByText(/You threw the switch at 09:41, 34 minutes ago/)).toBeVisible();
    await expect(room.getByRole("meter", { name: "Time into the lock" })).toHaveAttribute("aria-valuetext", "34 minutes of 169");
    await expect(room.getByText("Now 10:15")).toBeVisible();
    await expect(room.getByRole("list", { name: "Held until 12:30" })).toContainText("Tried twice");
    await expect(room.getByRole("timer", { name: "Time left locked in" })).toHaveText(/^2:15$/);
    // The rail says so: Inbox is held, Minecraft is in focus, the lamp is on.
    await expect(rooms(page).getByRole("button", { name: /^Inbox/ })).toContainText("Held");
    await expect(page.getByRole("navigation", { name: "Spaces" }).getByRole("button", { name: /^Minecraft/ })).toContainText("In focus");
    await expect(rooms(page).getByRole("button", { name: /^Lockdown/ }).getByRole("img", { name: "On" })).toBeVisible();
    // Liber holds the line with you: the week and the relay.
    const drawer = page.getByRole("complementary", { name: "Liber", exact: true });
    await expect(drawer.getByText("Holding the line with you")).toBeVisible();
    await expect(drawer.getByRole("region", { name: "Locks this week" })).toContainText("4 kept, 1 folded");
    await expect(drawer.getByText("Claude Code found it")).toBeVisible();
    // The switch does not lift.
    await page.getByRole("switch", { name: "Lockdown breaker" }).click();
    await expect(page.locator("[data-toaster]").getByText("It doesn’t lift. That’s the point.")).toBeVisible();
    await expect(page.getByRole("switch", { name: "Lockdown breaker" })).toBeChecked();
  });

  test("while locked, what is held does not open", async ({ page }) => {
    await open(page, DESKTOP);
    await lockIn(page);
    await rooms(page).getByRole("button", { name: /^Inbox/ }).click();
    await expect(page.locator("[data-toaster]").getByText(/Held until 12:30/)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Lockdown" })).toBeVisible();
    // Today is not held.
    await rooms(page).getByRole("button", { name: /^Today/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Good morning." })).toBeVisible();
  });

  test("the gauntlet has four stations, and the way back is always the big button", async ({ page }) => {
    await open(page, DESKTOP);
    await lockIn(page);
    const lock = page.getByRole("group", { name: "Unlock gauntlet" });
    const steps = lock.getByRole("list", { name: "Steps" }).getByRole("listitem");
    await expect(steps).toHaveText(["Cool down", "Confess", "Liber’s turn", "Hold for 10 seconds"]);
    await lock.getByRole("button", { name: "I want to quit early" }).click();
    await expect(lock.getByText("You asked to open X")).toBeVisible();
    await expect(steps.first()).toHaveAttribute("aria-current", "step");
    const stay = lock.getByRole("button", { name: "Never mind, stay locked in" });
    await expect(stay).toBeVisible();
    const stayBox = await stay.boundingBox();
    // It is the largest button on the card at every station.
    for (const stage of ["confess", "roast", "hold"] as const) {
      if (stage === "confess") {
        await expect(lock.getByRole("button", { name: "Keep going" })).toBeEnabled({ timeout: 8000 });
        await lock.getByRole("button", { name: "Keep going" }).click();
        await expect(steps.nth(1)).toHaveAttribute("aria-current", "step");
      } else if (stage === "roast") {
        await lock.getByRole("textbox", { name: "Type the sentence" }).pressSequentially("I am choosing the timeline over the shop signs I promised to fix today.", { delay: 2 });
        await lock.getByRole("button", { name: "Keep going" }).click();
        await expect(steps.nth(2)).toHaveAttribute("aria-current", "step");
      } else {
        await lock.getByRole("button", { name: "I heard you. Continue" }).click();
        await expect(steps.nth(3)).toHaveAttribute("aria-current", "step");
      }
      const heights = await lock.getByRole("button").evaluateAll((buttons) => buttons.map((button) => Math.round(button.getBoundingClientRect().height)));
      const stayHeight = Math.round((await stay.boundingBox())?.height ?? 0);
      expect(stayHeight).toBe(Math.round(stayBox?.height ?? 0));
      expect(Math.max(...heights)).toBe(stayHeight);
    }
    // And one press takes you back to the start, still locked in.
    await stay.click();
    await expect(lock.getByRole("button", { name: "I want to quit early" })).toBeVisible();
    await expect(page.getByRole("switch", { name: "Lockdown breaker" })).toBeChecked();
  });

  test("pasting into the confession is refused with a toast", async ({ page }) => {
    await open(page, DESKTOP);
    await lockIn(page);
    const lock = await toStage(page, "confess");
    const field = lock.getByRole("textbox", { name: "Type the sentence" });
    await expect(lock.getByRole("button", { name: "Keep going" })).toBeDisabled();
    await field.focus();
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text/plain", "I am choosing the timeline over the shop signs I promised to fix today.");
      document.activeElement?.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect(page.locator("[data-toaster]").getByText("No pasting. Type every letter of it.")).toBeVisible();
    await expect(field).toHaveValue("");
    await expect(lock.getByRole("button", { name: "Keep going" })).toBeDisabled();
    // Escape takes you back to the start: still locked in.
    await page.keyboard.press("Escape");
    await expect(lock.getByRole("button", { name: "I want to quit early" })).toBeVisible();
  });

  test("a hold with the keyboard also fills, and releasing the key cancels it", async ({ page }) => {
    await open(page, DESKTOP);
    await lockIn(page);
    const lock = await toStage(page, "hold");
    const hold = lock.getByRole("button", { name: "Hold to unlock" });
    await hold.focus();
    await page.keyboard.down("Enter");
    await expect(hold).toHaveAttribute("data-holding", "");
    await page.keyboard.up("Enter");
    await expect(hold).not.toHaveAttribute("data-holding", "");
    await expect(lock).toBeVisible();
  });

  test("the hold is ten seconds when nothing says otherwise", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.clock.setFixedTime(FROZEN);
    await page.goto("/#/today");
    await lockIn(page);
    const lock = await toStage(page, "hold");
    const hold = lock.getByRole("button", { name: "Hold to unlock" });
    const duration = await hold.evaluate((node) => (node as HTMLElement).style.getPropertyValue("--hold-ms"));
    expect(duration).toBe("10000ms");
    await expect(lock.getByText("Hold for ten seconds. Let go and it resets.")).toBeVisible();
  });

  test("a full hold unlocks, and the room goes back to ready", async ({ page }) => {
    await open(page, DESKTOP);
    await lockIn(page);
    const lock = await toStage(page, "hold");
    const hold = await lock.getByRole("button", { name: "Hold to unlock" }).boundingBox();
    if (!hold) throw new Error("no hold button");
    await page.mouse.move(hold.x + 60, hold.y + 15);
    await page.mouse.down();
    await page.waitForTimeout(3400);
    await page.mouse.up();
    await expect(page.getByRole("group", { name: "Unlock gauntlet" })).toHaveCount(0);
    await expect(page.getByRole("switch", { name: "Lockdown breaker" })).not.toBeChecked();
    await expect(page.locator("[data-toaster]").getByText("Unlocked. Logged as folded early.")).toBeVisible();
  });
});

test.describe("phone, with Lockdown", () => {
  test.use({ viewport: PHONE });

  test("Lockdown does not scroll sideways at 360px, even with the long clock", async ({ page }) => {
    await open(page, { width: 360, height: 740 });
    await page.getByRole("navigation", { name: "Rooms" }).getByRole("button", { name: "Lockdown" }).click();
    await page.getByRole("radio", { name: "Until bedtime" }).click();
    await page.getByRole("switch", { name: "Lockdown breaker" }).click();
    await expect(page.getByRole("group", { name: "Unlock gauntlet" })).toBeVisible();
    const wide = await page.evaluate(() => [...document.querySelectorAll("main *")].filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1 && !element.closest("[inert]")).length);
    expect(wide).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
});

for (const size of [PHONE, { width: 360, height: 740 }]) {
  test.describe(`phone ${String(size.width)}, Liber in the dock`, () => {
    test.use({ viewport: size });

    test("there is no floating pill, and the dock's bar opens the sheet and the tabs fit", async ({ page }) => {
      await open(page, size);
      await expect(page.locator("main").getByRole("button", { name: "Liber", exact: true })).toHaveCount(0);
      const bar = page.getByRole("navigation", { name: "Rooms" });
      await expect(bar.getByRole("button")).toHaveCount(5);
      const fit = await bar.evaluate((nav) => {
        const box = nav.getBoundingClientRect();
        const items = [...nav.querySelectorAll("button")].map((button) => button.getBoundingClientRect());
        return {
          rows: new Set(items.map((each) => Math.round(each.top))).size,
          inside: items.every((each) => each.left >= box.left - 0.5 && each.right <= box.right + 0.5),
          clipped: [...nav.querySelectorAll("button")].filter((button) => button.scrollWidth > button.clientWidth + 0.5).length,
          sideways: document.documentElement.scrollWidth - window.innerWidth,
          tall: items.every((each) => each.height >= 44),
        };
      });
      expect(fit).toEqual({ rows: 1, inside: true, clipped: 0, sideways: 0, tall: true });
      const sheet = page.getByRole("complementary", { name: "Liber", exact: true });
      await expect(sheet).toBeHidden();
      await page.getByRole("button", { name: "Ramble to Liber" }).click();
      await expect(sheet).toBeVisible();
      await expect(sheet).toHaveAttribute("data-state", "open");
    });
  });
}

test.describe("desktop keeps the floating pill", () => {
  test("it shows with the drawer shut, and Hide Liber toggles the drawer", async ({ page }) => {
    await open(page, DESKTOP);
    await page.getByRole("button", { name: "Hide Liber", exact: true }).click();
    await expect(page.locator("main").getByRole("button", { name: "Liber", exact: true })).toBeVisible();
  });
});

test.describe("phone, telling Liber", () => {
  test.use({ viewport: PHONE });

  test("the command bar opens the sheet and sends what you typed", async ({ page }) => {
    await open(page, PHONE);
    const sheet = page.getByRole("complementary", { name: "Liber", exact: true });
    await expect(sheet).toBeHidden();
    await page.keyboard.press("Control+k");
    await page.keyboard.type("what is next");
    await page.keyboard.press("Enter");
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute("data-state", "open");
    await expect(sheet.getByText("what is next")).toBeVisible();
  });
});
