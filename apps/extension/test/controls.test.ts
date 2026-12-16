import { DEFAULT_BINDINGS } from "@webwiz/content";
import { describe, expect, it } from "vitest";
import { contextHint, controlsList, keysCardText, keyLabel, shortcutLine } from "../lib/controls";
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

  it("lists every bound action with all its keys, then the mouse in the reach ring, then pause (ADR-024, decision 1)", () => {
    const rows = controlsList(DEFAULT_BINDINGS, t);
    const bound = new Set(Object.values(DEFAULT_BINDINGS));
    expect(rows).toHaveLength(bound.size + 4 + 3); // and the double jump, wall jump and ledge climb on the jump keys, and the slide (ADR-025)
    expect(rows.find(([a]) => a === t("control_sprint"))?.[1]).toBe("Shift"); // left and right Shift: one name
    expect(rows.find(([a]) => a === t("control_crouch"))?.[1]).toBe("C");
    expect(rows.find(([a]) => a === t("control_slide"))?.[1]).toBe("Shift + C");
    expect(rows.find(([a]) => a === t("control_wallJump"))?.[1]).toBe("↑ / W / Space");
    expect(rows.find(([a]) => a === t("control_ledge"))?.[1]).toBe("↑ / W / Space");
    expect(rows.find(([a]) => a === t("control_doubleJump"))?.[1]).toBe("↑ / W / Space");
    expect(rows.find(([a]) => a === t("control_recenter"))?.[1]).toBe("H");
    expect(rows.find(([a]) => a === t("control_drop"))?.[1]).toBe("↓ / S");
    expect(rows.find(([a]) => a === t("control_kick"))?.[1]).toBe("X");
    expect(rows.find(([a]) => a === t("control_putDown"))?.[1]).toBe("R");
    expect(rows.find(([a]) => a === t("control_travel"))?.[1]).toBe("V");
    expect(rows.find(([a]) => a === t("control_bag"))?.[1]).toBe("I"); // M2 S2
    expect(rows.find(([a]) => a === t("control_keys"))?.[1]).toBe("K"); // ADR-025
    expect(rows.slice(-3, -1)).toEqual([
      [t("control_click"), t("keyClick")],
      [t("control_doubleClick"), t("keyDoubleClick")],
    ]);
    expect(rows[0]).toEqual([t("control_left"), "← / A"]);
    expect(rows.find(([a]) => a === t("control_jump"))?.[1]).toBe("↑ / W / Space");
    expect(rows.at(-1)).toEqual([t("control_pause"), "Esc"]);
    for (const [action, keys] of rows) expect(action && keys).toBeTruthy();
  });

  it("localizes a single compact hint using the actual binding", () => {
    expect(contextHint("move", DEFAULT_BINDINGS, t)).toBe("A / D: move");
    expect(contextHint("kick", DEFAULT_BINDINGS, t)).toBe("X: kick");
    expect(contextHint("kick", { KeyZ: "kick" }, t)).toBe("Z: kick");
    expect(contextHint("kick", {}, t)).toBe("");
  });

  it("shows the assigned shortcut, or how to set one", () => {
    expect(shortcutLine("Ctrl+Shift+X", t)).toContain("Ctrl+Shift+X");
    expect(shortcutLine("", t)).toContain("chrome://extensions/shortcuts");
    expect(shortcutLine(null, t)).toBe(t("controlsShortcutUnknown"));
  });

  it("gives the keys card the same rows, and names K in its hint and title (ADR-025)", () => {
    const card = keysCardText(DEFAULT_BINDINGS, t);
    expect(card.rows).toEqual(controlsList(DEFAULT_BINDINGS, t));
    expect(card.hint).toBe("K: controls");
    expect(card.title).toBe("Controls (K closes)");
    expect(card.sections[0]?.title).toBe(t("keysCore"));
    expect(card.sections[0]?.rows.some(row => row[1] === "X")).toBe(true);
    expect(card.sections.flatMap(s => s.rows)).toHaveLength(card.rows.length);
    // Grouping rearranges the rows, never introduces or loses actions.
    expect(card.sections.flatMap(s => s.rows).map(r => r[0]).sort()).toEqual(card.rows.map(r => r[0]).sort());
  });
});
