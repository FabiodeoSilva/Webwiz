// Default key bindings (extension doc, Section 5.11), by KeyboardEvent.code, so
// they follow key positions on any keyboard layout. Data only; players' own
// bindings will live in storage.sync.

export type Action = "left" | "right" | "jump" | "crouch" | "recenter" | "grab";

export const DEFAULT_BINDINGS: Readonly<Record<string, Action>> = {
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
  ArrowUp: "jump",
  KeyW: "jump",
  Space: "jump",
  ArrowDown: "crouch",
  KeyS: "crouch",
  KeyC: "recenter",
  KeyE: "grab",
};

/** Playtest build only (S1): the tuning panel and the level inspector. */
export const PLAYTEST_BINDINGS: Readonly<Record<string, "tuningPanel" | "levelInspector">> = {
  Backquote: "tuningPanel",
  Backslash: "levelInspector",
};
