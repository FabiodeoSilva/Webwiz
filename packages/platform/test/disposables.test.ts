import { describe, expect, it, vi } from "vitest";
import { createDisposables } from "../src/index.js";

describe("Disposables (extension doc, Section 5.8)", () => {
  it("runs every cleanup once, newest first", () => {
    const order: string[] = [];
    const d = createDisposables();
    d.add(() => order.push("layer"));
    d.add(() => order.push("listener"));
    d.disposeAll();
    d.disposeAll();
    expect(order).toEqual(["listener", "layer"]);
  });

  it("keeps going when a cleanup throws, then reports the first error", () => {
    const d = createDisposables();
    const later = vi.fn();
    d.add(later);
    d.add(() => {
      throw new Error("boom");
    });
    expect(() => d.disposeAll()).toThrow("boom");
    expect(later).toHaveBeenCalledOnce();
  });

  it("cleans up at once anything added after disposal", () => {
    const d = createDisposables();
    d.disposeAll();
    const late = vi.fn();
    d.add(late);
    expect(late).toHaveBeenCalledOnce();
    expect(d.disposed).toBe(true);
  });

  it("removes event listeners it registered", () => {
    const target = new EventTarget();
    const handler = vi.fn();
    const d = createDisposables();
    d.listen(target, "ping", handler);
    target.dispatchEvent(new Event("ping"));
    d.disposeAll();
    target.dispatchEvent(new Event("ping"));
    expect(handler).toHaveBeenCalledOnce();
  });
});
