import {joints,ends,solve,constrain,ik,dist,diagnostic,setAngle,neutral,pivotFoot,follow,transform} from './rig.mjs';
import {studies,preset} from './poses.mjs';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
const result={samples:0,ik:0,length:0,symmetry:0,locks:0,pivots:{},terrain:[]};
for(let i=0;i<studies.length;i++){
 const p=preset(i),r=solve(p);
 assert.deepEqual(solve(p),r);
 for(const id of ends){
  const q=structuredClone(p);result.ik=Math.max(result.ik,ik(q,id,r[id].at));
 }
}
for(let i=0;i<2000;i++){
 const p=neutral();
 for(let j of joints)setAngle(p,j.id,j.min+(j.max-j.min)*(.5+.5*Math.sin(i*.17+j.length)));
 const r=solve(p),a=diagnostic(r);
 result.length=Math.max(result.length,a.drift);
 result.symmetry=Math.max(result.symmetry,a.armDelta,a.legDelta);
 result.samples++;
 for(const j of joints)assert(p.angles[j.id]>=j.min&&p.angles[j.id]<=j.max&&r[j.id].at.every(Number.isFinite));
}
for(const id of ends){
 const p=preset(25),r=solve(p);
 p.pins={[id]:r[id]};
 p.x+=3;p.y+=4;
 result.locks=Math.max(result.locks,constrain(p));
}
for(const key of ['Heel','Ball','Toe']){
 const p=preset(25),r=solve(p);
 result.pivots[key]=pivotFoot(p,'N',key,-14);
 assert(dist(r.AnkleF.at,solve(p).AnkleF.at)<1e-8);
}
for(const [height,incline] of [[0,0],[24,0],[0,12],[0,-12]]){
 const p=preset(25),t=solve(p).AnkleN.at;
 const target=[t[0],t[1]-height];
 const error=ik(p,'AnkleN',target);
 setAngle(p,'AnkleN',incline-solve(p).KneeN.d);
 result.terrain.push({height,incline,error,angleError:Math.abs(incline-solve(p).AnkleN.d)});
}
const p=preset(19);p.options.secondary=1;
assert.deepEqual(follow(p),follow(p));
let start=performance.now();
for(let i=0;i<10000;i++)solve(p);
result.fkMicroseconds=(performance.now()-start)/10;
console.log(JSON.stringify(result,null,2));
assert(result.symmetry<1e-8&&result.length<1e-8&&result.locks<.001);
