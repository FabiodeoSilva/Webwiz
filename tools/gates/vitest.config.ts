import { defineConfig } from "vitest/config";

// Unit tests for the gate scripts themselves (run from the root `pnpm test`).
export default defineConfig({ test: { include: ["tools/gates/test/**/*.test.ts"] } });
