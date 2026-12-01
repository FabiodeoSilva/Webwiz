import { describe, expect, it } from "vitest";
import { isDismissKey } from "../lib/input";

const el = (tag: string, attrs: Record<string, string> = {}) => ({
  tagName: tag.toUpperCase(),
  getAttribute: (name: string) => attrs[name] ?? null,
  closest: (sel: string) => (sel === "[contenteditable]" && "contenteditable" in attrs ? el(tag, attrs) : null),
});

describe("Esc dismisses the skeleton game (CLAUDE.md, F0 slice 1)", () => {
  it("dismisses on Escape", () => {
    expect(isDismissKey({ key: "Escape" }, null)).toBe(true);
    expect(isDismissKey({ key: "Escape" }, el("body") as unknown as Element)).toBe(true);
  });

  it("ignores other keys and IME composition", () => {
    expect(isDismissKey({ key: "Enter" }, null)).toBe(false);
    expect(isDismissKey({ key: "Escape", isComposing: true }, null)).toBe(false);
  });

  it.each([
    ["the search box", el("input", { type: "search" })],
    ["a textarea", el("textarea")],
    ["a select", el("select")],
    ["an editable region", el("div", { contenteditable: "true" })],
  ])("leaves Escape to %s while it has focus (Section 5.11)", (_name, active) => {
    expect(isDismissKey({ key: "Escape" }, active as unknown as Element)).toBe(false);
  });
});
