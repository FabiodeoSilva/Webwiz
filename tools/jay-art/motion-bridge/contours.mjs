// Contours is a skin adapter. Motion Bridge owns sampling, pose limits,
// camera, timing and contact detection. All artwork pivots stay local.
import {ground,rad,rotate,add,clamp,solve,wrap} from '../rig-v6/rig.mjs';
const unit=253/277, floor=944;
const R=(a,x=0,y=0)=>'rotate('+[a,x,y].join(' ')+') ';
const T=(x,y)=>'translate('+x+' '+y+') ';
const S=y=>'scale(1 '+y+') ';
const dir=(x,y)=>Math.atan2(-x,y)/rad;
const set=(e,t)=>e?.setAttribute('transform',t);

// Measure each SVG sole including ink, also when rolling over the toe.
// Tables are prepared once per mounted shoe, never during playback.
function shoeSupport(foot){
 const path=foot.querySelectorAll('path')[1];
 const length=path.getTotalLength(),points=[];
 const flip=foot.firstElementChild.getAttribute('transform').includes('scale(-1')?-1:1;
 for(let i=0;i<=256;i++){
  const p=path.getPointAtLength(i*length/256);
  points.push([flip*p.x,p.y]);
 }
 const ink=Number(path.getAttribute('stroke-width'))/2;
 return a=>{
  const x=Math.sin(a*rad),y=Math.cos(a*rad);
  let max=-Infinity;
  for(const p of points)max=Math.max(max,x*p[0]+y*p[1]);
  return max+ink;
 };
}

export function bindContours(svg,source){
 const root=new DOMParser().parseFromString(source,'image/svg+xml').documentElement;
 const view=root.dataset.rig.split('-')[0],bones=JSON.parse(root.dataset.bones);
 const group=document.createElementNS(svg.namespaceURI,'g');
 for(const k of ['stroke-linejoin','stroke-linecap','fill-rule'])group.setAttribute(k,root.getAttribute(k));
 group.append(...Array.from(root.children));
 svg.replaceChildren(group);
 const get=id=>group.querySelector('#'+id);
 const tip=get('hatTip');
 const profile=view==='Profile',quarter=view==='Quarter';
 const depth=profile?1:quarter?.7:0,across=view==='Back'?-1:Math.sqrt(1-depth*depth);
 const limbs=['right','left'].map((key,n)=>{
  const b=bones[key],leg=b.leg,part=k=>get(key+k);
  const thigh=part('Thigh').parentNode,foot=part('Foot');
  // Remove only the two compensating rest scales. The solver projects
  // depth once and undoes scale at each joint before rotating the child.
  part('Hip').parentNode.parentNode.removeAttribute('transform');
  foot.parentNode.parentNode.removeAttribute('transform');
  foot.parentNode.parentNode.parentNode.removeAttribute('transform');
  return {key,b,leg,s:n?'F':'N',part,thigh,foot,support:shoeSupport(foot),
   toes:profile||quarter&&n===1?[[ -11,70],[66,70],[84,54]]:
    quarter?[[-21,68],[17,70],[36,57]]:
    [[9,58],[-43,67],[-69,54]].map(([x,y])=>[x*(foot.firstElementChild.getAttribute('transform').includes('scale(-1')?-1:1),y]),
   outside:!get('spine').contains(part('Arm'))};
 });
 const hands=Array.from(group.querySelectorAll('[data-option][data-slot$="Hand"]'));
 for(const el of hands)el.dataset.original=el.getAttribute('display');
 function hand(id){
  for(const el of hands)el.setAttribute('display',id?el.dataset.option===id?'inline':'none':el.dataset.original);
 }
 function fit(projection,settings,sole,fps){
  const {frames,first,poses,scale,locks}=projection;
  const side=v=>v[2]*Math.cos(settings.yaw*rad)+v[0]*Math.sin(settings.yaw*rad);
  // The source's anatomical left drives the near (artwork right) limb.
  // Face-on it must extend toward screen left. Establish parity only once.
  const bind=projection.rest??first;
  const sign=(bind.LeftUpLeg[0]>bind.RightUpLeg[0]?-1:1)*(settings.swap?-1:1);
  const transverse=v=>sign*(v[0]*Math.cos(settings.yaw*rad)-v[2]*Math.sin(settings.yaw*rad));
  const prior={};
  const samples=poses.map((p,i)=>{
   const r=solve(p),f=frames[i];
   const travel=(side(f.Hips)-side(first.Hips))*scale;
   const lateral=(transverse(f.Hips)-transverse(first.Hips))*scale;
   const world=unit*(depth*travel+across*lateral);
   const x=settings.travel?world:0;
   const lean=depth*r.Chest.d;
   const tilt=lean+across*clamp(Math.atan2(transverse(f.Neck)-transverse(f.Hips),f.Neck[1]-f.Hips[1])/rad,-24,24);
   const head=depth*r.Head.d+across*clamp(Math.atan2(transverse(f.Head)-transverse(f.Neck),f.Head[1]-f.Neck[1])/rad,-24,24);
   let y=3+p.y*unit;
   const legs=limbs.map(({s,b,leg,support,key})=>{
    const near=s==='N',k=near!==settings.swap?'Left':'Right';
    const a=r['Ankle'+s],h=r['Hip'+s];
    const lock=locks[i][s];
    const lift=lock?0:(ground-sole(r,s))*unit;
    const pitch=lock?0:clamp(a.d*depth,-48,75);
    const height=support(pitch);
    const ay=floor-lift-height;
    const lateralFoot=(transverse(f[k+'Foot'])-transverse(f[k+'UpLeg']))*unit*scale;
    const bias=profile?(near?-9:9):0;
    let dx=depth*(a.at[0]-h.at[0])*unit+across*lateralFoot+bias;
    const pole=(transverse(f[k+'Leg'])-(transverse(f[k+'UpLeg'])+transverse(f[k+'Foot']))/2)*scale*unit;
    const limb=(start,end,which,original)=>{
     const u=f[k+start],v=f[k+end];
     const v3=original*rad;
     const vx=-96*Math.sin(v3)*depth+across*unit*scale*(transverse(v)-transverse(u));
     const vy=96*Math.cos(v3)*depth*depth+(1-depth*depth)*unit*scale*(u[1]-v[1]);
     const outward=(near?-1:1)*across*(which?4:11);
     const len=Math.hypot(vx+outward,vy);
     const id=s+which,angle=dir(vx+outward,vy);
     // Preserve the last direction through a foreshortened arm.
     const prev=prior[id]??angle;
     const swing=wrap(angle-prev)*clamp(len/30,0,1);
     const limit=(!profile&&settings.stabilize)?900/fps:Infinity;
     prior[id]=prev+clamp(swing,-limit,limit);
     return {angle:prior[id],length:clamp(len/96,.55,1.04)};
    };
    const upper=limb('Arm','ForeArm',0,r['Shoulder'+s].d-3.1);
    const fore=limb('ForeArm','Hand',1,r['Elbow'+s].d-8.1);
    return {dx,ay,pitch,lift,pole,upper,fore,wrist:p.angles['Wrist'+s]||0,locked:!!lock};
   });
   return {x,y,world,tilt,head,legs,tip:p.angles.Tip||0};
  });
  // Pick one reachable world anchor per contact interval. Join the two
  // halves of a plant crossing a loop boundary in the same coordinate space.
  for(const [n,{s,leg}] of limbs.entries()){
   const last=samples.length-1,cycle=samples[last].world-samples[0].world;
   const intervals=[];
   for(let i=0;i<=last;i++){
    const q=samples[i],l=q.legs[n];
    if(!l.locked)continue;
    if(!i||locks[i-1][s]?.worldX!==locks[i][s].worldX)intervals.push([]);
    intervals.at(-1).push({l,root:q.world});
   }
   if(projection.cyclic&&intervals.length>1&&locks[0][s]&&locks[last][s]){
    const tail=intervals.pop();
    for(const a of tail)a.root-=cycle;
    intervals[0].push(...tail);
   }
   for(const interval of intervals){
    const roots=interval.map(a=>a.root);
    const anchor=clamp(roots[0]+interval[0].l.dx,Math.max(...roots)-246,Math.min(...roots)+246);
    for(const {l,root} of interval)l.dx=anchor-root;
   }
   for(const q of samples){
    const l=q.legs[n];
    l.dx=clamp(l.dx,-246,246);
    const reach=Math.sqrt(252.95**2-l.dx**2);
    q.y=Math.max(q.y,l.ay-leg.y-reach);
   }
  }
  // Anticipate reach limits, avoiding a one-frame pelvis pop.
  const ys=samples.map(q=>q.y);
  samples.forEach((q,i)=>{
   for(let offset=-3;offset<=3;offset++){
    const period=ys.length-1;
    const j=projection.cyclic?(i+offset+period)%period:clamp(i+offset,0,period);
    q.y=Math.max(q.y,ys[j]-Math.abs(offset)*14);
   }
   // V6 can curl several spine links. The illustrated coat has a rigid
   // trunk. Keep head clearance when folding into a floor pose.
   if(settings.grounding&&Math.abs(q.tilt)>60){
    const limit=Math.acos(clamp((q.y+138-339)/293,-1,1))/rad;
    q.tilt=clamp(q.tilt,-limit,limit);
    q.head=clamp(q.head,-90,90);
   }
   for(const [n,l] of q.legs.entries()){
    const {leg}=limbs[n];
    const dx=l.dx,dy=l.ay-q.y-leg.y;
    const D=Math.max(.01,Math.hypot(dx,dy));
    const along=(D*D+leg.L1**2-leg.L2**2)/(2*D);
    const high=Math.sqrt(Math.max(0,leg.L1**2-along**2));
    const bend=depth*high+across*clamp(l.pole,-high,high);
    const mid=depth*clamp(along,-leg.L1,leg.L1)+(1-depth)*D*leg.L1/253;
    const kx=(dx*mid+dy*bend)/D,ky=(dy*mid-dx*bend)/D;
    Object.assign(l,{kx,ky,dy,hip:dir(kx,ky),shin:dir(dx-kx,dy-ky),
     a:Math.max(.01,Math.hypot(kx,ky)/leg.L1),b:Math.max(.01,Math.hypot(dx-kx,dy-ky)/leg.L2)});
   }
  });
  return samples;
 }
 // Expose precisely the same scaled and rotated chains used by the SVG.
 function joints(q){
  const r={};
  const put=(name,[x,y],d=0)=>r[name]={at:[227+(x+q.x-288)/unit,ground+(y+q.y-floor)/unit],d};
  const spine=(x,y)=>add([288,605],rotate([x-288,y-605],q.tilt));
  for(const [key,y] of Object.entries({Pelvis:605,Lumbar:511,Mid:448,Chest:386,Neck:337,Head:312}))
   put(key,spine(288,y),key==='Head'?q.head:q.tilt);
  put('Skull',add(spine(288,312),rotate([profile?18:0,-78],q.head)));
  limbs.forEach(({s,b,leg,toes},n)=>{
   const l=q.legs[n],hip=[leg.x,leg.y],ankle=add(hip,[l.dx,l.dy]);
   put('Hip'+s,hip);put('Knee'+s,add(hip,[l.kx,l.ky]));put('Ankle'+s,ankle);
   ['Heel','Ball','Toe'].forEach((name,i)=>put(name+s,add(ankle,rotate(toes[i],l.pitch))));
   const shoulder=spine(b.x,b.y),elbow=add(shoulder,rotate([0,b.L1*l.upper.length],l.upper.angle));
   const wrist=add(elbow,rotate([0,b.L2*l.fore.length],l.fore.angle));
   put('Shoulder'+s,shoulder);put('Elbow'+s,elbow);put('Wrist'+s,wrist);
   for(const [name,delta] of Object.entries({Palm:[0,25],Fingers:[0,53],Thumb:[16,35]}))
    put(name+s,add(wrist,rotate(delta,l.fore.angle+l.wrist)));
  });
  return r;
 }
 function apply(q){
  set(group,T(227,ground)+("scale("+(1/unit)+") ")+T(q.x-288,q.y-floor));
  const body=R(q.tilt,288,605);
  set(get('spine'),body);
  set(get('head'),R(q.head-q.tilt,288,312));
  if(tip)set(tip,R(q.tip*.22,+tip.dataset.x,+tip.dataset.y));
  limbs.forEach(({part,thigh,foot,outside},n)=>{
   const l=q.legs[n];
   set(thigh,R(l.hip)+S(l.a));
   set(part('Knee'),S(1/l.a)+R(l.shin-l.hip)+S(l.b));
   set(foot,S(1/l.b)+R(l.pitch-l.shin));
   const arm=part('Arm');
   if(outside)set(arm.parentNode.parentNode.parentNode,body);
   set(arm.firstElementChild,R(l.upper.angle-q.tilt)+S(l.upper.length));
   set(part('Elbow').firstElementChild,S(1/l.upper.length)+R(l.fore.angle-l.upper.angle)+S(l.fore.length));
   set(part('Hand').firstElementChild,S(1/l.fore.length)+R(l.wrist));
  });
 }
 return {hand,fit,apply,joints,view,unit,hips:limbs.map(l=>l.leg.x)};
}
