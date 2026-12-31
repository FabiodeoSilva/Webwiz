import { defineConfig } from "@playwright/test";
import type { ExtensionOptions } from "./e2e/fixtures";

// End-to-end gates (extension doc, Section 11.1): zero idle cost (page half),
// restore, frame budget, and latency: the whole suite runs again against a build
// whose local authority delays replies by 250 ms (ADR-011).
export default defineConfig<ExtensionOptions>({
  testDir: "e2e",
  fullyParallel: false,
  // Two workers (plan A0: kept after three green PR-lane runs in a row at the group 1 checkpoint).
  // Wall-clock runs (timing, startup:reference) pass --workers=1. PW_WORKERS overrides.
  workers: Number(process.env["PW_WORKERS"] ?? 2),
  // Quiet output (ADR-022, decision 6): one dot per test, failures in full.
  reporter: process.env["CI"] ? [["github"], ["dot"]] : "dot",
  // Locally, measurement logs stay out of the output (ADR-022: quiet output); PW_VERBOSE=1 shows them. CI keeps them.
  quiet: !process.env["CI"] && !process.env["PW_VERBOSE"],
  use: { trace: "off" },
  projects: [
    { name: "e2e", testIgnore: [/playtest\.spec\.ts/, /lab-p1\.spec\.ts/, /anchors-matrix\.spec\.ts/, /startup\.spec\.ts/, /tunneling\.spec\.ts/], use: { extensionPath: ".output/chrome-mv3-e2e", expectedLatencyMs: 0 } },
    // The latency core (ADR-022): the specs that cross the authority, at 250 ms, in the
    // pull-request lane. The whole suite at 250 ms ("latency-250") runs nightly.
    { name: "latency-250-core", testMatch: /(latency|grab|relay|links|held|editions|special|controls|zero-idle-cost|bag|items-live|back-forward|update|where|where-same-url|toggles|audio|m2-exit)\.spec\.ts/, use: { extensionPath: ".output/latency-250/chrome-mv3-e2e", expectedLatencyMs: 250 } },
    // Wall-clock percentiles (ADR-022, decision 3): the @timing tests again with their time
    // budgets asserted. Nightly only, in its own run with one worker; every other project
    // runs the same tests with only their counted checks.
    // WEBWIZ_TIMING_EXTENSION: another build's e2e extension, measured by these specs (the nightly's baseline, e2e/wall-clock.ts).
    { name: "timing", grep: /@timing/, testIgnore: [/playtest\.spec\.ts/, /lab-p1\.spec\.ts/, /anchors-matrix\.spec\.ts/, /startup\.spec\.ts/, /tunneling\.spec\.ts/, /dormancy\.spec\.ts/], use: { extensionPath: process.env["WEBWIZ_TIMING_EXTENSION"] ?? ".output/chrome-mv3-e2e", expectedLatencyMs: 0, timing: true } },
    { name: "latency-250", testIgnore: [/playtest\.spec\.ts/, /lab-p1\.spec\.ts/, /anchors-matrix\.spec\.ts/, /startup\.spec\.ts/, /tunneling\.spec\.ts/, /dormancy\.spec\.ts/], use: { extensionPath: ".output/latency-250/chrome-mv3-e2e", expectedLatencyMs: 250 } },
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
    // Preview physics in an e2e-mode build (test hooks on): ADR-030 dormancy, off in p1 builds.
    { name: "preview", testMatch: /dormancy\.spec\.ts/, use: { extensionPath: ".output/preview/chrome-mv3-e2e", expectedLatencyMs: 0 } },
    // The owner's ZIP is p1: its lab must start too (the preview build above can't show that).
    { name: "playtest-p1", testMatch: /lab-p1\.spec\.ts/, use: { extensionPath: ".output/playtest-p1/chrome-mv3-playtest", expectedLatencyMs: 0 } },
    { name: "playtest", testMatch: /playtest\.spec\.ts/, use: { extensionPath: ".output/playtest-hooks/chrome-mv3-playtest", expectedLatencyMs: 0 } },
  ],
});
