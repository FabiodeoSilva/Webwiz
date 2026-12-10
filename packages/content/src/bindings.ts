// Default key bindings (extension doc, Section 5.11), by KeyboardEvent.code, so
// they follow key positions on any keyboard layout. Data only; players' own
// bindings will live in storage.sync.

export type Action = "left" | "right" | "jump" | "crouch" | "recenter" | "grab" | "cycle" | "inspect" | "interact";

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
  // Targeting (ADR-021, decision 3): Tab cycles the selected target, Q inspects it.
  Tab: "cycle",
  KeyQ: "inspect",
  // Interact (Section 5.11): use the link the wizard touches (M1 PR H).
  KeyF: "interact",
};

/** Playtest build only (S1): the tuning panel and the level inspector. */
export const PLAYTEST_BINDINGS: Readonly<Record<string, "tuningPanel" | "levelInspector">> = {
  Backquote: "tuningPanel",
  Backslash: "levelInspector",
};
