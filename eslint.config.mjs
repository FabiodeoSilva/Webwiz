// Lint, and the "import rules" CI gate (extension doc, Section 4.2; CLAUDE.md rules 1, 3, 4, 6, 7).
// Change the BOUNDARIES table only together with Section 4.2 of the extension doc.
import { createTypeScriptImportResolver } from "eslint-import-resolver-typescript";
import importX from "eslint-plugin-import-x";
import tseslint from "typescript-eslint";

const PACKAGES = ["protocol", "sim", "content", "adapters", "render", "effects", "platform", "test-fixtures", "tuning-panel", "level-inspector"];

// Section 4.2: which workspace packages each one may import, at runtime or for types only.
const BOUNDARIES = {
  "apps/extension": { runtime: ["adapters", "render", "effects", "platform", "sim", "content", "protocol", "tuning-panel", "level-inspector"], types: [] },
  "packages/effects": { runtime: ["platform", "protocol"], types: ["sim"] },
  "packages/adapters": { runtime: ["protocol"], types: ["sim"] },
  "packages/render": { runtime: [], types: ["sim"] },
  "packages/platform": { runtime: ["protocol"], types: [] },
  "packages/sim": { runtime: ["protocol"], types: ["content"] },
  "packages/protocol": { runtime: [], types: [] },
  "packages/content": { runtime: [], types: [] },
  "packages/test-fixtures": { runtime: [], types: [] },
  // S1 playtest tools (owner decision D2): bundled only in the playtest build.
  "tools/tuning-panel": { runtime: ["content"], types: [] },
  "tools/level-inspector": { runtime: [], types: ["sim"] },
};

const boundaryPatterns = (dir) => {
  const { runtime, types } = BOUNDARIES[dir];
  const self = dir.startsWith("packages/") || dir.startsWith("tools/") ? dir.slice(dir.indexOf("/") + 1) : null;
  return PACKAGES.filter((p) => p !== self && !runtime.includes(p)).map((p) => {
    const typesOnly = types.includes(p);
    return {
      group: [`@webwiz/${p}`, `@webwiz/${p}/*`],
      allowTypeImports: typesOnly,
      message: typesOnly
        ? `${dir} may import @webwiz/${p} for types only (extension doc, Section 4.2).`
        : `${dir} may not import @webwiz/${p} (extension doc, Section 4.2).`,
    };
  });
};

// Rule 7: Zod stays out of game.js. Only the service worker imports the schemas entry.
const SCHEMAS_ONLY_IN_THE_WORKER = {
  group: ["@webwiz/protocol/schemas", "@webwiz/protocol/schemas/*"],
  allowTypeImports: true,
  message: "Only the service worker (background.ts, lib/sw/) may import @webwiz/protocol/schemas: Zod stays out of game.js (CLAUDE.md rule 7). Use the guards from @webwiz/protocol.",
};
const SERVICE_WORKER_FILES = ["apps/extension/entrypoints/background.ts", "apps/extension/lib/sw/**/*.ts"];

const restrict = (patterns) => ({ "@typescript-eslint/no-restricted-imports": ["error", { patterns }] });

// Test code (test/ and e2e/) may also read @webwiz/test-fixtures (Section 4.2).
const TEST_FILES = (dir) => [`${dir}/test/**/*.ts`, `${dir}/e2e/**/*.ts`];
const withoutFixtures = (patterns) => patterns.filter((p) => !p.group.includes("@webwiz/test-fixtures"));

const boundaryRules = [
  ...Object.keys(BOUNDARIES).map((dir) => ({
    files: [`${dir}/**/*.{ts,tsx,mts,js,mjs}`],
    rules: restrict([...boundaryPatterns(dir), SCHEMAS_ONLY_IN_THE_WORKER]),
  })),
  ...Object.keys(BOUNDARIES).map((dir) => ({
    files: TEST_FILES(dir),
    rules: restrict([...withoutFixtures(boundaryPatterns(dir)), SCHEMAS_ONLY_IN_THE_WORKER]),
  })),
  { files: SERVICE_WORKER_FILES, rules: restrict(boundaryPatterns("apps/extension")) },
  {
    // protocol's default entry: Zod only through type imports (the schemas entry is separate).
    files: ["packages/protocol/src/*.ts"],
    rules: restrict([
      ...boundaryPatterns("packages/protocol"),
      {
        group: ["./schemas/*", "zod", "zod/*"],
        allowTypeImports: true,
        message: "protocol's default entry has no Zod: import schemas only as types, or use the guards (CLAUDE.md rule 7).",
      },
    ]),
  },
];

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
