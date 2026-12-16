// The player's commands: the sim's input (step(world, commands, dt)) and the
// command log's vocabulary (extension doc, Sections 5.6 and 10.3). Discrete
// input changes, so a log stays small and replays exactly. Commands carry no
// text and no anchors: an object, when commands name one later (grab#3), is a
// local index, never a block's text or hash.

export type Command =
  | { t: "move"; x: -1 | 0 | 1 }
  | { t: "jump"; down: boolean }
  | { t: "crouch"; down: boolean }
  /** Shift held: go fast (ADR-025, B4: sprint). */
  | { t: "sprint"; down: boolean }
  /** C held: go low (ADR-025, B4: crouch; with a sprint, a slide). ("crouch" is the down key, which drops through.) */
  | { t: "low"; down: boolean }
  /** A press of the grab key: grab what's in reach, or throw what's carried (Section 5.8). */
  | { t: "grab" }
  /** A physical melee kick (M3 draft review). No target or page data. */
  | { t: "kick" };

/** One logged command and the fixed-step frame it applied on. */
export type CommandLogEntry = { f: number; c: Command };

/** The largest frame number a log holds: about 414 days at 60 Hz. */
export const MAX_LOG_FRAME = 0x7fffffff;
