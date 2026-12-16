// Default key bindings (extension doc, Section 5.11), by KeyboardEvent.code, so
// they follow key positions on any keyboard layout. Data only; players' own
// bindings will live in storage.sync.

// One key, one meaning; no combos (ADR-024, decision 1).
export type Action = "left" | "right" | "jump" | "drop" | "sprint" | "crouch" | "recenter" | "grab" | "putDown" | "cycle" | "inspect" | "interact" | "travel" | "bag" | "keys" | "kick";

export const DEFAULT_BINDINGS: Readonly<Record<string, Action>> = {
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
  ArrowUp: "jump",
  KeyW: "jump",
  Space: "jump",
  // Down only drops through the platform underfoot.
  ArrowDown: "drop",
  KeyS: "drop",
  ShiftLeft: "sprint",
  ShiftRight: "sprint",
  KeyC: "crouch",
  // H recenters the camera (ADR-025: C is crouch from B4).
  KeyH: "recenter",
  // E grabs the outlined word or element, or throws what's held; R puts it down.
  KeyE: "grab",
  KeyR: "putDown",
  // Targeting (ADR-021, decision 3): T cycles the selected target, Q inspects it. Tab is the page's
  // while playing (owner change after M2 B2), so keyboard users keep the browser's own focus order.
  KeyT: "cycle",
  KeyQ: "inspect",
  // F follows the page link the wizard touches (M1 PR H), never the held prop; V travels through the held link prop.
  KeyF: "interact",
  // X attacks locally; it never follows a browser link.
  KeyX: "kick",
  KeyV: "travel",
  // I opens the bag, or stows what's held (M2 S2).
  KeyI: "bag",
  // K opens or closes the keys card while playing, without pausing (ADR-025).
  KeyK: "keys",
};

/** Playtest build only (S1): the tuning panel and the level inspector. */
export const PLAYTEST_BINDINGS: Readonly<Record<string, "tuningPanel" | "levelInspector">> = {
  Backquote: "tuningPanel",
  Backslash: "levelInspector",
};
