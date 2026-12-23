// Test-only invariant: compare identities, never just aggregate counts.
export type CensusBody = Readonly<{ id: number; loose: boolean; atoms: readonly string[] }>;
export type CensusEvent =
  | Readonly<{ kind: "loose"; id: number; atoms: readonly string[] }>
  | Readonly<{ kind: "split"; from: number; id: number; atoms: readonly string[] }>
  | Readonly<{ kind: "cracked" | "cut" | "dormant" | "woken" }>;

export const fractureCensus = (
  originals: readonly string[],
  bodies: readonly CensusBody[],
  holes: readonly string[],
  events: readonly CensusEvent[],
): string[] => {
  const errors: string[] = [];
  const wanted = new Set(originals);
  if (wanted.size !== originals.length) errors.push("duplicate original key");
  const byBody = new Set<number>();
  const seen = new Map<string, number>();
  const loose = new Map<number, Set<string>>();
  const looseKeys = new Set<string>();
  for (const body of bodies) {
    if (byBody.has(body.id)) errors.push(`duplicate body ${body.id}`);
    byBody.add(body.id);
    if (!body.atoms.length) errors.push(`empty body ${body.id}`);
    if (body.loose) loose.set(body.id, new Set(body.atoms));
    for (const key of body.atoms) {
      if (!wanted.has(key)) errors.push(`unknown atom ${key}`);
      if (seen.has(key)) errors.push(`duplicate atom ${key}`);
      seen.set(key, body.id);
      if (body.loose) looseKeys.add(key);
    }
  }
  for (const key of wanted) if (!seen.has(key)) errors.push(`missing atom ${key}`);
  const masked = new Set<string>();
  for (const key of holes) {
    if (masked.has(key)) errors.push(`duplicate mask ${key}`);
    masked.add(key);
    if (!looseKeys.has(key)) errors.push(`mask without loose atom ${key}`);
  }
  for (const key of looseKeys) if (!masked.has(key)) errors.push(`loose atom without mask ${key}`);

  // Independently replay the event stream. For these no-healing/no-grab scenes a
  // loose body can only be born by a loose event or a non-empty proper split.
  const replay = new Map<number, Set<string>>();
  const freed = new Set<string>();
  for (const event of events) {
    if (event.kind !== "loose" && event.kind !== "split") continue;
    const atoms = new Set(event.atoms);
    if (!atoms.size || atoms.size !== event.atoms.length) errors.push(`invalid event atoms for ${event.id}`);
    if (replay.has(event.id)) errors.push(`reused loose body ${event.id}`);
    if (event.kind === "loose") {
      for (const key of atoms) {
        if (!wanted.has(key)) errors.push(`event for unknown atom ${key}`);
        if (freed.has(key)) errors.push(`atom freed twice ${key}`);
        freed.add(key);
      }
    } else {
      const parent = replay.get(event.from);
      if (!parent) errors.push(`split without parent ${event.from}`);
      else {
        for (const key of atoms) if (!parent.delete(key)) errors.push(`split of absent atom ${key}`);
        if (!parent.size) errors.push(`split emptied parent ${event.from}`);
      }
    }
    replay.set(event.id, atoms);
  }
  const ids = new Set([...loose.keys(), ...replay.keys()]);
  for (const id of ids) {
    const actual = loose.get(id);
    const reported = replay.get(id);
    if (!actual || !reported || actual.size !== reported.size || [...actual].some((key) => !reported.has(key))) {
      errors.push(`event/body ownership mismatch ${id}`);
    }
  }
  return errors;
};
