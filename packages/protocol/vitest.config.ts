import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // T23 (docs/plans/H1.md): every test file runs with the Function constructor counted.
    setupFiles: ["./test/support/count-function.ts"],
  },
});
