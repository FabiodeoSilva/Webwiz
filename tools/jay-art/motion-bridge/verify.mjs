import {readFileSync as read} from 'node:fs';
import assert from 'node:assert/strict';
import {readFBX,at,unpack,names} from './source.mjs';
import {convert} from './project.mjs';
import {solve,diagnostic,byId} from '../rig-v6/rig.mjs';

const clip=readFBX(read('calibration.fbx'),'Calibrate','Fixture')[0];
let worst=0,count=0,frames=0,drift=0,loops=0,contacts=0;
JSON.parse(read('reference.json')).forEach((points,i)=>{
 const f=at(clip,i*15);
 for(const [name,xyz] of Object.entries(points))xyz.forEach((v,j)=>{
  worst=Math.max(worst,Math.abs(v-f[name][j]/100));
 });
});
console.log('Max source error (m)',worst);assert(worst<.0001);

// The head can nod without a single joint origin moving. The 22-joint
// fallback must also work when all optional landmarks are missing.
const nod={...clip,markers:names,frames:Array(3).fill(clip.frames[0].slice(0,66)),
 forward:[[0,0,1],[0,-.5,Math.sqrt(.75)],[0,0,1]],duration:2/30};
const test=convert(nod,{smoothing:0,secondary:false});
assert(Math.abs(solve(test.poses[1]).Head.d-30)<1e-6);
assert.equal(solve(test.poses[0]).Head.d,0);
const staticFrame={...nod,frames:nod.frames.slice(0,1),duration:0,forward:undefined};
assert.equal(convert(staticFrame).poses.length,1);
assert.throws(()=>convert({...staticFrame,frames:[Array(66).fill(0)]}),/Zero leg length/);

function check(c){
 const {poses,locks,cyclic}=convert(c);
 count++;frames+=poses.length;
 assert.equal(poses.length,c.frames.length);
 assert.deepEqual(poses,convert(c).poses);
 if(cyclic){
  loops++;
  assert.deepEqual(poses[0],poses.at(-1));
 }
 for(const [i,p] of poses.entries()){
  assert(Number.isFinite(p.y)&&Number.isFinite(p.x));
  assert(Object.values(p.options).every(Number.isFinite));
  for(const [n,a] of Object.entries(p.angles)){
   assert(a>=byId[n].min-1e-8&&a<=byId[n].max+1e-8,n);
  }
  const r=solve(p);
  const d=diagnostic(r);
  drift=Math.max(drift,d.drift,d.armDelta,d.legDelta);
  for(const [s,l] of Object.entries(locks[i])){
   contacts++;
   const a=r['Ankle'+s];
   assert(Math.abs(a.at[0]+l.rootX-l.worldX)<.01);
   assert(Math.abs(a.d)<.01);
  }
  if(c.forward)assert(Math.abs(Math.hypot(...c.forward[i])-1)<.001);
 }
}
check(clip);
for(const path of process.argv.slice(2))for(const [name,data] of unpack(read(path),path)){
 if(!/^x bot\.fbx$/i.test(name))readFBX(data,name,path).forEach(check);
}
console.log({count,frames,drift,loops,contacts});
assert(drift<1e-8);
