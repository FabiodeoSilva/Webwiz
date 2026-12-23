// A1/L1: the engine, live-zone ledger and per-source claims must agree after
// each actual fracture/split. No renderer or DOM is faked into a physics result.
import { describe, expect, it } from "vitest";
import { DEFAULT_PIECE_PHYSICS, DEFAULT_PROP_PHYSICS, DEFAULT_TUNING } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { buildLevel, createPhysics } from "@webwiz/sim";
import { createLedger, claimGrab, type LiveAtom } from "../lib/ledger";
import { createPieces } from "../lib/pieces";
import { pieceObj } from "../lib/ledger";
import { publishBody } from "../lib/fracture";

// Two occurrences of the same fingerprint. Offsets are UTF-16 code units;
// the two blocks must never be conflated even when their words look identical.
const atoms: LiveAtom[] = [
  { key: "same:0:0", interval: { block: "same:0", start: 0, end: 5 } },
  { key: "same:0:6", interval: { block: "same:0", start: 6, end: 10 } },
  { key: "same:1:0", interval: { block: "same:1", start: 0, end: 5 } },
];
const keys = atoms.map((a) => a.key);

const host = () => {
  const ledger = createLedger();
  const pieces = createPieces({
    tuning: DEFAULT_PIECE_PHYSICS,
    read: () => { throw new Error("the transaction must not read layout"); },
    blockRefOf: () => null,
    taken: () => false,
    ledger,
    snapshot: () => null,
  });
  // Seed the public live ledger interface rather than pretend to measure DOM
  // geometry in Node. Only identity fields are exercised by take/healed/unloose.
  for (const atom of atoms) pieces.live().set(atom.key, { ...atom, interval: { ...atom.interval } });
  return { ledger, pieces };
};

const harness = () => {
  const { ledger, pieces } = host();
  const level = buildLevel({
    platforms: [{ x0: 0, x1: 1200, y: 600, blockId: 0, charStart: 0, charEnd: 20, kind: "line" }],
    solids: [], width: 1200, height: 1000, contentEmPx: 16,
  });
  const physics = createPhysics({ level, physics: DEFAULT_PROP_PHYSICS, gravityPx: DEFAULT_TUNING.gravity, rng: seededRng(1), pieces: DEFAULT_PIECE_PHYSICS });
  const parent = physics.addCompound([
    { key: keys[0]!, x: 330, y: 300, w: 40, h: 18 },
    { key: keys[1]!, x: 370, y: 300, w: 40, h: 18 },
  ])!;
  const other = physics.addCompound([{ key: keys[2]!, x: 950, y: 300, w: 40, h: 18 }])!;
  return { ledger, pieces, physics, parent, other };
};
type Harness = ReturnType<typeof harness>;
const unitOwners = (s: Pick<Harness, "ledger">, atom: LiveAtom): (string | null)[] => {
  const { block, start, end } = atom.interval;
  return Array.from({ length: end - start }, (_, i) => s.ledger.ownerOf({ block, start: start + i, end: start + i + 1 }));
};

/** Compare every UTF-16 unit and complete body key set, not just ledger size. */
const check = (s: Harness, absent: ReadonlySet<string> = new Set(), grabbed: ReadonlyMap<string, string> = new Map()) => {
  const { attached, loose } = s.physics.compounds();
  const actual = new Map<string, string | null>();
  for (const id of [...attached, ...loose]) {
    const keys = s.physics.atoms(id).map((a) => a.key);
    const isLoose = loose.includes(id);
    if (isLoose) expect(s.pieces.wordsOf(id).map((a) => a.key).sort()).toEqual([...keys].sort());
    else expect(s.pieces.wordsOf(id)).toEqual([]);
    for (const key of keys) {
      expect(actual.has(key), `duplicate body atom ${key}`).toBe(false);
      actual.set(key, isLoose ? pieceObj(id) : null);
    }
  }
  expect([...actual.keys()].sort()).toEqual(atoms.filter((atom) => !absent.has(atom.key)).map((a) => a.key).sort());
  expect(s.pieces.status().loose).toBe(loose.length);
  for (const atom of atoms) {
    const owner = grabbed.get(atom.key) ?? actual.get(atom.key) ?? null;
    expect(unitOwners(s, atom), atom.key).toEqual(Array(atom.interval.end - atom.interval.start).fill(owner));
    expect(s.pieces.live().has(atom.key), atom.key).toBe(actual.has(atom.key) && actual.get(atom.key) === null);
  }
  expect(s.ledger.size()).toBe(new Set([...actual.values(), ...grabbed.values()].filter((owner) => owner !== null)).size);
};

describe("fracture transaction conserves source identities", () => {
  it("actual two-word break, impact split, one-body heal and independent same-fingerprint grab", () => {
    const s = harness();
    check(s);
    const absorb = () => {
      const changes = s.pieces.take(s.physics.takeEvents());
      expect(changes.refused).toEqual([]);
      check(s);
      return changes;
    };
    s.physics.strike({ from: { x: 314, y: 280 }, to: { x: 314, y: 300 }, v: { x: 0, y: 500 }, mass: 1 });
    absorb();
    s.physics.strike({ from: { x: 352, y: 280 }, to: { x: 352, y: 300 }, v: { x: 0, y: 500 }, mass: 1 });
    expect(absorb().loosened.map((b) => b.words.map((w) => w.key))).toEqual([[keys[0], keys[1]]]);
    expect(s.physics.compounds().loose).toEqual([s.parent]);

    s.physics.throwProp(s.parent, 0, 1400);
    let child: number | undefined;
    for (let i = 0; i < 120 && child === undefined; i++) {
      s.physics.step();
      child = absorb().splits[0]?.body;
    }
    expect(child).toBeDefined();
    const healed = new Set(s.pieces.wordsOf(child!).map((w) => w.key));
    expect(healed.size).toBe(1);
    s.physics.removeProp(child!);
    s.pieces.healed(child!);
    check(s, healed);
    expect(s.ledger.ownerOf(atoms[2]!.interval)).toBeNull();

    // Claim the identical-looking word from a different occurrence; the
    // surviving parent remains independently owned.
    expect(claimGrab(s.ledger, s.pieces.live(), s.physics, "l:grab", atoms[2]!.interval)).toBe(true);
    check(s, new Set([...healed, keys[2]!]), new Map([[keys[2]!, "l:grab"]]));
    expect(s.pieces.wordsOf(s.parent)).toHaveLength(1);
    const survivor = s.pieces.wordsOf(s.parent)[0]!;
    expect(claimGrab(s.ledger, s.pieces.live(), s.physics, "l:duplicate", {
      ...survivor.interval, end: survivor.interval.start + 1,
    })).toBe(false);
    check(s, new Set([...healed, keys[2]!]), new Map([[keys[2]!, "l:grab"]]));

    s.physics.removeProp(s.parent);
    s.pieces.healed(s.parent);
    s.ledger.release("l:grab");
    check(s, new Set(keys));
    expect(s.physics.compounds()).toEqual({ attached: [], loose: [] });
    expect(s.physics.props()).toEqual([]);
  });

  it("late mask refusal rolls back the exact opened identities, then both claims of a split", () => {
    const s = host();
    const parent = 7;
    const change = s.pieces.take([
      { kind: "loose", id: parent, atoms: [keys[0]!, keys[1]!] },
      { kind: "split", from: parent, id: 99, atoms: [keys[1]!] },
    ]);
    expect(change.refused).toEqual([]);
    expect(unitOwners(s, atoms[0]!)).toEqual(Array(5).fill(pieceObj(parent)));
    expect(unitOwners(s, atoms[1]!)).toEqual(Array(4).fill(pieceObj(99)));
    const masks = new Map<number, string>();
    const closed: string[] = [];
    const published = publishBody(change.loosened[0]!.words, {
      open: (word) => {
        if (word.key === keys[1]) return null;
        masks.set(17, word.key);
        return 17;
      },
      close: (id) => {
        closed.push(masks.get(id)!);
        masks.delete(id);
      },
      view: () => { throw new Error("no view may be created on partial publication"); },
    });
    expect(published).toBeNull();
    expect([...masks]).toEqual([]);
    expect(closed).toEqual([keys[0]]);
    s.pieces.unloose(parent);
    s.pieces.unloose(99);
    expect(s.pieces.wordsOf(parent)).toEqual([]);
    expect(s.pieces.wordsOf(99)).toEqual([]);
    for (const atom of atoms) expect(unitOwners(s, atom)).toEqual(Array(atom.interval.end - atom.interval.start).fill(null));
    expect(s.ledger.size()).toBe(0);
    expect(s.pieces.status()).toMatchObject({ freed: 0, loose: 0, aborted: 2 });
  });

  it("one stale word refuses the entire compound and every descendant in the same event batch", () => {
    const s = host();
    const parent = 7;
    s.pieces.live().set(keys[1]!, { ...atoms[1]!, unchanged: () => false });
    const changed = s.pieces.take([
      { kind: "loose", id: parent, atoms: [keys[0]!, keys[1]!] },
      { kind: "split", from: parent, id: 99, atoms: [keys[1]!] },
      { kind: "split", from: 99, id: 100, atoms: [keys[1]!] },
    ]);
    expect(changed).toEqual({ loosened: [], splits: [], refused: [parent, 99, 100] });
    expect([...s.pieces.live().keys()].sort()).toEqual([...keys].sort());
    for (const atom of atoms) expect(unitOwners(s, atom)).toEqual(Array(atom.interval.end - atom.interval.start).fill(null));
    expect(s.ledger.size()).toBe(0);
    expect(s.pieces.status()).toMatchObject({ freed: 0, loose: 0, aborted: 0 });
  });
});
