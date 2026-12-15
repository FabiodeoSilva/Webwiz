import { describe, expect, it } from "vitest";
import { decideClaim, type Holder } from "../lib/sw/claims";

let minted = 0;
const mint = () => `ns-${++minted}`;
const holder = (over: Partial<Holder> = {}): Holder => ({ tabId: 1, documentId: "A", epoch: 3, ns: "ns-a", activation: 1_000, state: "active", ...over });

describe("claims (H1, \"Claims\")", () => {
  it("a later activation commits: epoch + 1, a new namespace, the new document, transferring", () => {
    const d = decideClaim(holder(), { kind: "load", tabId: 1, documentId: "B", activation: 1_500 }, mint);
    expect(d).toEqual({ kind: "commit", holder: { tabId: 1, documentId: "B", epoch: 4, ns: expect.stringMatching(/^ns-/), activation: 1_500, state: "transferring" } });
  });

  it("T17: the holder again at the same activation is a duplicate: no new epoch or namespace", () => {
    expect(decideClaim(holder(), { kind: "load", tabId: 1, documentId: "A", activation: 1_000 }, mint)).toEqual({ kind: "duplicate" });
  });

  it("T16, T18: an equal or earlier activation is superseded, from any document", () => {
    expect(decideClaim(holder(), { kind: "load", tabId: 1, documentId: "B", activation: 999 }, mint)).toEqual({ kind: "superseded" });
    expect(decideClaim(holder(), { kind: "load", tabId: 1, documentId: "B", activation: 1_000 }, mint)).toEqual({ kind: "superseded" });
    expect(decideClaim(holder(), { kind: "load", tabId: 1, documentId: "A", activation: 900 }, mint)).toEqual({ kind: "superseded" });
  });

  it("the holder's own document restored later (Back/Forward) commits a new epoch", () => {
    const d = decideClaim(holder(), { kind: "load", tabId: 1, documentId: "A", activation: 2_000 }, mint);
    expect(d.kind).toBe("commit");
    if (d.kind === "commit") expect(d.holder.ns).not.toBe("ns-a");
  });

  it("a summon always commits, even at an earlier time (the clock moved back): starting", () => {
    const d = decideClaim(holder(), { kind: "summon", tabId: 2, documentId: "C", activation: 10 }, mint);
    expect(d).toEqual({ kind: "commit", holder: { tabId: 2, documentId: "C", epoch: 4, ns: expect.any(String), activation: 10, state: "starting" } });
  });

  it("with no game, the first claim is epoch 1", () => {
    const d = decideClaim(null, { kind: "summon", tabId: 1, documentId: "A", activation: 5 }, mint);
    expect(d.kind === "commit" && d.holder.epoch).toBe(1);
  });

  it("every commit mints a namespace never used before", () => {
    const seen = new Set<string>();
    let h: Holder | null = null;
    for (let i = 0; i < 20; i++) {
      const d = decideClaim(h, { kind: i % 3 ? "load" : "summon", tabId: 1, documentId: `D${i}`, activation: 1_000 + i }, mint);
      if (d.kind !== "commit") throw new Error("expected a commit");
      expect(seen.has(d.holder.ns)).toBe(false);
      seen.add(d.holder.ns);
      h = d.holder;
    }
  });
});
