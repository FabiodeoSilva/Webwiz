// The Store (M2 S1; extension doc, Sections 7.1 and 7.2; ADR-011): `inventory` in
// local storage holds the hand and the bag in one record, so an item lives in one
// place and every move is one write through the write queue. From SCHEMA_VERSION 3
// (H1) the record is `{ rev, items, ops, hw }`: the last decisions on the game's
// operations and each namespace's high-water mark travel in the same write as the
// state. The rules are protocol's (inventory.ts, store-ops.ts); this file only stores them.
//
// - The game's operations (H1) are decided by `decideOp` inside the queued task,
//   against the record as it stands: the decision and the state commit together.
// - Since H1c the game changes the Store only by operations. add, remove, take,
//   stow and rest below are what M2 sent before; no message reaches them, and
//   they go once H1d's harness replaces the tests that still drive them.
// - The hand as game.linkUsed carries it is written from the record as it
//   stands: the holder's grab is the authority on what's in hand.
// - Corrupt data is copied to `quarantine:<time>` and the record starts empty.
// - Saved data is migrated to SCHEMA_VERSION before the first read (and on install).
import {
  addToBag,
  decideOp,
  handOf,
  INVENTORY_KEY,
  META_KEY,
  migrateInventoryToV3,
  putInHand,
  removeItem,
  restHand,
  returnResting,
  SCHEMA_VERSION,
  stowHand,
  takeInHand,
  type InventoryChange,
  type Item,
  type Op,
  type OpReply,
  type Res,
  type StoreRecord,
} from "@webwiz/protocol";
import { InventorySchema, MetaSchema, StoreRecordSchema } from "@webwiz/protocol/schemas";
import type { SessionArea } from "./active-game";
import { createRecordQueue, QUARANTINE_PREFIX, UNCHANGED, type RecordCodec } from "./record-queue";

/** The record without its revision: the state, the operation records and the marks. */
type Stored = Omit<StoreRecord, "rev">;

const codec: RecordCodec<Stored> = {
  key: INVENTORY_KEY,
  decode: (raw) => {
    const parsed = StoreRecordSchema.safeParse(raw);
    return parsed.success ? { rev: parsed.data.rev, value: { items: parsed.data.items, ops: parsed.data.ops, hw: parsed.data.hw } } : null;
  },
  encode: ({ rev, value }) => ({ rev, items: value.items, ops: value.ops, hw: value.hw }),
  empty: { items: [], ops: [], hw: {} },
};

/** A change to the items alone: the records and marks stay as they are. */
const itemsOnly =
  (change: (items: Item[]) => Item[] | typeof UNCHANGED) =>
  (value: Stored): Stored | typeof UNCHANGED => {
    const next = change(value.items);
    return next === UNCHANGED ? UNCHANGED : { ...value, items: next };
  };

/**
 * Brings saved data to SCHEMA_VERSION. M1 kept no `meta` (version 1) and no
 * inventory, so 1 → 2 moves nothing. A `meta` newer than this build's is left
 * alone (a downgrade must not rewrite data it doesn't know); unreadable `meta` is
 * quarantined and read as 1. Returns the version the data is at afterwards.
 */
export const migrate = async (local: SessionArea, now: () => number): Promise<number> => {
  const raw = (await local.get(META_KEY))[META_KEY];
  let version = 1;
  if (raw !== undefined) {
    const parsed = MetaSchema.safeParse(raw);
    const newer = typeof raw === "object" && raw !== null && Number.isInteger((raw as { schemaVersion?: unknown }).schemaVersion) && (raw as { schemaVersion: number }).schemaVersion > SCHEMA_VERSION;
    if (newer) return (raw as { schemaVersion: number }).schemaVersion;
    if (parsed.success) version = parsed.data.schemaVersion;
    else await local.set({ [`${QUARANTINE_PREFIX}${now()}`]: { [META_KEY]: raw } });
  }
  if (version >= SCHEMA_VERSION) return version;
  // 1 → 2: the inventory starts empty; nothing to move.
  // 2 → 3 (H1): the inventory gains empty operation records and marks. Written before
  // `meta`, so a migration stopped in between finds a version-3 record and leaves it.
  const inventory = (await local.get(INVENTORY_KEY))[INVENTORY_KEY];
  const v2 = inventory === undefined ? null : InventorySchema.safeParse(inventory);
  if (v2?.success) await local.set({ [INVENTORY_KEY]: migrateInventoryToV3(v2.data) });
  await local.set({ [META_KEY]: { schemaVersion: SCHEMA_VERSION } });
  return SCHEMA_VERSION;
};

export type InventoryView = { rev: number; items: Item[] };

export const createInventory = (local: SessionArea, now: () => number) => {
  const store = createRecordQueue(local, codec, { quarantineAt: now });
  let migrated: Promise<number> | null = null;
  /** Once per worker instance, before the first read or write. A failed migration is tried again next time. */
  const ready = (): Promise<number> => {
    migrated ??= migrate(local, now).catch((e: unknown) => {
      migrated = null;
      throw e;
    });
    return migrated;
  };

  /** A request from the game: applied only at `expectedRev`. */
  const request = async (change: (items: Item[]) => InventoryChange, expectedRev: number): Promise<Res<{ rev: number }>> => {
    await ready();
    let refused: "invalid" | "full" | null = null;
    const res = await store.write(
      itemsOnly((items) => {
        refused = null; // the queue may run this again on a retry: only the last run counts
        const next = change(items);
        if (next.ok) return next.items;
        refused = next.error;
        return UNCHANGED;
      }),
      expectedRev,
    );
    if (!res.ok) return { ok: false, error: "stale" };
    return refused ? { ok: false, error: refused } : { ok: true, data: { rev: res.rev } };
  };

  return {
    ready,
    /** The record as the game sees it. */
    async get(): Promise<InventoryView> {
      await ready();
      const { rev, value } = await store.current();
      return { rev, items: value.items };
    },
    /** What's in hand now, or null. */
    async held(): Promise<Item | null> {
      await ready();
      return handOf((await store.current()).value.items);
    },
    /**
     * One of the game's operations (H1): decided in the queued task against the record
     * as it stands, with `currentNs` the holder's namespace (null with no game).
     */
    async apply(op: Op, currentNs: string | null): Promise<OpReply> {
      await ready();
      let reply: OpReply | null = null;
      const res = await store.write((value, rev) => {
        const decision = decideOp({ rev, ...value }, currentNs, op); // a retried write decides again: the last run counts
        reply = decision.reply;
        if (!decision.write) return UNCHANGED;
        const { rev: _next, ...rest } = decision.write;
        return rest;
      });
      if (!res.ok || !reply) throw new Error("inventory: stale after retries"); // only the one worker writes it
      return reply;
    },
    add: (item: Item, expectedRev: number) => request((items) => addToBag(items, item), expectedRev),
    remove: (itemId: string, expectedRev: number) => request((items) => removeItem(items, itemId), expectedRev),
    take: (itemId: string, expectedRev: number) => request((items) => takeInHand(items, itemId), expectedRev),
    stow: (expectedRev: number) => request(stowHand, expectedRev),
    /** The hand left resting on the page (M2 S3): a hand write, at whatever rev the record has. */
    async rest(itemId: string): Promise<Res<{ rev: number }>> {
      await ready();
      let refused: "invalid" | "full" | null = null;
      const res = await store.write(
        itemsOnly((items) => {
          refused = null; // only the last run of a retried update counts
          const next = restHand(items, itemId);
          if (next.ok) return next.items;
          refused = next.error;
          return UNCHANGED;
        }),
      );
      if (!res.ok) return { ok: false, error: "stale" };
      return refused ? { ok: false, error: refused } : { ok: true, data: { rev: res.rev } };
    },
    /**
     * Recovery (H1, "Recovery"; M2 N2): an item in a hand no live game holds goes into
     * the bag. With the bag full it stays in hand, still kept, and the next game
     * starts holding it ("kept"). Nothing is dropped, and the bag never grows past
     * its limit. The caller decides there is no live holder (an update, a browser
     * start, a summon or a takeover with no game running).
     */
    async recoverHand(): Promise<"empty" | "bagged" | "kept"> {
      await ready();
      let outcome: "empty" | "bagged" | "kept" = "empty";
      const res = await store.write(
        itemsOnly((items) => {
          outcome = "empty";
          if (!handOf(items)) return UNCHANGED;
          const next = stowHand(items);
          outcome = next.ok ? "bagged" : "kept";
          return next.ok ? next.items : UNCHANGED;
        }),
      );
      if (!res.ok) throw new Error("inventory: stale after retries"); // only the one worker writes it
      return outcome;
    },
    /** The wizard left the page (a game started anywhere, or ended): what rested there is back in the bag. */
    async returnResting(): Promise<void> {
      await ready();
      const res = await store.write(itemsOnly((items) => (items.some((i) => i.resting) ? returnResting(items) : UNCHANGED)));
      if (!res.ok) throw new Error("inventory: stale after retries"); // only the one worker writes it
    },
    /**
     * What the game confirmed is in hand (null: thrown or put down). Returns what
     * was in hand before, or "full" when a different item was in hand and the bag
     * had no room for it (the hand is then left as it was).
     */
    async setHand(item: Item | null): Promise<{ ok: true; previous: Item | null } | { ok: false; error: "full" | "stale" }> {
      await ready();
      let previous: Item | null = null;
      let full = false;
      const res = await store.write(
        itemsOnly((items) => {
          full = false; // only the last run of a retried update counts
          previous = handOf(items);
          const next = putInHand(items, item);
          if (next.ok) return next.items;
          full = true;
          return UNCHANGED;
        }),
      );
      if (!res.ok) return { ok: false, error: "stale" };
      return full ? { ok: false, error: "full" } : { ok: true, previous };
    },
  };
};
export type InventoryStore = ReturnType<typeof createInventory>;
