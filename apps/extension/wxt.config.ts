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

// The manifest must come out equivalent to the extension doc, Section 3.
// The permissions gate (tools/gates/permissions.ts) checks the built manifest.
export default defineConfig({
  manifestVersion: 3,
  // The extension-owned lab is visible as Options only in preview playtest builds.
  // Omit its entire entrypoint before bundling in every other build.
  hooks: {
    "entrypoints:found": (wxt, infos) => {
      if (wxt.config.mode === "production" && preview) throw new Error("a release build is always the p1 preset");
      if (wxt.config.mode === "playtest" && preview) return;
      for (let i = infos.length - 1; i >= 0; i--) if (infos[i]!.name === "options") infos.splice(i, 1);
    },
  },
  vite: () => ({ define: { __PHYSICS_PREVIEW__: JSON.stringify(preview) } }),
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
