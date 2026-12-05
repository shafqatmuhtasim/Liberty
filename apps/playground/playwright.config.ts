import { defineConfig } from "@playwright/test";

// No Playwright browsers are downloaded: tests drive the Chrome already installed on the machine.
// Change the channel to "msedge" to use Edge instead.
const channel = "chrome";

export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  fullyParallel: true,
  reporter: "list",
  use: {
    baseURL: "http://localhost:4173",
    channel,
    reducedMotion: "no-preference",
    viewport: { width: 1280, height: 900 },
  },
  // Baselines are named without the project, so they stay the same whichever project runs them.
  snapshotPathTemplate: "{testDir}/{testFilePath}-snapshots/{arg}{-snapshotSuffix}{ext}",
  projects: [
    { name: "suite", testIgnore: /frames\.spec\.ts/ },
    // Frame timing runs alone, after everything else, so no other test competes for the CPU it measures.
    { name: "frames", testMatch: /frames\.spec\.ts/, dependencies: ["suite"], fullyParallel: false },
  ],
  webServer: {
    command: "pnpm build && pnpm preview",
    url: "http://localhost:4173",
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
