// Explicit measurement lane, separate from existing CI gates and normal test:e2e.
import { defineConfig } from "@playwright/test";
import type { ExtensionOptions } from "./e2e/fixtures";

// The debris canvas exists only in preview builds (ADR-028), built by bench:debris.
export default defineConfig<ExtensionOptions>({
  testDir: "e2e/bench",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  quiet: false,
  reporter: "line",
  outputDir: "test-results/debris-benchmark",
  projects: [
    { name: "renderer", testMatch: /debris-renderer\.bench\.ts/, use: { channel: "chromium" } },
    { name: "game-0", testMatch: /debris-game\.bench\.ts/, use: { extensionPath: ".output/preview/chrome-mv3-e2e", expectedLatencyMs: 0 } },
    { name: "game-250", testMatch: /debris-game\.bench\.ts/, use: { extensionPath: ".output/preview-250/chrome-mv3-e2e", expectedLatencyMs: 250 } },
  ],
});
