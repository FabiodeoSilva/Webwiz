// P2 C2's measurement lane (docs/plans/P2.md): separate from the CI gates and test:e2e.
// `pnpm bench:large-page` builds the release-preset measurement build, then runs this.
// On the reference machine: WEBWIZ_REFERENCE=1 pnpm bench:large-page. The report lands in
// test-results/large-page-benchmark/large-page-report.md.
import { defineConfig } from "@playwright/test";
import type { ExtensionOptions } from "./e2e/fixtures";

export default defineConfig<ExtensionOptions>({
  testDir: "e2e/bench",
  testMatch: /large-page\.bench\.ts/,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  quiet: false,
  reporter: "line",
  outputDir: "test-results/large-page-benchmark",
  projects: [{ name: "p1", use: { extensionPath: ".output/bench-large/chrome-mv3-e2e", expectedLatencyMs: 0 } }],
});
