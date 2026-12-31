import {readFileSync as read} from 'node:fs';
import assert from 'node:assert/strict';
import {readFBX,at,unpack} from './source.mjs';
import {convert} from './project.mjs';
import {solve,diagnostic,byId} from '../rig-v6/rig.mjs';
const clip=readFBX(read('calibration.fbx'),'Calibrate','Fixture')[0];
let worst=0,count=0,frames=0,drift=0;
JSON.parse(read('reference.json')).forEach((points,i)=>{
 const f=at(clip,i*15);
 for(const [name,xyz] of Object.entries(points))xyz.forEach((v,j)=>{worst=Math.max(worst,Math.abs(v-f[name][j]/100))});
});
console.log('Max source error (m)',worst);assert(worst<.0001);
function check(c){
 const {poses}=convert(c);count++;frames+=poses.length;
 assert.deepEqual(poses,convert(c).poses);
 for(const p of poses){
  assert(Number.isFinite(p.y));for(const [n,a] of Object.entries(p.angles))assert(a>=byId[n].min-1e-8&&a<=byId[n].max+1e-8);
  drift=Math.max(drift,diagnostic(solve(p)).drift);
 }
}
check(clip);
for(const path of process.argv.slice(2))for(const [name,data] of unpack(read(path),path)){
 if(!/^x bot\.fbx$/i.test(name))readFBX(data,name,path).forEach(check);
}
console.log({count,frames,drift});assert(drift<1e-8);
