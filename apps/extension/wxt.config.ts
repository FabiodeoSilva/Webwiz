import { defineConfig } from "wxt";

// The manifest must come out equivalent to the extension doc, Section 3.
// The permissions gate (tools/gates/permissions.ts) checks the built manifest.
export default defineConfig({
  manifestVersion: 3,
  // The e2e suite builds a second copy with injected latency into its own folder.
  outDir: process.env["WEBWIZ_OUT_DIR"] ?? ".output",
  manifest: {
    name: "__MSG_extName__",
    description: "__MSG_extDescription__",
    default_locale: "en",
    // No popup: a click toggles the game (chrome.action.onClicked only fires without one).
    action: { default_title: "__MSG_actionSummon__" },
    // Frozen (ADR-014). New access goes in optional permissions, requested in game.
    permissions: ["storage", "scripting"],
    host_permissions: ["https://*.wikipedia.org/*"],
    commands: {
      // suggested_key is an open question (Section 15); players can rebind at chrome://extensions/shortcuts.
      "toggle-game": { description: "__MSG_cmdToggle__" },
    },
    // No content_scripts and no web_accessible_resources (ADR-005, Section 5.10).
  },
});
