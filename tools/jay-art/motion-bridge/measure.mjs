import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {convert} from './project.mjs';
import {solve} from '../rig-v6/rig.mjs';
const clips=JSON.parse(readFileSync('private.json'));
const maxima=[0,0],jumps=[0,0],slip=[0,0];
let pairs=0,active=0,total=0;
for(const c of clips){
 const runs=[convert(c,{travel:true,stabilize:false,plant:false}),convert(c,{travel:true})];
 const {locks}=runs[1];
 const centered=convert(c);
 total+=locks.length;
 let count=0;
 let gaps=[];
 for(const s of ['N','F']){
  let prev;
  for(const [i,lock] of locks.entries()){
   const rigs=runs.map(r=>solve(r.poses[i]));
   if(lock[s]){
    count++;
    gaps.push(1166-rigs[1]['Ball'+s].at[1]);
    const {worldX,rootX}=lock[s];
    assert(Math.abs(solve(centered.poses[i])['Ankle'+s].at[0]+rootX-worldX)<.01);
    if(i&&locks[i-1][s]?.worldX===worldX){
     pairs++;
     rigs.forEach((r,j)=>slip[j]+=Math.abs(r['Ball'+s].at[0]-prev[j]['Ball'+s].at[0]));
    }
   }
   if(i)runs.forEach(({poses},j)=>{
    for(const k of ['Shoulder','Elbow']){
     const d=Math.abs(poses[i].angles[k+s]-poses[i-1].angles[k+s]);
     if(k==='Shoulder')maxima[j]=Math.max(maxima[j],d);
     if(d>65)jumps[j]++;
     if(j===1)assert(d*c.fps<=961);
    }
   });
   prev=rigs;
  }
 }
 if(count)active++;
 if(count&&process.argv.includes('--verbose'))console.log(c.pack,c.name,count,Math.max(...gaps));
}
console.log({total,active,maxima,jumps,pairs,meanSlip:slip.map(x=>x/pairs)});
if(pairs)assert(slip[1]<.01*pairs);
