import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { defineConfig } from "wxt";

/**
 * A playtest build's label, shown by chrome://extensions in place of the version
 * (`version_name`): which milestone, commit and day the build is. Set by `zip:playtest`;
 * other builds leave it out.
 */
const label = process.env["WEBWIZ_BUILD_LABEL"];

/**
 * The physics preset (owner decision, 2026-12-22): `p1`, what players get, or
 * `preview`, every preview kind on (letters, rules, images, paint, frames, structures,
 * containment, the lab). One compile-time constant, `__PHYSICS_PREVIEW__`, is checked at
 * each call site, so a p1 build carries none of the preview code (release-marker gate).
 */
export const PHYSICS_PRESETS = ["p1", "preview"] as const;
const preset = process.env["WEBWIZ_PHYSICS"] ?? "p1";
if (!(PHYSICS_PRESETS as readonly string[]).includes(preset)) throw new Error(`WEBWIZ_PHYSICS must be p1 or preview, not "${preset}"`);
const preview = preset === "preview";

/**
 * The commit a build came from, shown in the pause menu and the lab's header (lib/build-stamp.ts):
 * read from git when the build runs, with "+" for uncommitted changes (as the playtest ZIP's
 * label), "unknown" outside a checkout. Nothing is fetched.
 */
const commit = (() => {
  try {
    const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
    return `${git("rev-parse", "--short=7", "HEAD")}${git("status", "--porcelain") ? "+" : ""}`;
  } catch {
    return "unknown";
  }
})();

/**
 * B4's measurement builds only (`bench:letters`): the drawn-letter load to measure past
 * today's limits, which raises the physics body limit and the pooled-hole budget to fit
 * it. 0, and so no change, in every other build; refused outside e2e builds.
 */
const benchCapacity = Number(process.env["WEBWIZ_BENCH_CAPACITY"] ?? 0);
if (!Number.isInteger(benchCapacity) || benchCapacity < 0 || benchCapacity > 1000) throw new Error(`WEBWIZ_BENCH_CAPACITY must be a whole number up to 1000, not "${process.env["WEBWIZ_BENCH_CAPACITY"]}"`);

/**
 * The lab's real article (playtest preview builds only): a saved test page from
 * packages/test-fixtures, scripts already removed, bundled as text into the lab's
 * Options page. Nothing is fetched; no other build imports it.
 */
const LAB_ARTICLE = "virtual:lab-article";
const labArticle = () => ({
  name: "webwiz-lab-article",
  resolveId: (id: string) => (id === LAB_ARTICLE ? `\0${LAB_ARTICLE}` : null),
  load: (id: string) => {
    if (id !== `\0${LAB_ARTICLE}`) return null;
    const html = preview ? gunzipSync(readFileSync(new URL("../../packages/test-fixtures/pages/en/Toaster.html.gz", import.meta.url))).toString("utf8") : "";
    return `export default ${JSON.stringify(html)};`;
  },
});

// The manifest must come out equivalent to the extension doc, Section 3.
// The permissions gate (tools/gates/permissions.ts) checks the built manifest.
export default defineConfig({
  manifestVersion: 3,
  // The extension-owned lab is visible as Options in every playtest build (owner, 2026-12-26), with
  // only the rooms its preset has (lib/lab-chambers.ts); release and e2e builds never carry it.
  // Omit its entire entrypoint before bundling in every other build.
  hooks: {
    "entrypoints:found": (wxt, infos) => {
      if (wxt.config.mode === "production" && preview) throw new Error("a release build is always the p1 preset");
      if (wxt.config.mode !== "e2e" && benchCapacity) throw new Error("WEBWIZ_BENCH_CAPACITY is for e2e measurement builds only");
      if (wxt.config.mode === "playtest") return;
      for (let i = infos.length - 1; i >= 0; i--) if (infos[i]!.name === "options") infos.splice(i, 1);
    },
  },
  vite: () => ({ define: { __PHYSICS_PREVIEW__: JSON.stringify(preview), __BENCH_CAPACITY__: JSON.stringify(benchCapacity), __BUILD_COMMIT__: JSON.stringify(commit) }, plugins: [labArticle()] }),
  // The e2e suite builds a second copy with injected latency into its own folder.
  outDir: process.env["WEBWIZ_OUT_DIR"] ?? ".output",
  manifest: {
    name: "__MSG_extName__",
    description: "__MSG_extDescription__",
    default_locale: "en",
    // Chrome 106: the documentId in messages and in executeScript's results and targets (H1).
    minimum_chrome_version: "106",
    ...(label ? { version_name: label } : {}),
    // No popup: a click toggles the game (chrome.action.onClicked only fires without one).
    action: { default_title: "__MSG_actionSummon__" },
    // Frozen (ADR-014). New access goes in optional permissions, requested in game.
    permissions: ["storage", "scripting"],
    host_permissions: ["https://*.wikipedia.org/*"],
    commands: {
      // Checked against Chrome's, Edge's and MediaWiki's keys by the shortcut gate (Section 3);
      // players can rebind at chrome://extensions/shortcuts.
      "toggle-game": { suggested_key: { default: "Ctrl+Shift+X" }, description: "__MSG_cmdToggle__" },
    },
    // No content_scripts and no web_accessible_resources (ADR-005, Section 5.10).
  },
});
