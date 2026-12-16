// The keys card (ADR-025, decision 1): K opens and closes it while playing; a hint says so.
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { createKeysCard, createScreenLayer } from "../src/index.js";

const setup = () => {
  const doc = new Window({ url: "https://en.wikipedia.org/wiki/X" }).document as unknown as Document;
  const screen = createScreenLayer(doc, "ww-k1");
  const card = createKeysCard(screen, {
    hint: "K: controls",
    title: "Controls (K closes)",
    rows: [
      ["Move left", "← / A"],
      ["Jump", "↑ / W / Space"],
    ],
  });
  const el = (sel: string) => screen.root.querySelector(sel) as HTMLElement;
  return { screen, card, el };
};

describe("keys card", () => {
  it("starts closed, with the hint showing", () => {
    const { card, el } = setup();
    expect(card.shown()).toBe(false);
    expect(el(".keys-card").hidden).toBe(true);
    expect(el(".keys-hint").hidden).toBe(false);
    expect(el(".keys-hint").textContent).toBe("K: controls");
  });

  it("lists every row as key, then what it does, in order", () => {
    const { el } = setup();
    const cells = [...el(".keys-card").querySelectorAll("dt, dd")].map((c) => c.textContent);
    expect(cells).toEqual(["← / A", "Move left", "↑ / W / Space", "Jump"]);
    expect(el(".keys-card h2").textContent).toBe("Controls (K closes)");
  });

  it("toggles open and closed, hiding the hint while open", () => {
    const { card, el } = setup();
    card.toggle();
    expect(card.shown()).toBe(true);
    expect(el(".keys-card").hidden).toBe(false);
    expect(el(".keys-hint").hidden).toBe(true);
    card.toggle();
    expect(card.shown()).toBe(false);
    expect(el(".keys-hint").hidden).toBe(false);
  });

  it("shows the essential, advanced and utility groups in order without duplicating rows", () => {
    const doc = new Window().document as unknown as Document;
    const screen = createScreenLayer(doc, "ww-grouped");
    const rows = [["Kick", "X"], ["Sprint", "Shift"], ["Bag", "I"]] as const;
    const card = createKeysCard(screen, { hint: "K: controls", title: "Controls", rows, sections: [
      { title: "Essential", rows: [rows[0]] }, { title: "Advanced", rows: [rows[1]] }, { title: "Utilities", rows: [rows[2]] },
    ] });
    expect([...screen.root.querySelectorAll(".keys-card h3")].map(el => el.textContent)).toEqual(["Essential", "Advanced", "Utilities"]);
    expect([...screen.root.querySelectorAll(".keys-card dt")].map(el => el.textContent)).toEqual(["X", "Shift", "I"]);
    card.destroy();
  });

  it("shows one contextual hint alongside the way to open the full card", () => {
    const { card, el } = setup();
    card.context("X: kick");
    expect(el(".keys-hint").textContent).toBe("X: kick · K: controls");
    card.toggle(); expect(el(".keys-hint").hidden).toBe(true);
    card.toggle(); card.context(null);
    expect(el(".keys-hint").textContent).toBe("K: controls");
  });

  it("never catches the pointer, and leaves nothing behind", () => {
    const { card, screen } = setup();
    const css = [...screen.root.querySelectorAll("style")].map((s) => s.textContent).join("");
    expect(css).toMatch(/\.keys-hint \{[^}]*pointer-events: none/);
    expect(css).toMatch(/\.keys-card \{[^}]*pointer-events: none/);
    card.destroy();
    expect(screen.root.querySelector(".keys-card, .keys-hint")).toBeNull();
  });
});
