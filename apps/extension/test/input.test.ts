import { describe, expect, it } from "vitest";
import { DEFAULT_BINDINGS } from "@webwiz/content";
import { bagKeyIntent, browserOrImeKey, createKeyInput, isBagKey, isPauseKey, isTyping, nativeControlKey, typingEvent } from "../lib/input";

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

describe("physical key ownership and interruption", () => {
  it("the most recently pressed still-held physical direction wins, including aliases", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    for (const code of ["KeyA", "KeyD", "ArrowLeft"]) input.key(code, true);
    input.key("ArrowLeft", false); // D beats the older A, not the released alias
    input.key("KeyD", false);
    input.key("KeyA", false);
    expect(input.drain()).toEqual([-1, 1, -1, 1, -1, 0].map(x => ({ t: "move", x })));
  });

  it("exhausts all 576 press/release orders of the four direction keys", () => {
    const permute = (xs: string[]): string[][] => xs.length === 0 ? [[]] : xs.flatMap((x, i) => permute(xs.filter((_, j) => i !== j)).map(rest => [x, ...rest]));
    const orders = permute(["KeyA", "ArrowLeft", "KeyD", "ArrowRight"]);
    for (const downs of orders) for (const ups of orders) {
      const input = createKeyInput(DEFAULT_BINDINGS);
      const active: string[] = [];
      const expected: { t: "move"; x: number }[] = [];
      let previous = 0;
      const update = () => {
        const last = active.at(-1);
        const x = last === undefined ? 0 : last === "KeyA" || last === "ArrowLeft" ? -1 : 1;
        if (x !== previous) expected.push({ t: "move", x });
        previous = x;
      };
      for (const code of downs) { input.key(code, true); active.push(code); update(); }
      for (const code of ups) { input.key(code, false); active.splice(active.indexOf(code), 1); update(); }
      expect(input.drain()).toEqual(expected);
      expect(input.drain()).toEqual([]);
    }
  });

  it("does not claim a key-up or repeat whose initial press belonged to the page", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    for (const code of Object.keys(DEFAULT_BINDINGS)) {
      expect(input.key(code, false)).toBeNull();
      expect(input.key(code, true, true)).toBeNull();
      expect(input.owns(code)).toBe(false);
    }
    expect(input.key("constructor", true)).toBeNull();
    expect(input.drain()).toEqual([]);
  });

  it("owns a repeat of an existing key but does not reprioritize or fire it again", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    input.key("KeyA", true);
    input.key("KeyD", true);
    input.key("KeyE", true);
    input.key("KeyX", true);
    input.drain();
    expect(input.key("KeyA", true, true)).toBe("left");
    expect(input.key("KeyE", true, true)).toBe("grab");
    expect(input.key("KeyX", true, true)).toBe("kick");
    expect(input.drain()).toEqual([]);
    input.key("KeyD", false);
    expect(input.drain()).toEqual([{ t: "move", x: -1 }]);
  });

  it("drops all undelivered taps and one-shots when ownership is lost before a step", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    for (const code of ["KeyD", "Space", "KeyS", "ShiftLeft", "KeyC", "KeyE", "KeyX"]) {
      input.key(code, true);
      input.key(code, false);
    }
    input.releaseAll();
    input.releaseAll();
    expect(input.drain()).toEqual([]);
  });

  it("releases precisely the delivered state even if neutral key-ups already waited in the queue", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    const codes = ["KeyD", "Space", "KeyS", "ShiftLeft", "KeyC"];
    for (const code of codes) input.key(code, true);
    input.drain();
    for (const code of codes) input.key(code, false);
    input.key("KeyE", true);
    input.key("KeyX", true);
    input.key("KeyA", true); // never delivered
    input.releaseAll();
    input.releaseAll();
    expect(input.drain()).toEqual([
      { t: "move", x: 0 }, { t: "jump", down: false }, { t: "crouch", down: false },
      { t: "sprint", down: false }, { t: "low", down: false },
    ]);
    expect(input.drain()).toEqual([]);
  });

  it("requires a fresh down after an interruption and preserves its order after neutralization", () => {
    const input = createKeyInput(DEFAULT_BINDINGS);
    input.key("KeyD", true);
    input.drain();
    input.releaseAll();
    expect(input.key("KeyD", true, true)).toBeNull();
    expect(input.key("KeyD", false)).toBeNull();
    expect(input.key("KeyA", true)).toBe("left");
    expect(input.drain()).toEqual([{ t: "move", x: 0 }, { t: "move", x: -1 }]);
    input.key("KeyA", false);
    expect(input.drain()).toEqual([{ t: "move", x: 0 }]);
  });
});

describe("modal key intent and browser/IME shortcuts", () => {
  it("reserves ordinary Escape but none of Chrome's modified Escape keys", () => {
    expect(isPauseKey({ key: "Escape" }, null)).toBe(true);
    for (const m of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { shiftKey: true }]) {
      expect(isPauseKey({ key: "Escape", ...m }, null)).toBe(false);
    }
  });
  it("keeps modifier/IME keys off the game, but Shift remains an intentional sprint modifier", () => {
    for (const m of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { isComposing: true }, { keyCode: 229 }, { key: "Process" }]) {
      expect(browserOrImeKey(m)).toBe(true);
      expect(isBagKey({ code: "KeyI", ...m }, null, DEFAULT_BINDINGS)).toBe(false);
      expect(isPauseKey({ key: "Escape", ...m }, null)).toBe(false);
    }
    expect(browserOrImeKey({ shiftKey: true })).toBe(false);
    expect(isBagKey({ code: "KeyI", shiftKey: true }, null, DEFAULT_BINDINGS)).toBe(true);
  });
  it("recognizes modal repeats as reserved intent, without making them fresh presses", () => {
    expect(isPauseKey({ key: "Escape", repeat: true }, null)).toBe(true);
    expect(bagKeyIntent({ code: "KeyI", repeat: true }, null, DEFAULT_BINDINGS)).toBe(true);
    expect(isBagKey({ code: "KeyI", repeat: true }, null, DEFAULT_BINDINGS)).toBe(false);
    expect(isBagKey({ code: "KeyI" }, el("input") as unknown as Element, DEFAULT_BINDINGS)).toBe(false);
  });
});

// Minimal tree doubles for the DOM predicates; real open-shadow keyboard routing
// and native activation live in controls.spec.ts in Chromium.
function element(tag: string, attrs: Record<string, string> = {}, parent: Element | null = null): Element {
  const self = {
    nodeType: 1, tagName: tag.toUpperCase(), parentElement: parent,
    getAttribute: (name: string) => attrs[name] ?? null,
    closest: (sel: string): Element | null =>
      (sel === "[contenteditable]" ? "contenteditable" in attrs : tag === "button" || tag === "summary")
        ? self as unknown as Element : parent?.closest(sel) ?? null,
  };
  return self as unknown as Element;
}
describe("editing and native controls", () => {
  it("handles inherited, plaintext-only, empty, invalid, and explicit false contenteditable", () => {
    const outer = element("div", { contenteditable: "true" });
    expect(isTyping(element("span", {}, outer))).toBe(true);
    expect(isTyping(element("span", { contenteditable: "invalid" }, outer))).toBe(true);
    expect(isTyping(element("span", { contenteditable: "invalid" }))).toBe(false);
    expect(isTyping(element("span", { contenteditable: "false" }, outer))).toBe(false);
    expect(isTyping(element("div", { contenteditable: "" }))).toBe(true);
    expect(isTyping(element("div", { contenteditable: "plaintext-only" }))).toBe(true);
    expect(isTyping(element("div", { role: "textbox" }))).toBe(true);
  });
  it("sees the true editor inside an open shadow root rather than the host", () => {
    const host = element("div");
    const editor = element("input");
    expect(typingEvent({ composedPath: () => [editor, host] }, host)).toBe(true);
    expect(typingEvent({ composedPath: () => [] }, editor)).toBe(true);
    expect(typingEvent({ composedPath: () => [host] }, host)).toBe(false);
  });
  it("leaves native activation/navigation keys to the focused button or summary, not all letter keys", () => {
    for (const control of [element("button"), element("summary")]) {
      expect(nativeControlKey("Space", control)).toBe(true);
      expect(nativeControlKey("ArrowDown", control)).toBe(true);
      expect(nativeControlKey("KeyD", control)).toBe(false);
    }
    expect(nativeControlKey("Space", element("p"))).toBe(false);
  });
});
