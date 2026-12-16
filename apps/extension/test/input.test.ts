import { describe, expect, it } from "vitest";
import { DEFAULT_BINDINGS } from "@webwiz/content";
import { createKeyInput, isPauseKey } from "../lib/input";

const el = (tag: string, attrs: Record<string, string> = {}) => ({
  tagName: tag.toUpperCase(),
  getAttribute: (name: string) => attrs[name] ?? null,
  closest: (sel: string) => (sel === "[contenteditable]" && "contenteditable" in attrs ? el(tag, attrs) : null),
});

describe("Esc pauses the game and resumes it (M1 PR F)", () => {
  it("pauses on Escape", () => {
    expect(isPauseKey({ key: "Escape" }, null)).toBe(true);
    expect(isPauseKey({ key: "Escape" }, el("body") as unknown as Element)).toBe(true);
  });

  it("ignores other keys and IME composition", () => {
    expect(isPauseKey({ key: "Enter" }, null)).toBe(false);
    expect(isPauseKey({ key: "Escape", isComposing: true }, null)).toBe(false);
  });

  it.each([
    ["the search box", el("input", { type: "search" })],
    ["a textarea", el("textarea")],
    ["a select", el("select")],
    ["an editable region", el("div", { contenteditable: "true" })],
  ])("leaves Escape to %s while it has focus (Section 5.11)", (_name, active) => {
    expect(isPauseKey({ key: "Escape" }, active as unknown as Element)).toBe(false);
  });
});

describe("keys → commands (Section 5.11)", () => {
  const press = (input: ReturnType<typeof createKeyInput>, code: string) => input.key(code, true);
  const release = (input: ReturnType<typeof createKeyInput>, code: string) => input.key(code, false);

  it("turns key changes into commands, and nothing else", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    expect(press(input, "ArrowRight")).toBe("right");
    press(input, "ArrowRight"); // auto-repeat
    expect(press(input, "KeyZ")).toBeNull(); // unbound: the page keeps it
    expect(press(input, "KeyQ")).toBe("inspect"); // targeting keys queue no sim command
    expect(press(input, "KeyT")).toBe("cycle");
    expect(press(input, "Tab")).toBeNull(); // the page's: it moves focus as it always does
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
    expect(press(input, "KeyH")).toBe("recenter");
    expect(input.drain()).toEqual([]);
  });
});

describe("one key, one meaning (ADR-024, decision 1)", () => {
  const press = (input: ReturnType<typeof createKeyInput>, code: string) => input.key(code, true);
  it("queues one kick per X press and drops a queued kick when focus is lost", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    expect(press(input, "KeyX")).toBe("kick");
    press(input, "KeyX");
    expect(input.drain()).toEqual([{ t: "kick" }]);
    input.key("KeyX", false);
    press(input, "KeyX");
    input.releaseAll();
    expect(input.drain()).toEqual([]);
  });

  it("navigation clears X without losing movement commands", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    press(input, "KeyD"); press(input, "KeyX");
    input.clearKick();
    expect(input.drain()).toEqual([{ t: "move", x: 1 }]);
  });

  it("makes a grab command for E, and none for R, V or F (handled outside the sim)", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    expect(press(input, "KeyE")).toBe("grab");
    expect(input.drain()).toEqual([{ t: "grab" }]);
    expect(press(input, "KeyR")).toBe("putDown");
    expect(press(input, "KeyV")).toBe("travel");
    expect(press(input, "KeyF")).toBe("interact");
    expect(input.drain()).toEqual([]);
  });
  it("makes S drop only: no combo with E", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    input.key("KeyS", true);
    input.key("KeyE", true);
    expect(input.drain()).toEqual([{ t: "crouch", down: true }, { t: "grab" }]);
  });
});

describe("sprint and crouch keys (ADR-025, B4)", () => {
  it("Shift (either) and C become held sprint and low commands; both Shifts are one sprint", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    expect(input.key("ShiftLeft", true)).toBe("sprint");
    expect(input.key("KeyC", true)).toBe("crouch");
    expect(input.drain()).toEqual([{ t: "sprint", down: true }, { t: "low", down: true }]);
    input.key("ShiftRight", true);
    input.key("ShiftLeft", false);
    expect(input.drain()).toEqual([]); // the other Shift still holds the sprint
    input.key("ShiftRight", false);
    input.key("KeyC", false);
    expect(input.drain()).toEqual([{ t: "sprint", down: false }, { t: "low", down: false }]);
  });
});
