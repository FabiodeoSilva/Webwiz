// The registry is reused conceptually on every summon. Repeatedly bind to the
// *same* target, so a stale listener would still fire on the next session.
import { describe, expect, it, vi } from "vitest";
import { createDisposables } from "../src/index.js";

describe("disposables lifecycle stress", () => {
  it("64 sessions remove every real EventTarget listener and fake clock timer, even if another cleanup throws", () => {
    vi.useFakeTimers();
    const target = new EventTarget();
    let events = 0, ticks = 0;
    try {
      for (let i = 0; i < 64; i++) {
        const d = createDisposables();
        try {
          d.listen(target, "ping", () => { events++; });
          const timer = setInterval(() => { ticks++; }, 10);
          d.add(() => clearInterval(timer));
          // A thrown cleanup must not short-circuit listener/timer cleanup.
          if (i % 4 === 0) d.add(() => { throw new Error("planted cleanup failure"); });
          target.dispatchEvent(new Event("ping"));
          vi.advanceTimersByTime(10);
          expect(events).toBe(i + 1);
          expect(ticks).toBe(i + 1);
          expect(vi.getTimerCount()).toBe(1);
          if (i % 4 === 0) expect(() => d.disposeAll()).toThrow("planted cleanup failure");
          else d.disposeAll();
          expect(d.disposed).toBe(true);
          expect(vi.getTimerCount()).toBe(0);
          target.dispatchEvent(new Event("ping"));
          vi.advanceTimersByTime(50);
          expect(events).toBe(i + 1);
          expect(ticks).toBe(i + 1);
        } finally {
          d.disposeAll();
        }
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("a late asynchronous registration after dismissal is cleaned immediately", async () => {
    vi.useFakeTimers();
    const d = createDisposables();
    const target = new EventTarget();
    const fired = vi.fn();
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => { release = resolve; }).then(() => {
      const timer = setInterval(fired, 10);
      d.add(() => clearInterval(timer));
      d.listen(target, "ping", fired);
    });
    try {
      d.disposeAll();
      release();
      await delayed;
      expect(vi.getTimerCount()).toBe(0);
      target.dispatchEvent(new Event("ping"));
      vi.advanceTimersByTime(100);
      expect(fired).not.toHaveBeenCalled();
    } finally {
      d.disposeAll();
      vi.useRealTimers();
    }
  });
});
