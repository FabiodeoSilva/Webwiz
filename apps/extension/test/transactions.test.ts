// @vitest-environment happy-dom
// The matter transaction record (#206): real createProps transactions, seen through
// the same observer option a fuzzer harness passes, checked against invariants 2a,
// 5/7, 6 and 8 (test/support/tx-invariants.ts). Planted records prove each check fires.
import { describe, expect, it } from "vitest";
import { CLASSIFIER_RULES, DEFAULT_PROP_PHYSICS, DEFAULT_TUNING } from "@webwiz/content";
import { LocalRoomAuthority, withLatency, type Item } from "@webwiz/protocol";
import { createDocumentLayer } from "@webwiz/render";
import { buildLevel } from "@webwiz/sim";
import { createProps } from "../lib/props";
import type { TxRecord } from "../lib/props/transactions";
import { allInvariants, epochWitness, grantLifecycle, restoreDecision, sourceAgreement } from "./support/tx-invariants";

const item: Item = {
  id: "it-0123456789abcdef",
  snapshot: { kind: "word", text: "word", role: "body", w: 3, h: 1.2 },
  held: true,
  acquiredAt: 1,
  origin: "local",
  season: "s0",
};
const level = () => buildLevel({ platforms: [{ x0: 0, x1: 1000, y: 500, blockId: 0, charStart: 0, charEnd: 5, kind: "line" }], solids: [], width: 1000, height: 1000, contentEmPx: 16 });

const setup = () => {
  document.body.replaceChildren();
  const root = document.createElement("div");
  const p = document.createElement("p");
  p.textContent = "Some text to stand on.";
  root.append(p);
  document.body.append(root);
  const answers: (() => void)[] = [];
  const authority = new LocalRoomAuthority();
  const room = withLatency(authority.as("local"), { latencyMs: 100, delay: () => new Promise<void>((resolve) => answers.push(resolve)) });
  const records: TxRecord[] = [];
  const props = createProps({
    doc: document, page: null, win: window, root,
    layer: createDocumentLayer(document, "webwiz-test"),
    room, rules: CLASSIFIER_RULES, physics: DEFAULT_PROP_PHYSICS, gravityPx: DEFAULT_TUNING.gravity,
    now: () => 0, healAfterS: () => 2, send: () => {}, refused: () => {}, held: () => {},
    rest: async () => ({ ok: true, data: { rev: 1 } }), restRefused: () => {},
    transactions: (r) => records.push(structuredClone(r)),
  });
  props.setLevel(level());
  const answer = async () => {
    for (let i = 0; i < 6; i++) {
      for (const go of answers.splice(0)) go();
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  const wizard = { x: 100, y: 400, w: 20, h: 40, facing: 1 } as Parameters<typeof props.step>[0];
  return { props, records, answer, wizard, authority };
};

describe("matter transactions (#206)", () => {
  it("an arrival: granted, published, then removed and released, every invariant holding", async () => {
    const { props, records, answer, wizard, authority } = setup();
    props.arrive(item);
    props.step(wizard);
    props.processActions();
    await answer();
    expect(records.map((r) => `${r.tx}:${"outcome" in r ? r.outcome : ""}`)).toEqual(["grant:granted", "publish:commit"]);
    const commit = records[1]!;
    expect(commit).toMatchObject({ via: "grant", epoch: { witness: 1, commit: 1 } });
    expect(commit.tx === "publish" && commit.sources).toEqual([{ key: `prop:${commit.tx === "publish" ? commit.objs[0] : ""}`, span: null, owner: null, masked: false, drawn: "view" }]);
    props.reconcile(null);
    for (let i = 0; i < 4 && authority.snapshot().length > 0; i++) await answer();
    expect(records.map((r) => `${r.tx}:${"outcome" in r ? r.outcome : ""}`)).toEqual(["grant:granted", "publish:commit", "restore:commit", "release:ok"]);
    expect(records[2]).toMatchObject({ tx: "restore", via: "removed", sources: [{ owner: null, masked: false, drawn: "none" }] });
    expect(allInvariants(records)).toEqual([]);
    expect(props.status().transactions).toMatchObject({ grants: 1, commits: 1, releases: 1, restores: 1, refusals: 0 });
  });

  it("a grant answered after its prop left is released and never published", async () => {
    const { props, records, answer, wizard, authority } = setup();
    props.arrive(item);
    props.step(wizard);
    props.processActions();
    props.reconcile(null);
    await answer();
    for (let i = 0; i < 4 && authority.snapshot().length > 0; i++) await answer();
    expect(records.map((r) => `${r.tx}:${"outcome" in r ? r.outcome : ""}`)).toEqual(["restore:commit", "grant:late", "release:ok"]);
    expect(allInvariants(records)).toEqual([]);
    expect(authority.snapshot()).toEqual([]);
  });

  it("a layout epoch is recorded, and a held item is still held after it", async () => {
    const { props, records, answer, wizard } = setup();
    props.arrive(item);
    props.step(wizard);
    props.processActions();
    await answer();
    props.setLevel(level());
    expect(records.at(-1)).toEqual({ tx: "epoch", epoch: 1, kept: [] });
    const held = records.flatMap((r) => (r.tx === "publish" ? r.objs : []));
    expect(allInvariants(records, held)).toEqual([]);
    expect(grantLifecycle(records)).toHaveLength(1); // not released: it is still in hand
  });
});

describe("the invariant checks fire on planted records", () => {
  const src = { key: "w:1", span: { block: "b0", start: 0, end: 4 }, owner: "a", masked: true, drawn: "view" as const };
  const epoch = { witness: 1, commit: 1 };
  it("2a: a refused publication that left a mask, and a commit owned by someone else", () => {
    expect(sourceAgreement([{ tx: "publish", via: "fracture", outcome: "refuse", reason: "mask", objs: [], epoch, sources: [{ ...src, owner: null, drawn: "none" }] }])).toHaveLength(1);
    expect(sourceAgreement([{ tx: "publish", via: "fracture", outcome: "commit", objs: ["b"], epoch, sources: [src] }])).toHaveLength(1);
    expect(sourceAgreement([{ tx: "publish", via: "fracture", outcome: "commit", objs: ["a"], epoch, sources: [{ ...src, masked: false }] }])).toHaveLength(1);
    expect(sourceAgreement([{ tx: "publish", via: "fracture", outcome: "commit", objs: ["a"], epoch, sources: [src] }])).toEqual([]);
  });
  it("5/7: a double release, a release never granted, a late grant published", () => {
    const g: TxRecord = { tx: "grant", obj: "a", outcome: "granted", ownership: 3, pending: [] };
    const rel: TxRecord = { tx: "release", obj: "a", ownership: 3, outcome: "ok" };
    expect(grantLifecycle([g, rel, rel])).toHaveLength(1);
    expect(grantLifecycle([rel])).toHaveLength(1);
    expect(grantLifecycle([{ ...g, outcome: "late" }, { tx: "publish", via: "grant", outcome: "commit", objs: ["a"], epoch, sources: [] }, rel])).toHaveLength(1);
    expect(grantLifecycle([g, rel])).toEqual([]);
  });
  it("6: a heal over the wizard, a wait with a clear spot, a restore leaving an owner", () => {
    const box = { x: 0, y: 0, w: 10, h: 10 };
    const occ = { jay: box, held: [], resting: [], spots: [box] };
    expect(restoreDecision([{ tx: "restore", via: "heal", outcome: "commit", objs: ["a"], occupancy: occ, sources: [] }])).toHaveLength(1);
    expect(restoreDecision([{ tx: "restore", via: "heal", outcome: "wait", objs: ["a"], occupancy: { ...occ, jay: { x: 50, y: 50, w: 1, h: 1 } }, sources: [] }])).toHaveLength(1);
    expect(restoreDecision([{ tx: "restore", via: "epoch", outcome: "commit", objs: ["a"], occupancy: occ, sources: [src] }])).toHaveLength(1);
    expect(restoreDecision([{ tx: "restore", via: "epoch", outcome: "commit", objs: ["a"], occupancy: occ, sources: [] }])).toEqual([]);
  });
  it("8: a stale witness committed, a witness from a later epoch", () => {
    expect(epochWitness([{ tx: "publish", via: "grant", outcome: "commit", reason: "stale-witness", objs: ["a"], epoch, sources: [] }])).toHaveLength(1);
    expect(epochWitness([{ tx: "publish", via: "grant", outcome: "refuse", objs: ["a"], epoch: { witness: 2, commit: 1 }, sources: [] }])).toHaveLength(1);
  });
});
