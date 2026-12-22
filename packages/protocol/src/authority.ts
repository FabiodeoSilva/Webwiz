// The Authority interface (ADR-011): every change to state that will later be
// shared or saved is a request answered with confirm or reject. Single-player
// runs against local authorities; multiplayer swaps in remote ones without
// changing gameplay code. Every method is async, even locally.

// Validation uses the hand-written guards, not Zod: LocalRoomAuthority runs
// inside the page, and Zod stays out of game.js (CLAUDE.md rule 7).

import { isGrabRequest, isHeal, isObjectId, isRelease, isSettle, isThrow } from "./guards.js";
import type { Res } from "./messages.js";
import type { GrabGranted, GrabRequest, Heal, Inventory, Item, ObjectId, PlayerId, Rest, Settle, Throw } from "./types.js";

/** Room state (ADR-002): the in-page LocalRoomAuthority now, the room server later. */
export type RoomAuthority = {
  /** Denied with "locked" while someone else holds or throws the object. */
  grab(req: GrabRequest): Promise<Res<GrabGranted>>;
  throw(msg: Throw): Promise<Res<{ ownership: number }>>;
  settle(msg: Settle): Promise<Res<{ ownership: number }>>;
  /** Abandon a specific grant, independently of timed healing. */
  release(msg: Pick<Settle, "obj" | "ownership">): Promise<Res<{ ownership: number }>>;
  heal(msg: Heal): Promise<Res<{ ownership: number }>>;
};

/** Saved data (ADR-006): the service worker's Store now, the account service later. */
export type SaveAuthority = {
  getInventory(): Promise<Res<Inventory>>;
  addItem(item: Item, expectedRev: number): Promise<Res<{ rev: number }>>;
  removeItem(itemId: string, expectedRev: number): Promise<Res<{ rev: number }>>;
  /** A bagged item into the hand; what was in hand goes to the bag (M2 S1). */
  takeItem(itemId: string, expectedRev: number): Promise<Res<{ rev: number }>>;
  /** The hand into the bag; "full" when the bag holds MAX_BAG_ITEMS (M2 S1). */
  stowHeld(expectedRev: number): Promise<Res<{ rev: number }>>;
  /** The hand left resting on a page it has no home on; back in the bag when the wizard leaves (M2 S3). */
  restHeld(itemId: string): Promise<Res<{ rev: number }>>;
};

export type ObjectState = "home" | "held" | "flying" | "resting";

/** One displaced object, as a late joiner's room snapshot lists it (ADR-002). */
export type RoomObject = {
  obj: ObjectId;
  state: Exclude<ObjectState, "home">;
  owner?: PlayerId;
  ownership: number;
  /** Where it rests, or the predicted landing while flying. */
  rest?: Rest;
};

type Entry = { state: ObjectState; grantedTo?: PlayerId; owner?: PlayerId; ownership: number; rest?: Rest };

/**
 * The in-page authority for room state in single-player (ADR-011). It keeps the
 * ADR-002 state machine: home → held → flying → resting → home (heal), with
 * resting → held on a new grab, and an ownership number that rises on every
 * grab and heal so stale messages are dropped. Requests are decided in arrival
 * order, so a contested grab goes to whoever asked first.
 */
export class LocalRoomAuthority {
  readonly #objects = new Map<ObjectId, Entry>();

  /** A client handle that acts as `player`. */
  as(player: PlayerId): RoomAuthority {
    if (!isObjectId(player)) throw new Error("LocalRoomAuthority: a player ID is a token of 1 to 64 letters, digits, ':', '_' or '-'");
    return {
      grab: async (req) => this.#grab(player, req),
      throw: async (msg) => this.#throw(player, msg),
      settle: async (msg) => this.#settle(player, msg),
      release: async (msg) => this.#release(player, msg),
      heal: async (msg) => this.#heal(msg),
    };
  }

  /** Every object that isn't at home. */
  snapshot(): RoomObject[] {
    const out: RoomObject[] = [];
    for (const [obj, e] of this.#objects) {
      if (e.state === "home") continue;
      const o: RoomObject = { obj, state: e.state, ownership: e.ownership };
      if (e.owner !== undefined) o.owner = e.owner;
      if (e.rest !== undefined) o.rest = e.rest;
      out.push(o);
    }
    return out;
  }

  #entry(obj: ObjectId): Entry {
    return this.#objects.get(obj) ?? { state: "home", ownership: 0 };
  }

  #grab(player: PlayerId, req: GrabRequest): Res<GrabGranted> {
    if (!isGrabRequest(req)) return { ok: false, error: "invalid" };
    const e = this.#entry(req.obj);
    const busy = e.state === "held" || e.state === "flying";
    if (busy && e.owner !== player) return { ok: false, error: "locked" };
    const ownership = e.ownership + 1;
    this.#objects.set(req.obj, { state: "held", owner: player, ownership });
    return { ok: true, data: { obj: req.obj, owner: player, ownership } };
  }

  #holds(player: PlayerId, obj: ObjectId, ownership: number, states: readonly ObjectState[]): Entry | null {
    const e = this.#objects.get(obj);
    return e && e.owner === player && e.ownership === ownership && states.includes(e.state) ? e : null;
  }

  #throw(player: PlayerId, msg: Throw): Res<{ ownership: number }> {
    if (!isThrow(msg)) return { ok: false, error: "invalid" };
    const e = this.#holds(player, msg.obj, msg.ownership, ["held"]);
    if (!e) return { ok: false, error: "stale" };
    this.#objects.set(msg.obj, { state: "flying", owner: player, ownership: e.ownership, rest: msg.rest });
    return { ok: true, data: { ownership: e.ownership } };
  }

  #settle(player: PlayerId, msg: Settle): Res<{ ownership: number }> {
    if (!isSettle(msg)) return { ok: false, error: "invalid" };
    const e = this.#holds(player, msg.obj, msg.ownership, ["held", "flying"]);
    if (!e) return { ok: false, error: "stale" };
    this.#objects.set(msg.obj, { state: "resting", grantedTo: player, ownership: e.ownership, rest: msg.rest });
    return { ok: true, data: { ownership: e.ownership } };
  }

  #release(player: PlayerId, msg: Pick<Settle, "obj" | "ownership">): Res<{ ownership: number }> {
    if (!isRelease(msg)) return { ok: false, error: "invalid" };
    const e = this.#entry(msg.obj);
    if ((e.owner ?? e.grantedTo) !== player) return { ok: false, error: "stale" };
    if (e.state === "home" && e.ownership === msg.ownership + 1) {
      return { ok: true, data: { ownership: e.ownership } };
    }
    if (e.state === "home" || e.ownership !== msg.ownership) return { ok: false, error: "stale" };
    const ownership = e.ownership + 1;
    this.#objects.set(msg.obj, { state: "home", grantedTo: player, ownership });
    return { ok: true, data: { ownership } };
  }

  #heal(msg: Heal): Res<{ ownership: number }> {
    if (!isHeal(msg)) return { ok: false, error: "invalid" };
    const e = this.#entry(msg.obj);
    if (e.state === "home") return { ok: true, data: { ownership: e.ownership } };
    if (e.state !== "resting") return { ok: false, error: "locked" };
    const ownership = e.ownership + 1;
    this.#objects.set(msg.obj, { state: "home", ownership });
    return { ok: true, data: { ownership } };
  }
}

/** The fake latencies dev and test builds use; CI's end-to-end suite runs at 250 ms. */
export const LATENCY_PRESETS_MS = [0, 100, 250] as const;
export type LatencyMs = (typeof LATENCY_PRESETS_MS)[number];

export type LatencyOptions = {
  latencyMs: LatencyMs;
  /** Extra random delay per leg, up to this many ms. Needs `rng`. */
  jitterMs?: number;
  /** A seeded generator returning numbers in [0, 1); protocol never uses Math.random. */
  rng?: () => number;
  /** Waits `ms`. Passed in because protocol has no clocks (setTimeout in the game, fake timers in tests). */
  delay: (ms: number) => Promise<void>;
};

/**
 * Wraps an authority so every reply arrives after a round trip: half the
 * latency (plus jitter) before the request is decided, half after. Works for
 * plain objects and class instances alike: any method, own or inherited, is
 * delayed and called on the original object. At 0 ms with no jitter, calls pass
 * straight through.
 */
export const withLatency = <T extends object>(target: T, opts: LatencyOptions): T => {
  const jitter = opts.jitterMs ?? 0;
  if (jitter > 0 && !opts.rng) throw new Error("withLatency: jitterMs needs a seeded rng");
  if (opts.latencyMs === 0 && jitter === 0) return target;
  const leg = async () => opts.delay(opts.latencyMs / 2 + (jitter > 0 && opts.rng ? opts.rng() * jitter : 0));
  return new Proxy(target, {
    get(obj, key) {
      const value: unknown = Reflect.get(obj, key, obj);
      if (typeof value !== "function") return value;
      return async (...args: unknown[]) => {
        await leg();
        const reply: unknown = await (value as (...a: unknown[]) => unknown).apply(obj, args);
        await leg();
        return reply;
      };
    },
  });
};
