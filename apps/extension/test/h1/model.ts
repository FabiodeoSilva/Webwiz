// The H1 reference model (docs/plans/H1.md, "Tests"): items and places, the bag
// count, the operation records and `hw` per namespace, and the holder with its
// activation. Written from the spec in the test code: it never imports the Store's
// functions (no protocol inventory or store-ops rules, no worker code). The harness
// applies each worker step to it in the order the worker handled them, then checks
// that production storage equals it.

/** Where an item is (I1): one place each. */
export type Place = "hand" | "bag" | "rest";
export type ModelItem = { id: string; place: Place; body: Record<string, unknown> };
export type ModelStatus = "ok" | "invalid" | "full" | "stale" | "conflict" | "expired" | "gap";
export type ModelPayload =
  | { kind: "add"; item: { id: string } & Record<string, unknown>; expectedRev: number }
  | { kind: "remove"; itemId: string; expectedRev: number }
  | { kind: "take"; itemId: string; expectedRev: number }
  | { kind: "stow"; expectedRev: number }
  | { kind: "rest"; itemId: string }
  | { kind: "hand"; item: ({ id: string } & Record<string, unknown>) | null };
export type ModelHolder = { tabId: number; documentId: string; epoch: number; ns: string; activation: number; state: "starting" | "transferring" | "active" };

/** The spec's limits: 40 in the bag (R3-07), 64 records, 8 namespaces' marks. */
export const BAG = 40;
const RECORDS = 64;
const MARKS = 8;

/** Payloads are bound by content, whatever the key order (I4). */
const key = (x: unknown): string =>
  JSON.stringify(x, (_k, v: unknown) =>
    v !== null && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as object).sort(([a], [b]) => a.localeCompare(b))) : v,
  );

export type ModelReply = { status: ModelStatus; committedRev: number | null; currentRev: number };

export const createModel = () => {
  let rev = 0;
  /** Insertion order kept, though storage order is never compared. */
  let items: ModelItem[] = [];
  let records: { ns: string; seq: number; payload: string; status: ModelStatus; committedRev: number }[] = [];
  /** [namespace, highest decided seq], the most recently decided last. */
  let marks: [string, number][] = [];
  let holder: ModelHolder | null = null;
  /** Every (namespace, seq) that ever changed the items (I3). */
  const applied = new Set<string>();
  /** Every namespace ever minted: a new claim never reuses one. */
  const minted = new Set<string>();

  const outOfHand = () => items.filter((i) => i.place !== "hand").length;
  const hand = () => items.find((i) => i.place === "hand") ?? null;
  const strip = (body: Record<string, unknown>) => {
    const { held: _h, resting: _r, ...rest } = body;
    return rest;
  };
  /** A write by the worker: the revision moves on. */
  const write = (next: ModelItem[]) => {
    items = next;
    rev++;
  };

  /** What a payload does to the items; null when refused (with why). */
  const effect = (p: ModelPayload): ModelItem[] | "invalid" | "full" | "stale" => {
    if ("expectedRev" in p && p.expectedRev !== rev) return "stale";
    const has = (id: string) => items.some((i) => i.id === id);
    switch (p.kind) {
      case "add":
        if (has(p.item.id)) return "invalid";
        if (outOfHand() >= BAG) return "full";
        return [...items, { id: p.item.id, place: "bag", body: strip(p.item) }];
      case "remove":
        return has(p.itemId) ? items.filter((i) => i.id !== p.itemId) : "invalid";
      case "take": {
        const it = items.find((i) => i.id === p.itemId);
        if (!it || it.place !== "bag") return "invalid";
        return items.map((i) => (i.id === p.itemId ? { ...i, place: "hand" as const } : i.place === "hand" ? { ...i, place: "bag" as const } : i));
      }
      case "stow":
        if (!hand()) return "invalid";
        if (outOfHand() >= BAG) return "full";
        return items.map((i) => (i.place === "hand" ? { ...i, place: "bag" as const } : i));
      case "rest":
        if (hand()?.id !== p.itemId) return "invalid";
        if (outOfHand() >= BAG) return "full";
        return items.map((i) => (i.place === "hand" ? { ...i, place: "rest" as const } : i));
      case "hand":
        return putInHand(p.item);
    }
  };

  /** What's in hand as the game confirmed it: a throw (null) takes it out of the Store. */
  const putInHand = (item: ({ id: string } & Record<string, unknown>) | null): ModelItem[] | "full" => {
    const previous = hand();
    const others = items.filter((i) => i.place !== "hand" && i.id !== item?.id);
    if (item === null) return others;
    if (previous && previous.id !== item.id) {
      if (others.length >= BAG) return "full";
      others.push({ ...previous, place: "bag" });
    }
    return [...others, { id: item.id, place: "hand", body: strip(item) }];
  };

  const answer = (status: ModelStatus, committedRev: number | null): ModelReply => ({ status, committedRev, currentRev: rev });

  return {
    /**
     * A store.op, in the worker's task. `fromHolder`: the sender is the holder's
     * document, frame 0, not cached or prerendering (the harness knows who sent it).
     */
    op(ns: string, seq: number, payload: ModelPayload, fromHolder: boolean): ModelReply {
      const pk = key(payload);
      const found = records.find((r) => r.ns === ns && r.seq === seq);
      const recorded = () => (found!.payload === pk ? answer(found!.status, found!.committedRev) : answer("conflict", null));
      const current = fromHolder && holder ? holder.ns : null;
      if (ns !== current) return found ? recorded() : answer("expired", null);
      const hw = marks.find(([n]) => n === ns)?.[1] ?? 0;
      if (seq > hw + 1) return answer("gap", null);
      if (seq <= hw) return found ? recorded() : answer("expired", null);
      const result = effect(payload);
      const status: ModelStatus = typeof result === "string" ? result : "ok";
      if (typeof result !== "string") {
        const id = `${ns}#${seq}`;
        if (applied.has(id)) throw new Error(`model: ${id} applied twice`);
        applied.add(id);
        items = result;
      }
      rev++; // every decision is written: its record and mark
      records = [...records, { ns, seq, payload: pk, status, committedRev: rev }].slice(-RECORDS);
      marks = [...marks.filter(([n]) => n !== ns), [ns, seq] as [string, number]].slice(-MARKS);
      return answer(status, rev);
    },

    /** game.linkUsed from the holder: the hand as the game says (rev moves even when unchanged). */
    setHand(item: ({ id: string } & Record<string, unknown>) | null): boolean {
      const next = putInHand(item);
      if (next === "full") return false;
      write(next);
      return true;
    },

    /** Recovery (H1): an item in a hand no live game holds goes to the bag, or stays when it's full. */
    recoverHand(): "empty" | "bagged" | "kept" {
      if (!hand()) return "empty";
      if (outOfHand() >= BAG) return "kept";
      write(items.map((i) => (i.place === "hand" ? { ...i, place: "bag" as const } : i)));
      return "bagged";
    },

    /** The wizard left the page: resting items come back to the bag. */
    returnResting(): void {
      if (!items.some((i) => i.place === "rest")) return;
      write(items.map((i) => (i.place === "rest" ? { ...i, place: "bag" as const } : i)));
    },

    /**
     * A claim (H1, "Claims"): a summon always commits; a load commits only when later
     * than the holder, and the same document at the same activation is a duplicate.
     * `ns` is the namespace production minted; the model checks it's never been used.
     */
    claim(kind: "load" | "summon", tabId: number, documentId: string, activation: number, state?: ModelHolder["state"]): "commit" | "duplicate" | "superseded" {
      if (kind === "load" && holder) {
        if (holder.documentId === documentId && holder.activation === activation) return "duplicate";
        if (!(activation > holder.activation)) return "superseded";
      }
      holder = {
        tabId,
        documentId,
        epoch: (holder?.epoch ?? 0) + 1,
        ns: "",
        activation,
        state: state ?? (kind === "summon" ? "starting" : "transferring"),
      };
      return "commit";
    },
    /** Production's minted namespace for the claim just committed: never one used before. */
    learnNamespace(ns: string): void {
      if (!holder || holder.ns !== "") throw new Error("model: no fresh claim to name");
      if (minted.has(ns)) throw new Error(`model: namespace ${ns} reused`);
      minted.add(ns);
      holder.ns = ns;
    },
    setState(state: ModelHolder["state"]): void {
      if (holder) holder.state = state;
    },
    /** The game ends (dismissed, an update, the tab gone): no holder; resting items come back. */
    end(): void {
      holder = null;
    },
    /** A browser restart: session storage is gone. */
    loseSession(): void {
      holder = null;
    },
    /** For seeding: items as they'd be after earlier play. */
    seed(next: ModelItem[], at = rev): void {
      items = next;
      rev = at;
    },

    holder: () => holder,
    rev: () => rev,
    items: () => items,
    hand,
    records: () => records.map(({ payload: _p, ...r }) => r),
    marks: () => marks,
  };
};

export type Model = ReturnType<typeof createModel>;
