// The Store's operations (H1 spec, "Operations"). The game numbers its
// state-changing operations 1, 2, 3… within a namespace (one per claim, minted by
// the worker) and keeps one in flight. An operation's place in that sequence
// decides whether it may run (R3-01): only `hw + 1` in the current namespace is
// admitted. Every decision, rejections included, is recorded and advances `hw` in
// the same write as the state, so a retry always gets the same answer, and a
// pruned record can never let an operation run twice. Replies carry the revision
// the operation committed at and the state at the current one (R3-05).
//
// Pure functions: the worker runs decideOp inside its queued task, and writes
// `write` (when not null) as the one `inventory` record.
import { hash53 } from "./hash.js";
import {
  addToBag,
  putInHand,
  removeItem,
  restHand,
  stowHand,
  takeInHand,
  type InventoryChange,
} from "./inventory.js";
import type { Item } from "./schemas/saved.js";

/** The last records kept, across namespaces. */
export const MAX_OP_RECORDS = 64;
/** The namespaces whose high-water mark is kept, the most recent decided last. */
export const MAX_HW_NAMESPACES = 8;

/** What the game asks of the Store. `expectedRev` ties each to the state it was computed from. */
export type OpPayload =
  | { kind: "add"; item: Item; expectedRev: number }
  | { kind: "remove"; itemId: string; expectedRev: number }
  | { kind: "take"; itemId: string; expectedRev: number }
  | { kind: "stow"; expectedRev: number }
  /** The item in hand left resting on the page (M2 S3). */
  | { kind: "rest"; itemId: string }
  /** What the game confirmed is in hand: a grab, or null after a throw or put down (game.held, game.linkUsed). */
  | { kind: "hand"; item: Item | null };

export type Op = { ns: string; seq: number; payload: OpPayload };

/** A decision that is recorded. */
export type DecidedStatus = "ok" | "invalid" | "full" | "stale";
/** Answers that write nothing: a changed payload, a forgotten or foreign operation, one out of order. */
export type OpStatus = DecidedStatus | "conflict" | "expired" | "gap";

export type OpRecord = { ns: string; seq: number; payloadHash: number; status: DecidedStatus; committedRev: number };

/** The `inventory` record in local storage from SCHEMA_VERSION 3. */
export type StoreRecord = { rev: number; items: Item[]; ops: OpRecord[]; hw: Record<string, number> };

export type OpReply = {
  seq: number;
  status: OpStatus;
  /** The revision the decision was written at; null when there's no record of it. */
  committedRev: number | null;
  currentRev: number;
  /** The state at currentRev, never a historical one. */
  state: { rev: number; items: Item[] };
};

export type OpDecision = { write: StoreRecord | null; reply: OpReply };

/** JSON with every object's keys sorted. */
const canonical = (x: unknown): string =>
  JSON.stringify(x, (_k, v: unknown) =>
    v !== null && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );

/** Binds a sequence number to its payload (I4): the same content hashes the same, whatever the key order. */
export const payloadHash = (payload: OpPayload): number => hash53(canonical(payload));

const applyPayload = (record: StoreRecord, p: OpPayload): InventoryChange | { ok: false; error: "stale" } => {
  if ("expectedRev" in p && p.expectedRev !== record.rev) return { ok: false, error: "stale" };
  switch (p.kind) {
    case "add":
      return addToBag(record.items, p.item);
    case "remove":
      return removeItem(record.items, p.itemId);
    case "take":
      return takeInHand(record.items, p.itemId);
    case "stow":
      return stowHand(record.items);
    case "rest":
      return restHand(record.items, p.itemId);
    case "hand":
      return putInHand(record.items, p.item);
  }
};

/** `ns` moved to last, so the namespaces kept are the most recently decided. */
const advance = (hw: Record<string, number>, ns: string, seq: number): Record<string, number> => {
  const rest = Object.entries(hw).filter(([k]) => k !== ns);
  return Object.fromEntries([...rest, [ns, seq] as const].slice(-MAX_HW_NAMESPACES));
};

const answer = (record: StoreRecord, seq: number, status: OpStatus, committedRev: number | null): OpDecision => ({
  write: null,
  reply: { seq, status, committedRev, currentRev: record.rev, state: { rev: record.rev, items: record.items } },
});

/**
 * Decides an operation against the record as it stands, in the worker's queued task.
 * `currentNs` is the holder's namespace (activeGame.ns), or null with no game.
 */
export const decideOp = (record: StoreRecord, currentNs: string | null, op: Op): OpDecision => {
  const hash = payloadHash(op.payload);
  const found = record.ops.find((r) => r.ns === op.ns && r.seq === op.seq);
  const recorded = (): OpDecision =>
    found!.payloadHash === hash ? answer(record, op.seq, found!.status, found!.committedRev) : answer(record, op.seq, "conflict", null);

  // Another namespace (or none) is never admitted: a surviving record answers its retry.
  if (op.ns !== currentNs) return found ? recorded() : answer(record, op.seq, "expired", null);

  const hw = record.hw[op.ns] ?? 0;
  if (op.seq > hw + 1) return answer(record, op.seq, "gap", null);
  if (op.seq <= hw) return found ? recorded() : answer(record, op.seq, "expired", null); // pruned: never applied

  const change = applyPayload(record, op.payload);
  const rev = record.rev + 1;
  const status: DecidedStatus = change.ok ? "ok" : change.error;
  const items = change.ok ? change.items : record.items;
  const write: StoreRecord = {
    rev,
    items,
    ops: [...record.ops, { ns: op.ns, seq: op.seq, payloadHash: hash, status, committedRev: rev }].slice(-MAX_OP_RECORDS),
    hw: advance(record.hw, op.ns, op.seq),
  };
  return { write, reply: { seq: op.seq, status, committedRev: rev, currentRev: rev, state: { rev, items } } };
};

/** SCHEMA_VERSION 2 → 3: the record gains empty operation records and marks. */
export const migrateInventoryToV3 = (v2: { rev: number; items: Item[] }): StoreRecord => ({ rev: v2.rev, items: v2.items, ops: [], hw: {} });
