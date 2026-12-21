import { describe, expect, it } from "vitest";
import { createSourceOwnership, type MatterSourceSpan } from "../src/index.js";

const span = (start: number, end: number, block = "text:0"): MatterSourceSpan => ({ block,start,end });
const view = (s: ReturnType<typeof createSourceOwnership>) => s.partition(span(0,10)).map(({start,end,owner}) => [start,end,owner]);

describe("semantic source ownership", () => {
  it("represents dormant gaps without allocating owners, and transfers exact spans through a split and restoration", () => {
    const s = createSourceOwnership();
    expect(view(s)).toEqual([[0,10,null]]);
    expect(s.size()).toBe(0);
    expect(s.claim("body:1",[span(2,4),span(4,6)])).toBe(true);
    expect(view(s)).toEqual([[0,2,null],[2,4,"body:1"],[4,6,"body:1"],[6,10,null]]);
    s.move("body:1","body:2",x=>x.start===4);
    expect(view(s)).toEqual([[0,2,null],[2,4,"body:1"],[4,6,"body:2"],[6,10,null]]);
    s.release("body:1");
    s.move("body:2","body:3",()=>true);
    expect(s.size()).toBe(1);
    s.release("body:3");
    expect(view(s)).toEqual([[0,10,null]]);
    expect(s.size()).toBe(0);
  });

  it("preflights every interval and preserves exact boundaries on retries", () => {
    const s = createSourceOwnership();
    expect(s.claim("a",[span(2,4)])).toBe(true);
    expect(s.claim("a",[span(2,4)])).toBe(true);
    expect(s.claim("a",[span(3,5)])).toBe(false);
    expect(s.claim("b",[span(0,1),span(3,5)])).toBe(false);
    expect(s.claim("b",[span(5,8),span(7,9)])).toBe(false);
    expect(s.claim("b",[span(5,8),span(8,NaN)])).toBe(false);
    expect(view(s)).toEqual([[0,2,null],[2,4,"a"],[4,10,null]]);
    expect(s.claim("b",[span(0,1,"other")])).toBe(true);
  });

  it("rolls back refused or throwing solver publication without changing an existing claim", () => {
    const s = createSourceOwnership();
    s.claim("a",[span(2,4)]);
    expect(s.claim("a",[span(4,6)],()=>false)).toBe(false);
    expect(()=>s.claim("b",[span(6,8)],()=>{throw Error("publication");})).toThrow("publication");
    expect(view(s)).toEqual([[0,2,null],[2,4,"a"],[4,10,null]]);
    expect(s.size()).toBe(1);
  });

  it("supports fractional stroke coordinates and does not leak mutable claim records", () => {
    const s = createSourceOwnership();
    const first={block:"rule:1",start:0,end:1/3};
    expect(s.claim("a",[first])).toBe(true);
    first.end=1;
    expect(s.claim("b",[span(1/3,2/3,"rule:1")])).toBe(true);
    expect(s.claim("c",[span(0.25,0.5,"rule:1")])).toBe(false);
    const p=s.partition(span(0,1,"rule:1"));
    expect(p.map(x=>x.owner)).toEqual(["a","b",null]);
    expect(p[0]?.end).toBe(1/3);
  });
});
