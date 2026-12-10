import { describe, expect, it } from "vitest";
import type { SessionArea } from "../lib/sw/active-game";
import { createRecordQueue, MAX_RETRIES, UNCHANGED, type RecordCodec } from "../lib/sw/record-queue";

const codec: RecordCodec<number> = {
  key: "counter",
  decode: (raw) => {
    const r = raw as { rev?: unknown; n?: unknown };
    return typeof r.rev === "number" && typeof r.n === "number" ? { rev: r.rev, value: r.n } : null;
  },
  encode: ({ rev, value }) => ({ rev, n: value }),
  empty: 0,
};

/** storage.session as Chrome gives it: every call resolves on a later task, so callers interleave. */
const fakeArea = () => {
  const data = new Map<string, unknown>();
  const later = () => new Promise<void>((r) => setTimeout(r, 0));
  const hooks: { beforeSet?: () => void; afterSet?: () => void; setGate?: Promise<void> } = {};
  let sets = 0;
  const area: SessionArea = {
    get: async (key) => {
      await later();
      return data.has(key) ? { [key]: structuredClone(data.get(key)) } : {};
    },
    set: async (items) => {
      await later();
      hooks.beforeSet?.();
      await hooks.setGate;
      for (const [k, v] of Object.entries(items)) data.set(k, structuredClone(v));
      sets++;
      hooks.afterSet?.();
    },
    remove: async (key) => {
      await later();
      data.delete(key);
    },
  };
  return { area, data, hooks, sets: () => sets };
};

const inc = (n: number) => n + 1;

describe("the write queue (extension doc, Section 7.2)", () => {
  it("starts an absent record at rev 0 and raises rev on every write", async () => {
    const { area, data } = fakeArea();
    const q = createRecordQueue(area, codec);
    expect(await q.current()).toEqual({ rev: 0, value: 0 });
    expect(await q.write(inc)).toEqual({ ok: true, rev: 1, value: 1, previous: 0 });
    expect(await q.write(inc)).toMatchObject({ ok: true, rev: 2, value: 2 });
    expect(data.get("counter")).toEqual({ rev: 2, n: 2 });
  });

  it("runs concurrent writes one at a time: none is lost", async () => {
    const { area } = fakeArea();
    const q = createRecordQueue(area, codec);
    const results = await Promise.all(Array.from({ length: 20 }, () => q.write(inc)));
    expect(results.every((r) => r.ok)).toBe(true);
    expect(results.map((r) => r.ok && r.rev)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(await q.current()).toEqual({ rev: 20, value: 20 });
  });

  it("confirms nothing before storage.set has resolved", async () => {
    const { area, hooks } = fakeArea();
    const q = createRecordQueue(area, codec);
    let open!: () => void;
    hooks.setGate = new Promise<void>((r) => (open = r));
    let settled = false;
    const pending = q.write(inc).then((r) => ((settled = true), r));
    await new Promise((r) => setTimeout(r, 20));
    expect(settled).toBe(false);
    open();
    expect(await pending).toMatchObject({ ok: true, rev: 1 });
  });

  it("rejects a pinned expectedRev the record has moved past, without writing or retrying", async () => {
    const { area, sets } = fakeArea();
    const q = createRecordQueue(area, codec);
    await q.write(inc);
    await q.write(inc);
    expect(await q.write(inc, 1)).toEqual({ ok: false, reason: "stale", current: { rev: 2, value: 2 } });
    expect(sets()).toBe(2);
    expect(await q.write(inc, 2)).toMatchObject({ ok: true, rev: 3, value: 3 });
  });

  it("re-reads and re-applies when a write from outside the queue lands in between", async () => {
    const { area, data, hooks } = fakeArea();
    const q = createRecordQueue(area, codec);
    await q.write(inc); // rev 1, value 1
    let once = true;
    hooks.afterSet = () => {
      if (!once) return;
      once = false;
      data.set("counter", { rev: 7, n: 100 }); // lands right after our write: ours is gone
    };
    const seen: number[] = [];
    const res = await q.write((n) => (seen.push(n), n + 1));
    expect(seen).toEqual([1, 100]); // applied to what it read, then to the newer record
    expect(res).toMatchObject({ ok: true, rev: 8, value: 101, previous: 100 });
  });

  it(`gives up as stale after ${MAX_RETRIES} retries`, async () => {
    const { area, data, hooks } = fakeArea();
    const q = createRecordQueue(area, codec);
    let rev = 10;
    hooks.afterSet = () => data.set("counter", { rev: ++rev, n: -1 }); // every write is overwritten
    let tries = 0;
    const res = await q.write((n) => (tries++, n + 1));
    expect(tries).toBe(1 + MAX_RETRIES);
    expect(res).toMatchObject({ ok: false, reason: "stale" });
  });

  it("reads a write back as itself whatever the key order its codec decodes to (M2 S3)", async () => {
    // A codec that, like Zod, gives keys in its own order: { a, b } whatever was written.
    const ordered: RecordCodec<Record<string, number>> = {
      key: "pair",
      decode: (raw) => {
        const r = raw as { rev: number; v: { a?: number; b?: number } };
        return { rev: r.rev, value: { ...(r.v.a !== undefined ? { a: r.v.a } : {}), ...(r.v.b !== undefined ? { b: r.v.b } : {}) } };
      },
      encode: ({ rev, value }) => ({ rev, v: value }),
      empty: {},
    };
    const { area, sets } = fakeArea();
    const q = createRecordQueue(area, ordered);
    let applied = 0;
    const res = await q.write(() => {
      applied++;
      return { b: 2, a: 1 };
    });
    expect(res).toMatchObject({ ok: true, rev: 1 });
    expect(applied).toBe(1); // not re-applied to its own result
    expect(sets()).toBe(1);
  });

  it("writes nothing for an update that returns UNCHANGED", async () => {
    const { area, sets } = fakeArea();
    const q = createRecordQueue(area, codec);
    await q.write(inc);
    expect(await q.write(() => UNCHANGED)).toEqual({ ok: true, rev: 1, value: 1, previous: 1 });
    expect(sets()).toBe(1);
  });

  it("removes a corrupt record and starts again from rev 0", async () => {
    const { area, data } = fakeArea();
    data.set("counter", { rev: "x" });
    const q = createRecordQueue(area, codec);
    expect(await q.current()).toEqual({ rev: 0, value: 0 });
    expect(data.has("counter")).toBe(false);
  });

  it("a write that throws (storage failed) doesn't block the next one", async () => {
    const { area, hooks } = fakeArea();
    const q = createRecordQueue(area, codec);
    hooks.beforeSet = () => {
      hooks.beforeSet = undefined;
      throw new Error("QUOTA_BYTES quota exceeded");
    };
    await expect(q.write(inc)).rejects.toThrow("quota");
    expect(await q.write(inc)).toMatchObject({ ok: true, rev: 1 });
  });
});

