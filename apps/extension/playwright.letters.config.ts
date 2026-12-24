// B4's measurement lane (docs/plans/P2.md): separate from the CI gates and test:e2e.
// `pnpm bench:letters` builds the two measurement builds, then runs this, one renderer at a time.
// On the reference machine: WEBWIZ_REFERENCE=1 pnpm bench:letters. The report lands in
// test-results/letters-benchmark/letters-report.md.
import { defineConfig } from "@playwright/test";
import type { ExtensionOptions } from "./e2e/fixtures";

export default defineConfig<ExtensionOptions>({
  testDir: "e2e/bench",
  testMatch: /letters\.bench\.ts/,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  quiet: false,
  reporter: "line",
  outputDir: "test-results/letters-benchmark",
  projects: [
    { name: "dom", metadata: { renderer: "dom" }, use: { extensionPath: ".output/bench-letters/chrome-mv3-e2e", expectedLatencyMs: 0 } },
    { name: "preview-dom", metadata: { renderer: "preview-dom" }, use: { extensionPath: ".output/bench-letters-preview/chrome-mv3-e2e", expectedLatencyMs: 0 } },
    { name: "preview-canvas", metadata: { renderer: "preview-canvas" }, use: { extensionPath: ".output/bench-letters-preview/chrome-mv3-e2e", expectedLatencyMs: 0 } },
    { name: "preview-body", metadata: { renderer: "preview-body" }, use: { extensionPath: ".output/bench-letters-preview/chrome-mv3-e2e", expectedLatencyMs: 0 } },
    { name: "preview-bake", metadata: { renderer: "preview-bake" }, use: { extensionPath: ".output/bench-letters-preview/chrome-mv3-e2e", expectedLatencyMs: 0 } },
  ],
});
