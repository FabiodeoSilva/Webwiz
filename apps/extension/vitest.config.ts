import { defineConfig } from "vitest/config";

// Unit tests only; e2e/*.spec.ts run under Playwright (`pnpm test:e2e`).
// Unit tests cover the preview modules too: the release-marker gate covers the p1 build.
export default defineConfig({ define: { __PHYSICS_PREVIEW__: "true", __BENCH_CAPACITY__: "0" }, test: { include: ["test/**/*.test.ts"] } });
