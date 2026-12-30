// The H1 fault-injection harness (docs/plans/H1.md, "Tests"). Real code on both
// sides: the worker's router and coordinator over an in-memory browser, and the
// game's store session, connected by a simulated network that can delay, reorder,
// duplicate and drop messages. Time is virtual. The worker can restart between any
// two steps, or stop around its storage write.
//
// The worker handles one delivered message at a time, so the order it handled them
// is known; after each, the reference model takes the same step, and the harness
// checks that storage equals it (structural invariants). Each game's view is checked
// on every simulated frame (visual), and once everything settles (convergence).
import { seededRng, type Arrival, type Inventory, type Item, type OpPayload, type OpReply, type OpStatus } from "@webwiz/protocol";
import { createCoordinator, type Coordinator, type CoordinatorHooks, type Sender } from "../../lib/sw/coordinator";
import { handleMessage } from "../../lib/sw/router";
import { createStoreSession, type StoreSession } from "../../lib/store-session";
import { fakeBrowser, WIKI } from "../support/fake-browser";
import { createModel, type ModelPayload, type Place } from "./model";

const RUNTIME = "h1-harness";

export const makeItem = (id: string): Item => ({
  id,
  snapshot: { kind: "word", text: id, role: "body", w: 3, h: 1 },
  held: false,
  acquiredAt: 1,
  origin: "local",
  season: "s0",
});
const pageOf = (documentId: string) => ({ lang: "en", pageId: Number(documentId.replace(/\D/g, "")) || 1, rev: 1 });

/** Faults the network injects, each a probability per message. */
/** `tamper`: an extra copy of a store.op with the same seq and another payload (I4), its reply heard by no one. */
export type Faults = { dropRequest: number; dropReply: number; noAnswer: number; duplicate: number; tamper: number; jitterMs: number };
export const NO_FAULTS: Faults = { dropRequest: 0, dropReply: 0, noAnswer: 0, duplicate: 0, tamper: 0, jitterMs: 0 };
export const CHAOS: Faults = { dropRequest: 0.03, dropReply: 0.03, noAnswer: 0.03, duplicate: 0.06, tamper: 0.03, jitterMs: 40 };

/** A game running in one document: its store session and what it believes. */
export type Game = {
  tabId: number;
  documentId: string;
  session: StoreSession;
  ns: string | null;
  /** Gone: torn down, stopped, crashed, or its document gone for good. */
  dead: boolean;
  /** In the back/forward cache: timers wait, and messages it sends are refused. */
  frozen: boolean;
  /** Waiting behind "Bring him here?" (game.ready answered elsewhere). */
  asking: boolean;
  /** The view's revision on every frame (I8). */
  frames: number[];
  rejections: { status: OpStatus | "superseded"; payload: OpPayload; viewRev: number | null; currentRev: number | null }[];
  reconnects: boolean[];
  /** The latest op reply, as it arrived (for I9's check). */
  lastReply: OpReply | null;
  /** The latest Arrival this game was welcomed with. */
  arrival: Arrival | null;
};

export class InvariantError extends Error {}
const fail = (msg: string): never => {
  throw new InvariantError(msg);
};

type Task = { at: number; n: number; fn: () => void | Promise<void>; game?: Game };

export type World = ReturnType<typeof createWorld>;

export const createWorld = (opts: {
  latencyMs: number;
  seed: number;
  faults?: Faults;
  log?: string[];
  /** Games wait for `ready(g)` before sending game.ready (named tests that race it). */
  manualReady?: boolean;
  /** The coordinator's test hooks (T14). */
  hooks?: CoordinatorHooks;
}) => {
  const rand = seededRng(opts.seed);
  let faults = opts.faults ?? NO_FAULTS;
  const log = opts.log ?? [];
  const b = fakeBrowser();
  const model = createModel();
  let now = 1_000;
  let n = 0;
  const tasks: Task[] = [];
  const games: Game[] = [];
  /** Each tab's history of documents, and where it is in it. */
  const history = new Map<number, { docs: string[]; at: number }>();
  let itemSeq = 0;
  /** A crash to inject around the next store.op's storage write: the worker dies there. */
  let crash: "before-set" | "after-set" | null = null;
  /** True while the worker died mid-message: its reply never comes. */
  let died = false;
  /** Runs as the next inventory write starts, before it resolves (T21: a navigation meanwhile). */
  let beforeWrite: (() => void | Promise<void>) | null = null;
  /** Every reply the worker gave, in order (named tests read them). */
  const replies: { t: string; documentId: string; reply: unknown }[] = [];
  /** The next message of a type gets this many more ms on its reply's way back (and maybe a second copy). */
  const slow: { t: string; replyMs: number; copies: number }[] = [];
  /** A crash armed for the next store.op the worker handles (random runs). */
  let armed: "before-set" | "after-set" | null = null;
  /** What the run exercised: each op status, claim decision and fault, counted. */
  const stats = new Map<string, number>();
  const count = (k: string) => stats.set(k, (stats.get(k) ?? 0) + 1);

  const schedule = (delay: number, fn: Task["fn"], game?: Game) => tasks.push({ at: now + delay, n: n++, fn, game });
  /** One way across, in whole ms: the worker's clock is Date.now(), always an integer. */
  const leg = () => Math.round(opts.latencyMs / 2 + (faults.jitterMs > 0 ? rand() * faults.jitterMs : 0));

  // Storage writes can fail around the worker's death (T2, T3).
  const local = b.api.storage.local;
  const realSet = local.set.bind(local);
  local.set = async (items) => {
    if (beforeWrite && "inventory" in items) {
      const during = beforeWrite;
      beforeWrite = null;
      await during();
    }
    if (crash === "before-set" && "inventory" in items) {
      crash = null;
      died = true;
      throw new Error("worker stopped before set");
    }
    await realSet(items);
    if (crash === "after-set" && "inventory" in items) {
      crash = null;
      died = true;
      throw new Error("worker stopped after set");
    }
  };

  // game.js injected into a document starts a game there, unless one already runs in it.
  const exec = b.api.scripting.executeScript.bind(b.api.scripting);
  b.api.scripting.executeScript = async (injection) => {
    const res = await exec(injection);
    if (injection.files?.[0] === "/game.js") {
      const documentId = injection.target.documentIds?.[0] ?? b.doc(injection.target.tabId);
      const existing = games.find((g) => g.documentId === documentId && !g.dead);
      if (!existing) startGame(injection.target.tabId, documentId);
    }
    return res;
  };

  let worker: Coordinator = createCoordinator(b.api, () => now, undefined, opts.hooks);
  const restartWorker = () => {
    worker = createCoordinator(b.api, () => now, undefined, opts.hooks);
    log.push("worker restarted");
  };

  // ---- the model's view of the environment, read before the worker acts ----
  const stateIn = (tabId: number): "running" | "ended" | "absent" | "unreachable" =>
    b.unscriptable.has(tabId) ? "unreachable" : b.running.has(tabId) ? "running" : b.ended.has(tabId) ? "ended" : "absent";
  const holds = (s: Sender) => {
    const h = model.holder();
    return h !== null && s.frameId === 0 && !!s.documentId && s.documentId === h.documentId && s.documentLifecycle !== "cached" && s.documentLifecycle !== "prerender";
  };
  const validSender = (s: Sender) => s.frameId === 0 && !!s.documentId && s.documentLifecycle !== "cached" && s.documentLifecycle !== "prerender";
  /** endGameNow(tabId?): writes null unless another tab holds it; resting items come back either way it ends. */
  const modelEnd = (tabId?: number) => {
    const h = model.holder();
    if (h && tabId !== undefined && h.tabId !== tabId) return;
    model.end();
    model.returnResting();
  };
  /**
   * The namespace a committed claim minted, from the worker's reply when it welcomed
   * a game (a game dismissed meanwhile is ended in the same task, so storage no
   * longer has it), else from storage.
   */
  const learn = (reply: unknown) => {
    const fromReply = (reply as { ok?: boolean; data?: { ns?: string } } | undefined)?.data?.ns;
    const stored = activeGame() as { ns: string } | null;
    const ns = fromReply ?? stored?.ns;
    if (ns === undefined) fail("model committed a claim; the worker reported none");
    model.learnNamespace(ns!);
  };
  /** welcome(): the record becomes active, resting items come back, and a game ended meanwhile is ended. */
  const modelWelcome = (tabId: number) => {
    model.setState("active");
    model.returnResting();
    if (stateIn(tabId) === "ended") modelEnd(tabId);
  };

  /** The model's step for a message the worker is about to handle, with the environment as it is now. */
  const modelStep = (msg: { t: string } & Record<string, unknown>, s: Sender): ((reply?: unknown) => void) => {
    const tabId = s.tab!.id!;
    switch (msg.t) {
      case "store.op": {
        // Whether the sender holds the game is decided in the worker's task: a claim
        // handled while this one waited (T14, T21) counts, so it's read when the step runs.
        const ns = msg["ns"] as string;
        const seq = msg["seq"] as number;
        const payload = msg["payload"] as ModelPayload;
        return () => {
          count(`op:${model.op(ns, seq, payload, holds(s)).status}`);
        };
      }
      case "game.ready": {
        const h = model.holder();
        if (h && holds(s)) {
          const recovered = h.state === "starting";
          return () => {
            void recovered;
            modelWelcome(tabId);
          };
        }
        if (h && h.tabId !== tabId && stateIn(h.tabId) === "running") return () => undefined;
        if (!validSender(s) || !h || h.tabId === tabId) return () => undefined;
        return (reply) => {
          model.recoverHand();
          model.claim("summon", tabId, s.documentId!, now);
          learn(reply);
          modelWelcome(tabId);
        };
      }
      case "game.claim":
        if (!msg["confirm"] || !validSender(s)) return () => undefined;
        return (reply) => {
          model.claim("summon", tabId, s.documentId!, now, "active");
          learn(reply);
          modelWelcome(tabId);
        };
      case "game.resume": {
        const h = model.holder();
        if (!h || h.tabId !== tabId || !validSender(s)) return () => undefined;
        return (reply) => {
          const kind = model.claim("load", tabId, s.documentId!, msg["at"] as number, "active");
          count(`claim:resume:${kind}`);
          if (kind === "superseded") return;
          if (kind === "commit") learn(reply);
          else model.setState("active");
          modelWelcome(tabId);
        };
      }
      case "relay.pageLoaded": {
        const h = model.holder();
        if (!h) return () => undefined;
        if (!validSender(s)) return () => undefined;
        if (tabId === h.tabId)
          return (reply) => {
            const kind = model.claim("load", tabId, s.documentId!, msg["at"] as number);
            count(`claim:relay:${kind}`);
            if (kind === "commit") learn(reply);
          };
        const gameTab = b.tabs.get(h.tabId);
        if (gameTab) return () => undefined;
        return () => modelEnd();
      }
      case "game.linkUsed":
        if (!holds(s)) return () => undefined;
        return () => {
          model.setHand(msg["held"] as Item | null);
        };
      case "game.toggle":
        if (!holds(s)) return () => undefined;
        return () => modelEnd(tabId);
      default:
        return () => undefined;
    }
  };

  // ---- storage as production keeps it ----
  const inventory = () => b.local.get("inventory") as { rev: number; items: (Item & { resting?: boolean })[]; ops: { ns: string; seq: number; status: string; committedRev: number }[]; hw: Record<string, number> } | undefined;
  const activeGame = () => (b.session.get("activeGame") as { game?: Record<string, unknown> | null } | undefined)?.game ?? null;
  const placeOf = (i: Item & { resting?: boolean }): Place => (i.held ? "hand" : i.resting ? "rest" : "bag");
  const strip = (i: Record<string, unknown>) => {
    const { held: _h, resting: _r, ...rest } = i;
    return JSON.stringify(rest, Object.keys(rest).sort());
  };

  /** Structural invariants: storage equals the model (I1–I7 through it), and holds I1 on its own. */
  const checkStorage = (where: string) => {
    const inv = inventory() ?? { rev: 0, items: [], ops: [], hw: {} };
    const ctx = `${where} (seed ${opts.seed})`;
    if (inv.rev !== model.rev()) fail(`${ctx}: rev ${inv.rev}, model ${model.rev()}`);
    const got = inv.items.map((i) => `${i.id}:${placeOf(i)}:${strip(i as unknown as Record<string, unknown>)}`).sort();
    const want = model.items().map((i) => `${i.id}:${i.place}:${JSON.stringify(i.body, Object.keys(i.body).sort())}`).sort();
    if (got.join("|") !== want.join("|")) fail(`${ctx}: items\n  storage ${got.join(" ")}\n  model   ${want.join(" ")}`);
    // I1 directly: one place each, one hand, at most 40 out of hand.
    if (new Set(inv.items.map((i) => i.id)).size !== inv.items.length) fail(`${ctx}: an item in two places`);
    if (inv.items.filter((i) => i.held).length > 1) fail(`${ctx}: two in hand`);
    if (inv.items.filter((i) => !i.held).length > 40) fail(`${ctx}: more than 40 out of hand`);
    const ops = inv.ops.map((o) => `${o.ns}#${o.seq}:${o.status}@${o.committedRev}`).join(" ");
    const mops = model.records().map((o) => `${o.ns}#${o.seq}:${o.status}@${o.committedRev}`).join(" ");
    if (ops !== mops) fail(`${ctx}: records\n  storage ${ops}\n  model   ${mops}`);
    const hw = JSON.stringify(Object.entries(inv.hw));
    if (hw !== JSON.stringify(model.marks())) fail(`${ctx}: marks ${hw}, model ${JSON.stringify(model.marks())}`);
    const g = activeGame();
    const h = model.holder();
    if ((g === null) !== (h === null)) fail(`${ctx}: holder ${JSON.stringify(g)}, model ${JSON.stringify(h)}`);
    if (g && h) {
      for (const k of ["tabId", "documentId", "epoch", "ns", "activation", "state"] as const) {
        if (g[k] !== h[k]) fail(`${ctx}: holder.${k} ${String(g[k])}, model ${String(h[k])}`);
      }
    }
  };

  /** I6: the holder's activation never goes back, except through a summon. */
  let lastHolder: { epoch: number; activation: number } | null = null;
  const checkClaims = (summon: boolean, where: string) => {
    const h = model.holder();
    if (h && lastHolder && h.epoch > lastHolder.epoch && h.activation < lastHolder.activation && !summon) {
      fail(`${where}: activation went back from ${lastHolder.activation} to ${h.activation} without a summon`);
    }
    lastHolder = h ? { epoch: h.epoch, activation: h.activation } : lastHolder;
  };

  // ---- the network ----
  const senderOf = (g: Game, frameId = 0): Sender => ({
    id: RUNTIME,
    url: WIKI + "Page",
    tab: { id: g.tabId, url: WIKI + "Page" },
    documentId: g.documentId,
    frameId,
    documentLifecycle: g.frozen ? "cached" : "active",
  });

  /** The worker handles one message: the model takes the same step; storage must equal it after. */
  const deliver = async (msg: { t: string } & Record<string, unknown>, s: Sender, crashGiven?: "before-set" | "after-set"): Promise<unknown> => {
    if (opts.log) log.push(`t=${now} ${msg.t} from tab ${s.tab?.id} ${s.documentId}${s.documentLifecycle === "cached" ? " (cached)" : ""} holder=${JSON.stringify(model.holder())} stored=${JSON.stringify(activeGame())}`);
    const step = modelStep(msg, s);
    const isOp = msg.t === "store.op";
    let crashAround = crashGiven;
    if (isOp && !crashAround && armed) {
      crashAround = armed;
      armed = null;
    }
    if (crashAround && isOp) crash = crashAround;
    died = false;
    const reply = await handleMessage(msg, s, RUNTIME, worker);
    crash = null; // an operation that wrote nothing never reached the point of dying
    if (died) {
      count(`crash:${crashAround}`);
      // The worker stopped: "before" wrote nothing; "after" wrote, and no reply leaves.
      if (crashAround === "after-set") step();
      restartWorker();
      checkStorage(`after a crash ${crashAround} on ${msg.t}`);
      return NO_REPLY;
    }
    step(reply);
    replies.push({ t: msg.t, documentId: s.documentId ?? "", reply });
    checkStorage(`after ${msg.t}`);
    checkClaims(msg.t === "game.claim" || msg.t === "game.ready", msg.t);
    return reply;
  };

  /** A message from a game: maybe dropped, duplicated, delayed; its reply maybe lost. */
  const NO_REPLY = Symbol("no reply");
  const send = (g: Game, request: unknown, opt: { reliable?: boolean; crash?: "before-set" | "after-set"; delay?: number } = {}): Promise<unknown> =>
    new Promise<unknown>((resolve) => {
      const s = senderOf(g);
      const msg = request as { t: string } & Record<string, unknown>;
      const f = opt.reliable ? NO_FAULTS : faults;
      const si = slow.findIndex((x) => x.t === msg.t);
      const slowed = si >= 0 ? slow.splice(si, 1)[0]! : null;
      const copies = slowed?.copies ?? (rand() < f.duplicate ? 2 : 1);
      let answered = false;
      const answer = (raw: unknown) => {
        if (answered) return;
        answered = true;
        if (g.dead) return;
        if (g.frozen) {
          // The page is in the back/forward cache: its port closed; it hears nothing until restored.
          frozenReplies.push({ g, resolve });
          return;
        }
        if (raw !== NO_REPLY && msg.t === "store.op") {
          const r = raw as { ok: boolean; data?: OpReply };
          if (r.ok && r.data) g.lastReply = r.data;
        }
        // A state older than the view (a late copy, a slow read): I8 says it changes nothing.
        const state = raw !== NO_REPLY ? (raw as { ok?: boolean; data?: { rev?: number; state?: { rev: number } } } | undefined) : undefined;
        const rev = state?.ok ? (state.data?.state?.rev ?? state.data?.rev) : undefined;
        const v = g.session.view();
        if (rev !== undefined && v && rev < v.rev) count("older-reply");
        resolve(raw === NO_REPLY ? undefined : raw);
      };
      if (rand() < f.dropRequest) {
        log.push(`drop ${msg.t} from ${g.documentId}`);
        if (rand() < 0.5) schedule(leg(), () => answer(NO_REPLY)); // the port closed: undefined; otherwise silence
        return;
      }
      if (msg.t === "store.op" && rand() < f.tamper) {
        const payload = msg["payload"] as Record<string, unknown>;
        const other = "expectedRev" in payload ? { ...payload, expectedRev: (payload["expectedRev"] as number) + 1 } : { kind: "stow", expectedRev: 0 };
        schedule(leg() + Math.round(rand() * 300), async () => {
          await deliver({ ...msg, payload: other }, s);
        });
      }
      for (let c = 0; c < copies; c++) {
        schedule(leg() + (opt.delay ?? 0), async () => {
          const reply = await deliver(msg, s, c === 0 ? opt.crash : undefined);
          if (rand() < f.dropReply) {
            log.push(`lost reply to ${msg.t}`);
            return;
          }
          if (rand() < f.noAnswer) {
            schedule(leg(), () => answer(NO_REPLY));
            return;
          }
          // A slowed message's last copy is the one whose reply comes back late.
          schedule(leg() + (slowed && c === copies - 1 ? slowed.replyMs : 0), () => answer(reply));
        });
      }
    });
  const frozenReplies: { g: Game; resolve: (x: unknown) => void }[] = [];

  // ---- games ----
  const startGame = (tabId: number, documentId: string) => {
    const g: Game = {
      tabId,
      documentId,
      ns: null,
      dead: false,
      frozen: false,
      asking: false,
      frames: [],
      rejections: [],
      reconnects: [],
      lastReply: null,
      arrival: null,
      session: undefined as unknown as StoreSession,
    };
    g.session = createStoreSession(
      (request) => send(g, request),
      {
        setTimeout: (fn, ms) => {
          const t: Task = { at: now + ms, n: n++, fn, game: g };
          tasks.push(t);
          return t;
        },
        clearTimeout: (id) => {
          const i = tasks.indexOf(id as Task);
          if (i >= 0) tasks.splice(i, 1);
        },
      },
      {
        rejected: (status, payload) => {
          // I9: the state the rejection carries is shown before anyone hears of it.
          const v = g.session.view();
          g.rejections.push({ status, payload, viewRev: v?.rev ?? null, currentRev: g.lastReply?.status === status ? g.lastReply.currentRev : null });
          if (g.lastReply && g.lastReply.status === status && v && v.rev < g.lastReply.currentRev) {
            fail(`I9 (seed ${opts.seed}): ${status} felt with the view at ${v.rev}, below ${g.lastReply.currentRev}`);
          }
        },
        reconnecting: (on) => {
          g.reconnects.push(on);
          if (on) count("reconnecting");
        },
      },
    );
    games.push(g);
    if (!opts.manualReady) schedule(leg(), () => void ready(g));
    return g;
  };
  const kill = (g: Game) => {
    if (g.dead) return;
    g.dead = true;
    g.session.dispose();
    for (let i = tasks.length - 1; i >= 0; i--) if (tasks[i]!.game === g) tasks.splice(i, 1);
  };
  /** The game tears itself down (stale, null): the page restores. */
  const teardown = (g: Game) => {
    kill(g);
    if (b.doc(g.tabId) === g.documentId) b.running.delete(g.tabId);
  };
  const welcome = (g: Game, a: Arrival) => {
    if (a.keptInHand) count("keptInHand");
    g.arrival = a;
    g.ns = a.ns;
    b.instanceNs.set(g.documentId, a.ns); // the toolbar's probe reports it (R2)
    g.session.setNamespace(a.ns);
  };
  const ready = async (g: Game, delay = 0) => {
    const reply = (await send(g, { v: 1, t: "game.ready", page: pageOf(g.documentId) }, { reliable: true, delay })) as { ok: boolean; data?: unknown; error?: string } | undefined;
    if (g.dead || !reply) return;
    if (reply.ok && reply.data && (reply.data as { elsewhere?: boolean }).elsewhere) {
      count("elsewhere");
      g.asking = true;
      return;
    }
    if (!reply.ok || !reply.data) {
      if (!reply.ok && reply.error === "stale") {
        count("ready:refused");
        teardown(g);
      }
      return;
    }
    welcome(g, reply.data as Arrival);
  };

  /** Games whose tab no longer runs them (game.stop, a new page, a dismissal) are gone. */
  const sync = () => {
    for (const g of games) {
      if (g.dead || g.frozen) continue;
      if (b.doc(g.tabId) === g.documentId && !b.running.has(g.tabId) && !b.ended.has(g.tabId)) kill(g);
      else if (b.doc(g.tabId) === g.documentId && b.ended.has(g.tabId)) kill(g);
      else if (!b.tabs.has(g.tabId)) kill(g);
    }
  };

  /** I8 on every frame: a live game's view only moves forward. */
  const frame = () => {
    for (const g of games) {
      if (g.dead) continue;
      const v = g.session.view();
      if (!v) continue;
      const last = g.frames[g.frames.length - 1];
      if (last !== undefined && v.rev < last) fail(`I8 (seed ${opts.seed}): ${g.documentId}'s view went from ${last} to ${v.rev}`);
      g.frames.push(v.rev);
    }
  };

  const flush = async () => {
    for (let i = 0; i < 6; i++) await new Promise<void>((r) => setImmediate(r));
  };

  /** Runs the next task (frozen games' timers wait). False when none is runnable. */
  const runOne = async (): Promise<boolean> => {
    tasks.sort((a, c) => a.at - c.at || a.n - c.n);
    const i = tasks.findIndex((t) => !t.game?.frozen);
    if (i < 0) return false;
    const [t] = tasks.splice(i, 1);
    now = Math.max(now, t!.at);
    await t!.fn();
    await flush();
    sync();
    frame();
    return true;
  };
  /** Runs tasks up to `ms` from now. */
  const advance = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      tasks.sort((a, c) => a.at - c.at || a.n - c.n);
      const next = tasks.find((t) => !t.game?.frozen);
      if (!next || next.at > end) break;
      await runOne();
    }
    now = end;
  };
  /** Runs until nothing is pending, faults off (convergence needs communication to settle). */
  const settle = async (limit = 5_000) => {
    const was = faults;
    faults = NO_FAULTS;
    let steps = 0;
    while (await runOne()) if (++steps > limit) fail(`seed ${opts.seed}: never settled`);
    faults = was;
  };

  /** I10: once settled, the holder's game, after a read, sees exactly what's committed. */
  const checkConverged = async () => {
    const was = faults;
    faults = NO_FAULTS; // communication settles: nothing is lost while this checks
    try {
      await converged();
    } finally {
      faults = was;
    }
  };
  const converged = async () => {
    await settle();
    const h = model.holder();
    if (!h) return;
    const g = games.find((x) => !x.dead && !x.frozen && x.documentId === h.documentId && x.ns === h.ns);
    if (!g) return;
    const read = g.session.authority.getInventory();
    await settle();
    await read;
    const v = g.session.view();
    const inv = inventory() ?? { rev: 0, items: [] }; // never written: empty at rev 0, as the worker reads it
    if (!v) fail(`I10 (seed ${opts.seed}): no view after a read`);
    if (v!.rev !== inv!.rev) fail(`I10 (seed ${opts.seed}): view at ${v!.rev}, storage at ${inv!.rev}`);
    const ids = (items: readonly Item[]) => items.map((i) => `${i.id}:${placeOf(i)}`).sort().join(" ");
    if (ids(v!.items) !== ids(inv!.items)) fail(`I10 (seed ${opts.seed}): view ${ids(v!.items)}, storage ${ids(inv!.items)}`);
  };

  // ---- the player and the browser ----
  const tabHistory = (tabId: number) => history.get(tabId) ?? (history.set(tabId, { docs: [b.doc(tabId)], at: 0 }), history.get(tabId)!);
  const liveGame = (tabId: number) => games.find((g) => g.tabId === tabId && !g.dead && !g.frozen && b.doc(tabId) === g.documentId) ?? null;

  /** The toolbar: summon here, or dismiss the game running here. Handled as one worker step. */
  const toolbar = async (tabId: number) => {
    const h = model.holder();
    const running = stateIn(tabId) === "running";
    const otherRunning = h !== null && h.tabId !== tabId && stateIn(h.tabId) === "running";
    const documentId = b.doc(tabId);
    const result = await worker.toggleGame(tabId);
    if (running) {
      if (result !== "dismissed") fail(`toolbar on a running game answered ${result}`);
      modelEnd(tabId);
    } else if (!otherRunning) {
      count(`recover:${model.recoverHand()}`);
      model.claim("summon", tabId, documentId, now);
      learn(undefined);
    }
    await flush();
    sync();
    checkStorage(`after the toolbar in tab ${tabId}`);
    checkClaims(true, "toolbar");
  };

  /** A worker event outside messages (install, browser start), mirrored the same way. */
  const installed = async () => {
    await worker.installed();
    model.recoverHand();
    modelEnd();
    for (const g of games) kill(g);
    b.running.clear();
    checkStorage("after an update");
  };
  const restartBrowser = async () => {
    for (const g of games) kill(g);
    b.restartBrowser();
    for (const [tabId] of history) history.set(tabId, { docs: [b.doc(tabId)], at: 0 });
    tasks.length = 0;
    restartWorker();
    model.loseSession();
    lastHolder = null;
    await worker.startup();
    model.recoverHand();
    checkStorage("after a browser restart");
  };

  /** A link or a reload: the old document goes to the cache, a new one loads; the relay reports it. */
  const navigate = (tabId: number, via: "link" | "plain", reportDelay?: number) => {
    const g = liveGame(tabId);
    const go = () => {
      const old = games.find((x) => x.tabId === tabId && b.doc(tabId) === x.documentId && !x.dead);
      if (old) old.frozen = true;
      const relay = b.relayRegistered();
      const doc = b.navigate(tabId);
      const hist = tabHistory(tabId);
      hist.docs = [...hist.docs.slice(0, hist.at + 1), doc];
      hist.at = hist.docs.length - 1;
      if (relay) relayReport(tabId, doc, now, reportDelay);
    };
    if (via === "link" && g && g.ns) {
      void g.session.idle().then(async () => {
        const reply = (await send(g, { v: 1, t: "game.linkUsed", linkText: "Kettle", held: heldOf(g) }, { reliable: true })) as { ok: boolean } | undefined;
        if (reply?.ok && !g.dead && !g.frozen) go();
      });
    } else go();
  };
  /** What the game shows in hand: the latest view's. */
  const heldOf = (g: Game): Item | null => g.session.view()?.items.find((i) => i.held) ?? null;
  /** The relay in a document reports its activation (a load or a restore). */
  const relayReport = (tabId: number, documentId: string, at: number, delay?: number) => {
    const s: Sender = { id: RUNTIME, url: WIKI + "Page", tab: { id: tabId, url: WIKI + "Page" }, documentId, frameId: 0, documentLifecycle: "active" };
    schedule(delay ?? leg(), async () => {
      await deliver({ v: 1, t: "relay.pageLoaded", at }, s);
    });
  };
  /** Back or Forward: a cached document comes back; its game asks to resume, and the relay reports too. */
  const go = (tabId: number, by: -1 | 1) => {
    const hist = tabHistory(tabId);
    const to = hist.at + by;
    if (to < 0 || to >= hist.docs.length) return false;
    const cur = games.find((x) => x.tabId === tabId && b.doc(tabId) === x.documentId && !x.dead);
    if (cur) cur.frozen = true;
    hist.at = to;
    const doc = hist.docs[to]!;
    const g = games.find((x) => x.documentId === doc && !x.dead);
    const relay = b.relayRegistered();
    if (g) {
      b.restore(tabId, doc);
      g.frozen = false;
      for (let i = frozenReplies.length - 1; i >= 0; i--) {
        const r = frozenReplies[i]!;
        if (r.g === g) {
          frozenReplies.splice(i, 1);
          r.resolve(undefined); // the port closed while it was cached
        }
      }
      const at = now;
      void send(g, { v: 1, t: "game.resume", page: pageOf(doc), at }, { reliable: true }).then((raw) => {
        const reply = raw as { ok: boolean; data: Arrival | null } | undefined;
        if (g.dead) return;
        if (!reply || !reply.ok || reply.data === null) teardown(g);
        else welcome(g, reply.data);
      });
      if (relay) relayReport(tabId, doc, at);
    } else {
      b.show(tabId, doc);
      if (relay) relayReport(tabId, doc, now);
    }
    return true;
  };

  /** "Bring him here?": yes is a claim; no tears this game down. */
  const answerClaim = (g: Game, yes: boolean) => {
    g.asking = false;
    if (!yes) {
      void send(g, { v: 1, t: "game.claim", confirm: false, page: pageOf(g.documentId) }, { reliable: true });
      teardown(g);
      return;
    }
    void send(g, { v: 1, t: "game.claim", confirm: true, page: pageOf(g.documentId) }, { reliable: true }).then((raw) => {
      const reply = raw as { ok: boolean; data: Arrival | null } | undefined;
      if (g.dead) return;
      if (!reply?.ok || !reply.data) teardown(g);
      else welcome(g, reply.data);
    });
  };
  /** Escape: the game ends here and tells the worker. */
  const escape = (g: Game) => {
    void send(g, { v: 1, t: "game.toggle" }, { reliable: true });
    kill(g);
    b.running.delete(g.tabId);
    b.ended.add(g.tabId);
  };
  /** A crash (or a closed tab): the game is gone without a word. */
  const crashGame = (g: Game) => {
    kill(g);
    b.running.delete(g.tabId);
  };

  const newItem = () => makeItem(`p${++itemSeq}`);

  return {
    b,
    model,
    games,
    stats,
    count,
    replies,
    /** game.ready from a game made with manualReady, after `delay` ms more. */
    ready: (g: Game, delay = 0) => ready(g, delay),
    /** The next `t` the game sends is answered `replyMs` later than usual; with copies 2, it's delivered twice and the second reply is the late one. */
    slowNext: (t: string, replyMs: number, copies = 1) => slow.push({ t, replyMs, copies }),
    /** Runs `during` as the next inventory write starts, before it resolves. */
    duringNextWrite: (during: () => void | Promise<void>) => (beforeWrite = during),
    log,
    now: () => now,
    setFaults: (f: Faults) => (faults = f),
    worker: () => worker,
    restartWorker,
    /** The worker will stop around the storage write of the next operation it handles. */
    armCrash: (k: "before-set" | "after-set") => (armed = k),
    openTab: (tabId: number) => {
      b.openTab(tabId);
      history.set(tabId, { docs: [b.doc(tabId)], at: 0 });
    },
    closeTab: (tabId: number) => {
      for (const g of games) if (g.tabId === tabId) kill(g);
      b.close(tabId);
      history.delete(tabId);
    },
    toolbar,
    installed,
    restartBrowser,
    navigate,
    go,
    answerClaim,
    escape,
    crashGame,
    liveGame,
    newItem,
    send,
    deliver,
    senderOf,
    runOne,
    advance,
    settle,
    checkConverged,
    checkStorage,
    inventory,
    activeGame,
    relayReport,
    /** Seeds the Store as if earlier play left it (meta at version 3). */
    seedStore: (items: { item: Item; place: Place }[]) => {
      b.local.set("meta", { schemaVersion: 3 });
      b.local.set("inventory", {
        rev: 1,
        items: items.map(({ item, place }) => ({ ...item, held: place === "hand", ...(place === "rest" ? { resting: true } : {}) })),
        ops: [],
        hw: {},
      });
      model.seed(
        items.map(({ item, place }) => {
          const { held: _h, ...body } = item;
          return { id: item.id, place, body };
        }),
        1,
      );
    },
  };
};

export type { Inventory };
