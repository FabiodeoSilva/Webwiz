// The toast (Section 5.2, step 3): its own host, gone after its time or on page hide.
import { Window } from "happy-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { showToast } from "../src/index.js";

let win: Window;
beforeEach(() => {
  vi.useFakeTimers();
  win = new Window({ url: "https://de.wikipedia.org/wiki/X" });
});
afterEach(() => vi.useRealTimers());

const children = () => win.document.documentElement.children.length;

describe("toast", () => {
  it("adds one host on <html>, never catching clicks, and removes it after its time", () => {
    const before = children();
    const toast = showToast(win as unknown as globalThis.Window, "ww-t1", "Hello", 4000);
    expect(children()).toBe(before + 1);
    expect(toast.host.style.pointerEvents).toBe("none");
    vi.advanceTimersByTime(3999);
    expect(children()).toBe(before + 1);
    vi.advanceTimersByTime(1);
    expect(children()).toBe(before);
  });

  it("goes on page hide, and leaves no listener behind", () => {
    const before = children();
    const remove = vi.spyOn(win, "removeEventListener");
    showToast(win as unknown as globalThis.Window, "ww-t2", "Hello", 4000);
    win.dispatchEvent(new win.Event("pagehide"));
    expect(children()).toBe(before);
    expect(remove).toHaveBeenCalledWith("pagehide", expect.any(Function));
    vi.advanceTimersByTime(5000); // the timer was cleared: nothing else happens
    expect(children()).toBe(before);
  });
});
