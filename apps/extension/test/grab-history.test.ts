import { describe, expect, it } from "vitest";
import { createGrabHistory, GRAB_HISTORY_CAPACITY } from "../lib/grab-history";

describe("bounded grab diagnostics", () => {
  it("preserves ordered records on the first wrap and reports total and dropped counts", () => {
    const history = createGrabHistory(3);
    for (let n = 0; n < 5; n++) {
      const r = history.begin(`l:p${n}`, "word", n);
      r.answeredAt = n + 2;
      r.granted = n % 2 === 0;
      if (n === 2) expect(history.snapshot().grabs.map(x => x.obj)).toEqual(["l:p0", "l:p1", "l:p2"]);
    }
    expect(history.snapshot()).toEqual({
      grabs: [
        { obj: "l:p2", kind: "word", requestedAt: 2, answeredAt: 4, granted: true },
        { obj: "l:p3", kind: "word", requestedAt: 3, answeredAt: 5, granted: false },
        { obj: "l:p4", kind: "word", requestedAt: 4, answeredAt: 6, granted: true },
      ], grabTotal: 5, grabsDropped: 2,
    });
  });
  it("late replies write their own record even after its slot is reused", () => {
    const h = createGrabHistory(1);
    const old = h.begin("l:p1", "word", 0);
    const fresh = h.begin("l:p2", "heading", 1);
    old.answeredAt = 10; old.granted = true;
    expect(h.snapshot().grabs).toEqual([{ obj: "l:p2", kind: "heading", requestedAt: 1, answeredAt: null, granted: null }]);
    fresh.answeredAt = 11; fresh.granted = false;
    expect(h.snapshot().grabs[0]?.granted).toBe(false);
  });
  it("returns detached snapshots rather than live records", () => {
    const h = createGrabHistory(2);
    const r = h.begin("l:p1", "word", 0);
    const first = h.snapshot();
    r.answeredAt = 2; r.granted = true;
    expect(first.grabs[0]?.answeredAt).toBeNull();
    first.grabs[0]!.kind = "counterfeit";
    expect(h.snapshot().grabs[0]?.kind).toBe("word");
  });
  it("100,000 attempts keep exactly the capped diagnostic window and all cumulative counts", () => {
    const h = createGrabHistory();
    const total = 100_000;
    for (let n = 0; n < total; n++) {
      const r = h.begin(`l:p${n}`, "word", n);
      r.answeredAt = n + 250; r.granted = n % 7 !== 0;
    }
    const out = h.snapshot();
    expect(out.grabTotal).toBe(total);
    expect(out.grabsDropped).toBe(total - GRAB_HISTORY_CAPACITY);
    expect(out.grabs).toHaveLength(GRAB_HISTORY_CAPACITY);
    for (const [i, record] of out.grabs.entries()) {
      const n = total - GRAB_HISTORY_CAPACITY + i;
      expect(record).toEqual({ obj: `l:p${n}`, kind: "word", requestedAt: n, answeredAt: n + 250, granted: n % 7 !== 0 });
    }
  });
  it("rejects invalid capacities instead of silently growing", () => {
    for (const size of [0, -1, 0.1, NaN, Infinity]) expect(() => createGrabHistory(size)).toThrow();
  });
});
