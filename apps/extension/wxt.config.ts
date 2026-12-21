import { defineConfig } from "wxt";

/**
 * A playtest build's label, shown by chrome://extensions in place of the version
 * (`version_name`): which milestone, commit and day the build is. Set by `zip:playtest`;
 * other builds leave it out.
 */
const label = process.env["WEBWIZ_BUILD_LABEL"];

// The manifest must come out equivalent to the extension doc, Section 3.
// The permissions gate (tools/gates/permissions.ts) checks the built manifest.
export default defineConfig({
  manifestVersion: 3,
  // The extension-owned lab is visible as Options only in playtest builds.
  // Omit its entire entrypoint before bundling in every release/e2e build.
  hooks: {
    "entrypoints:found": (wxt, infos) => {
      if (wxt.config.mode === "playtest") return;
      for (let i = infos.length - 1; i >= 0; i--) if (infos[i]!.name === "options") infos.splice(i, 1);
    },
  },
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
