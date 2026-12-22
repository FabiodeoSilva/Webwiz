// Test-only deterministic campaign and deletion shrinker. Actions are data;
// replay never regenerates them, so removing one action cannot change the rest.
export const SEEDS = 32;
export const STEPS = 96;
export const seedAt = (i: number): number => (0x9e3779b9 * (i + 1)) >>> 0;

export class Violation extends Error {
  constructor(readonly invariant: string, detail: string) { super(detail); }
}

export const requireInvariant = (ok: boolean, invariant: string, detail: string): void => {
  if (!ok) throw new Violation(invariant, detail);
};

export const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

type Replay<A> = (seed: number, actions: readonly A[]) => unknown | Promise<unknown>;
export const verifyReplay = async <A>(replay: Replay<A>, seed: number, actions: readonly A[]): Promise<void> => {
  const first = await replay(seed, actions);
  const second = await replay(seed, actions);
  requireInvariant(same(first, second), "10", "same explicit actions produced different traces");
};
const failure = async <A>(replay: Replay<A>, seed: number, actions: readonly A[]): Promise<Violation | null> => {
  try {
    await verifyReplay(replay, seed, actions);
    return null;
  } catch (error) {
    return error instanceof Violation ? error : new Violation("unexpected", String(error));
  }
};

// Chunk deletion, then individual deletion until no single action can be
// omitted while retaining the SAME invariant failure. Not a claim of global minimality.
export const minimize = async <A>(actions: readonly A[], fails: (candidate: readonly A[]) => Promise<boolean>): Promise<A[]> => {
  let current = [...actions];
  let granularity = 2;
  while (current.length > 0) {
    const size = Math.ceil(current.length / granularity);
    let reduced = false;
    for (let start = 0; start < current.length; start += size) {
      const next = current.slice(0, start).concat(current.slice(start + size));
      if (await fails(next)) {
        current = next;
        granularity = Math.max(2, granularity - 1);
        reduced = true;
        break;
      }
    }
    if (reduced) continue;
    if (size === 1) break;
    granularity = Math.min(current.length, granularity * 2);
  }
  return current;
};

export const campaign = async <A>(layer: string, generate: (seed: number) => A[], replay: Replay<A>, replayName = "replay"): Promise<void> => {
  for (let i = 0; i < SEEDS; i++) {
    const seed = seedAt(i);
    const actions = generate(seed);
    const problem = await failure(replay, seed, actions);
    if (!problem) continue;
    const reproduces = async (candidate: readonly A[]) => {
      const next = await failure(replay, seed, candidate);
      return next?.invariant === problem.invariant && next.message === problem.message;
    };
    const minimal = await minimize(actions, reproduces);
    const confirmed = await failure(replay, seed, minimal);
    const name = `regression ${layer} invariant ${problem.invariant} seed ${seed}`;
    throw new Error(JSON.stringify({
      name, layer, seed, invariant: problem.invariant, detail: confirmed?.message ?? problem.message, actions: minimal,
      regression: `it(${JSON.stringify(name)}, async () => { await verifyReplay(${replayName}, ${seed}, ${JSON.stringify(minimal)}); });`,
    }, null, 2));
  }
};
