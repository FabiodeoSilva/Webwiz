// Ghost runs in the worker (S12): the last 3 per page, the 10 latest pages, nothing sent.
import { GHOST_PAGES_KEPT, GHOST_VERSION, packFrames, toBase64, type GhostRun } from "@webwiz/protocol";
import { describe, expect, it } from "vitest";
import { createGhosts, GHOST_RUNS_KEY } from "../lib/sw/ghosts";

const area = () => {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async (key: string) => (data.has(key) ? { [key]: structuredClone(data.get(key)) } : {}),
    set: async (items: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(items)) data.set(k, structuredClone(v));
    },
    remove: async (key: string) => {
      data.delete(key);
    },
  };
};

const run = (pageId: number, recordedAt: number, rev = 5): GhostRun => ({
  v: GHOST_VERSION,
  page: { lang: "en", pageId, rev },
  recordedAt,
  widthPx: 1280,
  blocks: [{ fp: 1, occ: 0, sec: 2, ord: 0, quote: "The toaster" }],
  frames: toBase64(packFrames([{ mode: "ground", block: 0, at: { kind: "text", offset: 1 }, facing: 1 }])),
  events: [],
});

describe("ghost runs in local storage", () => {
  it("keeps the last 3 runs of a page, newest first, across revisions", async () => {
    const g = createGhosts(area());
    for (let i = 1; i <= 4; i++) expect(await g.save(run(7, i, 5 + i))).toBe(true);
    expect((await g.list({ lang: "en", pageId: 7, rev: 99 })).map((r) => r.recordedAt)).toEqual([4, 3, 2]);
    expect(await g.list({ lang: "de", pageId: 7, rev: 99 })).toEqual([]);
  });

  it("keeps the pages recorded most recently, and survives a new worker", async () => {
    const local = area();
    const g = createGhosts(local);
    for (let p = 1; p <= GHOST_PAGES_KEPT + 2; p++) await g.save(run(p, p));
    await g.save(run(3, 100)); // page 3 recorded again: first once more
    const again = createGhosts(local);
    expect(await again.list({ lang: "en", pageId: 1, rev: 5 })).toEqual([]);
    expect(await again.list({ lang: "en", pageId: 2, rev: 5 })).toEqual([]);
    expect((await again.list({ lang: "en", pageId: 3, rev: 5 })).map((r) => r.recordedAt)).toEqual([100, 3]);
    const stored = local.data.get(GHOST_RUNS_KEY) as { pages: { pageId: number }[] };
    expect(stored.pages.map((p) => p.pageId)).toEqual([3, 12, 11, 10, 9, 8, 7, 6, 5, 4]);
  });

  it("drops a corrupt record rather than trust it", async () => {
    const local = area();
    local.data.set(GHOST_RUNS_KEY, { rev: 1, pages: [{ lang: "en", pageId: 1, runs: [{ ...run(1, 1), frames: "!!" }] }] });
    const g = createGhosts(local);
    expect(await g.list({ lang: "en", pageId: 1, rev: 5 })).toEqual([]);
    expect(local.data.has(GHOST_RUNS_KEY)).toBe(false);
  });

  it("drops version 1 runs, not migrated (M2 G1), and keeps the rest of the record", async () => {
    const local = area();
    const old = { ...run(1, 1), v: 1 };
    local.data.set(GHOST_RUNS_KEY, {
      rev: 4,
      pages: [
        { lang: "en", pageId: 1, runs: [old] },
        { lang: "en", pageId: 2, runs: [run(2, 2), { ...run(2, 1), v: 1 }] },
      ],
    });
    const g = createGhosts(local);
    expect(await g.list({ lang: "en", pageId: 1, rev: 5 })).toEqual([]);
    expect((await g.list({ lang: "en", pageId: 2, rev: 5 })).map((r) => r.recordedAt)).toEqual([2]);
    expect(await g.save(run(3, 3))).toBe(true);
    const stored = local.data.get(GHOST_RUNS_KEY) as { rev: number; pages: { pageId: number; runs: { v: number }[] }[] };
    expect(stored.rev).toBe(5);
    expect(stored.pages.map((p) => p.pageId)).toEqual([3, 2]);
    expect(stored.pages.flatMap((p) => p.runs.map((r) => r.v))).toEqual([GHOST_VERSION, GHOST_VERSION]);
  });
});
