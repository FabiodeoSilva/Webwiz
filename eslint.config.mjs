// Lint, and the "import rules" CI gate (extension doc, Section 4.2; CLAUDE.md rules 1, 3, 4, 6, 7).
// Change the BOUNDARIES table only together with Section 4.2 of the extension doc.
import { createTypeScriptImportResolver } from "eslint-import-resolver-typescript";
import importX from "eslint-plugin-import-x";
import tseslint from "typescript-eslint";

const PACKAGES = ["protocol", "sim", "content", "adapters", "render", "effects", "platform", "test-fixtures"];

// Section 4.2: which workspace packages each one may import, at runtime or for types only.
const BOUNDARIES = {
  "apps/extension": { runtime: ["adapters", "render", "effects", "platform", "sim", "content", "protocol"], types: [] },
  "packages/effects": { runtime: ["platform", "protocol"], types: ["sim"] },
  "packages/adapters": { runtime: ["protocol"], types: ["sim"] },
  "packages/render": { runtime: [], types: ["sim"] },
  "packages/platform": { runtime: ["protocol"], types: [] },
  "packages/sim": { runtime: ["protocol"], types: ["content"] },
  "packages/protocol": { runtime: [], types: [] },
  "packages/content": { runtime: [], types: [] },
  "packages/test-fixtures": { runtime: [], types: [] },
};

const boundaryRules = Object.entries(BOUNDARIES).map(([dir, { runtime, types }]) => {
  const self = dir.startsWith("packages/") ? dir.slice("packages/".length) : null;
  const patterns = PACKAGES.filter((p) => p !== self && !runtime.includes(p)).map((p) => {
    const typesOnly = types.includes(p);
    return {
      group: [`@webwiz/${p}`, `@webwiz/${p}/*`],
      allowTypeImports: typesOnly,
      message: typesOnly
        ? `${dir} may import @webwiz/${p} for types only (extension doc, Section 4.2).`
        : `${dir} may not import @webwiz/${p} (extension doc, Section 4.2).`,
    };
  });
  return {
    files: [`${dir}/**/*.{ts,tsx,mts,js,mjs}`],
    rules: { "@typescript-eslint/no-restricted-imports": ["error", { patterns }] },
  };
});

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/.output/**", "**/.wxt/**", "**/dist/**", "**/coverage/**", "**/test-results/**", "**/playwright-report/**"] },
  ...tseslint.configs.recommended,
  {
    plugins: { "import-x": importX },
    settings: { "import-x/resolver-next": [createTypeScriptImportResolver({ project: ["packages/*/tsconfig.json", "apps/*/tsconfig.json"], noWarnOnMultipleProjects: true })] },
    rules: {
      // Rule 7: no eval, no code from strings.
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      // Rule 1: read page text with textContent; never parse or copy HTML.
      "no-restricted-properties": [
        "error",
        { property: "innerHTML", message: "Use textContent (CLAUDE.md rule 1)." },
        { property: "outerHTML", message: "Never copy page HTML (CLAUDE.md rule 1)." },
        { property: "insertAdjacentHTML", message: "Never insert HTML (CLAUDE.md rule 1)." },
        { object: "document", property: "write", message: "Never write HTML into the page (CLAUDE.md rule 1)." },
      ],
      // Rule 6: the page's storage belongs to Wikipedia's origin.
      "no-restricted-globals": [
        "error",
        { name: "localStorage", message: "Saved data goes through the service worker (CLAUDE.md rule 6)." },
        { name: "sessionStorage", message: "Saved data goes through the service worker (CLAUDE.md rule 6)." },
        { name: "indexedDB", message: "Saved data goes through the service worker (CLAUDE.md rule 6)." },
      ],
      // Rule 4: packages talk through their entry points, never each other's files.
      "import-x/no-relative-packages": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  ...boundaryRules,
  {
    // Rule 3: sim and protocol are pure: no clocks, no Math.random, no Node or browser modules.
    files: ["packages/sim/src/**/*.ts", "packages/protocol/src/**/*.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "Use the seeded generator passed in (CLAUDE.md rule 3)." },
        { object: "Date", property: "now", message: "Time arrives as dt (CLAUDE.md rule 3)." },
        { object: "performance", property: "now", message: "Time arrives as dt (CLAUDE.md rule 3)." },
        { property: "innerHTML", message: "Use textContent (CLAUDE.md rule 1)." },
        { property: "outerHTML", message: "Never copy page HTML (CLAUDE.md rule 1)." },
        { property: "insertAdjacentHTML", message: "Never insert HTML (CLAUDE.md rule 1)." },
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "NewExpression[callee.name='Date']", message: "Time arrives as dt (CLAUDE.md rule 3)." },
        { selector: "CallExpression[callee.name='Date']", message: "Time arrives as dt (CLAUDE.md rule 3)." },
      ],
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: ["node:*", "fs", "path", "os", "child_process"], message: "sim and protocol run anywhere (CLAUDE.md rule 3)." }] },
      ],
    },
  },
);
