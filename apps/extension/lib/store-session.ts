// The game's side of the Store's operations (docs/plans/H1.md, "Operations" and the
// visual and convergence invariants). The worker decides; this keeps the game honest
// about what it asked and what it saw:
//
// - Operations are numbered 1, 2, 3… in the namespace game.ready handed out, and at
//   most one is in flight; the rest wait here. A retry repeats the same number and
//   payload, so the worker answers it from its record instead of running it again.
// - The view's revision never goes down (I8): a state is applied only when it's newer
//   than the one shown, whichever reply or read brings it.
// - A rejection is felt at once (I9): `rejected` fires when it arrives, and the items
//   it names take no new operation until a state at or above its revision is shown.
// - No answer for 2 s shows "reconnecting" (I11) and asks again; the first answer
//   ends it, and the view is read again.
// - A new namespace ends everything pending from the old one (H1-C01): waiting
//   operations resolve `superseded` and are never sent; the one in flight is orphaned:
//   its late reply resolves only its own outcome, never moves the view, and it isn't
//   asked again; then the view is read.
// - `internal` (handling failed, written or not) is no answer: the same number and
//   payload are asked again, STORE_TRIES in all, with back-off; the worker answers a
//   recorded one from its record, so it can't apply twice. Past that, or on any `gap`,
//   the session suspends (sends nothing) and asks the game for a fresh claim; the new
//   namespace reads the Store. `invalid` (the message failed the schema) is final, and
//   its number was never used, so the next operation takes it (R1).
// - `dispose` settles every caller once, as `cancelled`: in flight (commit unknown) and
//   waiting (never sent); `idle()` resolves `cancelled` after it. Nothing sends after.
//
// Pure TypeScript with injected timers, so Node tests can drive every interleaving.
import { isInventory, isOpReply, isRes, type Inventory, type Item, type OpPayload, type OpReply, type OpStatus, type Res, type SaveAuthority } from "@webwiz/protocol";

/** How long without an answer before the game shows "reconnecting" and asks again (I11). */
export const RECONNECT_MS = 2000;
/** Wait before asking again after a send that failed outright (the worker restarting). */
export const RETRY_MS = 250;
/** Tries in all for an operation the worker failed to handle (`internal`), the first included (R1). */
export const STORE_TRIES = 3;

export type Timers = { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(id: unknown): void };

export type SessionEvents = {
  /** A newer state: the view moves to it. */
  state?(view: Inventory): void;
  /** A rejection arrived (any status but ok), or the operation was superseded unsent. */
  rejected?(status: OpStatus | "superseded", payload: OpPayload): void;
  /** True after RECONNECT_MS without an answer; false at the first answer after that. */
  reconnecting?(on: boolean): void;
  /**
   * The namespace can't take more operations (STORE_TRIES failures, or a `gap`): nothing
   * is sent until the game renews its claim and calls setNamespace (R1).
   */
  suspended?(): void;
};

/**
 * What an operation came to: the worker's reply; `locked` (refused here: its item waits
 * for reconciliation); `superseded` (the namespace changed before it was sent); or
 * `cancelled` (the session was disposed: sent with its commit unknown, or never sent).
 */
export type Outcome = { status: OpStatus | "locked" | "superseded" | "cancelled"; reply: OpReply | null };

type Pending = { payload: OpPayload; ns: string; seq: number; done: (o: Outcome) => void; timer: unknown; orphan?: boolean; tries: number };

/** The item ids an operation acts on: the ones a rejection holds. */
const itemsOf = (p: OpPayload): string[] => {
  switch (p.kind) {
    case "add":
      return [p.item.id];
    case "remove":
    case "take":
    case "rest":
      return [p.itemId];
    case "hand":
      return p.item ? [p.item.id] : [];
    case "stow":
      return [];
  }
};

export const createStoreSession = (ask: (request: unknown) => Promise<unknown>, timers: Timers, events: SessionEvents = {}) => {
  let ns: string | null = null;
  let seq = 0;
  let view: Inventory | null = null;
  const waiting: Omit<Pending, "ns" | "seq" | "timer" | "tries">[] = [];
  let inFlight: Pending | null = null;
  /** Sent under a namespace that's gone, waiting for their replies (H1-C01). */
  const orphans = new Set<Pending>();
  /** Item id → the revision the view must reach before it takes a new operation (I9). */
  const holds = new Map<string, number>();
  let reconnecting = false;
  let disposed = false;
  let suspended = false;
  const idlers: ((how: "idle" | "cancelled") => void)[] = [];

  /** Applies a state only if it's newer than the view (I8); releases the holds it satisfies. */
  const apply = (state: Inventory): void => {
    if (view !== null && state.rev <= view.rev) return;
    view = state;
    for (const [id, rev] of holds) if (state.rev >= rev) holds.delete(id);
    events.state?.(state);
  };

  const setReconnecting = (on: boolean): void => {
    if (reconnecting === on) return;
    reconnecting = on;
    events.reconnecting?.(on);
    if (!on) void read(); // recovered: read the Store again
  };

  const send = (p: Pending): void => {
    timers.clearTimeout(p.timer);
    // No answer in time: say so, and ask again with the same number and payload.
    p.timer = timers.setTimeout(() => {
      if (inFlight !== p || disposed) return;
      setReconnecting(true);
      send(p);
    }, RECONNECT_MS);
    void ask({ v: 1, t: "store.op", ns: p.ns, seq: p.seq, payload: p.payload }).then((raw) => {
      if (p.orphan) {
        // From a namespace that's gone: only its own outcome, never the view (H1-C01).
        if (!disposed) finish(p, isRes(raw, isOpReply) && raw.ok ? { status: raw.data.status, reply: raw.data } : { status: "superseded", reply: null });
        return;
      }
      if (inFlight !== p || disposed) return; // answered already, by an earlier or later copy
      if (isRes(raw, isOpReply)) {
        if (raw.ok) {
          // A gap: the worker expects an earlier number, and no read fills it. Suspend.
          if (raw.data.status === "gap") suspended = true;
          settle(p, { status: raw.data.status, reply: raw.data });
          if (raw.data.status === "gap") events.suspended?.();
          return;
        }
        if (raw.error === "internal") {
          // Handling failed, before or after the write: no answer. The same number and
          // payload again, with back-off; past STORE_TRIES, suspend for a fresh claim.
          p.tries++;
          if (p.tries < STORE_TRIES) {
            timers.clearTimeout(p.timer);
            p.timer = timers.setTimeout(() => {
              if (inFlight === p && !disposed) send(p);
            }, RETRY_MS * 2 ** (p.tries - 1));
            return;
          }
          suspended = true;
          settle(p, { status: "expired", reply: null }); // commit unknown: the fresh claim's read says
          events.suspended?.();
          return;
        }
        // The message failed the schema: never decided, so its number is free again.
        // A rejection, final; its items wait for a read, not for a revision nobody named.
        seq = p.seq - 1;
        settle(p, { status: "invalid", reply: null });
        void read().finally(() => {
          for (const id of itemsOf(p.payload)) if (holds.get(id) === Infinity) holds.delete(id);
        });
        return;
      }
      // No answer at all (the worker was restarting): ask again shortly.
      timers.clearTimeout(p.timer);
      p.timer = timers.setTimeout(() => {
        if (inFlight === p && !disposed) send(p);
      }, RETRY_MS);
    });
  };

  /** An orphan's outcome, once: its caller hears it; nothing else moves. */
  const finish = (p: Pending, outcome: Outcome): void => {
    timers.clearTimeout(p.timer);
    orphans.delete(p);
    const done = p.done;
    p.done = () => {};
    done(outcome);
  };

  const settle = (p: Pending, outcome: Outcome): void => {
    timers.clearTimeout(p.timer);
    inFlight = null;
    setReconnecting(false);
    if (outcome.reply) apply(outcome.reply.state);
    if (outcome.status !== "ok") {
      const until = outcome.reply?.currentRev ?? Infinity;
      for (const id of itemsOf(p.payload)) if (view === null || view.rev < until) holds.set(id, until);
      events.rejected?.(outcome.status as OpStatus | "superseded", p.payload);
    }
    p.done(outcome);
    pump();
  };

  const pump = (): void => {
    if (disposed || inFlight || ns === null || suspended) return;
    const next = waiting.shift();
    if (!next) {
      for (const idle of idlers.splice(0)) idle("idle");
      return;
    }
    inFlight = { ...next, ns, seq: ++seq, timer: undefined, tries: 0 };
    send(inFlight);
  };

  /** Reads the Store; the answer moves the view only forward. Resolves with the view. */
  const read = async (): Promise<Res<Inventory>> => {
    const raw = await ask({ v: 1, t: "inventory.get" });
    if (isRes(raw, isInventory) && raw.ok) apply(raw.data);
    return view ? { ok: true, data: view } : { ok: false, error: "stale" };
  };

  const submit = (payload: OpPayload): Promise<Outcome> => {
    if (disposed) return Promise.resolve({ status: "cancelled", reply: null });
    if (itemsOf(payload).some((id) => holds.has(id))) {
      events.rejected?.("stale", payload);
      return Promise.resolve({ status: "locked", reply: null });
    }
    return new Promise<Outcome>((done) => {
      waiting.push({ payload, done });
      pump();
    });
  };

  const toRes = ({ status, reply }: Outcome): Res<{ rev: number }> => {
    if (status === "ok" && reply) return { ok: true, data: { rev: reply.currentRev } };
    return { ok: false, error: status === "full" || status === "invalid" || status === "locked" ? status : "stale" };
  };

  /** The Store as SaveAuthority (ADR-011), over operations. */
  const authority: SaveAuthority = {
    getInventory: read,
    addItem: async (item: Item, expectedRev: number) => toRes(await submit({ kind: "add", item, expectedRev })),
    removeItem: async (itemId: string, expectedRev: number) => toRes(await submit({ kind: "remove", itemId, expectedRev })),
    takeItem: async (itemId: string, expectedRev: number) => toRes(await submit({ kind: "take", itemId, expectedRev })),
    stowHeld: async (expectedRev: number) => toRes(await submit({ kind: "stow", expectedRev })),
    restHeld: async (itemId: string) => toRes(await submit({ kind: "rest", itemId })),
  };

  return {
    /**
     * The namespace of this document's claim (game.ready, game.claim, game.resume):
     * numbering starts again at 1. A change ends what's pending from the old one: queued
     * operations resolve `superseded` unsent, the one in flight is orphaned (its reply
     * resolves only its own outcome), and the view is read again (H1-C01).
     */
    setNamespace(next: string): void {
      if (next === ns || disposed) return;
      const changed = ns !== null;
      ns = next;
      seq = 0;
      suspended = false;
      if (changed) {
        // Everything pending from the old namespace ends here (H1-C01).
        if (inFlight) {
          // Never asked again: it waits for its reply (or the port closing, `superseded`).
          timers.clearTimeout(inFlight.timer);
          inFlight.orphan = true;
          orphans.add(inFlight);
          inFlight = null;
        }
        for (const w of waiting.splice(0)) {
          events.rejected?.("superseded", w.payload);
          w.done({ status: "superseded", reply: null });
        }
        if (reconnecting) setReconnecting(false); // which reads
        else void read();
      }
      pump();
    },
    submit,
    /** What's in hand, after a confirmed grab or a throw (null). */
    hand: (item: Item | null) => submit({ kind: "hand", item }),
    authority,
    /** The namespace operations are numbered in, or null before the first. */
    namespace: (): string | null => ns,
    /** The view: the newest state seen, or null before the first. */
    view: (): Inventory | null => view,
    reconnecting: (): boolean => reconnecting,
    /** True while suspended: nothing is sent until setNamespace (R1). */
    suspended: (): boolean => suspended,
    /**
     * Resolves `idle` once nothing is in flight or waiting (link travel sends its own
     * write after), or `cancelled` once the session is disposed (travel stops).
     */
    idle: (): Promise<"idle" | "cancelled"> =>
      new Promise((resolve) => {
        if (disposed) resolve("cancelled");
        else if (!inFlight && waiting.length === 0) resolve("idle");
        else idlers.push(resolve);
      }),
    /** Settles every caller once, as `cancelled`; nothing is sent after. Safe to repeat. */
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (inFlight) {
        const p = inFlight;
        inFlight = null;
        finish(p, { status: "cancelled", reply: null }); // sent: its commit unknown
      }
      for (const o of [...orphans]) finish(o, { status: "cancelled", reply: null });
      for (const w of waiting.splice(0)) w.done({ status: "cancelled", reply: null }); // never sent
      for (const idle of idlers.splice(0)) idle("cancelled");
    },
  };
};

export type StoreSession = ReturnType<typeof createStoreSession>;
