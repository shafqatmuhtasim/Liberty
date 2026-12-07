import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Frame budget (spec section 10). On the production build, with the CPU slowed 4x through the DevTools
 * protocol, each interaction is recorded with requestAnimationFrame. A frame counts as on time when it
 * lands within 1.5 frames of 60Hz (25ms). All interactions together must keep 99%, and so must each one
 * alone. Each interaction is played once unrecorded to warm it, then recorded three times. A single interaction is a few hundred frames and moves about half a point between runs.
 */

const BUDGET_MS = (1000 / 60) * 1.5;
const TARGET = 0.99;
const FLOOR = 0.99;
const RUNS = 3;

async function record(page: Page, act: () => Promise<void>) {
  await page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __recording: boolean };
    w.__frames = [];
    w.__recording = true;
    const tick = (t: number) => {
      w.__frames.push(t);
      if (w.__recording) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await act();
  await page.waitForTimeout(600);
  const stamps = await page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __recording: boolean };
    w.__recording = false;
    return w.__frames;
  });
  return stamps.slice(1).map((t, i) => t - (stamps[i] ?? t));
}

test("99% of frames land on time at 4x CPU throttle", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/today");
  await expect(page.getByRole("heading", { level: 1, name: "Good morning." })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(800);

  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });

  const scenarios: Record<string, () => Promise<void>> = {
    "scroll the page": async () => {
      await page.mouse.move(520, 600);
      for (let i = 0; i < 10; i++) {
        await page.mouse.wheel(0, 120);
        await page.waitForTimeout(60);
      }
      for (let i = 0; i < 10; i++) {
        await page.mouse.wheel(0, -120);
        await page.waitForTimeout(60);
      }
    },
    "close and open the drawer": async () => {
      await page.getByRole("button", { name: "Hide Liber", exact: true }).click();
      await page.waitForTimeout(450);
      await page.getByRole("button", { name: "Liber", exact: true }).click();
    },
    "open the command bar": async () => {
      await page.keyboard.press("Control+K");
      await page.waitForTimeout(300);
      await page.keyboard.type("lock", { delay: 60 });
      await page.keyboard.press("Escape");
    },
    "switch energy": async () => {
      await page.getByRole("radio", { name: "Low battery" }).click();
      await page.waitForTimeout(450);
      await page.getByRole("radio", { name: "Normal" }).click();
    },
    "switch scenery": async () => {
      await page.getByRole("button", { name: "Scenery", exact: true }).click();
      await page.waitForTimeout(300);
      await page.getByRole("radio", { name: "Golden hour", exact: true }).first().click();
      await page.waitForTimeout(500);
      await page.getByRole("radio", { name: "Dawn", exact: true }).first().click();
      await page.keyboard.press("Escape");
    },
    "open a popover": async () => {
      await page.getByRole("button", { name: /^Claude Code/ }).click();
      await page.waitForTimeout(400);
      await page.keyboard.press("Escape");
    },
  };

  const report: string[] = [];
  const failures: string[] = [];
  let allFrames = 0;
  let allOnTime = 0;
  for (const [name, act] of Object.entries(scenarios)) {
    // One unrecorded pass first: the first time a popover, a picture or a panel appears the browser compiles,
    // decodes and lays out things it then keeps. A person meets that once; the budget is for every time after.
    await act();
    await page.waitForTimeout(600);
    const intervals: number[] = [];
    for (let run = 0; run < RUNS; run++) intervals.push(...(await record(page, act)));
    const onTime = intervals.filter((ms) => ms <= BUDGET_MS).length;
    const share = onTime / intervals.length;
    const worst = Math.max(...intervals);
    allFrames += intervals.length;
    allOnTime += onTime;
    report.push(`${name.padEnd(28)}${(share * 100).toFixed(2).padStart(7)}%  ${String(onTime).padStart(4)}/${intervals.length}  worst ${worst.toFixed(1)}ms`);
    if (share < FLOOR) failures.push(`${name}: ${(share * 100).toFixed(2)}%`);
  }
  report.push(`${"all".padEnd(28)}${((allOnTime / allFrames) * 100).toFixed(2).padStart(7)}%  ${allOnTime}/${allFrames}`);
  if (allOnTime / allFrames < TARGET) failures.push(`all: ${((allOnTime / allFrames) * 100).toFixed(2)}%`);
  console.log(`\nFrames on time at 4x CPU throttle (<= ${BUDGET_MS.toFixed(1)}ms)\n${report.join("\n")}`);
  expect(failures).toEqual([]);
});
