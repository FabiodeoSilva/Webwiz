// The engine: step(state, commands, dt) → events; the wizard controller; the
// level geometry. No DOM, no I/O, no clocks, no Math.random (extension doc,
// Sections 4.2 and 5.6).
export * from "./anchor.js";
export * from "./level.js";
export * from "./loop.js";
export * from "./world.js";
export * from "./bugs.js";
export * from "./spiders.js";
export * from "./melee.js";
export * from "./combat.js";
export * from "./impacts.js";

// Types the adapters and the game share with content (types only).
export type { Ability, ClassifierRule, GrabGranularity, Material, PiecePhysics, PlatformDensity, ProfileGeometry, PropKind, PropPhysics, Tuning } from "@webwiz/content";
export * from "./physics.js";
export { PAGE } from "./physics/hinges.js";
export * from "./fields.js";

export * from "./matter.js";

export * from "./support.js";

export * from "./containment.js";

export * from "./matter-source.js";
export * from "./jay-body.js";
