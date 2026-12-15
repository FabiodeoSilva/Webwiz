import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // ADR-025, decision 4: assertLegal after every step of every sim test.
    setupFiles: ["./test/support/setup.ts"],
  },
});
