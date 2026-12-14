import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

/**
 * Parity with the original Today prototype: the 34 interaction checks it made on its Horizon variant,
 * plus the 5 global ones that apply to it (three window sizes, no italics, the fonts), numbered 01 to 39.
 * Then the phone checks. The first 34 run in order against one page, as the original script did,
 * because each leaves the screen as the next expects it.
 */

const SENTENCE = "I am choosing the timeline over the shop signs I promised to fix today.";

/**
 * A flick: a pointer goes down on `target`, moves `dy` pixels in four quick steps and lifts, all
 * inside the page so the release speed is real (Playwright's round trips would slow it to a drag).
 */
async function flick(page: Page, target: Locator, dy: number) {
  const box = await target.boundingBox();
  if (!box) throw new Error("nothing to flick");
  await page.evaluate(
    async ({ x, y, travel }) => {
      const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const at = document.elementFromPoint(x, y);
      if (!at) throw new Error("nothing under the pointer");
      const init = { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0 };
      at.dispatchEvent(new PointerEvent("pointerdown", { ...init, clientX: x, clientY: y, buttons: 1 }));
      for (let i = 1; i <= 4; i++) {
        await wait(6);
        window.dispatchEvent(new PointerEvent("pointermove", { ...init, clientX: x, clientY: y + (travel * i) / 4, buttons: 1 }));
      }
      window.dispatchEvent(new PointerEvent("pointerup", { ...init, clientX: x, clientY: y + travel, buttons: 0 }));
    },
    { x: box.x + 20, y: box.y + box.height / 2, travel: dy },
  );
}

test.describe("Today parity, 1 to 39", () => {
  test.describe.configure({ mode: "serial" });
  test.use({ viewport: { width: 1440, height: 900 } });

  let page: Page;
  const sidebar = () => page.getByRole("complementary", { name: "Liberty" });
  const room = (name: string) => sidebar().getByRole("button", { name: new RegExp(`^${name}`) }).click();
  const toaster = () => page.locator("[data-toaster]");
  const composer = () => page.getByRole("textbox", { name: "Message Liber" });

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto("/?hold=3000#/today");
    await expect(page.getByRole("heading", { level: 1, name: "Good morning." })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
  });
  test.afterAll(async () => {
    await page.close();
  });

  test("01 energy: Low battery swaps the plan", async () => {
    await page.getByRole("radio", { name: "Low battery" }).click();
    await expect(page.getByText("Read the one stack trace").first()).toBeVisible();
    await page.getByRole("radio", { name: "Normal" }).click();
    await expect(page.getByText("Fix the vanishing shop signs").first()).toBeVisible();
  });

  test("02 shrink shows a first step", async () => {
    await page.getByRole("button", { name: "Shrink it to 5 min" }).click();
    await expect(page.getByText(/First five minutes/).first()).toBeVisible({ timeout: 4000 });
  });

  test("03 check toggles", async () => {
    const check = page.getByRole("checkbox", { name: /^Mark done:/ }).first();
    const name = (await check.getAttribute("aria-label")) ?? "";
    await check.click();
    await expect(page.getByRole("checkbox", { name }).first()).toBeChecked();
  });

  test("04 timer appears", async () => {
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await expect(page.getByRole("timer", { name: "Focus timer" })).toBeVisible();
  });

  test("05 timer stops", async () => {
    await page.getByRole("button", { name: "Stop focus timer" }).click();
    await expect(page.getByRole("timer", { name: "Focus timer" })).toHaveCount(0);
  });

  test("06 agents popover opens", async () => {
    await page.getByRole("button", { name: /^Claude Code/ }).click();
    await expect(page.getByRole("dialog", { name: "Coding agents" })).toBeVisible();
  });

  test("07 agents popover closes on Escape", async () => {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Coding agents" })).toHaveCount(0);
  });

  test("08 proposal adds", async () => {
    await page.getByRole("button", { name: "Add task" }).click();
    await expect(page.getByText("Added to Minecraft").first()).toBeVisible();
  });

  test("09 sending shows the thinking state", async () => {
    await composer().fill("what is the plan");
    await composer().press("Enter");
    await expect(page.getByText("Thinking", { exact: true })).toBeVisible();
  });

  test("10 the reply arrives", async () => {
    await expect(page.getByText("Here’s the shape of it.").first()).toBeVisible({ timeout: 4000 });
  });

  test("11 the composer clears", async () => {
    await expect(composer()).toHaveValue("");
  });

  test("12 voice listens", async () => {
    await page.getByRole("button", { name: "Talk instead" }).click();
    await expect(page.getByText("Listening", { exact: true })).toBeVisible();
  });

  test("13 a voice ramble changes the day, and the receipt undoes it", async () => {
    await page.getByRole("button", { name: "Talk instead" }).click();
    const receipt = page.getByText("Cut today to two small things").first();
    await expect(receipt).toBeVisible();
    await expect(page.getByText("Read the one stack trace").first()).toBeVisible();
    await receipt.locator("xpath=..").getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Fix the vanishing shop signs").first()).toBeVisible();
  });

  const BOARDS = [
    { name: "Zitemaker", numbers: [14, 15, 16] },
    { name: "Minecraft", numbers: [17, 18, 19] },
    { name: "Startup", numbers: [20, 21, 22] },
  ] as const;

  for (const { name, numbers } of BOARDS) {
    const title = (n: number) => `${n}`;
    let label = "";
    let card: Locator;

    test(`${title(numbers[0])} ${name} has a board`, async () => {
      await room(name);
      await expect(page.getByRole("region", { name: "To do" })).toBeVisible();
      await expect(page.getByRole("region", { name: "Doing" })).toBeVisible();
      await expect(page.getByRole("region", { name: "Done" })).toBeVisible();
    });

    test(`${title(numbers[1])} ${name}: a card drags to Done`, async () => {
      const todo = page.getByRole("region", { name: "To do" });
      const done = page.getByRole("region", { name: "Done" });
      card = todo.getByRole("button").first();
      label = (await card.locator("span").first().textContent()) ?? "";
      const from = await card.boundingBox();
      const to = await done.boundingBox();
      if (!from || !to) throw new Error("board not laid out");
      await page.mouse.move(from.x + 30, from.y + 15);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) {
        await page.mouse.move(from.x + 30 + ((to.x + 40 - from.x - 30) * i) / 8, from.y + 15 + ((to.y + 80 - from.y - 15) * i) / 8);
        await page.waitForTimeout(30);
      }
      await page.waitForTimeout(120);
      await page.mouse.up();
      await expect(done.getByRole("button", { name: label })).toHaveCount(1);
    });

    test(`${title(numbers[2])} ${name}: pressing a card sends it on`, async () => {
      await page.getByRole("region", { name: "Done" }).getByRole("button", { name: label }).click();
      await expect(page.getByRole("region", { name: "To do" }).getByRole("button", { name: label })).toHaveCount(1);
    });
  }

  test("23 Life: Forget this removes the entry", async () => {
    await room("Life");
    await page.getByRole("button", { name: "Forget this" }).click();
    await page.getByRole("button", { name: "Forget it" }).click();
    await expect(page.getByText("Removed. Liber no longer knows it.")).toBeVisible();
  });

  test("24 Learn: Reveal unlocks after two tries", async () => {
    await room("Learn");
    await page.getByRole("button", { name: /^Locks, mastery/ }).click();
    const answer = page.getByRole("textbox", { name: "Your answer" });
    await expect(page.getByRole("button", { name: "Reveal" })).toBeDisabled();
    for (const text of ["no idea", "reads are more common"]) {
      await answer.fill(text);
      await answer.press("Enter");
      await expect(page.getByText(text, { exact: true })).toBeVisible();
    }
    await expect(page.getByRole("button", { name: "Reveal" })).toBeEnabled();
    await page.getByRole("button", { name: "Reveal" }).click();
    await expect(page.getByText(/Read the world on the main thread/)).toBeVisible();
  });

  test("25 Learn: the parking lot adds", async () => {
    const park = page.getByRole("textbox", { name: "Park an idea" });
    await park.fill("read about virtual threads");
    await park.press("Enter");
    await expect(page.getByText("read about virtual threads")).toBeVisible();
  });

  test("26 Inbox: Done clears a signal", async () => {
    await room("Inbox");
    const signals = page.getByRole("article");
    const before = await signals.count();
    expect(before).toBeGreaterThan(1);
    await page.getByRole("button", { name: "Done", exact: true }).first().click();
    await expect(signals).toHaveCount(before - 1);
  });

  test("27 Inbox: clearing is undoable", async () => {
    const signals = page.getByRole("article");
    const before = await signals.count();
    await toaster().getByRole("button", { name: "Undo" }).click();
    await expect(signals).toHaveCount(before + 1);
  });

  test("28 Inbox: the filter works", async () => {
    await page.getByRole("radio", { name: "Discord" }).click();
    await expect(page.getByRole("article")).toHaveCount(1);
  });

  test("29 Inbox: Pull into chat quotes it", async () => {
    await page.getByRole("button", { name: "Pull into chat" }).click();
    await expect(page.getByText(/I’ll treat it as a quote/)).toBeVisible();
  });

  test("30 the command bar opens on Ctrl K", async () => {
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog", { name: "Commands" })).toBeVisible();
  });

  test("31 the command bar jumps to Lockdown", async () => {
    await page.keyboard.type("lockdown");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("switch", { name: "Lockdown breaker" })).toBeVisible();
  });

  test("32 dragging the knob across throws the switch and engages Lockdown", async () => {
    const knob = await page.getByRole("switch", { name: "Lockdown breaker" }).boundingBox();
    if (!knob) throw new Error("no breaker");
    // The knob rests at the start of its slot: take it by the slot and pull it across.
    await page.mouse.move(knob.x + 30, knob.y + knob.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(knob.x + 30 + i * 9, knob.y + knob.height / 2);
      await page.waitForTimeout(20);
    }
    await page.mouse.up();
    await expect(page.getByRole("switch", { name: "Lockdown breaker" })).toBeChecked();
    await expect(page.getByRole("group", { name: "Unlock gauntlet" })).toBeVisible();
  });

  test("33 the gauntlet: letting go of the hold keeps you locked in", async () => {
    const lock = page.getByRole("group", { name: "Unlock gauntlet" });
    await lock.getByRole("button", { name: "I want to quit early" }).click();
    // Step 1: cool off. The way on is shut until the five seconds are up.
    await expect(lock.getByRole("button", { name: "Keep going" })).toBeDisabled();
    await expect(lock.getByRole("button", { name: "Keep going" })).toBeEnabled({ timeout: 8000 });
    await lock.getByRole("button", { name: "Keep going" }).click();
    // Step 2: type the sentence. Pasting is refused.
    const field = lock.getByRole("textbox", { name: "Type the sentence" });
    await expect(lock.getByRole("button", { name: "Keep going" })).toBeDisabled();
    await field.pressSequentially(SENTENCE, { delay: 5 });
    await expect(lock.getByRole("button", { name: "Keep going" })).toBeEnabled();
    await lock.getByRole("button", { name: "Keep going" }).click();
    // Step 3: the roast.
    await expect(lock.getByText(/The bug will wait/)).toBeVisible();
    await lock.getByRole("button", { name: "I heard you. Continue" }).click();
    // Step 4: hold. Let go early and nothing happens.
    const hold = await lock.getByRole("button", { name: "Hold to unlock" }).boundingBox();
    if (!hold) throw new Error("no hold button");
    await page.mouse.move(hold.x + 60, hold.y + 15);
    await page.mouse.down();
    await page.waitForTimeout(1000);
    await page.mouse.up();
    await page.waitForTimeout(400);
    await expect(lock).toBeVisible();
    await expect(lock.getByRole("button", { name: "Hold to unlock" })).toBeVisible();
  });

  test("34 the gauntlet: a full hold unlocks (shortened to three seconds by the address, ten otherwise)", async () => {
    const hold = await page.getByRole("button", { name: "Hold to unlock" }).boundingBox();
    if (!hold) throw new Error("no hold button");
    await page.mouse.move(hold.x + 60, hold.y + 15);
    await page.mouse.down();
    await page.waitForTimeout(3400);
    await page.mouse.up();
    await expect(page.getByRole("group", { name: "Unlock gauntlet" })).toHaveCount(0);
    await expect(page.getByRole("switch", { name: "Lockdown breaker" })).not.toBeChecked();
  });

  for (const [n, width, height] of [
    [35, 1100, 720],
    [36, 1920, 1080],
    [37, 900, 700],
  ] as const) {
    test(`${String(n)} no sideways page scroll at ${String(width)}x${String(height)}`, async ({ browser }) => {
      const sized = await browser.newPage({ viewport: { width, height } });
      await sized.goto("/#/today");
      await expect(sized.getByRole("heading", { level: 1, name: "Good morning." })).toBeVisible();
      const overflow = await sized.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await sized.close();
    });
  }

  test("38 no italic text anywhere", async () => {
    const italics = await page.evaluate(() => [...document.querySelectorAll("body *")].filter((element) => getComputedStyle(element).fontStyle !== "normal").length);
    expect(italics).toBe(0);
  });

  test("39 the one font loads, and nothing else is shipped", async () => {
    const faces = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...new Set([...document.fonts].filter((face) => face.status === "loaded").map((face) => face.family.replaceAll('"', "")))];
    });
    expect(faces).toEqual(["Suisse Int'l"]);
  });
});

for (const [width, height] of [
  [390, 844],
  [360, 740],
] as const) {
  test.describe(`Phone, ${String(width)}x${String(height)}`, () => {
    test.use({ viewport: { width, height }, hasTouch: false });

    test.beforeEach(async ({ page }) => {
      await page.goto("/#/today");
      await expect(page.getByRole("heading", { level: 1, name: "Good morning." })).toBeVisible();
    });

    test("the bottom bar navigates", async ({ page }) => {
      const bar = page.getByRole("navigation", { name: "Rooms" });
      const box = await bar.boundingBox();
      expect(box?.y ?? 0).toBeGreaterThan(height * 0.85);
      expect(Math.round((box?.width ?? 0) + (box?.x ?? 0) * 2)).toBeGreaterThanOrEqual(width - 2);
      // Every item is on one row.
      const tops = await bar.getByRole("button").evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().top)));
      expect(new Set(tops).size).toBe(1);
      await bar.getByRole("button", { name: /^Inbox/ }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Inbox" })).toBeVisible();
      await expect(bar.getByRole("button", { name: /^Inbox/ })).toHaveAttribute("aria-current", "page");
      await bar.getByRole("button", { name: "Lockdown" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Lockdown" })).toBeVisible();
    });

    test("the drawer opens as a bottom sheet and a flick dismisses it", async ({ page }) => {
      const sheet = page.getByRole("complementary", { name: "Liber", exact: true });
      await expect(sheet).toBeHidden();
      await page.getByRole("button", { name: "Ramble to Liber" }).click();
      await expect(sheet).toBeVisible();
      await expect(sheet).toHaveCSS("position", "fixed");
      await expect(sheet).toHaveAttribute("data-state", "open");
      // It slides in; once it has landed its bottom edge is the window's and it spans the window.
      await expect.poll(async () => {
        const box = await sheet.boundingBox();
        return Math.round((box?.y ?? 0) + (box?.height ?? 0));
      }).toBe(height);
      expect(Math.round((await sheet.boundingBox())?.width ?? 0)).toBe(width);
      // A quick flick down from the header, only a fifth of the sheet, carries it away on its speed.
      await flick(page, sheet.getByText("Looking at Today with you"), 120);
      await expect(sheet).toBeHidden();
      await expect(page.getByRole("button", { name: "Ramble to Liber" })).toBeVisible();
    });

    test("a slow, short pull springs back and keeps the sheet open", async ({ page }) => {
      const sheet = page.getByRole("complementary", { name: "Liber", exact: true });
      await page.getByRole("button", { name: "Ramble to Liber" }).click();
      await expect(sheet).toBeVisible();
      const grab = await sheet.getByText("Looking at Today with you").boundingBox();
      if (!grab) throw new Error("no header");
      await page.mouse.move(grab.x + 20, grab.y + 4);
      await page.mouse.down();
      await page.mouse.move(grab.x + 20, grab.y + 40, { steps: 4 });
      await page.waitForTimeout(400);
      await page.mouse.up();
      await expect(sheet).toHaveAttribute("data-state", "open");
      await expect.poll(async () => Math.round(((await sheet.boundingBox())?.y ?? 0) + ((await sheet.boundingBox())?.height ?? 0))).toBe(height);
    });

    test("nothing scrolls sideways, on any room, with the sheet open or shut", async ({ page }) => {
      const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(await sideways()).toBeLessThanOrEqual(0);
      for (const name of ["Zitemaker", "Minecraft", "Startup", "Life", "Learn", "Inbox", "Lockdown", "Today"]) {
        const bar = page.getByRole("navigation", { name: "Rooms" });
        if (["Zitemaker", "Minecraft", "Startup", "Life"].includes(name)) {
          await bar.getByRole("button", { name: "Spaces" }).click();
          await page.getByRole("dialog", { name: "Spaces" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
        } else {
          await bar.getByRole("button", { name: new RegExp(`^${name}`) }).click();
        }
        await expect(page.getByRole("heading", { level: 1, name: name === "Today" ? "Good morning." : name })).toBeVisible();
        expect(await sideways()).toBeLessThanOrEqual(0);
        // Nothing inside the page body is wider than the window either.
        const wide = await page.evaluate(() => [...document.querySelectorAll("main *")].filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1 && !element.closest("[inert]")).length);
        expect(wide).toBe(0);
      }
      await page.getByRole("button", { name: /Ramble to Liber|Tell Liber/ }).click();
      await expect(page.getByRole("complementary", { name: "Liber", exact: true })).toBeVisible();
      expect(await sideways()).toBeLessThanOrEqual(0);
    });

    test("the plan is one column", async ({ page }) => {
      const plan = await page.getByRole("region", { name: "Plan" }).boundingBox();
      const waiting = await page.getByRole("group", { name: "While Claude Code works" }).boundingBox();
      if (!plan || !waiting) throw new Error("columns missing");
      expect(Math.round(waiting.x)).toBe(Math.round(plan.x));
      expect(waiting.y).toBeGreaterThan(plan.y + plan.height - 1);
      expect(plan.width).toBeGreaterThan(width * 0.8);
    });
  });
}
