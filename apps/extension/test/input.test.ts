import { describe, expect, it } from "vitest";
import { DEFAULT_BINDINGS } from "@webwiz/content";
import { createKeyInput, heldAtGrab, isDismissKey } from "../lib/input";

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

describe("keys → commands (Section 5.11)", () => {
  const press = (input: ReturnType<typeof createKeyInput>, code: string) => input.key(code, true);
  const release = (input: ReturnType<typeof createKeyInput>, code: string) => input.key(code, false);

  it("turns key changes into commands, and nothing else", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    expect(press(input, "ArrowRight")).toBe("right");
    press(input, "ArrowRight"); // auto-repeat
    expect(press(input, "KeyX")).toBeNull(); // unbound: the page keeps it
    expect(press(input, "KeyQ")).toBe("inspect"); // targeting keys queue no sim command
    expect(press(input, "Tab")).toBe("cycle");
    expect(input.drain()).toEqual([{ t: "move", x: 1 }]);
    expect(input.drain()).toEqual([]);
    release(input, "ArrowRight");
    expect(input.drain()).toEqual([{ t: "move", x: 0 }]);
  });

  it("keeps a tap that starts and ends within one frame", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    press(input, "Space");
    release(input, "Space");
    expect(input.drain()).toEqual([
      { t: "jump", down: true },
      { t: "jump", down: false },
    ]);
  });

  it("lets the direction pressed last win, and falls back to the one still held", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    press(input, "ArrowLeft");
    press(input, "KeyD");
    release(input, "KeyD");
    release(input, "ArrowLeft");
    expect(input.drain()).toEqual([
      { t: "move", x: -1 },
      { t: "move", x: 1 },
      { t: "move", x: -1 },
      { t: "move", x: 0 },
    ]);
  });

  it("holds an action while any of its keys is down", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    press(input, "ArrowDown");
    press(input, "KeyS");
    release(input, "ArrowDown");
    expect(input.drain()).toEqual([{ t: "crouch", down: true }]);
    release(input, "KeyS");
    expect(input.drain()).toEqual([{ t: "crouch", down: false }]);
  });

  it("releases everything when the window loses focus, so no key sticks", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    press(input, "ArrowRight");
    press(input, "Space");
    input.drain();
    input.releaseAll();
    expect(input.drain()).toEqual([
      { t: "move", x: 0 },
      { t: "jump", down: false },
    ]);
  });

  it("reports recenter without making a command", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    expect(press(input, "KeyC")).toBe("recenter");
    expect(input.drain()).toEqual([]);
  });
});

describe("the keys held at a grab press (plan E)", () => {
  const idle = { x: 0 as const, jump: false, crouch: false };
  it("is the held state when the press came, not after the frame's later keys", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    input.key("ArrowDown", true);
    input.key("KeyE", true);
    input.key("ArrowDown", false);
    expect(heldAtGrab(idle, input.drain())).toEqual({ x: 0, jump: false, crouch: true });
  });
  it("is null without a press, and keeps what was held before the frame", () => {
    expect(heldAtGrab(idle, [{ t: "move", x: 1 }])).toBeNull();
    expect(heldAtGrab({ x: 1, jump: true, crouch: false }, [{ t: "grab" }])).toEqual({ x: 1, jump: true, crouch: false });
  });
});
