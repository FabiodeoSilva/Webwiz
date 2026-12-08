// The seeded generator the engine and the latency wrapper take (CLAUDE.md rule 3:
// no Math.random in sim or protocol). mulberry32: 32-bit state, numbers in [0, 1),
// the same sequence for the same seed on every runtime.
export const seededRng = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
