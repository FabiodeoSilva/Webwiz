// Independent census of actual solver fixtures. A wrapper count alone cannot
// detect a body that was deleted from its Map but not destroyed in Planck.
export type FixtureTag =
  | { kind: "wall" | "platform" | "solid"; id: number }
  | { prop: number }
  | { piece: number; atom: string }
  | { pocket: number };

export type SolverBody = Readonly<{ fixtures: readonly (FixtureTag | null)[] }>;
export type SolverExpectation = Readonly<{
  statics: number;
  staticFixtures: ReadonlyMap<string, number>;
  props: readonly { id: number; fixtures: number }[];
  attached: readonly { id: number; atoms: readonly string[] }[];
  /** Blocks with a pocket behind the page (ADR-031): three edges each. */
  pockets: readonly number[];
}>;

const identity = (tag: FixtureTag) => {
  if ("prop" in tag) return `prop:${tag.prop}`;
  if ("piece" in tag) return `piece:${tag.piece}`;
  if ("pocket" in tag) return `pocket:${tag.pocket}`;
  return tag.kind === "wall" ? "wall" : `${tag.kind}:${tag.id}`;
};

export const resourceErrors = (bodies: readonly SolverBody[], expected: SolverExpectation): string[] => {
  const errors: string[] = [];
  const want = new Map<string, { count: number; atoms?: readonly string[] }>([
    ["wall", { count: 3 }],
    ...expected.props.map((p): [string, { count: number }] => [`prop:${p.id}`, { count: p.fixtures }]),
    ...expected.attached.map((p): [string, { count: number; atoms: readonly string[] }] => [`piece:${p.id}`, { count: p.atoms.length, atoms: p.atoms }]),
    ...expected.pockets.map((b): [string, { count: number }] => [`pocket:${b}`, { count: 3 }]),
  ]);
  const expectedTotal = 1 + expected.statics + expected.props.length + expected.attached.length + expected.pockets.length;
  if (bodies.length !== expectedTotal) errors.push(`body count ${bodies.length} instead of ${expectedTotal}`);
  const seen = new Set<string>();
  let statics = 0;
  for (const body of bodies) {
    const tags = body.fixtures;
    const first = tags[0];
    if (!first) {
      errors.push("empty or untagged solver body");
      continue;
    }
    const key = identity(first);
    if (seen.has(key)) errors.push(`duplicate solver body ${key}`);
    seen.add(key);
    if (tags.some((tag) => tag === null || identity(tag) !== key)) errors.push(`mixed fixture identities in ${key}`);
    if (key.startsWith("platform:") || key.startsWith("solid:")) {
      statics++;
      const count = expected.staticFixtures.get(key);
      if (count === undefined) errors.push(`obsolete static body ${key}`);
      else if (tags.length !== count) errors.push(`fixture count for ${key}: ${tags.length} instead of ${count}`);
      continue;
    }
    const w = want.get(key);
    if (!w) {
      errors.push(`orphan solver body ${key}`);
      continue;
    }
    if (tags.length !== w.count) errors.push(`fixture count for ${key}: ${tags.length} instead of ${w.count}`);
    if (w.atoms) {
      const actual = tags.flatMap((t) => t && "piece" in t ? [t.atom] : []).sort();
      if (JSON.stringify(actual) !== JSON.stringify([...w.atoms].sort())) errors.push(`wrong attached fixture identities in ${key}`);
    }
    if (key === "wall") {
      const walls = tags.flatMap((t) => t && "kind" in t && t.kind === "wall" ? [t.id] : []).sort();
      if (JSON.stringify(walls) !== "[0,1,2]") errors.push("wrong wall fixtures");
    }
  }
  for (const key of want.keys()) if (!seen.has(key)) errors.push(`missing solver body ${key}`);
  if (statics !== expected.statics) errors.push(`static body count ${statics} instead of ${expected.statics}`);
  return errors;
};
