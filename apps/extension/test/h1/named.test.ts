// H1's named tests, T1 to T22 and T24 (docs/plans/H1.md, "Tests"), each at 0 and 250 ms.
// They run in the harness, where every worker step is checked against the
// reference model (structural invariants) and every frame against I8, so each
// test asserts only what its row of the table names: storage, the records, and
// what the player sees. T23 is in packages/protocol/test/no-eval.test.ts.
import type { Item, OpPayload, OpReply } from "@webwiz/protocol";
import { describe, expect, it } from "vitest";
import { createWorld, makeItem, NO_FAULTS, type Game, type World } from "./harness";

type Stored = { rev: number; items: (Item & { resting?: boolean })[]; ops: { ns: string; seq: number; status: string; committedRev: number }[]; hw: Record<string, number> };
type Holder = { tabId: number; documentId: string; epoch: number; ns: string; activation: number; state: string };

const world = (latencyMs: number, more: Partial<Parameters<typeof createWorld>[0]> = {}): World => {
  const w = createWorld({ latencyMs, seed: 1, ...more });
  w.openTab(1);
  w.openTab(2);
  return w;
};
const summon = async (w: World, tabId: number): Promise<Game> => {
  await w.toolbar(tabId);
  await w.settle();
  await w.advance(50); // the player sees the page a moment before acting: a navigation activates later than the summon
  const g = w.liveGame(tabId);
  expect(g?.ns).toBeTruthy();
  return g!;
};
const stored = (w: World): Stored => (w.inventory() as Stored | undefined) ?? { rev: 0, items: [], ops: [], hw: {} };
const holder = (w: World): Holder | null => w.activeGame() as Holder | null;
/** Where an item is in storage: hand, bag, rest, or none. */
const where = (w: World, id: string): string => {
  const i = stored(w).items.find((x) => x.id === id);
  return !i ? "none" : i.held ? "hand" : i.resting ? "rest" : "bag";
};
const ids = (items: readonly Item[] | undefined) => (items ?? []).map((i) => i.id).sort();
/** The worker handles one store.op, as a game would send it. */
const op = async (w: World, g: Game, seq: number, payload: OpPayload, ns = g.ns!): Promise<OpReply> => {
  const r = (await w.deliver({ v: 1, t: "store.op", ns, seq, payload } as never, w.senderOf(g))) as { ok: boolean; data: OpReply };
  expect(r.ok).toBe(true);
  return r.data;
};
/** Counts the worker's writes of the inventory record from now on. */
const countWrites = (w: World) => {
  const local = w.b.api.storage.local;
  const set = local.set.bind(local);
  const counter = { n: 0 };
  local.set = async (items) => {
    if ("inventory" in items) counter.n++;
    await set(items);
  };
  return counter;
};
/** Runs tasks until `done` holds (or nothing is left). */
const until = async (w: World, done: () => boolean) => {
  while (!done()) if (!(await w.runOne())) break;
};
/** Runs the world until `p` settles: a game's promise only moves when its messages are delivered. */
const drive = async <T,>(w: World, p: Promise<T>): Promise<T> => {
  let done = false;
  void p.then(
    () => (done = true),
    () => (done = true),
  );
  await Promise.resolve();
  while (!done) if (!(await w.runOne())) break;
  if (!done) throw new Error("drive: nothing left to run, and the promise is still pending");
  return p;
};
const opReplies = (w: World) => w.replies.filter((r) => r.t === "store.op").map((r) => (r.reply as { data: OpReply }).data);

describe.each([0, 250])("H1 named tests at %i ms", (latencyMs) => {
  it("T1: an add commits, its reply is lost, the game retries: one item, the recorded status", async () => {
    const w = world(latencyMs);
    const g = await summon(w, 1);
    const writes = countWrites(w);
    w.setFaults({ ...NO_FAULTS, dropReply: 1 });
    const added = g.session.authority.addItem(makeItem("x"), stored(w).rev);
    await until(w, () => opReplies(w).length === 1);
    w.setFaults(NO_FAULTS);
    await w.settle(); // the session asks again after RECONNECT_MS
    expect(await added).toEqual({ ok: true, data: { rev: stored(w).rev } });
    const [first, retry] = opReplies(w);
    expect(retry).toMatchObject({ seq: first!.seq, status: "ok", committedRev: first!.committedRev });
    expect(writes.n).toBe(1);
    expect(stored(w).items.filter((i) => i.id === "x")).toHaveLength(1);
    expect(stored(w).ops.filter((r) => r.ns === g.ns && r.seq === 1)).toMatchObject([{ status: "ok" }]);
    expect(ids(g.session.view()?.items)).toEqual(["x"]);
  });

  it("T2: the worker stops after set resolves, before replying; the retry gets the recorded status, no second write", async () => {
    const w = world(latencyMs);
    const g = await summon(w, 1);
    const writes = countWrites(w);
    const rev = stored(w).rev;
    w.armCrash("after-set");
    const added = g.session.authority.addItem(makeItem("x"), rev);
    await w.settle();
    expect(w.stats.get("crash:after-set")).toBe(1);
    expect(await added).toEqual({ ok: true, data: { rev: rev + 1 } });
    expect(writes.n).toBe(1);
    expect(opReplies(w)).toMatchObject([{ seq: 1, status: "ok", committedRev: rev + 1 }]); // only the retry was answered
    expect(stored(w)).toMatchObject({ rev: rev + 1 });
    expect(where(w, "x")).toBe("bag");
  });

  it("T3: the worker stops before set; the retry is admitted once", async () => {
    const w = world(latencyMs);
    const g = await summon(w, 1);
    const rev = stored(w).rev;
    w.armCrash("before-set");
    const added = g.session.authority.addItem(makeItem("x"), rev);
    await w.settle();
    expect(w.stats.get("crash:before-set")).toBe(1);
    expect(await added).toEqual({ ok: true, data: { rev: rev + 1 } });
    expect(stored(w).rev).toBe(rev + 1);
    expect(stored(w).ops.filter((r) => r.ns === g.ns)).toMatchObject([{ seq: 1, status: "ok", committedRev: rev + 1 }]);
    expect(where(w, "x")).toBe("bag");
  });

  it("T4: the same operation delivered twice at once: one effect, both replies carry the same status", async () => {
    const w = world(latencyMs);
    const g = await summon(w, 1);
    const writes = countWrites(w);
    const rev = stored(w).rev;
    w.setFaults({ ...NO_FAULTS, duplicate: 1 });
    const added = g.session.authority.addItem(makeItem("x"), rev);
    await w.settle();
    expect(await added).toEqual({ ok: true, data: { rev: rev + 1 } });
    expect(opReplies(w)).toMatchObject([
      { seq: 1, status: "ok", committedRev: rev + 1 },
      { seq: 1, status: "ok", committedRev: rev + 1 },
    ]);
    expect(writes.n).toBe(1);
    expect(stored(w).items.filter((i) => i.id === "x")).toHaveLength(1);
  });

  it("T5: the same seq with a different payload: conflict, nothing changed, felt at once", async () => {
    const w = world(latencyMs);
    const g = await summon(w, 1);
    const rev = stored(w).rev;
    // Another payload took seq 1 first (a tampered or stale copy).
    expect(await op(w, g, 1, { kind: "add", item: makeItem("y"), expectedRev: rev })).toMatchObject({ status: "ok" });
    const before = structuredClone(stored(w));
    const added = g.session.authority.addItem(makeItem("x"), rev + 1);
    await w.settle();
    expect(await added).toEqual({ ok: false, error: "stale" });
    expect(opReplies(w)[1]).toMatchObject({ seq: 1, status: "conflict", committedRev: null, currentRev: rev + 1 });
    expect(stored(w)).toEqual(before);
    // Felt at once: the rejection came with the state at currentRev, shown before it was heard.
    expect(g.rejections).toEqual([{ status: "conflict", payload: { kind: "add", item: makeItem("x"), expectedRev: rev + 1 }, viewRev: rev + 1, currentRev: rev + 1 }]);
    expect(ids(g.session.view()?.items)).toEqual(["y"]);
  });

  it("T6: take X (5), stow X (6), records pruned, a duplicate of 5 arrives: expired, X stays in the bag", async () => {
    const w = world(latencyMs);
    w.seedStore([{ item: makeItem("X"), place: "bag" }]);
    const g = await summon(w, 1);
    let seq = 0;
    for (const id of ["a1", "a2", "a3", "a4"]) await op(w, g, ++seq, { kind: "add", item: makeItem(id), expectedRev: stored(w).rev });
    const take: OpPayload = { kind: "take", itemId: "X", expectedRev: stored(w).rev };
    expect(await op(w, g, ++seq, take)).toMatchObject({ seq: 5, status: "ok" });
    expect(await op(w, g, ++seq, { kind: "stow", expectedRev: stored(w).rev })).toMatchObject({ seq: 6, status: "ok" });
    for (let i = 0; i < 64; i++) await op(w, g, ++seq, { kind: "hand", item: null });
    expect(stored(w).ops.some((r) => r.ns === g.ns && r.seq <= 6)).toBe(false); // pruned
    const before = structuredClone(stored(w));
    expect(await op(w, g, 5, take)).toMatchObject({ seq: 5, status: "expired", committedRev: null });
    expect(stored(w)).toEqual(before);
    expect(where(w, "X")).toBe("bag");
  });

  it("T7: replies in reverse order, and a duplicate's reply after a newer view: the revision never drops, the view ends equal to storage", async () => {
    const w = world(latencyMs);
    const g = await summon(w, 1);
    const rev = stored(w).rev;
    // A read answered at rev, its reply overtaken by an add's at rev + 1.
    w.slowNext("inventory.get", 500);
    void g.session.authority.getInventory();
    await drive(w, g.session.authority.addItem(makeItem("x0"), rev));
    // An add whose reply is slow: the game asks again after RECONNECT_MS, the retry's
    // reply settles it, two more adds commit, and then the original's reply arrives.
    w.slowNext("store.op", 4000);
    await drive(w, g.session.authority.addItem(makeItem("x1"), rev + 1));
    await drive(w, g.session.authority.addItem(makeItem("x2"), rev + 2));
    await drive(w, g.session.authority.addItem(makeItem("x3"), rev + 3));
    await w.checkConverged();
    expect(w.stats.get("older-reply")).toBe(2); // the read's and the duplicate's: both older than the view when they came
    const frames = g.frames;
    expect(frames.every((r, i) => i === 0 || r >= frames[i - 1]!)).toBe(true); // I8, also checked on every frame
    expect(g.session.view()).toEqual({ rev: rev + 4, items: stored(w).items });
    expect(ids(g.session.view()?.items)).toEqual(["x0", "x1", "x2", "x3"]);
  });

  it("T8: A → B, then A's delayed game.ready after B claimed: refused; A's game ends; B holds", async () => {
    const w = world(latencyMs, { manualReady: true });
    await w.toolbar(1);
    const p = w.liveGame(1)!;
    await drive(w, w.ready(p)); // the page the wizard starts on: its game registers the relay
    await w.advance(50);
    w.navigate(1, "plain"); // P → A: A's claim commits, its game starts
    await until(w, () => w.games.length === 2);
    const a = w.games[1]!;
    void w.ready(a, 400 + latencyMs); // sent from A, delivered after B's claim
    await w.advance(50);
    w.navigate(1, "plain"); // A → B
    await until(w, () => w.games.length === 3);
    const b = w.games[2]!;
    void w.ready(b);
    await w.settle();
    expect(w.replies.filter((r) => r.t === "game.ready").map((r) => [r.documentId, (r.reply as { ok: boolean }).ok])).toEqual([
      [p.documentId, true],
      [b.documentId, true],
      [a.documentId, false],
    ]);
    expect(w.replies.at(-1)).toMatchObject({ t: "game.ready", documentId: a.documentId, reply: { ok: false, error: "stale" } });
    expect(holder(w)).toMatchObject({ documentId: b.documentId, state: "active" });
    expect(a.ns).toBeNull(); // A never got a namespace: it can't write
    expect(b.ns).toBe(holder(w)!.ns);
  });

  it("T9: A, cached, sends an add; A is restored: the cached add is refused, A's restore claim commits, a fresh add commits", async () => {
    const w = world(latencyMs);
    const a = await summon(w, 1);
    const oldNs = a.ns!;
    w.navigate(1, "plain");
    await w.settle();
    expect(a.frozen).toBe(true);
    const before = structuredClone(stored(w));
    expect(await op(w, a, 1, { kind: "add", item: makeItem("cached"), expectedRev: before.rev }, oldNs)).toMatchObject({ status: "expired" });
    expect(stored(w)).toEqual(before);
    const epoch = holder(w)!.epoch;
    await w.advance(50);
    w.go(1, -1);
    await w.settle();
    expect(holder(w)).toMatchObject({ documentId: a.documentId, epoch: epoch + 1, state: "active" });
    expect(a.ns).toBe(holder(w)!.ns);
    expect(a.ns).not.toBe(oldNs);
    expect(await drive(w, a.session.authority.addItem(makeItem("fresh"), stored(w).rev))).toMatchObject({ ok: true });
    expect(where(w, "fresh")).toBe("bag");
    expect(where(w, "cached")).toBe("none");
  });

  it("T10: summons in two tabs: one holder; the other shows Bring him here", async () => {
    const w = world(latencyMs);
    await w.toolbar(1);
    await w.toolbar(2);
    await w.settle();
    expect(holder(w)).toMatchObject({ tabId: 1, state: "active" });
    expect(w.liveGame(1)!.ns).toBe(holder(w)!.ns);
    expect(w.liveGame(2)).toMatchObject({ asking: true, ns: null });
    expect(w.stats.get("elsewhere")).toBe(1);
  });

  it("T11: the worker restarts between pageLoaded and game.ready: one claim, one holder", async () => {
    const w = world(latencyMs);
    await summon(w, 1);
    const epoch = holder(w)!.epoch;
    w.navigate(1, "plain");
    await until(w, () => w.replies.some((r) => r.t === "relay.pageLoaded"));
    w.restartWorker();
    await w.settle();
    const b = w.liveGame(1)!;
    expect(holder(w)).toMatchObject({ tabId: 1, documentId: b.documentId, epoch: epoch + 1, state: "active" });
    expect(b.ns).toBe(holder(w)!.ns);
    expect(w.games.filter((x) => !x.dead && !x.frozen)).toEqual([b]);
  });

  it("T12: A → B → C within 300 ms, A's add admitted before B's claim: it commits once and C shows it", async () => {
    const w = world(latencyMs);
    const a = await summon(w, 1);
    const rev = stored(w).rev;
    w.setFaults({ ...NO_FAULTS, duplicate: 1 }); // and arrives twice: never applied twice
    void a.session.authority.addItem(makeItem("x"), rev);
    w.navigate(1, "plain");
    w.setFaults(NO_FAULTS);
    await w.advance(150);
    w.navigate(1, "plain");
    await w.checkConverged();
    const c = w.liveGame(1)!;
    expect(holder(w)).toMatchObject({ documentId: c.documentId });
    expect(opReplies(w)[0]).toMatchObject({ status: "ok" });
    expect(stored(w).items.filter((i) => i.id === "x")).toHaveLength(1);
    expect(ids(c.session.view()?.items)).toEqual(["x"]);
  });

  it("T12: A → B → C within 300 ms, A's add arriving after B's claim: refused, and C never shows it", async () => {
    const w = world(latencyMs);
    const a = await summon(w, 1);
    const rev = stored(w).rev;
    const late = w.send(a, { v: 1, t: "store.op", ns: a.ns, seq: 1, payload: { kind: "add", item: makeItem("x"), expectedRev: rev } }, { delay: 200 });
    w.navigate(1, "plain");
    await w.advance(100);
    w.navigate(1, "plain");
    await w.checkConverged();
    void late;
    const c = w.liveGame(1)!;
    expect(opReplies(w)).toMatchObject([{ seq: 1, status: "expired", committedRev: null }]);
    expect(where(w, "x")).toBe("none");
    expect(ids(c.session.view()?.items)).toEqual([]);
  });

  describe.each(["dismiss", "crash", "update", "closed tab"] as const)("T13: an item in hand, then %s", (ending) => {
    it.each([
      ["room", 39, "bag", false],
      ["full", 40, "hand", true],
    ] as const)("bag with %s (%i items): the item ends in the %s", async (_room, inBag, place, kept) => {
      const w = world(latencyMs);
      w.seedStore(Array.from({ length: inBag }, (_, i) => ({ item: makeItem(`b${i}`), place: "bag" as const })));
      const g = await summon(w, 1);
      expect(await drive(w, g.session.hand(makeItem("x")))).toMatchObject({ status: "ok" });
      expect(where(w, "x")).toBe("hand");
      let next = 1;
      if (ending === "dismiss") await w.toolbar(1);
      if (ending === "crash") w.crashGame(g);
      if (ending === "update") await w.installed();
      if (ending === "closed tab") {
        w.closeTab(1);
        w.openTab(3);
        next = 3;
      }
      await w.settle();
      const again = await summon(w, next);
      expect(where(w, "x")).toBe(place);
      expect(stored(w).items).toHaveLength(inBag + 1); // nothing dropped
      expect(stored(w).items.filter((i) => !i.held)).toHaveLength(kept ? 40 : inBag + 1);
      expect(again.arrival).toMatchObject({ keptInHand: kept, held: kept ? expect.objectContaining({ id: "x" }) : null });
    });
  });

  it("T14: a claim lands between a request's arrival and its write task: refused, nothing written", async () => {
    let other: Game | null = null;
    let claimed = false;
    const w: World = world(latencyMs, {
      hooks: {
        beforeQueue: async () => {
          if (!other || claimed) return;
          claimed = true;
          // "Bring him here?" answered yes in tab 2 while tab 1's operation waits to be queued.
          await w.deliver({ v: 1, t: "game.claim", confirm: true, page: { lang: "en", pageId: 1, rev: 1 } } as never, w.senderOf(other));
        },
      },
    });
    const a = await summon(w, 1);
    await w.toolbar(2);
    await w.settle();
    other = w.liveGame(2);
    expect(other?.asking).toBe(true);
    const writes = countWrites(w);
    const before = structuredClone(stored(w));
    const reply = await op(w, a, 1, { kind: "add", item: makeItem("x"), expectedRev: before.rev });
    expect(claimed).toBe(true);
    expect(holder(w)).toMatchObject({ tabId: 2 });
    expect(reply).toMatchObject({ status: "expired", committedRev: null });
    expect(writes.n).toBe(0);
    expect(stored(w)).toEqual(before);
  });

  describe("T15: each rejection kind at the game: felt on the first frame, the item held until reconciled", () => {
    /** I9: the rejection was heard with the view already at its currentRev, and the result said so. */
    const feltAtOnce = (g: Game, status: string) => {
      const r = g.rejections.at(-1)!;
      expect(r.status).toBe(status);
      expect(r.currentRev).not.toBeNull();
      expect(r.viewRev).toBe(r.currentRev);
    };
    it("stale: an expectedRev the Store has moved past", async () => {
      const w = world(latencyMs);
      const g = await summon(w, 1);
      const rev = stored(w).rev;
      await drive(w, g.session.authority.addItem(makeItem("y"), rev));
      expect(await drive(w, g.session.authority.addItem(makeItem("x"), rev))).toEqual({ ok: false, error: "stale" });
      feltAtOnce(g, "stale");
      expect(where(w, "x")).toBe("none");
      // Reconciled by the state it came with (the rejection is recorded at rev + 2): the same item can be tried again at once.
      expect(g.session.view()!.rev).toBe(rev + 2);
      expect(await drive(w, g.session.authority.addItem(makeItem("x"), rev + 2))).toEqual({ ok: true, data: { rev: rev + 3 } });
    });
    it("invalid: taking an item that isn't in the bag", async () => {
      const w = world(latencyMs);
      const g = await summon(w, 1);
      expect(await drive(w, g.session.authority.takeItem("ghost", stored(w).rev))).toEqual({ ok: false, error: "invalid" });
      feltAtOnce(g, "invalid");
    });
    it("full: adding to a bag of 40", async () => {
      const w = world(latencyMs);
      w.seedStore(Array.from({ length: 40 }, (_, i) => ({ item: makeItem(`b${i}`), place: "bag" as const })));
      const g = await summon(w, 1);
      expect(await drive(w, g.session.authority.addItem(makeItem("x"), stored(w).rev))).toEqual({ ok: false, error: "full" });
      feltAtOnce(g, "full");
      expect(where(w, "x")).toBe("none");
    });
    it("conflict: its number taken by another payload", async () => {
      const w = world(latencyMs);
      const g = await summon(w, 1);
      const rev = stored(w).rev;
      await op(w, g, 1, { kind: "add", item: makeItem("y"), expectedRev: rev });
      expect(await drive(w, g.session.authority.addItem(makeItem("x"), rev))).toEqual({ ok: false, error: "stale" });
      feltAtOnce(g, "conflict");
    });
    // expired reaches only a game that no longer holds the session (T9, T12, T14): it is torn down, not shown a toast.
  });

  it("T16: A → B → C with B's pageLoaded handled after C's: B is superseded; C holds", async () => {
    const w = world(latencyMs);
    await summon(w, 1);
    w.navigate(1, "plain", 600 + latencyMs); // B: its relay's report is slow
    const docB = w.b.doc(1);
    await w.advance(50);
    w.navigate(1, "plain"); // C
    await w.settle();
    const c = w.liveGame(1)!;
    const reports = w.replies.filter((r) => r.t === "relay.pageLoaded");
    expect(reports.map((r) => r.documentId)).toEqual([c.documentId, docB]);
    expect(w.stats.get("claim:relay:superseded")).toBe(1);
    expect(holder(w)).toMatchObject({ documentId: c.documentId, state: "active" });
    expect(c.ns).toBe(holder(w)!.ns);
    expect(w.games.some((g) => g.documentId === docB)).toBe(false); // nothing started in B
  });

  it("T17: a duplicate pageLoaded from the holder: no new epoch or namespace", async () => {
    const w = world(latencyMs);
    await summon(w, 1);
    w.navigate(1, "plain");
    await w.settle();
    const h = holder(w)!;
    const g = w.liveGame(1)!;
    w.relayReport(1, h.documentId, h.activation);
    await w.settle();
    expect(w.stats.get("claim:relay:duplicate")).toBe(1);
    expect(holder(w)).toEqual(h);
    expect(g.ns).toBe(h.ns);
  });

  it("T18: Back to A after C, then A's original-load pageLoaded arrives late: A's restore claim commits; the late one is superseded", async () => {
    const w = world(latencyMs);
    await summon(w, 1);
    w.navigate(1, "plain"); // A
    await w.settle();
    const a = holder(w)!;
    await w.advance(50);
    w.navigate(1, "plain"); // C
    await w.settle();
    await w.advance(50);
    w.go(1, -1); // back to A, from the cache
    await w.settle();
    const restored = holder(w)!;
    expect(restored).toMatchObject({ documentId: a.documentId, epoch: a.epoch + 2, state: "active" });
    expect(restored.activation).toBeGreaterThan(a.activation);
    const superseded = w.stats.get("claim:relay:superseded") ?? 0;
    w.relayReport(1, a.documentId, a.activation); // A's first load, reported late
    await w.settle();
    expect(w.stats.get("claim:relay:superseded")).toBe(superseded + 1);
    expect(holder(w)).toEqual(restored);
    expect(w.liveGame(1)!.ns).toBe(restored.ns);
  });

  it("T19: pageLoaded from an iframe: ignored", async () => {
    const w = world(latencyMs);
    const g = await summon(w, 1);
    const h = holder(w);
    await w.deliver({ v: 1, t: "relay.pageLoaded", at: w.now() } as never, { ...w.senderOf(g, 1), documentId: "FRAME-DOC" });
    expect(holder(w)).toEqual(h);
    expect([...w.stats.keys()].filter((k) => k.startsWith("claim:"))).toEqual([]);
    expect(w.liveGame(1)).toBe(g);
  });

  it("T20: browser restart with records kept, a new summon, an old (namespace, seq) replayed: a new namespace; nothing changes", async () => {
    const w = world(latencyMs);
    const a = await summon(w, 1);
    const rev = stored(w).rev;
    const add: OpPayload = { kind: "add", item: makeItem("x"), expectedRev: rev };
    await drive(w, a.session.submit(add));
    const oldNs = a.ns!;
    await w.restartBrowser();
    const g = await summon(w, 1);
    expect(g.ns).not.toBe(oldNs);
    expect(stored(w).ops.some((r) => r.ns === oldNs)).toBe(true); // the records survived the restart
    const before = structuredClone(stored(w));
    // An operation of the old namespace that was never decided: expired, never applied.
    expect(await op(w, g, 2, { kind: "add", item: makeItem("y"), expectedRev: before.rev }, oldNs)).toMatchObject({ seq: 2, status: "expired", committedRev: null });
    // One that was decided: its recorded status, written once (the Operations table: a record still present answers).
    expect(await op(w, g, 1, add, oldNs)).toMatchObject({ seq: 1, status: "ok", committedRev: rev + 1 });
    expect(stored(w)).toEqual(before);
    expect(where(w, "y")).toBe("none");
  });

  it("T21: an add is admitted, the page navigates before set resolves: it commits; the next document shows it", async () => {
    const w = world(latencyMs);
    const a = await summon(w, 1);
    const rev = stored(w).rev;
    let firstRead: Promise<{ rev: number; items: Item[] }> | null = null;
    w.duringNextWrite(() => {
      w.navigate(1, "plain");
      // The next document reads the Store while the write is still in progress: the read waits behind it.
      firstRead = w.worker().inventory.get();
    });
    void a.session.authority.addItem(makeItem("x"), rev);
    await w.checkConverged();
    expect(firstRead).not.toBeNull();
    expect(await firstRead!).toMatchObject({ rev: rev + 1, items: [expect.objectContaining({ id: "x" })] });
    expect(a.frozen).toBe(true);
    const b = w.liveGame(1)!;
    expect(holder(w)).toMatchObject({ documentId: b.documentId });
    expect(stored(w)).toMatchObject({ rev: rev + 1 });
    expect(where(w, "x")).toBe("bag");
    expect(ids(b.session.view()?.items)).toEqual(["x"]);
  });

  it("T22: the worker doesn't answer for 2 s, then does: reconnecting, then a re-read on recovery", async () => {
    const w = world(latencyMs);
    const g = await summon(w, 1);
    w.slowNext("store.op", 60_000); // the first answer never comes in time
    const added = g.session.authority.addItem(makeItem("x"), stored(w).rev);
    const sentAt = w.now();
    await w.advance(1_999);
    expect(g.reconnects).toEqual([]);
    const readsBefore = w.replies.filter((r) => r.t === "inventory.get").length;
    await w.advance(1);
    // Shown at 2 s (the game takes no state-changing input while it shows); at 0 ms the retry's answer clears it in the same instant.
    expect(g.reconnects[0]).toBe(true);
    expect(w.now() - sentAt).toBe(2_000);
    expect(await drive(w, added)).toMatchObject({ ok: true }); // the retry, same number, answered
    await w.settle();
    expect(g.reconnects).toEqual([true, false]);
    expect(w.replies.filter((r) => r.t === "inventory.get").length).toBe(readsBefore + 1); // re-read on recovery
    expect(opReplies(w).map((r) => r.status)).toEqual(["ok", "ok"]); // the original and its retry: one effect
    expect(stored(w).items.filter((i) => i.id === "x")).toHaveLength(1);
  });

  it("T24: a namespace change with one op in flight and one queued, replies reordered: the old reply never moves the view, the queued op is never sent, the view converges (H1-C01)", async () => {
    const w = world(latencyMs);
    const a = await summon(w, 1);
    const oldNs = a.ns!;
    const rev = stored(w).rev;
    // x1 goes out and is decided, its reply held back long; x2 waits behind it.
    w.slowNext("store.op", 20_000);
    let revWhenX1Answered: number | null | undefined;
    const x1 = a.session.submit({ kind: "add", item: makeItem("x1"), expectedRev: rev });
    void x1.then(() => (revWhenX1Answered = a.session.view()?.rev ?? null));
    const x2 = a.session.submit({ kind: "add", item: makeItem("x2"), expectedRev: rev + 1 });
    await until(w, () => opReplies(w).length === 1); // the worker decided x1
    // The page goes into the cache and comes back: its restore claim mints a new namespace.
    w.navigate(1, "plain");
    await w.advance(100);
    w.slowNext("inventory.get", 30_000); // the re-read answers after the old reply: replies reordered
    w.go(1, -1);
    await until(w, () => a.ns !== oldNs);
    const viewAtChange = a.session.view()?.rev ?? null;
    expect(await drive(w, x2)).toEqual({ status: "superseded", reply: null }); // its caller rolls back
    expect(await drive(w, x1)).toMatchObject({ status: "ok" }); // its own outcome
    expect(revWhenX1Answered).toBe(viewAtChange); // and the view didn't move with it
    await w.checkConverged();
    expect(where(w, "x1")).toBe("bag");
    expect(where(w, "x2")).toBe("none"); // never sent under the new namespace (nor the old)
    expect(stored(w).ops.some((r) => r.ns === a.ns)).toBe(false);
    expect(a.session.view()).toEqual({ rev: stored(w).rev, items: stored(w).items });
  });
});
