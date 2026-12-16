// The pause menu's Controls (M1 PR F): each action and its keys, from the
// bindings (content/bindings.ts) so the list can't drift from what the game
// does, and the summon shortcut as Chrome assigned it. Every word comes from the
// locale file (rule 14); arrows and letters are shown as themselves.
import type { Action } from "@webwiz/content";

/**
 * In the order the menu lists them (ADR-024, decision 1's table); the mouse in the
 * reach ring, then Esc (pause, the game's own key), after them.
 */
const ORDER: readonly (Action | "doubleJump" | "wallJump" | "ledge" | "slide")[] = ["left", "right", "jump", "doubleJump", "wallJump", "ledge", "drop", "sprint", "crouch", "slide", "grab", "putDown", "kick", "interact", "travel", "bag", "inspect", "cycle", "recenter", "keys"];
const ARROWS: Readonly<Record<string, string>> = { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓" };
/** Keys with a name in the locale file. */
const NAMED: Readonly<Record<string, string>> = { Space: "keySpace", Tab: "keyTab", Escape: "keyEsc", ShiftLeft: "keyShift", ShiftRight: "keyShift" };

type T = (key: string, substitution?: string) => string;

export const keyLabel = (code: string, t: T): string => {
  if (ARROWS[code]) return ARROWS[code];
  if (NAMED[code]) return t(NAMED[code]);
  const letter = /^Key([A-Z])$/.exec(code) ?? /^Digit(\d)$/.exec(code);
  return letter ? letter[1]! : code;
};

export const controlsList = (bindings: Readonly<Record<string, Action>>, t: T): [string, string][] => {
  const codes = Object.entries(bindings);
  // One label per key name: the left and right Shift are one "Shift".
  const keysOf = (action: Action) => [...new Set(codes.filter(([, a]) => a === action).map(([code]) => keyLabel(code, t)))].join(" / ");
  const rows = ORDER.map((action): [string, string] => [
    t(`control_${action}`),
    // A double jump, a wall jump and a ledge climb are jumps (ADR-025): the same keys, in the air, against a wall or hanging
    // from a ledge. A slide is the crouch key while sprinting: both keys at once.
    action === "slide"
      ? keysOf("sprint") && keysOf("crouch")
        ? `${keysOf("sprint")} + ${keysOf("crouch")}`
        : ""
      : keysOf(action === "doubleJump" || action === "wallJump" || action === "ledge" ? "jump" : action),
  ]).filter(([, keys]) => keys !== "");
  return [
    ...rows,
    [t("control_click"), t("keyClick")],
    [t("control_doubleClick"), t("keyDoubleClick")],
    [t("control_pause"), keyLabel("Escape", t)],
  ];
};

/** The line about the summon shortcut: the one assigned, or how to set one if Chrome assigned none. */
export const shortcutLine = (shortcut: string | null, t: T): string =>
  shortcut === null ? t("controlsShortcutUnknown") : shortcut === "" ? t("controlsNoShortcut") : t("controlsShortcut", shortcut);

/** The keys card's words (ADR-025): the same rows as the pause menu's Controls, and its key in the hint and title. */
export const keysCardText = (bindings: Readonly<Record<string, Action>>, t: T): { hint: string; title: string; rows: [string, string][] } => {
  const key = Object.entries(bindings).find(([, a]) => a === "keys")?.[0];
  const label = key ? keyLabel(key, t) : "";
  return { hint: t("keysHint", label), title: t("keysTitle", label), rows: controlsList(bindings, t) };
};
