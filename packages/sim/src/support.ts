// A support graph connects whole detachable assemblies, independently of
// internal material bonds. Roots are authored page attachments; an edge is
// a load path to another assembly, not a new rigid-body joint.
export type SupportNode = Readonly<{ key: string; compound: number | null; rooted: boolean }>;
export type SupportNetwork = Readonly<{
  nodes: readonly SupportNode[];
  bonds: readonly Readonly<{ a: string; b: string }>[];
}>;

const cmp = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
export const validSupportNetwork = (network: SupportNetwork): boolean => {
  const { nodes, bonds } = network;
  if (!nodes.length || nodes.length > 64 || bonds.length > nodes.length * 4) return false;
  const keys = new Set(nodes.map((n) => n.key));
  const ids = nodes.flatMap((n) => n.compound === null ? [] : [n.compound]);
  if (keys.size !== nodes.length || keys.has("") || new Set(ids).size !== ids.length ||
      ids.some((id) => !Number.isSafeInteger(id) || id < 1) || !nodes.some((n) => n.rooted)) return false;
  const seen = new Set<string>();
  for (const { a, b } of bonds) {
    const edge = JSON.stringify([a,b].sort(cmp));
    if (!keys.has(a) || !keys.has(b) || a === b || seen.has(edge)) return false;
    seen.add(edge);
  }
  return reachableSupports(network, keys).size === keys.size;
};

const adjacent = (network: SupportNetwork) => {
  const result = new Map(network.nodes.map((n) => [n.key, [] as string[]]));
  for (const { a, b } of network.bonds) {
    result.get(a)?.push(b);
    result.get(b)?.push(a);
  }
  for (const values of result.values()) values.sort(cmp);
  return result;
};

/** The intact nodes connected to a surviving root, in deterministic order. */
export const reachableSupports = (network: SupportNetwork, present: ReadonlySet<string>): Set<string> => {
  const adj = adjacent(network);
  const queue = network.nodes.filter((n) => n.rooted && present.has(n.key)).map((n) => n.key).sort(cmp);
  const reached = new Set(queue);
  for (let i = 0; i < queue.length; i++) for (const key of adj.get(queue[i]!) ?? []) {
    if (present.has(key) && !reached.has(key)) { reached.add(key); queue.push(key); }
  }
  return reached;
};

/** Removing a support is hypothetical until the caller reserves the whole
 * release. Count independent immediate routes without letting a node
 * support itself through a cycle. Only newly unsupported nodes cascade:
 * a previously isolated, restored node remains weak until an impact. */
export const planSupportLoss = (network: SupportNetwork, present: ReadonlySet<string>, target: string) => {
  const node = network.nodes.find((n) => n.key === target);
  if (!node || !present.has(target)) return null;
  const neighbors = adjacent(network).get(target) ?? [];
  const allOthers = new Set(network.nodes.map((n) => n.key).filter((k) => k !== target));
  const remaining = new Set([...present].filter((k) => k !== target));
  const fullRoutes = reachableSupports(network, allOthers);
  const after = reachableSupports(network, remaining);
  const before = reachableSupports(network, present);
  const original = neighbors.filter((k) => fullRoutes.has(k)).length;
  const surviving = neighbors.filter((k) => after.has(k)).length;
  return {
    // A restored isolated part is still hittable, not magically invulnerable.
    strength: node.rooted ? 1 : Math.max(0.25, original ? surviving / original : 1),
    collapse: [...remaining].filter((k) => before.has(k) && !after.has(k)).sort(cmp),
  };
};
