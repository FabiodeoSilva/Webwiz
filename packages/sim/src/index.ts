// The engine: step(state, commands, dt) → events; the wizard controller; the
// level geometry. No DOM, no I/O, no clocks, no Math.random (extension doc,
// Sections 4.2 and 5.6).
export * from "./anchor.js";
export * from "./level.js";
export * from "./loop.js";
export * from "./world.js";

// Types the adapters and the game share with content (types only).
export type { PlatformDensity, Tuning } from "@webwiz/content";
export type { Ability, ClassifierRule, Material, ProfileGeometry } from "@webwiz/content";
