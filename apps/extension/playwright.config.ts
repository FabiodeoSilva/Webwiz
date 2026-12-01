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
    { name: "e2e", use: { extensionPath: ".output/chrome-mv3-e2e", expectedLatencyMs: 0 } },
    { name: "latency-250", use: { extensionPath: ".output/latency-250/chrome-mv3-e2e", expectedLatencyMs: 250 } },
  ],
});
