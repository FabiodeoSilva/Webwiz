import { defineConfig } from "vitest/config";

// Unit tests only; e2e/*.spec.ts run under Playwright (`pnpm test:e2e`).
export default defineConfig({ test: { include: ["test/**/*.test.ts"] } });
