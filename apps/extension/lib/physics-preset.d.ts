/**
 * The physics preset, fixed at build time (wxt.config.ts, Vite `define`): true only in
 * `preview` builds. Check it at each call site so a p1 build drops the preview code.
 */
declare const __PHYSICS_PREVIEW__: boolean;

/**
 * B4's measurement builds only (wxt.config.ts): the drawn-letter load they measure, which
 * raises the body limit and the pooled-hole budget to fit it. 0 in every other build.
 */
declare const __BENCH_CAPACITY__: number;

/** The commit the build came from (wxt.config.ts): seven hex digits ("+" after them for uncommitted changes), or "unknown". */
declare const __BUILD_COMMIT__: string;
