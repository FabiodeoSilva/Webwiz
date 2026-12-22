/**
 * The physics preset, fixed at build time (wxt.config.ts, Vite `define`): true only in
 * `preview` builds. Check it at each call site so a p1 build drops the preview code.
 */
declare const __PHYSICS_PREVIEW__: boolean;
