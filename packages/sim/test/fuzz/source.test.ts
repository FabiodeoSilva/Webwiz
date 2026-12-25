import { describe, expect, it } from "vitest";
import { seededRng } from "@webwiz/protocol";
import { createSourceOwnership, type MatterSourceSpan } from "../../src/matter-source.js";
import { campaign, requireInvariant, same, STEPS } from "../../../../tools/fuzz/campaign.js";

const kinds = ["claim", "refuse", "move", "release", "clear"] as const;
type Action = { kind: typeof kinds[number]; owner: number; to: number; block: number; start: number; length: number; second: boolean };
const generate = (seed: number): Action[] => {
  const rng = seededRng(seed);
  const pick = (n: number) => Math.floor(rng() * n);
  return Array.from({ length: STEPS }, () => ({
    kind: kinds[pick(kinds.length)]!, owner: pick(3), to: pick(3), block: pick(2), start: pick(12), length: 1 + pick(4), second: pick(2) === 1,
  }));
};

export const replay = (_seed: number, actions: readonly Action[]) => {
  const store = createSourceOwnership();
  // A dense, per-source-unit oracle independent of production's sparse partition.
  // Tokens retain the exact admitted atom boundary for retry/move semantics.
  type Token = { owner: string; first: number; last: number };
  const cells: (Token | null)[][] = Array.from({ length: 2 }, () => Array.from({ length: 16 }, () => null));
  const trace: unknown[] = [];
  const audit = () => {
    for (let b = 0; b < cells.length; b++) {
      const actual = store.partition({ block: `b${b}`, start: 0, end: 16 });
      const dense: (string | null)[] = [];
      let end = 0;
      for (const s of actual) {
        requireInvariant(s.start === end && s.end > s.start && s.end <= 16, "1", "partition has gap/overlap");
        for (let j = s.start; j < s.end; j++) dense.push(s.owner);
        end = s.end;
      }
      requireInvariant(end === 16 && same(dense, cells[b]!.map(c => c?.owner ?? null)), "1", "source owner partition mismatch");
    }
    requireInvariant(store.size() === new Set(cells.flat().flatMap(c => c ? [c.owner] : [])).size, "7", "orphan claim record");
    return cells.map((row, b) => store.partition({ block: `b${b}`, start: 0, end: row.length }));
  };
  for (const a of actions) {
    const owner = `o${a.owner}`, to = `o${a.to}`;
    const row = cells[a.block]!;
    const spans: MatterSourceSpan[] = [{ block: `b${a.block}`, start: a.start, end: a.start + a.length }];
    if (a.second) spans.push({ block: `b${a.block}`, start: Math.min(a.start + 1, 15), end: Math.min(a.start + 3, 16) });
    const before = audit();
    if (a.kind === "claim" || a.kind === "refuse") {
      const next = [...row];
      let fits = true;
      for (const s of spans) {
        for (let i = s.start; i < s.end; i++) {
          const c = next[i];
          if (c && !(c.owner === owner && c.first === s.start && c.last === s.end)) fits = false;
        }
        if (fits) for (let i = s.start; i < s.end; i++) next[i] = { owner, first: s.start, last: s.end };
      }
      const accepted = store.claim(owner, spans, () => a.kind !== "refuse");
      requireInvariant(accepted === (fits && a.kind === "claim"), "4", "claim accepted/refused incorrectly");
      if (accepted) cells[a.block] = next;
      else requireInvariant(same(before, audit()), "4", "declined claim mutated partition");
    } else if (a.kind === "move") {
      store.move(owner, to, s => s.block === `b${a.block}` && s.start >= a.start);
      for (let i = 0; i < row.length; i++) {
        const c = row[i];
        if (c?.owner === owner && c.first >= a.start) row[i] = { ...c, owner: to };
      }
    } else {
      if (a.kind === "clear") store.clear(); else store.release(owner);
      for (const r of cells) for (let i = 0; i < r.length; i++) if (a.kind === "clear" || r[i]?.owner === owner) r[i] = null;
    }
    trace.push(audit());
  }
  store.clear();
  requireInvariant(store.size() === 0, "7", "clear retained claims");
  return trace;
};

describe("Layer 1: source ownership fuzzer", () => {
  it("checks exclusive sparse claims against the dense oracle", async () => campaign("source", generate, replay), 60_000);
  it("rolls back the source claim even when the publication throws", () => {
    const store = createSourceOwnership();
    const span = { block: "b0", start: 0, end: 3 };
    expect(() => store.claim("o", [span], () => { throw new Error("injected"); })).toThrow("injected");
    expect(store.partition(span)).toEqual([{ ...span, owner: null }]);
    expect(store.size()).toBe(0);
  });
});
