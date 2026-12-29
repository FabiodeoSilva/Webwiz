import assert from 'node:assert/strict';
import {joints,solve,dist,diagnostic,pivotFoot,neutral,ends,ik,setAngle,retarget} from './rig.mjs';
import {studies,preset} from './poses.mjs';
let count=0,worst=0;
for(const [i,item] of studies.entries())for(const alt of item[2]?[false,true]:[false]){
 const p=preset(i,alt),r=solve(p),d=diagnostic(r);count++;
 assert.deepEqual(r,solve(p));
 assert(Math.max(d.armDelta,d.legDelta,d.drift)<1e-9);
 for(const j of joints)assert((p.angles[j.id]||0)>=j.min&&(p.angles[j.id]||0)<=j.max);
 for(const id of ends){
  const trial=structuredClone(p);
  const error=ik(trial,id,r[id].at);
  worst=Math.max(worst,error);
  assert(error<.001,id+' '+i+' '+error);
 }
}
for(const s of ['N','F'])for(const pivot of ['Heel','Ball','Toe']){
 const p=neutral(),old=solve(p)[pivot+s].at;
 pivotFoot(p,s,pivot,31);
 assert(dist(old,solve(p)[pivot+s].at)<1e-8);
}
for(const j of joints){
 const p=neutral();setAngle(p,j.id,999);assert.equal(p.angles[j.id],j.max);
 setAngle(p,j.id,-999);assert.equal(p.angles[j.id],j.min);
}
console.log({count,worst});
