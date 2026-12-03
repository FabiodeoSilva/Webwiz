import { defineConfig } from "@playwright/test";
import type { ExtensionOptions } from "./e2e/fixtures";

// End-to-end gates (extension doc, Section 11.1): zero idle cost (page half),
// restore, frame budget, and latency: the whole suite runs again against a build
// whose local authority delays replies by 250 ms (ADR-011).
export default defineConfig<ExtensionOptions>({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  reporter: process.env["CI"] ? "github" : "list",
  use: { trace: "off" },
  projects: [
    { name: "e2e", testIgnore: [/playtest\.spec\.ts/, /anchors-matrix\.spec\.ts/], use: { extensionPath: ".output/chrome-mv3-e2e", expectedLatencyMs: 0 } },
    { name: "latency-250", testIgnore: [/playtest\.spec\.ts/, /anchors-matrix\.spec\.ts/], use: { extensionPath: ".output/latency-250/chrome-mv3-e2e", expectedLatencyMs: 250 } },
    // S11's layout matrix (ADR-020): its own CI job, beside this suite (`pnpm test:matrix`).
    // fullyParallel so --shard splits its tests, not files (it's one file); still one worker.
    { name: "s11-matrix", testMatch: /anchors-matrix\.spec\.ts/, fullyParallel: true, use: { extensionPath: ".output/chrome-mv3-e2e", expectedLatencyMs: 0 } },
    // The S1 playtest build, with the test hooks switched on (the zip players get has none).
    { name: "playtest", testMatch: /playtest\.spec\.ts/, use: { extensionPath: ".output/playtest-hooks/chrome-mv3-playtest", expectedLatencyMs: 0 } },
  ],
});
