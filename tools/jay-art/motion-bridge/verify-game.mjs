// Run the live game's driver with deterministic input, without a browser or a private pack.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const result=await build({stdin:{resolveDir:process.cwd(),contents:`
 export {makeRig} from '../../../packages/render/src/jay/skeleton.ts';
 export {makeFabric,clothPoint} from '../../../packages/render/src/jay/fabric.ts';
 export {makeMovement,footHeight,GAITS} from '../../../packages/render/src/jay/motion.ts';
 export {createJayDriver,JAY_M_PER_PX} from '../../../packages/render/src/jay/driver.ts';
 export {default as clips} from '../../../apps/extension/assets/jay/clips.json';
`},bundle:true,write:false,platform:'node',format:'esm'});
const {makeFabric,clothPoint,makeRig,makeMovement,createJayDriver,clips,footHeight,JAY_M_PER_PX,GAITS}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
const controller=createJayDriver(makeMovement(makeRig(clips)),()=>({
 walkSpeed:220,runSpeed:290,sprintSpeed:420,jumpSpeed:720,maxFallSpeed:1100
}));
let frames=0;
function simulate(input,n=1){
 let f;
 for(let j=0;j<n;j++){
  f=controller.step({vx:0,vy:0,contact:'ground',side:0,facing:1,airJumpsLeft:1,
   posture:'stand',locomotion:'walk',climb:null,ledge:null,kick:null,carrying:false,
   dropping:false,look:null,width:54,floor:()=>0,...input},1/60);
  assert(Object.values(f.pose).flat().every(Number.isFinite),f.motion);
  frames++;
 }
 return f;
}
for(const facing of [1,-1]){
 controller.reset();
 for(const [speed,id] of [[220,'walk'],[290,'run'],[420,'sprint']]){
  const f=simulate({vx:speed*facing,facing},90);
  assert.equal(f.motion,id);assert.equal(f.facing,facing);
 }
 const a=simulate({facing},24);
 const b=simulate({facing},120);
 for(const side of ['l','r']){
  const key='ball_'+side;
  assert(Math.abs(a.pose[key][2]-b.pose[key][2])<.001,'stationary foot drift');
  assert(Math.abs(footHeight(b.pose,side))<.001,'stationary height');
 }
 const grade=simulate({facing,floor:x=>x*.12},45);
 for(const side of ['l','r'])assert(Math.abs(grade.slopes[side]-.12*facing)<.001,'slope sign');
 assert.equal(simulate({facing,floor:x=>x>0?20:null}).slopes.l,0);
 const air={contact:'air',floor:()=>null,vy:-570,facing};
 assert.equal(simulate(air,12).motion,'jump');
 assert.equal(simulate({...air,airJumpsLeft:0},12).motion,'double');
 simulate({...air,vy:880,airJumpsLeft:0},12);
 const landed=simulate({facing},16);
 const settle=simulate({facing},60);
 for(const side of ['l','r']){
  assert(Math.abs(landed.pose['ball_'+side][2]-settle.pose['ball_'+side][2])<.001,'landing drift');
 }
 assert.equal(simulate({kick:{dx:32*facing,dy:-5,facing,progress:100/260}}).motion,'kick');
 assert.equal(simulate({contact:'ledge',side:facing,ledge:{dx:28,dy:150}},20).motion,'hang');
 assert.equal(simulate({contact:'wall',side:facing},14).motion,'wallslide');
 assert.equal(simulate(air,5).motion,'walljump');
}
console.log('Jay driver checks passed:',frames,'frames');

// Wind can move a free edge, never the stance, skeletal pose or collar.
const take=wind=>{
 controller.reset();
 simulate({wind:0},60);
 return simulate({wind},45);
};
const right=take(380),left=take(-380);
assert.deepEqual(right.pose,left.pose);
assert.deepEqual(take(380).fabric,right.fabric);
for(const f of [right,left]){
 assert.deepEqual(clothPoint(f.fabric,0,.8).map(Math.abs),[0,0]);
 assert(Math.abs(f.fabric.flow)>60);
}
assert(right.fabric.flow>0 && left.fabric.flow<0);
const settle=simulate({wind:0},120);
assert(Math.abs(settle.fabric.flow)<.1);
const response=hz=>{
 const sim=makeFabric();
 const neutral={vx:0,vy:0,wind:0,facing:1,sides:[{arm:0,thigh:0},{arm:0,thigh:0}]};
 sim.step(neutral,0);
 let state;
 for(let j=0;j<hz/2;j++){
  const a=j/hz;
  state=sim.step({...neutral,vx:420,sides:[{arm:a,thigh:a},{arm:-a,thigh:-a}]},1/hz);
 }
 assert(state.sides[0].lag>0 && state.sides[1].lag<0);
 assert(state.flow< -55);
 const turn=sim.step({...neutral,facing:-1},0);
 assert.equal(turn.flow,-state.flow);
 sim.reset();
 assert.equal(Math.abs(sim.step(neutral,0).flow),0);
 return state.flow;
};
assert(Math.abs(response(30)-response(120))<6);
console.log('Fabric checks passed');

// The ball must cover exactly the distance the game travels while planted.
// Check the solved skeleton rather than just the nominal phase curves.
for (const [vx,name] of [[290,'run'],[420,'sprint']]) {
 controller.reset();
 const dt=1/60, input={vx,wind:0,locomotion:vx>300?'sprint':'walk'};
 let prev=simulate(input,60);
 const peak={roll:0,drift:0};
 let plants=0;
 for(let i=0;i<180;i++){
  const next=simulate(input);
  for(const side of ['l','r']){
   const roll=({pose:p})=>{
    const ankle=p['foot_'+side],ball=p['ball_'+side];
    return Math.atan2(ankle[1]-ball[1],ball[2]-ankle[2]);
   };
   peak.roll=Math.max(peak.roll,Math.abs(roll(next)-roll(prev))*180/Math.PI);
   const [a,b]=GAITS[name].stance[side];
   if(prev.phase>=a && next.phase<=b && next.phase>prev.phase && prev.phase<b){
    const delta=next.pose['ball_'+side][2]-prev.pose['ball_'+side][2];
    peak.drift=Math.max(peak.drift,Math.abs(vx*dt+delta/JAY_M_PER_PX));
    assert(Math.abs(footHeight(next.pose,side))<.001);
    plants++;
   }
  }
  prev=next;
 }
 console.log(name,plants,'stance intervals',peak);
 assert(peak.roll<16 && peak.drift<.1 && plants>30);
}
