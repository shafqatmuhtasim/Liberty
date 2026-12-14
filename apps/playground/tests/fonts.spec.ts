import { expect, test } from "@playwright/test";
import type { CDPSession, Page } from "@playwright/test";

/**
 * The fonts Chrome actually rendered, not the ones the stylesheet asked for. For every element that holds text,
 * the DevTools protocol reports the platform fonts used to paint its glyphs. A fallback to a serif or a monospace
 * (a missing glyph, a `code` element left on the browser's default) would show up here as another family.
 * Everything must be Suisse Int'l: no serif, no monospace, no pixel face, and no italic or oblique.
 */

interface Used {
  family: string;
  glyphs: number;
}

async function renderedFonts(page: Page): Promise<Used[]> {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
  const ids: number[] = [];
  const walk = (node: { nodeId: number; nodeType: number; children?: unknown[]; contentDocument?: unknown }) => {
    const children = (node.children ?? []) as (typeof node)[];
    if (node.nodeType === 1 && children.some((child) => child.nodeType === 3)) ids.push(node.nodeId);
    for (const child of children) walk(child);
    if (node.contentDocument) walk(node.contentDocument as typeof node);
  };
  walk(root as Parameters<typeof walk>[0]);
  const totals = new Map<string, number>();
  for (const nodeId of ids) {
    try {
      const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
      for (const font of fonts) totals.set(font.familyName, (totals.get(font.familyName) ?? 0) + font.glyphCount);
    } catch {
      // A node that left the tree while the walk was running holds nothing to paint.
    }
  }
  await cdp.detach();
  return [...totals].map(([family, glyphs]) => ({ family, glyphs }));
}

async function styles(page: Page) {
  return page.evaluate(() => {
    const found = [...document.querySelectorAll("body *")].map((element) => getComputedStyle(element));
    return {
      italic: found.filter((style) => style.fontStyle !== "normal").length,
      families: [...new Set(found.map((style) => style.fontFamily.split(",")[0]?.trim().replaceAll('"', "")))],
    };
  });
}

async function expectOnlySuisse(page: Page, where: string) {
  const used = await renderedFonts(page);
  const total = used.reduce((sum, font) => sum + font.glyphs, 0);
  const suisse = used.filter((font) => font.family === "Suisse Int'l").reduce((sum, font) => sum + font.glyphs, 0);
  expect(total, `${where}: some text was painted`).toBeGreaterThan(20);
  expect(used.filter((font) => font.family !== "Suisse Int'l"), `${where}: fonts other than Suisse Int'l`).toEqual([]);
  expect(suisse / total, `${where}: share of glyphs in Suisse Int'l`).toBe(1);
  const style = await styles(page);
  expect(style.italic, `${where}: italic elements`).toBe(0);
  expect(style.families, `${where}: first family of every element`).toEqual(["Suisse Int'l"]);
  console.log(`${where.padEnd(28)} Suisse Int'l ${String(suisse)}/${String(total)} glyphs (100%)`);
}

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(500);
}

test.describe("every glyph Chrome paints is Suisse Int'l", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("Today, with the drawer open, and the other rooms", async ({ page }) => {
    await page.goto("/?hold=3000#/today");
    await expect(page.getByRole("heading", { level: 1, name: "Good morning." })).toBeVisible();
    await settle(page);
    await expectOnlySuisse(page, "Today");
    for (const name of ["Zitemaker", "Minecraft", "Startup", "Life", "Learn", "Inbox"]) {
      await page.getByRole("button", { name: new RegExp(`^${name}`) }).first().click();
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      await page.waitForTimeout(500);
      await expectOnlySuisse(page, name);
    }
  });

  test("Lockdown: before the switch, locked, and at each station of the gauntlet", async ({ page }) => {
    await page.goto("/?hold=3000#/today");
    await page.getByRole("button", { name: /^Lockdown/ }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Lockdown" })).toBeVisible();
    await settle(page);
    await expectOnlySuisse(page, "Lockdown ready");
    await page.getByRole("switch", { name: "Lockdown breaker" }).click();
    await page.waitForTimeout(500);
    await expectOnlySuisse(page, "Lockdown locked");
    const lock = page.getByRole("group", { name: "Unlock gauntlet" });
    await lock.getByRole("button", { name: "I want to quit early" }).click();
    await expectOnlySuisse(page, "Gauntlet, cool down");
    await expect(lock.getByRole("button", { name: "Keep going" })).toBeEnabled({ timeout: 8000 });
    await lock.getByRole("button", { name: "Keep going" }).click();
    await lock.getByRole("textbox", { name: "Type the sentence" }).pressSequentially("I am choosing the timeline", { delay: 2 });
    await expectOnlySuisse(page, "Gauntlet, confess");
  });

  test("the phone, with the sheet open", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/today");
    await settle(page);
    await expectOnlySuisse(page, "Phone");
    await page.getByRole("button", { name: "Ramble to Liber" }).click();
    await page.waitForTimeout(500);
    await expectOnlySuisse(page, "Phone, sheet");
  });

  test("the whole catalogue and the foundations, code blocks included", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto("/#/");
    const links = page.getByRole("navigation", { name: "Design system" }).locator('a[href^="#/component/"]');
    await expect(links).toHaveCount(38);
    const components = await links.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href") ?? ""));
    const hashes = ["#/", "#/colors", "#/typography", "#/font", "#/materials", "#/motion", "#/scenery", ...components];
    for (const hash of hashes) {
      await page.goto(`/${hash}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await settle(page);
      await expectOnlySuisse(page, hash);
    }
  });
});
