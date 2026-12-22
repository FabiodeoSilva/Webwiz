import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type AffectedGates = { anchors: boolean; physics: boolean };

/**
 * Fail closed: new or shared code may change scanned geometry, normalization,
 * physics, or the build. Only narrowly understood test-only and documentation
 * changes may skip one or both expensive PR suites. Nightly remains unaffected.
 */
export const affectedGates = (paths: readonly string[]): AffectedGates => {
  const result = { anchors: false, physics: false };
  for (const path of paths) {
    if (path.startsWith("docs/") || path.endsWith(".md")) continue;
    if (path === "apps/extension/e2e/anchors-matrix.spec.ts") result.anchors = true;
    else if (
      path === "apps/extension/e2e/tunneling.spec.ts" ||
      path === "apps/extension/e2e/support/tunneling.ts" ||
      path === "apps/extension/e2e/support/tunneling-oracle.ts" ||
      path === "apps/extension/test/tunneling-oracle.test.ts"
    ) result.physics = true;
    else {
      // Including lockfiles, all shared packages, test harnesses, configuration,
      // workflow changes, and unfamiliar paths. Never silently skip on a rename.
      result.anchors = true;
      result.physics = true;
    }
    if (result.anchors && result.physics) break;
  }
  return result;
};

// Git emits NUL-delimited paths; do not split on spaces or newlines.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { anchors, physics } = affectedGates(readFileSync(0, "utf8").split("\0").filter(Boolean));
  process.stdout.write(`anchors=${anchors}\nphysics=${physics}\n`);
}
