// Gate: the default shortcut clashes with no browser default and no MediaWiki access key
// (ADR-021, decision 9; the lists and the choice are recorded in Section 3).
import { readManifest } from "./build-output.ts";

/**
 * MediaWiki's access keys (core `accesskey-*` messages plus Wikipedia's tools), as letters and
 * symbols. Chrome fires them with Alt+Shift (Alt alone on some keyboards), so any default with
 * Alt on one of these keys would steal it. Alt+Shift+W watches the page.
 */
export const MEDIAWIKI_ACCESS_KEYS = [
  ".", "+", "=", ",", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", "o", "p",
  "q", "r", "s", "t", "u", "v", "w", "x", "y", "z",
] as const;

/**
 * Browser defaults with Ctrl (Command on macOS) and Shift, Windows and Linux spelling.
 * Chrome: chrome/browser/ui/accelerator_table.cc and the Chrome Help shortcut list.
 * Edge: the Microsoft Support page "Keyboard shortcuts in Microsoft Edge".
 * Editing: redo and paste as plain text in every text field.
 */
export const BROWSER_SHORTCUTS = {
  chrome: ["A", "B", "C", "D", "G", "H", "I", "J", "L", "M", "N", "O", "P", "R", "T", "W", "Delete", "Tab", "PageUp", "PageDown", "Enter", "Minus", "Plus", "Slash", "Backspace"],
  edge: ["B", "D", "E", "G", "I", "K", "L", "M", "N", "O", "P", "R", "T", "U", "V", "W", "Y", "Delete", "Tab"],
  editing: ["V", "Z"],
} as const;

/** Problems with a `suggested_key` value such as "Ctrl+Shift+X"; empty means it's safe. */
export const shortcutProblems = (key: string | undefined): string[] => {
  if (!key) return ["commands.toggle-game has no suggested_key (ADR-021, decision 9)."];
  const parts = key.split("+");
  const main = parts.at(-1) ?? "";
  const mods = new Set(parts.slice(0, -1));
  const problems: string[] = [];
  if (mods.has("Alt") && (MEDIAWIKI_ACCESS_KEYS as readonly string[]).includes(main.toLowerCase())) {
    problems.push(`${key} uses Alt with "${main.toLowerCase()}", a MediaWiki access key.`);
  }
  if ((mods.has("Ctrl") || mods.has("Command")) && mods.has("Shift") && !mods.has("Alt")) {
    for (const [list, keys] of Object.entries(BROWSER_SHORTCUTS)) {
      if ((keys as readonly string[]).includes(main)) problems.push(`${key} is a default ${list} shortcut.`);
    }
  }
  return problems;
};

type Commands = Record<string, { suggested_key?: Record<string, string> }>;

export const checkShortcut = (): string[] => {
  const commands = readManifest()["commands"] as Commands | undefined;
  const suggested = commands?.["toggle-game"]?.suggested_key ?? {};
  if (Object.keys(suggested).length === 0) return shortcutProblems(undefined);
  return Object.entries(suggested).flatMap(([platform, key]) => shortcutProblems(key).map((p) => `${platform}: ${p}`));
};
