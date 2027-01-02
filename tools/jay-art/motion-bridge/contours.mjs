// Contours is a skin adapter. Motion Bridge owns sampling, pose limits,
// camera, timing and contact detection. All artwork pivots stay local.
import {ground,rad,rotate,add,clamp,solve,wrap} from '../rig-v6/rig.mjs';
export {artPerPixel} from './live.mjs';
import {bindHatTip} from './hat.mjs';
import {projectLive,easeLive,applyTake,hatInWind} from './live.mjs';
import {bindFabric,bakeFabric} from './fabric.mjs';
import {backOfHand,animate,slipper,performanceParts,toePoint,shape} from './acting.mjs';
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
 const support=(a,flex,floor)=>{
  const x=Math.sin(a*rad),y=Math.cos(a*rad);
  let max=-Infinity;
  for(const p of points){
   const px=p[0]*y-p[1]*x;
   max=Math.max(max,x*p[0]+y*p[1]-(floor?floor(px):0));
  }
  return max+ink;
 };
 return support;
}

// Assemble a rear three-quarter rig from Jay's back, his turned cap,
// a newly drawn cheek/ear/hair group, and the quarter-view slippers.
function rearQuarter(art,suit,inset){
 const parse=src=>new DOMParser().parseFromString(src,'image/svg+xml').documentElement;
 const back=parse(art['Back-'+suit]),quarter=parse(art['Quarter-'+suit]);
 const get=id=>back.querySelector('#'+id);
 const bones=JSON.parse(back.dataset.bones);
 back.dataset.rig='Rear-'+suit;
 const head=get('head');
 head.replaceChildren(parse(inset).querySelector('#rearHead'),quarter.querySelector('#hat'));
 for(const id of ['torso','shirt','coat','collar','pelvis']){
  get(id)?.setAttribute('transform','translate(60 0) scale(.78 1)');
 }
 get('crest')?.setAttribute('transform','translate(-35 3) rotate(-5 288 441)');
 for(const [k,x,h] of [['right',339,317],['left',235,259]]){
  const arm=get(k+'Arm').parentNode.parentNode;
  arm.setAttribute('transform',T(x,386));
  const hip=get(k+'Hip').parentNode.parentNode.parentNode;
  hip.setAttribute('transform',T(h,614));
  bones[k].x=x;bones[k].leg.x=h;
  const toe=quarter.querySelector('#'+k+'Foot');
  get(k+'Foot').replaceChildren(...Array.from(toe.children));
  if(k==='left')get('spine').insertBefore(arm,get('neck'));
 }
 back.dataset.bones=JSON.stringify(bones);
 return new XMLSerializer().serializeToString(back);
}

export function bindContours(svg,source,extras){
 const root=new DOMParser().parseFromString(source,'image/svg+xml').documentElement;
 const view=root.dataset.rig.split('-')[0],bones=JSON.parse(root.dataset.bones);
 const group=document.createElementNS(svg.namespaceURI,'g');
 for(const k of ['stroke-linejoin','stroke-linecap','fill-rule'])group.setAttribute(k,root.getAttribute(k));
 group.append(...Array.from(root.children));
 svg.replaceChildren(group);
 const get=id=>group.querySelector('#'+id);
 const drawTip=bindHatTip(get('hatTip'),shape);
 const profile=view==='Profile',quarter=view==='Quarter'||view==='Rear';
 const art=new DOMParser().parseFromString(extras,'image/svg+xml').documentElement;
 const forward=profile||view==='Quarter';
 if(forward){
  backOfHand(get('rightHand'),art);
  // The whole near arm goes over the clasp and face, including both
  // sides of its bell sleeve. Move its pivot group, never the hand alone.
  const spine=get('spine');
  const near=Array.from(spine.children).find(node=>node.contains(get('rightArm')));
  if(near)spine.append(near);
  // Back lining in the rear plane, legs and shirt in the middle. A
  // live reference to the same fabric wraps forward over the thighs.
  const coat=get('coat');
  if(coat){
   const front=document.createElementNS(svg.namespaceURI,'g');
   const cut=document.createElementNS(svg.namespaceURI,'clipPath');
   const edge=document.createElementNS(svg.namespaceURI,'path');
   const jacket=document.createElementNS(svg.namespaceURI,'use');
   front.id='upperCoat';
   cut.id='jacketCut';
   edge.setAttribute('d',profile
    ?'M-60 275H460V573Q348 557 312 610Q270 676 195 685L-60 705Z'
    :'M-60 275H455V612Q373 623 304 585Q264 670 191 690L-60 702Z');
   cut.append(edge);
   jacket.setAttribute('href',profile?'#rightPanel':'#coat');
   jacket.setAttribute('clip-path','url(#jacketCut)');
   front.append(cut,jacket);
   coat.replaceWith(front);
   get('lining').after(coat);
  }
 }
 const hat=forward&&get('hat');
 const hair=hat&&art.querySelector('#tousle').cloneNode(true);
 if(hat){
  hair.setAttribute('display','none');
  hat.before(hair);
 }
 const opening=profile&&get('jacketCut')?.firstElementChild;
 const perform=performanceParts(get,art,profile);
 const depth=profile?1:quarter?.7:0,across=(view==='Back'||view==='Rear'?-1:1)*Math.sqrt(1-depth*depth);
 const limbs=['right','left'].map((key,n)=>{
  const b=bones[key],leg=b.leg,part=k=>get(key+k);
  const thigh=part('Thigh').parentNode,foot=part('Foot');
  // Remove only the two compensating rest scales. The solver projects
  // depth once and undoes scale at each joint before rotating the child.
  part('Hip').parentNode.parentNode.removeAttribute('transform');
  foot.parentNode.parentNode.removeAttribute('transform');
  foot.parentNode.parentNode.parentNode.removeAttribute('transform');
  if(profile){
   const seam='M-43 -62 Q2 -75 43 -62 L49 21 Q49 35 38 37 Q0 45 -44 34 Q-53 33 -51 24Z';
   part('Shorts').querySelector('path').setAttribute('d',seam);
   part('Checks').querySelector('path').setAttribute('d',seam);
  }
  const shoe=forward?slipper(part,art,!profile&&n===0):null;
  return {shoe,key,b,leg,s:n?'F':'N',part,thigh,foot,support:shoe?.height??shoeSupport(foot),
   toes:forward?[[-11,75],[36,75],[profile||n===1?92:86,55]]:quarter&&n===1?[[-11,70],[66,70],[84,54]]:
    quarter?[[-21,68],[17,70],[36,57]]:
    [[9,58],[-43,67],[-69,54]].map(([x,y])=>[x*(foot.firstElementChild.getAttribute('transform').includes('scale(-1')?-1:1),y]),
   outside:!get('spine').contains(part('Arm'))};
 });
 const dress=forward?bindFabric(get,limbs,profile):null;
 const hands=Array.from(group.querySelectorAll('[data-option][data-slot$="Hand"]'));
 for(const el of hands)el.dataset.original=el.getAttribute('display');
 let override='',selected;
 function hand(id){override=id;chooseHands(id)}
 function chooseHands(id){
  if(selected===id)return;
  selected=id;
  for(const el of hands)el.setAttribute('display',id?el.dataset.option===id?'inline':'none':el.dataset.original);
 }
 function fit(projection,settings,sole,clip){
  const fps=clip.fps;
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
   const legs=limbs.map(({s})=>{
    const near=s==='N',k=near!==settings.swap?'Left':'Right';
    const a=r['Ankle'+s],h=r['Hip'+s];
    const lock=locks[i][s];
    const lift=lock?0:(ground-sole(r,s))*unit;
    const pitch=lock?0:clamp(a.d*depth,-48,75);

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
    return {dx,pitch,lift,pole,upper,fore,wrist:p.angles['Wrist'+s]||0,locked:!!lock};
   });
   return {x,y,world,tilt,head,legs,tip:p.angles.Tip||0};
  });
  animate(samples,projection,settings,clip,forward,depth);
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
    l.ay=floor-l.lift-limbs[n].support(l.pitch,l.flex);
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
   solveLegs(q);
  });
  if(dress)bakeFabric(samples,projection.cyclic,clip.duration,settings.secondary);
  return samples;
 }
 function solveLegs(q){
   for(const [n,l] of q.legs.entries()){
    const {leg}=limbs[n];
    const dx=l.dx,dy=l.ay-q.y-leg.y;
    const D=Math.max(.01,Math.hypot(dx,dy));
    const along=(D*D+leg.L1**2-leg.L2**2)/(2*D);
    const high=Math.sqrt(Math.max(0,leg.L1**2-along**2));
    const ordinary=depth*high+across*clamp(l.pole,-high,high);
    const bend=l.extension?ordinary+(clamp(l.kneeOffset*D,0,high)-ordinary)*l.extension:ordinary;
    const mid=depth*clamp(along,-leg.L1,leg.L1)+(1-depth)*D*leg.L1/253;
    const kx=(dx*mid+dy*bend)/D,ky=(dy*mid-dx*bend)/D;
    Object.assign(l,{kx,ky,dy,hip:dir(kx,ky),shin:dir(dx-kx,dy-ky),
     a:Math.max(.01,Math.hypot(kx,ky)/leg.L1),b:Math.max(.01,Math.hypot(dx-kx,dy-ky)/leg.L2)});
   }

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
   ['Heel','Ball','Toe'].forEach((name,i)=>put(name+s,add(ankle,rotate(toePoint(toes[i],l.flex),l.pitch))));
   const shoulder=spine(b.x,b.y),elbow=add(shoulder,rotate([0,b.L1*l.upper.length],l.upper.angle));
   const wrist=add(elbow,rotate([0,b.L2*l.fore.length],l.fore.angle));
   put('Shoulder'+s,shoulder);put('Elbow'+s,elbow);put('Wrist'+s,wrist);
   for(const [name,delta] of Object.entries({Palm:[0,25],Fingers:[0,53],Thumb:[16,35]}))
    put(name+s,add(wrist,rotate(delta,l.fore.angle+l.wrist)));
  });
  return r;
 }
 function apply(q){
  chooseHands(override||q.hand);perform(q);dress?.(q);
  if(opening){
   // In profile the whole side hangs in front at rest. Lift the
   // opening smoothly for long strides. Keep the fast silhouette.
   const w=q.wrapCoat??0;
   opening.setAttribute('d','M-60 275H460V'+(573+295*w)+
    'Q348 '+(557+305*w)+' 312 '+(610+252*w)+
    'Q270 '+(676+189*w)+' 195 '+(685+178*w)+'L-60 875Z');
  }
  set(group,T(227,ground)+("scale("+(1/unit)+") ")+T(q.x-288,q.y-floor));
  const body=R(q.tilt,288,605);
  set(get('spine'),body);
  set(get('head'),R(q.head-q.tilt,288,312));
  if(hat){
   const h=q.hat;
   hair.setAttribute('display',h?.air>.08?'inline':'none');
   // World-up lift, even as the head tips back to look at the hat.
   const [x,y]=h?rotate([h.x,h.y],-q.head):[0,0];
   set(hat,h?T(x,y)+R(h.turn,280,115):'');
  }
  drawTip(q);
  limbs.forEach(({part,thigh,foot,outside,shoe},n)=>{
   const l=q.legs[n];
   shoe?.draw(l.flex);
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
 // Interpolate targets and joint angles, then resolve both chains against
 // their actual shoe outlines. Never interpolate a rendered SVG transform.
 function tween(a,b,t){
  if(!forward||!b||a.view!==b.view||t<=0)return a;
  const mix=(x,y)=>x+(y-x)*t;
  const turn=(x,y)=>x+wrap(y-x)*t;
  const blend=(x,y,keys)=>Object.fromEntries(keys.map(key=>[key,mix(x[key],y[key])]));
  const q={...a,...blend(a,b,['x','y','world','blink','gaze','effort','tip','wrapCoat']),
   tilt:turn(a.tilt,b.tilt),head:turn(a.head,b.head)};
  q.legs=a.legs.map((l,n)=>{
   const r=b.legs[n];
   const link=k=>({angle:turn(l[k].angle,r[k].angle),length:mix(l[k].length,r[k].length)});
   const leg={...blend(l,r,['dx','lift','pitch','flex','pole']),wrist:turn(l.wrist,r.wrist),
    upper:link('upper'),fore:link('fore'),locked:l.locked&&r.locked};
   leg.ay=floor-leg.lift-limbs[n].support(leg.pitch,leg.flex);
   q.y=Math.max(q.y,leg.ay-limbs[n].leg.y-Math.sqrt(252.95**2-leg.dx**2));
   return leg;
  });
  const x=a.fabric,y=b.fabric;
  if(x&&y)q.fabric={...blend(x,y,['top','mid','flow','lift','stride','energy']),
   phase:turn(x.phase/rad,y.phase/rad)*rad,
   sides:x.sides.map((s,n)=>blend(s,y.sides[n],['lag','cuff']))};
  solveLegs(q);
  return q;
 }
 let lastLive=null,then=0,windHat=hatInWind();
 function live(frame,clock,floorAt,take,track,height){
  const q=projectLive(frame,limbs,profile,clock,floorAt);
  if(take&&track){
   const i=Math.floor(take.index);
   const recorded=tween(track[i],track[i+1],take.index-i);
   applyTake(q,recorded,take,limbs,profile,frame.facing,floorAt,height);
  }
  windHat(q,frame,clock,lastLive?clock-then:0);
  easeLive(q,lastLive,clock-then);
  lastLive=q;then=clock;
  solveLegs(q);
  apply(q);
 }
 function reset(){lastLive=null;then=0;windHat=hatInWind()}
 return {hand,fit,apply,joints,view,unit,group,solveLegs,live,tween,reset,hips:limbs.map(l=>l.leg.x)};
}

// Swap complete drawings at the turn beats. Only mount one at a time so
// duplicate SVG IDs cannot make one costume borrow another's clipping paths.
export function wardrobe(host,art,extras,selection,outfit,inset){
 const cache=new Map();
 let override='';
 const load=view=>{
  if(!cache.has(view)){
   const node=document.createElementNS(host.namespaceURI,'g');
   const src=view==='Rear'?rearQuarter(art,outfit,inset):art[view+'-'+outfit];
   const rig=bindContours(node,src,extras);
   rig.hand(override);cache.set(view,rig);
  }
  return cache.get(view);
 };
 const choose=a=>a>65?'Front':a>23?'Quarter':a< -68?'Back':a< -24?'Rear':'Profile';
 const get=q=>load(q.view);
 return {
  unit,view:selection,
  hand(id){override=id;for(const rig of cache.values())rig.hand(id)},
  joints:q=>get(q).joints(q),
  tween:(a,b,t)=>get(a).tween(a,b,t),
  hips:q=>get(q).hips,
  apply(q){
   const rig=get(q);
   if(host.firstChild!==rig.group)host.replaceChildren(rig.group);
   rig.apply(q);
  },
  fit(projection,settings,sole,clip){
   const follow=selection==='Auto'&&settings.follow&&/turn/i.test(clip.name);
   const views=projection.turns.map(a=>follow?choose(a):selection==='Auto'?'Profile':selection);
   const tracks=new Map();
   for(const view of new Set(views))tracks.set(view,load(view).fit(projection,settings,sole,clip));
   const result=views.map((view,i)=>Object.assign(tracks.get(view)[i],{view}));
   if(tracks.size<2)return result;
   // World travel remains in the original camera plane throughout a turn.
   // Refit to the same ankle, including the change in drawn hip spacing.
   const anchors=[];
   const base=tracks.get(views[0]);
   for(const [i,q] of result.entries()){
    q.x=base[i].x;q.world=base[i].world;
    const rig=get(q);
    for(const [n,l] of q.legs.entries()){
     if(!l.locked){anchors[n]=null;continue}
     const root=q.world+rig.hips[n];
     if(anchors[n]==null)anchors[n]=root+l.dx;
     l.dx=clamp(anchors[n]-root,-246,246);
     q.y=Math.max(q.y,l.ay-614-Math.sqrt(252.95**2-l.dx**2));
    }
    rig.solveLegs(q);
   }
   return result;
  }
 };
}
