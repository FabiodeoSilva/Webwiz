import { DEFAULT_BINDINGS } from "@webwiz/content";
import { describe, expect, it } from "vitest";
import { controlsList, keyLabel, shortcutLine } from "../lib/controls";
import messages from "../public/_locales/en/messages.json";

const LOCALE = messages as Record<string, { message: string }>;
/** chrome.i18n.getMessage with the English file: one $SHORTCUT$-style placeholder at most. */
const t = (key: string, sub?: string): string => {
  const entry = LOCALE[key];
  if (!entry) throw new Error(`no locale string ${key}`);
  return sub === undefined ? entry.message : entry.message.replace(/\$[A-Z_]+\$/, sub);
};

describe("pause menu controls (M1 PR F)", () => {
  it("names keys: arrows, letters, and named keys from the locale file", () => {
    expect(["ArrowLeft", "KeyA", "Space", "Tab", "Escape"].map((c) => keyLabel(c, t))).toEqual(["←", "A", "Space", "Tab", "Esc"]);
  });

  it("lists every bound action with all its keys, then pause", () => {
    const rows = controlsList(DEFAULT_BINDINGS, t);
    const bound = new Set(Object.values(DEFAULT_BINDINGS));
    expect(rows).toHaveLength(bound.size + 1);
    expect(rows[0]).toEqual([t("control_left"), "← / A"]);
    expect(rows.find(([a]) => a === t("control_jump"))?.[1]).toBe("↑ / W / Space");
    expect(rows.at(-1)).toEqual([t("control_pause"), "Esc"]);
    for (const [action, keys] of rows) expect(action && keys).toBeTruthy();
  });

  it("shows the assigned shortcut, or how to set one", () => {
    expect(shortcutLine("Ctrl+Shift+X", t)).toContain("Ctrl+Shift+X");
    expect(shortcutLine("", t)).toContain("chrome://extensions/shortcuts");
    expect(shortcutLine(null, t)).toBe(t("controlsShortcutUnknown"));
  });
});
