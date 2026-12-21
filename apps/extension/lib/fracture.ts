// All visible matter uses the same synchronous publication boundary.
// Cohorts share a mask; each atom still gets an independent view. The caller
// owns the source claim and solver release, and compensates both on refusal.
import { publishMatter } from "./matter-publication";

type Publication<W,V> = { close(hole: number): void; view(word: W): V; destroy?(view: V): void };

export const publishBody = <W,V>(
  words: readonly W[],
  o: Publication<W,V> & { open(word: W): number | null },
): { word: W; view: V; hole: number }[] | null =>
  publishMatter(tx=>{
    const holes: number[]=[];
    for (const word of words) {
      const hole=o.open(word);
      if (hole===null) return null;
      tx.undo(()=>o.close(hole));
      holes.push(hole);
    }
    return words.map((word,i)=>{
      const view=o.view(word);
      tx.undo(()=>o.destroy?.(view));
      return {word,view,hole:holes[i]!};
    });
  });

/** Reserve every source mask before making any views. Preserve word order
 * so body/event partitioning stays exactly as received. */
export const publishCohorts = <W,V>(
  words: readonly W[],
  o: Publication<W,V> & { key(word: W): string; valid(group: readonly W[]): boolean; open(group: readonly W[]): number | null },
): { word: W; view: V; hole: number }[] | null =>
  publishMatter(tx=>{
    const groups=new Map<string,W[]>();
    for (const word of words) {
      const key=o.key(word), group=groups.get(key)??[];
      group.push(word);
      groups.set(key,group);
    }
    if ([...groups.values()].some(group=>!o.valid(group))) return null;
    const opened=new Map<string,number>();
    for (const [key,group] of groups) {
      const hole=o.open(group);
      if (hole===null) return null;
      tx.undo(()=>o.close(hole));
      opened.set(key,hole);
    }
    return words.map(word=>{
      const view=o.view(word);
      tx.undo(()=>o.destroy?.(view));
      return {word,view,hole:opened.get(o.key(word))!};
    });
  });
