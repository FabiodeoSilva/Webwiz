import { describe, expect, it } from "vitest";
import { LocalRoomAuthority, type Anchor } from "@webwiz/protocol";
import { returnUnpublishedGrab } from "../lib/grab-rollback";

const at: Anchor = { kind: "text", block: { fp: 1, occ: 0, sec: 2, ord: 0, quote: "Lead" }, offset: 4 };
const obj = "l:p1";

describe("unpublished authority grant rollback", () => {
  it("returns an accepted but unpublished object home, including ownership version advancement", async () => {
    const authority = new LocalRoomAuthority();
    const room = authority.as("local");
    const granted = await room.grab({ obj, t: 0 });
    if (!granted.ok) throw new Error("fixture grab was refused");
    expect(await room.heal({ obj })).toEqual({ ok: false, error: "locked" }); // planted old behavior
    expect(authority.snapshot()).toEqual([{ obj, state: "held", owner: "local", ownership: 1 }]);
    await returnUnpublishedGrab(room, granted.data, at);
    expect(authority.snapshot()).toEqual([]);
    expect(await room.grab({ obj, t: 1 })).toEqual({ ok: true, data: { obj, owner: "local", ownership: 3 } });
  });

  it("does not heal after a stale settle, including another owner's newer resting object", async () => {
    const authority = new LocalRoomAuthority();
    const a = authority.as("alice"), b = authority.as("bob");
    const g = await a.grab({ obj, t: 0 });
    if (!g.ok) throw new Error("fixture grab was refused");
    expect(await a.settle({ obj, ownership: 1, rest: { on: at } })).toEqual({ ok: true, data: { ownership: 1 } });
    expect(await b.grab({ obj, t: 1 })).toEqual({ ok: true, data: { obj, owner: "bob", ownership: 2 } });
    expect(await b.settle({ obj, ownership: 2, rest: { on: at } })).toEqual({ ok: true, data: { ownership: 2 } });
    await returnUnpublishedGrab(a, g.data, at);
    expect(authority.snapshot()).toEqual([{ obj, state: "resting", ownership: 2, rest: { on: at } }]);
  });

  it("waits for the settle confirmation before sending heal", async () => {
    const authority = new LocalRoomAuthority();
    const room = authority.as("local");
    const g = await room.grab({ obj, t: 0 });
    if (!g.ok) throw new Error("fixture grab was refused");
    let release!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    let healed = 0;
    const delayed = { ...room, settle: async (msg: Parameters<typeof room.settle>[0]) => {
      const res = await room.settle(msg);
      await hold;
      return res;
    }, heal: (msg: Parameters<typeof room.heal>[0]) => { healed++; return room.heal(msg); } };
    const returned = returnUnpublishedGrab(delayed, g.data, at);
    expect(healed).toBe(0);
    expect(authority.snapshot()[0]?.state).toBe("resting");
    release();
    await returned;
    expect(healed).toBe(1);
    expect(authority.snapshot()).toEqual([]);
  });
});
