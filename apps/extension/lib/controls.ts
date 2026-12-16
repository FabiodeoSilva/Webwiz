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

type ControlId = Action | "doubleJump" | "wallJump" | "ledge" | "slide" | "click" | "doubleClick" | "pause";
type ControlRow = { action: ControlId; row: [string, string] };

const controlRows = (bindings: Readonly<Record<string, Action>>, t: T): ControlRow[] => {
  const codes = Object.entries(bindings);
  // One label per key name: the left and right Shift are one "Shift".
  const keysOf = (action: Action) => [...new Set(codes.filter(([, a]) => a === action).map(([code]) => keyLabel(code, t)))].join(" / ");
  const rows = ORDER.map((action): ControlRow => ({ action, row: [
    t(`control_${action}`),
    // A double jump, a wall jump and a ledge climb are jumps (ADR-025): the same keys, in the air, against a wall or hanging
    // from a ledge. A slide is the crouch key while sprinting: both keys at once.
    action === "slide"
      ? keysOf("sprint") && keysOf("crouch")
        ? `${keysOf("sprint")} + ${keysOf("crouch")}`
        : ""
      : keysOf(action === "doubleJump" || action === "wallJump" || action === "ledge" ? "jump" : action),
  ] })).filter(({ row: [, keys] }) => keys !== "");
  return [
    ...rows,
    { action: "click", row: [t("control_click"), t("keyClick")] },
    { action: "doubleClick", row: [t("control_doubleClick"), t("keyDoubleClick")] },
    { action: "pause", row: [t("control_pause"), keyLabel("Escape", t)] },
  ];
};

export const controlsList = (bindings: Readonly<Record<string, Action>>, t: T): [string, string][] => controlRows(bindings, t).map(({ row }) => row);

/** The line about the summon shortcut: the one assigned, or how to set one if Chrome assigned none. */
export const shortcutLine = (shortcut: string | null, t: T): string =>
  shortcut === null ? t("controlsShortcutUnknown") : shortcut === "" ? t("controlsNoShortcut") : t("controlsShortcut", shortcut);

/** The keys card's words (ADR-025): the same rows as the pause menu's Controls, and its key in the hint and title. */
export const keysCardText = (bindings: Readonly<Record<string, Action>>, t: T): { hint: string; title: string; rows: [string, string][]; sections: { title: string; rows: [string, string][] }[] } => {
  const key = Object.entries(bindings).find(([, a]) => a === "keys")?.[0];
  const label = key ? keyLabel(key, t) : "";
  const rows = controlRows(bindings, t);
  const essential: readonly ControlId[] = ["left", "right", "jump", "drop", "kick", "grab", "interact"];
  const advanced: readonly ControlId[] = ["doubleJump", "wallJump", "ledge", "sprint", "crouch", "slide", "putDown", "travel", "click", "doubleClick"];
  const sections = [
    { title: t("keysCore"), rows: rows.filter(r => essential.includes(r.action)).map(r => r.row) },
    { title: t("keysAdvanced"), rows: rows.filter(r => advanced.includes(r.action)).map(r => r.row) },
    { title: t("keysUtility"), rows: rows.filter(r => !essential.includes(r.action) && !advanced.includes(r.action)).map(r => r.row) },
  ].filter(s => s.rows.length > 0);
  return { hint: t("keysHint", label), title: t("keysTitle", label), rows: rows.map(r => r.row), sections };
};

export type ContextHint = "move" | "jump" | "kick" | "grab" | "throw" | "link";
/** Prefer ordinary letter keys for compact hints, fall back to the actual binding. */
export const contextHint = (kind: ContextHint, bindings: Readonly<Record<string, Action>>, t: T): string => {
  const keys = (action: Action) => {
    const codes = Object.keys(bindings).filter(code => bindings[code] === action);
    const code = codes.find(c => /^Key[A-Z]$/.test(c)) ?? codes[0];
    return code ? keyLabel(code, t) : "";
  };
  const value = kind === "move" ? [keys("left"), keys("right")].filter(Boolean).join(" / ")
    : keys(kind === "throw" ? "grab" : kind === "link" ? "interact" : kind);
  return value ? t(`hint_${kind}`, value) : "";
};
