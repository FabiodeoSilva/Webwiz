import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { createCoordinator, type CoordinatorApi } from "../lib/sw/coordinator";
import { registerListeners } from "../lib/sw/listeners";

export default defineBackground({
  type: "module",
  main() {
    const coordinator = createCoordinator(browser as unknown as CoordinatorApi);
    // Synchronous, at the top of start-up: an event that wakes the worker is
    // missed if its listener is added later (extension doc, Section 6.1).
    registerListeners(browser, coordinator.toggleGame);

    // End-to-end builds only (`wxt build --mode e2e`): Playwright can't click the
    // toolbar, so the tests call the same toggle the button does. The latency
    // build also reports the delay the local authority will inject (ADR-011).
    if (import.meta.env.MODE === "e2e") {
      const latencyMs = Number((import.meta.env as Record<string, string | undefined>)["WXT_LATENCY_MS"] ?? 0);
      (globalThis as { __webwizE2E?: unknown }).__webwizE2E = { ...coordinator, latencyMs };
    }
  },
});
