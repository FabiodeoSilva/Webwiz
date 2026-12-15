// Seeded random sequences for the H1 harness (docs/plans/H1.md, "Randomized
// sequences"): grab, stow, take, throw, put down, travel, Back, Forward, dismiss and
// summon in two tabs, with messages delayed, reordered, duplicated or dropped and
// the worker restarted between any two steps. Each step is named, so a failing
// seed prints the sequence that broke it.
import { seededRng } from "@webwiz/protocol";
import { CHAOS, createWorld, makeItem, type Game, type World } from "./harness";

export type Step = string;

const STORE_ACTIONS = ["grab", "grab", "throw", "stow", "stow", "take", "take", "rest", "add", "remove", "read"] as const;
const WORLD_ACTIONS = [
  "summon",
  "summon",
  "toolbar-other",
  "escape",
  "crash",
  "link",
  "link",
  "reload",
  "back",
  "forward",
  "claim-yes",
  "claim-no",
  "tick",
  "tick",
  "worker-restart",
  "worker-dies",
  "update",
  "browser-restart",
  "close-tab",
  "late-relay",
] as const;

/** One player or browser action; returns its name, or null when it didn't apply. */
const act = async (w: World, rand: () => number, tabs: number[]): Promise<Step | null> => {
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
  const tabId = pick(tabs);
  const g = w.liveGame(tabId);
  if (rand() < 0.55 && g && g.ns && !g.asking && !g.session.reconnecting()) return storeAction(w, g, pick(STORE_ACTIONS), rand);
  const a = pick(WORLD_ACTIONS);
  switch (a) {
    case "summon":
      await w.toolbar(tabId);
      return `toolbar(${tabId})`;
    case "toolbar-other": {
      const other = tabs.find((t) => t !== tabId);
      if (other === undefined) return null;
      await w.toolbar(other);
      return `toolbar(${other})`;
    }
    case "escape":
      if (!g || !g.ns) return null;
      w.escape(g);
      return `escape(${tabId})`;
    case "crash":
      if (!g) return null;
      w.crashGame(g);
      return `crash(${tabId})`;
    case "link":
      w.navigate(tabId, "link");
      return `link(${tabId})`;
    case "reload":
      w.navigate(tabId, "plain");
      return `reload(${tabId})`;
    case "back":
      return w.go(tabId, -1) ? `back(${tabId})` : null;
    case "forward":
      return w.go(tabId, 1) ? `forward(${tabId})` : null;
    case "claim-yes":
    case "claim-no": {
      const asking = w.games.find((x) => x.asking && !x.dead && !x.frozen);
      if (!asking) return null;
      w.answerClaim(asking, a === "claim-yes");
      return `${a}(${asking.tabId})`;
    }
    case "tick": {
      const ms = Math.floor(rand() * 2600);
      await w.advance(ms);
      return `tick(${ms})`;
    }
    case "worker-restart":
      w.restartWorker();
      return "worker-restart";
    case "worker-dies": {
      const k = rand() < 0.5 ? "before-set" : "after-set";
      w.armCrash(k);
      return `worker-dies(${k})`;
    }
    case "update":
      await w.installed();
      return "update";
    case "browser-restart":
      await w.restartBrowser();
      return "browser-restart";
    case "close-tab": {
      if (tabs.length < 2) return null;
      w.closeTab(tabId);
      tabs.splice(tabs.indexOf(tabId), 1);
      const fresh = Math.max(...tabs, tabId) + 1;
      w.openTab(fresh);
      tabs.push(fresh);
      return `close(${tabId}) open(${fresh})`;
    }
    case "late-relay": {
      // The current document reports again, late (a duplicate or an older activation).
      const doc = w.b.doc(tabId);
      if (!w.b.relayRegistered()) return null;
      w.relayReport(tabId, doc, w.now() - Math.floor(rand() * 500), 300 + Math.floor(rand() * 400));
      return `late-relay(${tabId})`;
    }
  }
};

let added = 0;
const storeAction = (w: World, g: Game, a: (typeof STORE_ACTIONS)[number], rand: () => number): Step | null => {
  const view = g.session.view();
  const rev = view?.rev ?? 0;
  const hand = view?.items.find((i) => i.held) ?? null;
  const bag = view?.items.filter((i) => !i.held && !(i as { resting?: boolean }).resting) ?? [];
  const pick = <T,>(xs: readonly T[]): T | undefined => xs[Math.floor(rand() * xs.length)];
  switch (a) {
    case "grab":
      void g.session.hand(w.newItem());
      return `grab(${g.tabId})`;
    case "throw":
      if (!hand) return null;
      void g.session.hand(null);
      return `throw(${g.tabId})`;
    case "stow":
      void g.session.authority.stowHeld(rev);
      return `stow(${g.tabId}@${rev})`;
    case "take": {
      const it = pick(bag);
      if (!it) return null;
      void g.session.authority.takeItem(it.id, rev);
      return `take(${g.tabId},${it.id}@${rev})`;
    }
    case "rest":
      if (!hand) return null;
      void g.session.authority.restHeld(hand.id);
      return `rest(${g.tabId},${hand.id})`;
    case "add":
      void g.session.authority.addItem(makeItem(`a${++added}`), rev);
      return `add(${g.tabId}@${rev})`;
    case "remove": {
      const it = pick(view?.items ?? []);
      if (!it) return null;
      void g.session.authority.removeItem(it.id, rev);
      return `remove(${g.tabId},${it.id}@${rev})`;
    }
    case "read":
      void g.session.authority.getInventory();
      return `read(${g.tabId})`;
  }
};

/**
 * One seeded run: `steps` actions, each followed by some of the network's and
 * timers' tasks, then everything settles and the views must converge (I10).
 * Throws an InvariantError naming the seed and the steps so far.
 */
export const runSeed = async (seed: number, latencyMs: number, steps = 30, log?: string[]): Promise<{ steps: Step[]; stats: Map<string, number> }> => {
  const rand = seededRng(seed * 7919 + latencyMs);
  const done: Step[] = [];
  const w = createWorld({ latencyMs, seed, faults: CHAOS, ...(log ? { log } : {}) });
  const tabs = [1, 2];
  for (const t of tabs) w.openTab(t);
  // A third of the runs start with the bag nearly or exactly full (R3-07, I7).
  if (rand() < 0.33) {
    const n = rand() < 0.5 ? 40 : 39;
    w.seedStore(Array.from({ length: n }, (_, i) => ({ item: makeItem(`b${i}`), place: "bag" as const })));
  }
  try {
    for (let i = 0; i < steps; i++) {
      const s = await act(w, rand, tabs);
      if (s) done.push(s);
      const runs = Math.floor(rand() * 6);
      for (let k = 0; k < runs; k++) if (!(await w.runOne())) break;
      if (rand() < 0.1) {
        await w.checkConverged();
        done.push("settle");
      }
    }
    await w.checkConverged();
  } catch (e) {
    (e as Error).message += `\n  seed ${seed} at ${latencyMs} ms after: ${done.join(", ")}`;
    throw e;
  }
  return { steps: done, stats: w.stats };
};
