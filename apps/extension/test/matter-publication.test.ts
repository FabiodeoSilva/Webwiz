import { describe, expect, it } from "vitest";
import { publishMatter } from "../lib/matter-publication";
import { publishBody, publishCohorts } from "../lib/fracture";

describe("S2 publication boundary",()=>{
  it("compensates source claim, mask and solver allocation in reverse order on a view failure",()=>{
    const owned=new Set<string>(), order:string[]=[];
    const result=publishMatter(tx=>{
      for (const key of ["claim","mask","body"]) {
        owned.add(key);
        tx.undo(()=>{owned.delete(key);order.push(key);});
      }
      throw Error("renderer failed");
    });
    expect(result).toBeNull();
    expect([...owned]).toEqual([]);
    expect(order).toEqual(["body","mask","claim"]);
  });
  it("does not compensate successful publication",()=>{
    let closed=0;
    expect(publishMatter(tx=>{tx.undo(()=>{closed++;});return {body:7};})).toEqual({body:7});
    expect(closed).toBe(0);
  });
  it("attempts all compensation even when a cleanup throws",()=>{
    const order:number[]=[];
    expect(()=>publishMatter(tx=>{
      tx.undo(()=>{order.push(1);});
      tx.undo(()=>{order.push(2);throw Error("cleanup");});
      tx.undo(()=>{order.push(3);});
      return null;
    })).toThrow("cleanup");
    expect(order).toEqual([3,2,1]);
  });
  for (const cohort of [false,true]) it(`rolls back partial views and ${cohort?"shared":"individual"} masks on a late view failure`,()=>{
    const words=["a0","a1","b0","b1"], masks=new Set<number>(), views=new Set<string>();
    let next=1;
    const open=()=>{const id=next++;masks.add(id);return id;};
    const common={close:(id:number)=>{masks.delete(id);},view:(w:string)=>{
      if (w==="b1") throw Error("view failed");
      views.add(w);return w;
    },destroy:(w:string)=>{views.delete(w);}};
    const result=cohort?publishCohorts(words,{...common,key:w=>w[0]!,valid:g=>g.length===2,open}):publishBody(words,{...common,open});
    expect(result).toBeNull();
    expect([...masks]).toEqual([]);
    expect([...views]).toEqual([]);
  });
});
