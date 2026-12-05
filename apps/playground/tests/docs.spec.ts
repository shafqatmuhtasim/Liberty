import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/** The foundation pages, in navigation order, with their titles. The Today screen is an app with its own tests (today.spec.ts and parity.spec.ts). */
const DOCS = [
  { slug: "introduction", hash: "#/", title: "Introduction" },
  { slug: "colors", hash: "#/colors", title: "Colors" },
  { slug: "typography", hash: "#/typography", title: "Typography" },
  { slug: "font", hash: "#/font", title: "Font" },
  { slug: "materials", hash: "#/materials", title: "Materials" },
  { slug: "motion", hash: "#/motion", title: "Motion" },
  { slug: "scenery", hash: "#/scenery", title: "Scenery" },
] as const;

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
  });
}

async function open(page: Page, hash: string, title: string) {
  await page.goto(`/${hash}`);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await page.mouse.move(0, 0);
  await settle(page);
}

for (const doc of DOCS) {
  test.describe(doc.slug, () => {
    test("matches its baseline", async ({ page }) => {
      await open(page, doc.hash, doc.title);
      await expect(page).toHaveScreenshot(`${doc.slug}.png`, {
        fullPage: true,
        animations: "disabled",
        caret: "hide",
        maxDiffPixelRatio: 0.002,
      });
    });

    test("has no accessibility violations", async ({ page }) => {
      await open(page, doc.hash, doc.title);
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`)).toEqual([]);
    });
  });
}

test("the docs render with the real fonts and no errors", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  await open(page, "#/typography", "Typography");
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((face) => face.status === "loaded").map((face) => face.family.replaceAll('"', ""));
  });
  for (const family of ["Inter", "Geist Pixel"]) expect(loaded).toContain(family);
  const computed = await page.evaluate(() => {
    const h1 = document.querySelector("h1");
    const body = getComputedStyle(document.body);
    return { h1: h1 ? getComputedStyle(h1).fontFamily : "", body: body.fontFamily, synthesis: body.fontSynthesis };
  });
  expect(computed.h1).toContain("Inter");
  expect(computed.body).toContain("Inter");
  expect(problems).toEqual([]);
});

test("unknown addresses render inside the docs chrome", async ({ page }) => {
  for (const [hash, heading] of [
    ["#/component/nothing", "No component called nothing"],
    ["#/nowhere", "Nothing at #/nowhere"],
  ] as const) {
    await open(page, hash, heading);
    await expect(page.getByRole("navigation", { name: "Design system" })).toBeVisible();
  }
});

test.describe("layout", () => {
  test("the sidebar is fixed with its own scroll, groups and rows are 40px", async ({ page }) => {
    await open(page, "#/", "Introduction");
    const sidebar = page.locator("aside");
    const box = await sidebar.boundingBox();
    expect(Math.round(box?.width ?? 0)).toBe(250);
    await expect(sidebar).toHaveCSS("position", "fixed");
    await expect(sidebar).toHaveCSS("overflow-y", "auto");
    const row = await sidebar.getByRole("link", { name: "Colors" }).boundingBox();
    expect(Math.round(row?.height ?? 0)).toBe(40);
    for (const group of ["Foundations", "Components", "Screens"]) {
      await expect(sidebar.getByText(group, { exact: true })).toHaveCSS("font-weight", "600");
    }
  });

  test("the title is 48px semibold with tight tracking", async ({ page }) => {
    await open(page, "#/colors", "Colors");
    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1).toHaveCSS("font-size", "48px");
    await expect(h1).toHaveCSS("letter-spacing", "-1.44px");
  });

  for (const hash of ["#/", "#/colors", "#/typography", "#/font", "#/materials", "#/motion", "#/scenery", "#/component/button", "#/component/command-bar", "#/component/tooltip", "#/component/drawer", "#/component/scenery", "#/component/composer", "#/component/popover", "#/component/message"]) {
    test(`no sideways scroll at 360px on ${hash}`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(`/${hash}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await settle(page);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  test("at 360px the sidebar becomes a Menu sheet that closes when a page is chosen", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await open(page, "#/", "Introduction");
    await expect(page.locator("aside")).toBeHidden();
    const menu = page.getByRole("button", { name: "Menu" });
    await menu.click();
    const nav = page.getByRole("navigation", { name: "Design system" });
    await expect(nav).toBeVisible();
    await nav.getByRole("link", { name: "Colors" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Colors" })).toBeVisible();
    await expect(nav).toHaveCount(0);
    await menu.click();
    await page.keyboard.press("Escape");
    await expect(nav).toHaveCount(0);
  });
});

test.describe("search", () => {
  test("Ctrl K opens it, typing filters, Enter navigates, Escape closes", async ({ page }) => {
    await open(page, "#/", "Introduction");
    const dialog = page.getByRole("dialog", { name: "Search Liberty" });
    await expect(dialog).toHaveCount(0);

    await page.keyboard.press("Control+k");
    await expect(dialog).toBeVisible();
    // A key opens it with no animation at all.
    await expect(dialog).toHaveAttribute("data-origin", "keyboard");
    await expect(dialog).toHaveCSS("animation-name", "none");
    const all = await dialog.getByRole("option").count();
    expect(all).toBe(7 + 32 + 1);

    await page.keyboard.type("segm");
    await expect(dialog.getByRole("option")).toHaveCount(1);
    await expect(dialog.getByRole("option", { name: "Segmented" })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/#\/component\/segmented$/);
    await expect(page.getByRole("heading", { level: 1, name: "Segmented" })).toBeVisible();

    await page.keyboard.press("Control+k");
    await expect(dialog).toBeVisible();
    await page.keyboard.type("zzzz");
    await expect(dialog.getByText("No page matches that.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });

  test("arrow keys move the selection", async ({ page }) => {
    await open(page, "#/", "Introduction");
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Search Liberty" });
    const options = dialog.getByRole("option");
    await expect(options.first()).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#\/typography$/);
  });

  test("Alt+Space opens it too, and a click on the field lifts it in", async ({ page }) => {
    await open(page, "#/", "Introduction");
    const dialog = page.getByRole("dialog", { name: "Search Liberty" });
    await page.keyboard.press("Alt+Space");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    await page.getByRole("button", { name: /Search Liberty/ }).click();
    await expect(dialog).toHaveAttribute("data-origin", "pointer");
    await expect(dialog).toHaveCSS("animation-name", "lift-in");
    await expect(dialog.getByRole("combobox")).toBeFocused();
  });

  test("results are grouped and the current page is marked", async ({ page }) => {
    await open(page, "#/colors", "Colors");
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Search Liberty" });
    await expect(dialog.getByRole("option", { name: /^Colors\s*Current$/ })).toBeVisible();
    for (const heading of ["Foundations", "Components", "Screens"]) {
      await expect(dialog.getByText(heading, { exact: true })).toBeVisible();
    }
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
  });
});

test("the sidebar's active row follows the route", async ({ page }) => {
  await open(page, "#/", "Introduction");
  const nav = page.getByRole("navigation", { name: "Design system" });
  await expect(nav.locator('[aria-current="page"]')).toHaveText("Introduction");
  await nav.getByRole("link", { name: "Typography" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Typography" })).toBeVisible();
  await expect(nav.locator('[aria-current="page"]')).toHaveText("Typography");
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  await page.goto("/#/component/kbd");
  await expect(nav.locator('[aria-current="page"]')).toHaveText("Kbd");
  await page.goBack();
  await expect(nav.locator('[aria-current="page"]')).toHaveText("Typography");
  // Navigation never animates: the active row has no transition.
  await expect(nav.locator('[aria-current="page"]')).toHaveCSS("transition-property", "none");
});

test.describe("colors", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("pressing a swatch copies its value and says so", async ({ page }) => {
    await open(page, "#/colors", "Colors");
    const ink = page.getByRole("button", { name: "Copy ink, #0a1a5c" });
    await ink.click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("#0a1a5c");
    // A toast confirms it, at the top of the window, in a live region.
    const toast = page.locator("[data-toaster]").getByText("Copied #0a1a5c");
    await expect(toast).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Copied #0a1a5c" })).toHaveCount(1);

    await page.getByRole("button", { name: /^Copy line, rgb/ }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("rgb(10 26 92 / 0.08)");
  });

  test("hovering a swatch shows its name, value and contrast on surface", async ({ page }) => {
    await open(page, "#/colors", "Colors");
    await page.getByRole("button", { name: "Copy ink, #0a1a5c" }).hover();
    const tip = page.locator("[data-side]", { hasText: "ink · #0a1a5c" });
    await expect(tip).toBeVisible();
    await expect(tip).toContainText(/\d+\.\d\d:1 on surface/);
  });
});

test.describe("next and previous", () => {
  test("Introduction has only Next, and following it walks the nav order", async ({ page }) => {
    await open(page, "#/", "Introduction");
    const pager = page.getByRole("navigation", { name: "Pages" });
    await expect(pager.getByRole("link", { name: /Previous/ })).toHaveCount(0);
    await pager.getByRole("link", { name: /Next/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Colors" })).toBeVisible();
    await expect(pager.getByRole("link", { name: /Previous\s*Introduction/ })).toBeVisible();
    await pager.getByRole("link", { name: /Previous/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Introduction" })).toBeVisible();
  });

  test("the last foundation leads to the first component, and the last component leads to the Today app", async ({ page }) => {
    await open(page, "#/scenery", "Scenery");
    const pager = page.getByRole("navigation", { name: "Pages" });
    await pager.getByRole("link", { name: /Next/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Badge" })).toBeVisible();
    await open(page, "#/component/tooltip", "Tooltip");
    const next = pager.getByRole("link", { name: /Next\s*Today/ });
    await expect(next).toHaveAttribute("href", "#/today");
    await next.click();
    // Today is the app itself: full-screen, with none of the docs chrome.
    await expect(page.getByRole("heading", { level: 1, name: "Good morning." })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Design system" })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Rooms" })).toBeVisible();
  });
});

test.describe("no stray serif", () => {
  const SERIF = /Lib Serif|Georgia/;
  const hashes = [...DOCS.map((doc) => doc.hash), "#/component/button", "#/component/command-bar", "#/component/pill", "#/component/scenery", "#/component/message", "#/component/drawer"];

  for (const hash of hashes) {
    test(`no serif outside a marked specimen on ${hash}`, async ({ page }) => {
      await page.goto(`/${hash}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await settle(page);
      await page.keyboard.press("Control+k");
      const offenders = await page.evaluate((source) => {
        const serif = new RegExp(source);
        return [...document.querySelectorAll("body *")]
          .filter((element) => serif.test(getComputedStyle(element).fontFamily) && !element.closest("[data-serif-specimen]"))
          .map((element) => `${element.tagName.toLowerCase()}.${element.className}`);
      }, SERIF.source);
      expect(offenders).toEqual([]);
    });
  }

  test("the serif does appear in its marked specimens, and only the typography table labels it", async ({ page }) => {
    await open(page, "#/typography", "Typography");
    const specimens = await page.evaluate(() => [...document.querySelectorAll("[data-serif-specimen]")].map((element) => getComputedStyle(element).fontFamily));
    expect(specimens.length).toBe(5);
    for (const family of specimens) expect(family).toMatch(/Lib Serif/);
    await expect(page.getByText("App only: the room greeting and room titles")).toHaveCount(5);
    await expect(page.getByText("Live counters only")).toHaveCount(2);
  });

  test("there is no grain layer", async ({ page }) => {
    await open(page, "#/", "Introduction");
    const layers = await page.evaluate(() =>
      [document.documentElement, document.body, ...document.querySelectorAll("#root > *")].map((element) => getComputedStyle(element, "::before").backgroundImage + getComputedStyle(element, "::after").backgroundImage),
    );
    for (const image of layers) expect(image).not.toContain("url(");
  });
});
