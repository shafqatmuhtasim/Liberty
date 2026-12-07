import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/** Every ds primitive with a catalogue page, alphabetical. Keep in step with catalogue/registry.ts. */
const PAGES = [
  "badge",
  "button",
  "card",
  "check",
  "chip-button",
  "command-bar",
  "composer",
  "counter",
  "dot",
  "dot-matrix",
  "drawer",
  "field",
  "hold-button",
  "icon-button",
  "kbd",
  "mark",
  "message",
  "meter",
  "monogram",
  "nav-item",
  "pill",
  "popover",
  "presence",
  "proposal-card",
  "rail-item",
  "receipt",
  "ring",
  "scenery",
  "segmented",
  "slide-switch",
  "space-orb",
  "swatch",
  "text-shimmer",
  "thought",
  "tile",
  "timeline",
  "toast",
  "tooltip",
] as const;

async function open(page: Page, name: string) {
  await page.goto(`/#/component/${name}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
  });
}

test("the sidebar lists exactly the component pages these tests cover", async ({ page }) => {
  await page.goto("/#/");
  const links = page.getByRole("navigation", { name: "Design system" }).locator('a[href^="#/component/"]');
  await expect(links).toHaveCount(PAGES.length);
  const hrefs = await links.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
  expect(hrefs).toEqual(PAGES.map((name) => `#/component/${name}`));
});

for (const name of PAGES) {
  test.describe(name, () => {
    test("every state matches its baseline", async ({ page }) => {
      await open(page, name);
      await expect(page).toHaveScreenshot(`${name}.png`, {
        fullPage: true,
        animations: "disabled",
        caret: "hide",
        maxDiffPixelRatio: 0.002,
      });
    });

    test("has no accessibility violations", async ({ page }) => {
      await open(page, name);
      // The tooltip specimens are held open in a portal outside any landmark; a real tooltip is
      // transient, so the landmark rule is the only one switched off, and only here.
      const builder = new AxeBuilder({ page });
      if (name === "tooltip") builder.disableRules(["region"]);
      const results = await builder.analyze();
      expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`)).toEqual([]);
    });
  });
}

test("Segmented: arrow keys move the choice and the thumb", async ({ page }) => {
  await open(page, "segmented");
  const group = page.getByRole("radiogroup", { name: "Energy today" });
  const steady = group.getByRole("radio", { name: "Steady" });
  const high = group.getByRole("radio", { name: "High" });
  const low = group.getByRole("radio", { name: "Low" });
  await expect(steady).toBeChecked();
  const thumb = group.locator('span[aria-hidden="true"]');
  const before = await thumb.boundingBox();

  await steady.focus();
  await page.keyboard.press("ArrowRight");
  await expect(high).toBeChecked();
  await expect(high).toBeFocused();
  await expect.poll(async () => (await thumb.boundingBox())?.x ?? 0).toBeGreaterThan((before?.x ?? 0) + 10);

  await page.keyboard.press("ArrowLeft");
  await expect(steady).toBeChecked();
  await page.keyboard.press("ArrowLeft");
  await expect(low).toBeChecked();
  expect((await group.getByRole("radio", { checked: true }).count())).toBe(1);
});

test("Check: Space toggles, and the tick follows", async ({ page }) => {
  await open(page, "check");
  const check = page.getByRole("checkbox", { name: "Call the dentist" });
  await check.focus();
  await expect(check).not.toBeChecked();
  await page.keyboard.press("Space");
  await expect(check).toBeChecked();
  const tick = check.locator("svg");
  await expect(tick).toHaveCSS("opacity", "1");
  await page.keyboard.press("Space");
  await expect(check).not.toBeChecked();
  await expect(tick).toHaveCSS("opacity", "0");
});

test("Tooltip: focus shows it, and a neighbour opens at once", async ({ page }) => {
  await open(page, "tooltip");
  const live = page.locator('section[aria-label="Live"]');
  const tip = (text: string) => page.locator("[data-side]", { hasText: text });

  // Pointer: the first tooltip waits 260ms. Moving on to a neighbour hands over to its tooltip.
  await live.getByRole("button", { name: "Shrink this task" }).hover();
  await page.waitForTimeout(100);
  await expect(tip("Shrink this task")).toHaveCount(0);
  await expect(tip("Shrink this task")).toBeVisible();
  const next = await live.getByRole("button", { name: "Show or hide Liber" }).boundingBox();
  await page.mouse.move((next?.x ?? 0) + (next?.width ?? 0) / 2, (next?.y ?? 0) + (next?.height ?? 0) / 2, { steps: 12 });
  await expect(tip("Show or hide Liber")).toBeVisible();
  await expect(tip("Shrink this task")).toHaveCount(0);

  // Keyboard focus shows it.
  await page.mouse.move(0, 0);
  // Keyboard focus shows it.
  await live.getByRole("button", { name: "Show or hide Liber" }).focus();
  await expect(tip("Show or hide Liber")).toBeVisible();
  await live.getByRole("button", { name: "Show or hide Liber" }).blur();
  await expect(tip("Show or hide Liber")).toHaveCount(0);
});

test("RailItem: Enter sets the current room", async ({ page }) => {
  await open(page, "rail-item");
  const live = page.locator('section[aria-label="Live"]');
  const inbox = live.getByRole("button", { name: "Inbox, 3 urgent" });
  const today = live.getByRole("button", { name: "Today" });
  await expect(today).toHaveAttribute("aria-current", "page");
  await expect(inbox).not.toHaveAttribute("aria-current", "page");

  await inbox.focus();
  await page.keyboard.press("Enter");
  await expect(inbox).toHaveAttribute("aria-current", "page");
  await expect(today).not.toHaveAttribute("aria-current", "page");
  await expect(live.getByRole("status").filter({ hasText: "Current:" })).toHaveText("Current: inbox");
});

test("Button: loading keeps the width and ignores clicks", async ({ page }) => {
  await open(page, "button");
  const section = page.locator('section[aria-label="Loading keeps its width"]');
  const idle = section.getByRole("button", { name: "Save changes" }).first();
  const loading = section.locator('button[aria-busy="true"]').first();
  const [a, b] = await Promise.all([idle.boundingBox(), loading.boundingBox()]);
  expect(Math.round(a?.width ?? 0)).toBe(Math.round(b?.width ?? -1));
  expect(Math.round(a?.height ?? 0)).toBe(Math.round(b?.height ?? -1));
  await expect(loading).toHaveAttribute("aria-disabled", "true");
});

test("Command bar: a click fades it in over 40ms, a key opens it with no animation", async ({ page }) => {
  await open(page, "command-bar");
  const live = page.locator('section[aria-label="Live"]');
  const dialog = page.getByRole("dialog", { name: "Jump to" });

  await live.getByRole("button", { name: /Search Liberty/ }).click();
  await expect(dialog).toHaveAttribute("data-origin", "pointer");
  await expect(dialog).toHaveCSS("animation-name", "scrim-in");
  await expect(dialog).toHaveCSS("animation-duration", "0.04s");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await live.getByRole("button", { name: /Search Liberty/ }).focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveAttribute("data-origin", "keyboard");
  await expect(dialog).toHaveCSS("animation-name", "none");
  await page.getByRole("option", { name: "Inbox" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(live.getByRole("status").filter({ hasText: "Chosen:" })).toHaveText("Chosen: Inbox");
});

test("Swatch: pressing it fires the click", async ({ page }) => {
  await open(page, "swatch");
  await page.getByRole("button", { name: "Press accent" }).click();
  await expect(page.locator('section[aria-label="Tokens"]').getByRole("status").filter({ hasText: "accent" })).toHaveText("accent");
});

test("Popover: opens from its trigger, Escape closes it and focus returns", async ({ page }) => {
  await open(page, "popover");
  const live = page.locator('section[aria-label="Live"]');
  const trigger = live.getByRole("button", { name: "2 agents" });
  const dialog = page.getByRole("dialog", { name: "Coding agents" });
  await expect(dialog).toHaveCount(0);

  await trigger.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("data-origin", "pointer");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  // It grows from the trigger, not from its own centre.
  const origin = await dialog.evaluate((node) => getComputedStyle(node).transformOrigin);
  const box = await dialog.boundingBox();
  expect(origin).not.toBe(`${(box?.width ?? 0) / 2}px ${(box?.height ?? 0) / 2}px`);
  await expect(dialog.getByRole("button", { name: "While I wait" })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");

  // Opened by a key it appears at once: no transition at all.
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("data-origin", "keyboard");
  await expect(dialog).toHaveCSS("transition-property", "none");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("Toast: the action fires and closes it, and a new toast replaces the one showing", async ({ page }) => {
  await open(page, "toast");
  const live = page.locator('section[aria-label="Live"]');
  const region = page.locator("[data-toaster]");
  await expect(region).toHaveAttribute("role", "status");

  await live.getByRole("button", { name: "Show one with Undo" }).click();
  const shown = region.locator('[data-state="open"]');
  await expect(shown).toContainText("Cleared 3 messages");
  await shown.getByRole("button", { name: "Undo" }).click();
  await expect(live.getByTestId("undone")).toHaveText("Undone 1 time");
  await expect(region.locator('[data-state="open"]')).toHaveCount(0);
  await expect(region.locator("[data-state]")).toHaveCount(0);

  await live.getByRole("button", { name: "Show a toast" }).click();
  await expect(region.locator('[data-state="open"]')).toContainText("Copied #0a1a5c, 1");
  await live.getByRole("button", { name: "Show a toast" }).click();
  await expect(region.locator('[data-state="open"]')).toContainText("Copied #0a1a5c, 2");
  await expect(region.locator('[data-state="open"]')).toHaveCount(1);
  await expect(region.locator("[data-state]")).toHaveCount(1);
});

test("Toast: it closes after 4.2 seconds, and hovering pauses the clock", async ({ page }) => {
  await page.clock.install();
  await open(page, "toast");
  const live = page.locator('section[aria-label="Live"]');
  const region = page.locator("[data-toaster]");
  await live.getByRole("button", { name: "Show a toast" }).click();
  const shown = region.locator('[data-state="open"]');
  await expect(shown).toBeVisible();

  // Left alone it is gone after 4.2 seconds.
  await page.mouse.move(0, 0);
  await page.clock.fastForward(4000);
  await expect(shown).toBeVisible();
  await page.clock.fastForward(400);
  await expect(shown).toHaveCount(0);

  // Held under the pointer it stays however long that is.
  await live.getByRole("button", { name: "Show a toast" }).click();
  await expect(shown).toBeVisible();
  await shown.hover();
  await page.clock.fastForward(10_000);
  await expect(shown).toBeVisible();
  // Let go and what was left of the time runs out.
  await page.mouse.move(0, 0);
  await page.clock.fastForward(5000);
  await expect(shown).toHaveCount(0);
});

test("Toast: the clock stops while the tab is hidden", async ({ page }) => {
  await page.clock.install();
  await open(page, "toast");
  const live = page.locator('section[aria-label="Live"]');
  const shown = page.locator('[data-toaster] [data-state="open"]');
  await live.getByRole("button", { name: "Show a toast" }).click();
  await expect(shown).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.fastForward(10_000);
  await expect(shown).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.fastForward(5000);
  await expect(shown).toHaveCount(0);
});

test("Composer: Enter sends and clears, and the voice toggle shows a live waveform", async ({ page }) => {
  await open(page, "composer");
  const live = page.locator('section[aria-label="Live"]');
  const field = live.getByRole("textbox", { name: "Message Liber" });
  const send = live.getByRole("button", { name: "Send" });
  const voice = live.getByRole("button", { name: "Talk instead" });

  await expect(send).toBeDisabled();
  await field.fill("Move gym to tomorrow");
  await expect(send).toBeEnabled();
  await field.press("Enter");
  await expect(field).toHaveValue("");
  await expect(live.locator("p[role=status]")).toHaveText("Sent: Move gym to tomorrow");
  await expect(send).toBeDisabled();

  await expect(voice).toHaveAttribute("aria-pressed", "false");
  await voice.click();
  await expect(voice).toHaveAttribute("aria-pressed", "true");
  await expect(field).toHaveCount(0);
  await expect(live.locator("p[role=status]")).toHaveText("Listening");
  const bars = live.locator("i.wave-bar");
  await expect(bars).toHaveCount(22);
  // The bars only scale: that is the one thing animated.
  await expect(bars.first()).toHaveCSS("animation-name", "wave");
  await expect(send).toBeEnabled();
  // Send while listening stops listening.
  await send.click();
  await expect(voice).toHaveAttribute("aria-pressed", "false");
  await expect(live.getByRole("textbox", { name: "Message Liber" })).toBeVisible();
});

test("Composer: a disabled bar takes no input", async ({ page }) => {
  await open(page, "composer");
  const states = page.locator('section[aria-label="States"]');
  await expect(states.getByRole("textbox", { name: "Message Liber, disabled" })).toBeDisabled();
  await expect(states.getByRole("button", { name: "Talk instead" }).last()).toBeDisabled();
});

test.describe("Drawer", () => {
  test("opens and closes, and is inert when closed", async ({ page }) => {
    await open(page, "drawer");
    const panel = page.locator('aside[aria-label="Liber"]');
    const toggle = page.getByRole("button", { name: /^(Hide|Show) Liber$/ }).first();
    await expect(panel).toHaveAttribute("data-state", "open");
    await expect(panel).not.toHaveAttribute("inert", /.*/);
    await expect(panel.getByRole("textbox", { name: "Message Liber" })).toBeVisible();

    await toggle.click();
    await expect(panel).toHaveAttribute("data-state", "closed");
    await expect(panel).toHaveAttribute("inert", "");
    await expect(panel).toBeHidden();
    await expect(panel.getByRole("textbox", { name: "Message Liber" })).toBeHidden();

    await toggle.click();
    await expect(panel).toBeVisible();
    await expect(panel).not.toHaveAttribute("inert", /.*/);

    // Escape inside the panel closes it.
    await panel.getByRole("textbox", { name: "Message Liber" }).focus();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveAttribute("data-state", "closed");
    await expect(panel).toHaveAttribute("inert", "");
  });

  test.describe("as a bottom sheet at 390px", () => {
    test.use({ viewport: { width: 390, height: 844 } });

    async function openSheet(page: Page) {
      await open(page, "drawer");
      const panel = page.locator('aside[aria-label="Liber"]');
      await expect(panel).toHaveAttribute("data-state", "closed");
      await expect(panel).toHaveAttribute("inert", "");
      await page.getByRole("button", { name: "Show Liber" }).click();
      await expect(panel).toHaveAttribute("data-state", "open");
      const rest = async () => {
        const box = await panel.boundingBox();
        return box ? box.y : 0;
      };
      // Wait for the slide to finish.
      let last = -1;
      await expect
        .poll(async () => {
          const y = await rest();
          const settled = Math.abs(y - last) < 0.5;
          last = y;
          return settled;
        })
        .toBe(true);
      const box = await panel.boundingBox();
      expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(844);
      const handle = panel.locator(':scope > div[aria-hidden="true"]');
      const grab = await handle.boundingBox();
      return { panel, rest, x: (grab?.x ?? 0) + (grab?.width ?? 0) / 2, y: (grab?.y ?? 0) + (grab?.height ?? 0) / 2, top: box?.y ?? 0 };
    }

    test("a quick downward flick dismisses it", async ({ page }) => {
      const { panel, x, y } = await openSheet(page);
      // The whole flick happens in one tick, so its speed is the same however busy the machine is.
      await page.evaluate(
        ({ x: px, y: py }) => {
          const grab = document.elementFromPoint(px, py);
          const send = (target: EventTarget, type: string, dy: number) => {
            target.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: "touch", isPrimary: true, bubbles: true, button: 0, clientX: px, clientY: py + dy }));
          };
          if (!grab) throw new Error("no handle");
          send(grab, "pointerdown", 0);
          for (const dy of [30, 60, 90, 120]) send(window, "pointermove", dy);
          send(window, "pointerup", 120);
        },
        { x, y },
      );
      await expect(panel).toHaveAttribute("data-state", "closed");
      await expect(panel).toHaveAttribute("inert", "");
      await expect(panel).toBeHidden();
    });

    test("a small slow pull springs back", async ({ page }) => {
      const { panel, rest, x, y, top } = await openSheet(page);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + 40, { steps: 8 });
      // Holding still before letting go leaves no velocity behind.
      await page.waitForTimeout(200);
      expect(await rest()).toBeGreaterThan(top + 30);
      await page.mouse.up();
      await expect.poll(rest).toBeCloseTo(top, 0);
      await expect(panel).toHaveAttribute("data-state", "open");
      await expect(panel).not.toHaveAttribute("inert", /.*/);
    });

    test("a scrim dims the page behind the sheet, and a tap on it closes the sheet", async ({ page }) => {
      const { panel } = await openSheet(page);
      const scrim = page.locator(".scrim-motion");
      await expect(scrim).toBeVisible();
      await expect(scrim).toHaveCSS("opacity", "1");
      await expect(scrim).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      const box = await panel.boundingBox();
      await page.mouse.click(20, (box?.y ?? 400) / 2);
      await expect(panel).toHaveAttribute("data-state", "closed");
      await expect(panel).toBeHidden();
      await expect(scrim).toBeHidden();
    });

    test("the scrim goes as the sheet is pulled away", async ({ page }) => {
      const { x, y } = await openSheet(page);
      const scrim = page.locator(".scrim-motion");
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + 300, { steps: 10 });
      const dimmed = Number(await scrim.evaluate((node) => getComputedStyle(node).opacity));
      expect(dimmed).toBeLessThan(0.8);
      expect(dimmed).toBeGreaterThan(0);
      await page.mouse.up();
    });

    test("pulling up resists: it moves less than the pointer", async ({ page }) => {
      const { rest, x, y, top } = await openSheet(page);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y - 100, { steps: 8 });
      await page.waitForTimeout(100);
      const moved = top - (await rest());
      expect(moved).toBeGreaterThan(5);
      expect(moved).toBeLessThan(70);
      await page.mouse.up();
      await expect.poll(rest).toBeCloseTo(top, 0);
    });
  });
});

test.describe("Drawer scrim with reduced motion", () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });

  test("it still fades, in the short reduced time", async ({ page }) => {
    await open(page, "drawer");
    await expect(page.locator(".scrim-motion")).toHaveCSS("transition-duration", /0.12s/);
  });
});

test("Presence: thinking blooms the three petals a third of a cycle apart", async ({ page }) => {
  await open(page, "presence");
  const live = page.locator('section[aria-label="Live"]');
  const presence = live.getByTestId("live-presence").locator("[data-state]").first();
  const petals = presence.locator("[data-motion-mark] > svg");
  await expect(presence).toHaveAttribute("data-state", "idle");
  await expect(petals).toHaveCount(0);

  await live.getByRole("radio", { name: "Thinking" }).click();
  await expect(presence).toHaveAttribute("data-state", "thinking");
  await expect(petals).toHaveCount(3);
  const bloom = await petals.evaluateAll((nodes) => nodes.map((node) => `${getComputedStyle(node).animationName} ${getComputedStyle(node).animationDelay}`));
  expect(bloom).toEqual(["petal-bloom 0s", "petal-bloom -1.2s", "petal-bloom -0.6s"]);
  // Only a scale and an opacity move.
  const moved = await petals.first().evaluate((node) => [...new Set(node.getAnimations().flatMap((animation) => (animation.effect as KeyframeEffect).getKeyframes().flatMap((frame) => Object.keys(frame))))]);
  expect(moved.filter((key) => !["offset", "computedOffset", "easing", "composite"].includes(key)).sort()).toEqual(["opacity", "scale"]);
  // The avatar swells a little. It is a transition, so give it time to land.
  await expect.poll(() => presence.evaluate((node) => getComputedStyle(node).scale)).toBe("1.04");

  await live.getByRole("radio", { name: "Idle" }).click();
  await expect(petals).toHaveCount(0);
});

test.describe("Presence with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("thinking holds the three petals still and whole, and shows a pale halo instead", async ({ page }) => {
    await open(page, "presence");
    const live = page.locator('section[aria-label="Live"]');
    const presence = live.getByTestId("live-presence").locator("[data-state]").first();
    await live.getByRole("radio", { name: "Thinking" }).click();
    await expect(presence).toHaveAttribute("data-state", "thinking");
    for (const petal of await presence.locator("[data-motion-mark] > svg").all()) {
      await expect(petal).toHaveCSS("animation-name", "none");
      await expect(petal).toHaveCSS("opacity", "1");
    }
    await expect(presence.locator("> span").last()).toHaveCSS("opacity", "1");
  });
});

test("Thought: Space and Enter open and shut the steps, working or done", async ({ page }) => {
  await open(page, "thought");
  for (const [section, name] of [
    ["Working", "Thinking"],
    ["Completed", "Thought for 4s · 3 steps"],
  ] as const) {
    const first = page.locator(`section[aria-label="${section}"] [data-status]`).filter({ has: page.getByRole("button") }).first();
    const pill = first.getByRole("button", { name });
    const panel = page.locator(`[id="${await pill.getAttribute("aria-controls")}"]`);
    await expect(pill).toHaveAttribute("aria-expanded", "false");
    await expect(panel).toBeHidden();
    await pill.focus();
    await page.keyboard.press("Enter");
    await expect(pill).toHaveAttribute("aria-expanded", "true");
    await expect(panel.getByRole("listitem")).toHaveCount(3);
    await page.keyboard.press("Space");
    await expect(pill).toHaveAttribute("aria-expanded", "false");
    await expect(panel).toBeHidden();
  }
});

test("Thought: only one line shimmers at a time", async ({ page }) => {
  await open(page, "thought");
  const shut = page.locator('section[aria-label="Working"] [data-status="working"]').first();
  await expect(shut.locator("[data-active]:visible")).toHaveText(["Thinking"]);
  await shut.getByRole("button").click();
  await expect(shut.locator("[data-active]:visible")).toHaveText(["Reading the VaultShop test failure"]);
});

test("Thought: a replay opens while it works and folds when done, unless you chose", async ({ page }) => {
  await open(page, "thought");
  const live = page.locator('section[aria-label="Live"]');
  const replay = live.getByRole("button", { name: "Replay" });
  const done = live.getByRole("button", { name: "Thought for 3s · 3 steps" });

  await replay.click();
  const working = live.getByRole("button", { name: "Thinking" });
  await expect(working).toHaveAttribute("aria-expanded", "true");
  await expect(live.getByRole("listitem").first()).toHaveAttribute("data-status", "active");
  await expect(done).toHaveAttribute("aria-expanded", "false", { timeout: 5000 });

  // Shut it while it works: it stays shut. Open it again: it stays open once done.
  await replay.click();
  await working.click();
  await expect(working).toHaveAttribute("aria-expanded", "false");
  await working.click();
  await expect(done).toHaveAttribute("aria-expanded", "true", { timeout: 5000 });
});

test("TextShimmer: still words keep their place and lose the light", async ({ page }) => {
  await open(page, "text-shimmer");
  const live = page.locator('section[aria-label="Live"]');
  const words = live.getByRole("status").getByText("Checking VaultShop tests");
  await expect(words).toHaveCSS("animation-name", "shimmer");
  const before = await words.boundingBox();
  await live.getByRole("radio", { name: "Still" }).click();
  await expect(words).toHaveCSS("animation-name", "none");
  await expect(words).toHaveCSS("background-image", "none");
  // Clicking may scroll the page, so only its size and its place across are compared.
  const after = await words.boundingBox();
  expect([after?.x, after?.width, after?.height]).toEqual([before?.x, before?.width, before?.height]);
});

test("Scenery: choosing a picture switches the ink and cross-fades over the old one", async ({ page }) => {
  await open(page, "scenery");
  const live = page.locator('section[aria-label="Live"]');
  const banner = live.locator("[data-ink]");
  const layers = banner.locator(':scope > div[aria-hidden="true"]');
  await expect(banner).toHaveAttribute("data-ink", "dark");
  await expect(layers).toHaveCount(1);
  const heading = banner.getByRole("heading", { name: "Good morning." });
  const darkColour = await heading.evaluate((node) => getComputedStyle(node).color);
  expect(darkColour).toMatch(/^oklch\(0\.[1-3]/);
  const height = (await banner.boundingBox())?.height ?? 0;
  expect(height).toBeGreaterThanOrEqual(300);

  await live.getByRole("button", { name: "Scenery" }).click();
  const picker = page.getByRole("dialog", { name: "Scenery for Today" });
  await expect(picker).toBeVisible();
  await expect(picker.getByRole("radio", { name: "Golden hour" })).toBeChecked();

  // Record how many pictures are stacked at any moment from now on.
  await banner.evaluate((node) => {
    const seen = { max: 0 };
    Object.assign(window, { __layers: seen });
    new MutationObserver(() => {
      seen.max = Math.max(seen.max, node.querySelectorAll(':scope > div[aria-hidden="true"]').length);
    }).observe(node, { childList: true });
  });
  await picker.getByRole("radio", { name: "Falls" }).click();
  await expect(banner).toHaveAttribute("data-ink", "light");
  await expect(heading).toHaveCSS("color", /^oklch\(0\.9/);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __layers: { max: number } }).__layers.max)).toBe(2);
  // Once the new picture has faded in, the old one is released.
  await expect(layers).toHaveCount(1);
  await expect(layers.first()).toHaveCSS("opacity", "1");

  await picker.getByRole("button", { name: "Use on every room: Natural" }).click();
  await expect(live.locator("p[role=status]")).toHaveText("Every room now uses the Natural set.");
});

test("Scenery picker: arrow keys move the choice within a set", async ({ page }) => {
  await open(page, "scenery");
  const section = page.locator('section[aria-label="Picker"]');
  const group = section.getByRole("radiogroup", { name: "Atmosphere scenery" });
  const dawn = group.getByRole("radio", { name: "Dawn" });
  await expect(dawn).toBeChecked();
  await dawn.focus();
  await page.keyboard.press("ArrowRight");
  await expect(group.getByRole("radio", { name: "Golden hour" })).toBeFocused();
});

test("Receipt, ProposalCard and ChipButton: the way back works", async ({ page }) => {
  await open(page, "receipt");
  const live = page.locator('section[aria-label="Live"]');
  await expect(live.getByText("Cut today to two small things", { exact: true })).toBeVisible();
  await live.getByRole("button", { name: "Undo" }).click();
  await expect(live.getByText("Undone", { exact: true })).toBeVisible();
  await live.getByRole("button", { name: "Redo" }).click();
  await expect(live.getByText("Cut today to two small things", { exact: true })).toBeVisible();

  await open(page, "proposal-card");
  const card = page.locator('section[aria-label="Live"]');
  await card.getByRole("button", { name: "Add task" }).click();
  await expect(card.getByText("Added to Minecraft")).toBeVisible();
  await card.getByRole("button", { name: "Undo" }).click();
  await card.getByRole("button", { name: "Dismiss" }).click();
  await expect(card.getByText("Dismissed")).toBeVisible();

  await open(page, "chip-button");
  await page.locator('section[aria-label="Live"]').getByRole("button", { name: "Not yet" }).click();
  await expect(page.getByText("You chose: Not yet")).toBeVisible();
});
