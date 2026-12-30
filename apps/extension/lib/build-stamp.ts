// The build's stamp, "0.4.0 · p1 · 29f1a9c": its version, physics preset and commit, all
// fixed at build time (wxt.config.ts), so a tester can say which build they played.
// Shown in the pause menu and the lab's header; the words come from the locale ("buildStamp").

/** The three parts, in the locale string's order: version, preset, commit. */
export const buildStampParts = (version: string): [string, string, string] => [version, __PHYSICS_PREVIEW__ ? "preview" : "p1", __BUILD_COMMIT__];
