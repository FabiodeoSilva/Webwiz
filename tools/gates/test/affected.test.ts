import { describe, expect, it } from "vitest";
import { affectedGates } from "../affected";

describe("expensive PR gate selection", () => {
  it("skips only documentation when no code changes", () => {
    expect(affectedGates(["README.md", "docs/plans/new.md"])).toEqual({ anchors: false, physics: false });
  });
  it("runs the corresponding gate for isolated measurement changes", () => {
    expect(affectedGates(["apps/extension/e2e/anchors-matrix.spec.ts"])).toEqual({ anchors: true, physics: false });
    expect(affectedGates(["apps/extension/e2e/support/tunneling-oracle.ts"])).toEqual({ anchors: false, physics: true });
  });
  it("unions independent changes", () => {
    expect(affectedGates(["apps/extension/e2e/tunneling.spec.ts", "apps/extension/e2e/anchors-matrix.spec.ts"])).toEqual({ anchors: true, physics: true });
  });
  it.each([
    "packages/sim/src/physics.ts",
    "packages/content/src/tuning.ts",
    "packages/protocol/src/anchors.ts",
    "packages/adapters/src/scan.ts",
    "packages/test-fixtures/pages/article.html",
    "apps/extension/lib/game-instance.ts",
    "apps/extension/e2e/fixtures.ts",
    "apps/extension/e2e/support/matrix.ts",
    "apps/extension/playwright.config.ts",
    "pnpm-lock.yaml",
    ".github/workflows/ci.yml",
    "a-new-package/index.ts",
    "path with spaces/and\nnewline.ts",
  ])("runs both for shared or unknown dependency %s", (path) => {
    expect(affectedGates([path])).toEqual({ anchors: true, physics: true });
  });
  it("includes an old path supplied alongside a renamed documentation path", () => {
    expect(affectedGates(["docs/moved.md", "packages/content/src/tuning.ts"])).toEqual({ anchors: true, physics: true });
  });
});
