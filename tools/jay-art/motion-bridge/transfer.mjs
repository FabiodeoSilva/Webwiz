import {angle,wrap,clamp,rad,rotate,add,sub,byId,setAngle,solve} from '../rig-v6/rig.mjs';
import {flexion} from './stabilize.mjs';

const gap=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const interpolate=(a,b,t)=>a+(b-a)*t;
const ease=x=>{const t=clamp(x,0,1);return t*t*(3-2*t)};
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const square=v=>dot(v,v);
const candidates=new Map();

// For each admissible bend, the best unconstrained shoulder rotation has a
// closed form (2D Procrustes). Include the anatomical limits in the search
// instead of clipping two independent segment angles after projection.
function fitArm(u,v,flex,chest,prev){
 if(!candidates.size){
  const a=byId.ElbowN.delta;
  for(let bend=0;bend>=-153;bend-=3){
   const b=rotate(byId.WristN.delta,bend);
   candidates.set(bend,[a,b,add(a,b)]);
  }
 }
 const w=add(u,v);
 let best=Infinity,solution;
 const depth=1-clamp((Math.hypot(...u)+Math.hypot(...v))/264,0,1);
 for(const [bend,[a,b,c]] of candidates){
  const x=dot(a,u)+.45*dot(b,v)+1.65*dot(c,w);
  const y=cross(a,u)+.45*cross(b,v)+1.65*cross(c,w);
  const orient=wrap(Math.atan2(y,x)/rad-chest);
  let shoulder=clamp(orient>115.5?orient-360:orient,-202,73);
  // Keep a reachable solution close to the last frame as an alternative
  // when the optimum would cross the gap behind the shoulder.
  if(prev&&Math.abs(shoulder-prev[0])>80){
   const local=clamp(prev[0]+clamp(wrap(orient-prev[0]),-36,36),-202,73);
   const score=t=>-2*(x*Math.cos((chest+t)*rad)+y*Math.sin((chest+t)*rad))+
    (.4+depth*2)*(t-prev[0])**2;
   if(score(local)<score(shoulder))shoulder=local;
  }
  const theta=chest+shoulder;
  const cost=square(sub(rotate(a,theta),u))+.45*square(sub(rotate(b,theta),v))+
    1.65*square(sub(rotate(c,theta),w))+
    (1.6+depth*2)*(bend+flex-4.96)**2+
    (prev?(.28+depth*1.7)*((shoulder-prev[0])**2+.45*(bend-prev[1])**2):0);
  if(cost<best){best=cost;solution=[shoulder,bend]}
 }
 return solution;
}

// Follow large turns for the single right-facing profile. Keep small pelvis
// twists and shoulders turning against the hips. Trace always uses raw axes.
export function heading(frames,fps,follow){
 let last=0;
 const rotations=frames.map(({LeftUpLeg:l,RightUpLeg:r})=>{
  const a=Math.atan2(r[2]-l[2],l[0]-r[0])/rad;
  return last+=wrap(a-last);
 });
 const span=Math.abs(rotations.at(-1)-rotations[0]);
 const extreme=Math.max(...rotations.map(Math.abs));
 const amount=follow?Math.max(ease((span-40)/42),ease((extreme-100)/25)):0;
 const width=Math.max(1,Math.round(.12*fps));
 return rotations.map((v,i)=>{
  let sum=0,n=0;
  for(let j=-width;j<=width;j++){
   const w=width+1-Math.abs(j);
   n+=w;sum+=rotations[clamp(i+j,0,rotations.length-1)]*w;
  }
  const a=sum/n;
  return amount*a*ease((Math.abs(a)-8)/52);
 });
}

export function torso(p,f,rest,forward,cfg,dir,side){
 const A=p.angles;
 const ref=(a,b)=>rest?Math.atan2(rest[b][2]-rest[a][2],rest[b][1]-rest[a][1])/rad:0;
 const pitch=(a,b)=>wrap(dir(a,b,-180)+180-ref(a,b));
 const lean=clamp(pitch('Hips','Spine1')*cfg.gain,-48,104);
 const upper=clamp(pitch('Spine1','Neck')*cfg.gain,-51,110);
 const slope=Math.atan2(f.LeftUpLeg[1]-f.RightUpLeg[1],gap(f.LeftUpLeg,f.RightUpLeg))/rad;
 const roll=clamp(slope*.55*(cfg.swap?-1:1),-7,7);
 // Separate local tilt from whole-body rotation in deep folds.
 setAngle(p,'Pelvis',roll+clamp(lean*.26,-16,24));
 setAngle(p,'Lumbar',lean*.78-A.Pelvis);
 setAngle(p,'Mid',(upper-A.Pelvis-A.Lumbar)*.56);
 setAngle(p,'Chest',upper-A.Pelvis-A.Lumbar-A.Mid);
 const chest=A.Pelvis+A.Lumbar+A.Mid+A.Chest;
 const neck=pitch('Neck','Head');
 setAngle(p,'Neck',.68*(neck-chest));
 const nod=forward?Math.atan2(-forward[1],Math.hypot(forward[0],forward[2]))/rad:
  f.HeadTop_End?pitch('Head','HeadTop_End'):neck;
 setAngle(p,'Head',nod*cfg.gain-chest-A.Neck);
 p.options={};
 if(forward){
  const across=side([forward[2],0,-forward[0]]);
  p.options.lookX=clamp(across*7,-6,5);
  p.options.lookY=clamp((nod-chest)*.08,-3,3);
 }
 return chest;
}

export function arm(p,f,k,s,cfg,chest,side,prev,scale){
 const a=f[k+'Arm'],b=f[k+'ForeArm'],c=f[k+'Hand'];
 const vector=(u,v,length)=>[side(v)-side(u),u[1]-v[1]].map(x=>x*length/Math.max(1e-6,gap(u,v)));
 const u=vector(a,b,byId['Elbow'+s].length),v=vector(b,c,byId['Wrist'+s].length);
 const flex=flexion(a,b,c);
 const fit=fitArm(u,v,flex,chest,prev);
 setAngle(p,'Shoulder'+s,fit[0]*cfg.arm);
 setAngle(p,'Elbow'+s,fit[1]*cfg.arm);
 const clav=f[k+'Shoulder'];
 const local=rotate([(side(a)-side(clav))*scale,(clav[1]-a[1])*scale],-chest);
 p.options['shrug'+s]=clamp((2-local[1])*.8,-13,16);
 p.options['reach'+s]=clamp((local[0]+6)*.7,-17,20);
 const mid=f[k+'HandMiddle1']??f[k+'HandIndex1'];
 let wrist=-p.angles['Elbow'+s]*.13;
 if(mid){
  const palm=vector(c,mid,1);
  const turn=wrap(angle(palm)-angle(v)+7);
  const quality=ease(Math.hypot(...palm)/.66)*ease(Math.hypot(...v)/75);
  wrist=interpolate(wrist,clamp(turn,-52,48),quality);
  const tip=f[k+'HandMiddle4'];
  const thumb=f[k+'HandThumb4'];
  if(tip)setAngle(p,'Fingers'+s,-clamp(flexion(c,mid,tip)*.22,0,28));
  if(thumb)setAngle(p,'Thumb'+s,clamp((gap(mid,thumb)/Math.max(gap(mid,c),.001)-.8)*24,-16,16));
 }
 setAngle(p,'Wrist'+s,wrist);
 setAngle(p,'Palm'+s,.15*wrist);
 return fit;
}

export function leg(p,f,k,s,cfg,m,dir){
 const a=f[k+'UpLeg'],b=f[k+'Leg'],c=f[k+'Foot'],toe=f[k+'ToeBase'],end=f[k+'Toe_End'];
 const thigh=dir(k+'UpLeg',k+'Leg'),shin=dir(k+'Leg',k+'Foot');
 const bend=wrap(shin-thigh),flex=flexion(a,b,c);
 const mismatch=ease((Math.abs(bend-flex)-5)/32);
 const knee=interpolate(bend,flex,mismatch);
 // Aim the chain toward the projected ankle when the knee points in depth.
 const axis=dir(k+'UpLeg',k+'Foot');
 const chain=add(byId.KneeN.delta,rotate(byId.AnkleN.delta,knee));
 const target=axis+90-angle(chain);
 const hip=wrap(thigh+mismatch*wrap(target-thigh));
 const A=p.angles;
 setAngle(p,'Hip'+s,hip*cfg.gain-A.Pelvis);
 setAngle(p,'Knee'+s,knee*cfg.gain);
 const elevation=(a,b)=>Math.atan2(a[1]-b[1],Math.hypot(a[0]-b[0],a[2]-b[2]))/rad;
 const flat=m.rest?elevation(m.rest[k+'Foot'],m.rest[k+'ToeBase']):m.flat;
 const pitch=clamp(elevation(c,toe)-flat,-42,74)*cfg.gain;
 setAngle(p,'Ankle'+s,pitch-A.Pelvis-A['Hip'+s]-A['Knee'+s]);
 const weight=clamp(1-(toe[1]-m.base)*m.scale/32,0,1);
 const curl=end?elevation(toe,end)-pitch:-pitch;
 setAngle(p,'Ball'+s,interpolate(clamp(curl,-26,22),-clamp(pitch,0,32),weight));
}

// A damped delay driven by the actual pose sequence. Evaluate at import
// time, never during playback, so reverse scrubbing and exports agree.
export function followThrough(poses,fps,cyclic){
 // A quiet blink on longer takes. Leave both edges open for looping.
 for(let i=0;i<poses.length;i++){
  const t=i/fps,duration=(poses.length-1)/fps;
  if(duration>2.6){
   const beat=Math.round((t-1.82)/3.44)*3.44+1.82;
   const u=t-beat;
   if(beat+.18<duration)setAngle(poses[i],'Lid',82*ease(1-Math.abs(u)/(u<0?.068:.113)));
  }
 }
 const rigs=poses.map(solve);
 for(const [driver,outputs,tau] of [
  ['Head',{Tip:.62,Crown:.18,Hair:.14,Goatee:.36,Mustache:.12},.09],
  ['Chest',{Cord:.55,Badge:.33,Collar:.12},.105],
  ['Lumbar',{BackHem:.29,FrontHem:.19},.12],
  ['ElbowN',{CuffN:.16},.07],['ElbowF',{CuffF:.16},.07]
 ]){
  let lag=rigs[0][driver].d;
  const k=1-Math.exp(-1/(tau*fps));
  for(let i=cyclic?1-poses.length:0;i<poses.length;i++){
   const now=rigs[i<0?i+poses.length-1:i][driver].d;
   lag+=k*(now-lag);
   if(i>=0)for(const [id,gain] of Object.entries(outputs))
    setAngle(poses[i],id,(lag-now)*gain);
  }
 }
}

// A face-down fall has a different support plane. Once both hips and neck
// are near the ground, fit the silhouette to Jay's long torso and tall shoes.
// Blend by anatomical height rather than by clip name or frame number.
export function prone(p,f,m,cfg){
 const height=k=>(f[k][1]-m.base)*m.scale;
 const support=ease((185-height('Neck'))/100)*ease((155-height('Hips'))/58);
 if(!support||p.angles.Pelvis<5||!cfg.grounding)return;
 const target={Pelvis:28,Lumbar:52,Mid:36,Chest:6,Neck:-16,Head:-18};
 // Keep a small offset between the two legs, even on fully overlapping feet.
 for(const s of ['N','F']){
  const lift=s==='N'?0:6;
  target['Hip'+s]=47+lift;target['Knee'+s]=34-lift*.5;
  target['Ankle'+s]=-66;
  target['Ball'+s]=-12;
 }
 for(const [k,v] of Object.entries(target))setAngle(p,k,interpolate(p.angles[k],v,support));
 p.options.prone=support;
}

// During a fast, out-of-plane sweep the shoulder's anatomical boundary
// can force the whole arm across the visible side. Fold the elbow toward
// the wrist target during that transition instead of extending it away.
export function recoverReach(p,frame,side,swap,source){
 const a=p.angles,chest=a.Pelvis+a.Lumbar+a.Mid+a.Chest;
 for(const s of ['N','F']){
  const amount=ease((Math.abs(a['Shoulder'+s]-source[s])-28)/46);
  if(!amount)continue;
  const k=(s==='N')!==swap?'Left':'Right';
  const u=frame[k+'Arm'],v=frame[k+'ForeArm'],w=frame[k+'Hand'];
  const factor=264/Math.max(.001,gap(u,v)+gap(v,w));
  const goal=[(side(w)-side(u))*factor,(u[1]-w[1])*factor];
  const local=rotate(goal,-chest-a['Shoulder'+s]);
  const bend=wrap(angle(sub(local,byId.ElbowN.delta))-angle(byId.WristN.delta));
  const target=clamp(bend>103?bend-360:bend,-153,0);
  setAngle(p,'Elbow'+s,interpolate(a['Elbow'+s],target,amount));
 }
}
