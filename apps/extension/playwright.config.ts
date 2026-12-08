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
    { name: "e2e", testIgnore: [/playtest\.spec\.ts/, /anchors-matrix\.spec\.ts/, /startup\.spec\.ts/, /tunneling\.spec\.ts/], use: { extensionPath: ".output/chrome-mv3-e2e", expectedLatencyMs: 0 } },
    // The latency core (ADR-022): the specs that cross the authority, at 250 ms, in the
    // pull-request lane. The whole suite at 250 ms ("latency-250") runs nightly.
    { name: "latency-250-core", testMatch: /(latency|grab|relay|zero-idle-cost)\.spec\.ts/, use: { extensionPath: ".output/latency-250/chrome-mv3-e2e", expectedLatencyMs: 250 } },
    { name: "latency-250", testIgnore: [/playtest\.spec\.ts/, /anchors-matrix\.spec\.ts/, /startup\.spec\.ts/, /tunneling\.spec\.ts/], use: { extensionPath: ".output/latency-250/chrome-mv3-e2e", expectedLatencyMs: 250 } },
    // S11's layout matrix (ADR-020): its own CI job, beside this suite (`pnpm test:matrix`).
    // fullyParallel so --shard splits its tests, not files (it's one file); still one worker.
    { name: "s11-matrix", testMatch: /anchors-matrix\.spec\.ts/, fullyParallel: true, use: { extensionPath: ".output/chrome-mv3-e2e", expectedLatencyMs: 0 } },
    // The start-up gate (ADR-019 amendment 1): its own CI job, beside the gates (week 5,
    // ruling 4), at 0 ms and, since slice 3, at 250 ms.
    { name: "startup", testMatch: /startup\.spec\.ts/, use: { extensionPath: ".output/chrome-mv3-e2e", expectedLatencyMs: 0 } },
    { name: "startup-250", testMatch: /startup\.spec\.ts/, use: { extensionPath: ".output/latency-250/chrome-mv3-e2e", expectedLatencyMs: 250 } },
    // Slice 3f: the tunneling measurement (pure physics on scanned Levels), in the
    // start-up job beside the gates (`pnpm test:tunneling`).
    { name: "tunneling", testMatch: /tunneling\.spec\.ts/, use: { extensionPath: ".output/chrome-mv3-e2e", expectedLatencyMs: 0 } },
    // The S1 playtest build, with the test hooks switched on (the zip players get has none).
    { name: "playtest", testMatch: /playtest\.spec\.ts/, use: { extensionPath: ".output/playtest-hooks/chrome-mv3-playtest", expectedLatencyMs: 0 } },
  ],
});
