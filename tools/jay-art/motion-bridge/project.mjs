import {recoverReach,arm,prone,leg,torso,heading,followThrough} from './transfer.mjs';
import {limitMotion,plant,stance,support} from './stabilize.mjs';
import {at} from './source.mjs';
import {neutral,rad,angle,wrap,clamp} from '../rig-v6/rig.mjs';
const gap=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const which=['Left','Right'];
export function metrics(clip){
 const frames=clip.frames.map((_,i)=>at(clip,i));
 const first=frames[0];
 const length=gap(first.LeftUpLeg,first.LeftLeg)+gap(first.LeftLeg,first.LeftFoot);
 if(!(length>0))throw Error('Zero leg length');
 const scale=277/length;
 const low=f=>Math.min(...which.flatMap(s=>[f[s+'ToeBase'][1],f[s+'Foot'][1]-.072*length]));
 const base=Math.min(...frames.map(low));
 const footAngles=[];
 for(const f of frames)for(const k of which){
  const a=f[k+'Foot'],b=f[k+'ToeBase'];
  if((a[1]-base)*scale<38&&(b[1]-base)*scale<10)
   footAngles.push(Math.atan2(a[1]-b[1],Math.hypot(a[0]-b[0],a[2]-b[2]))/rad);
 }
 footAngles.sort((a,b)=>a-b);
 return {frames,rest:clip.rest?at(clip,-1):null,first,scale,base,low,flat:footAngles[Math.floor(footAngles.length/2)]??38};
}
export const defaults={yaw:0,swap:false,follow:true,secondary:true,stylizeJump:false,gain:1,arm:1,grounding:true,plant:true,stabilize:true,travel:false,smoothing:1};
export function convert(clip,settings={},sole){
 const cfg={...defaults,...settings},m=metrics(clip),{frames,first,scale}=m;
 const axis=a=>v=>v[2]*Math.cos(a*rad)+v[0]*Math.sin(a*rad);
 const turns=heading(frames,clip.fps,cfg.follow);
 const side=axis(cfg.yaw);
 const states=[],last={},previous={};
 for(const [i,f] of frames.entries()){
  const profile=axis(cfg.yaw+turns[i]);
  const p=neutral();
  function direction(a,b,fallback=0){
   const u=f[a],v=f[b],x=profile(v)-profile(u),y=u[1]-v[1],key=a+'>'+b;
   const size=Math.hypot(x,y)/Math.max(.00001,gap(u,v));
   const prev=last[key]??fallback;
   return last[key]=prev+wrap(angle([x,y])-90-prev)*clamp(size/.24,0,1);
  }
  const chest=torso(p,f,m.rest,clip.forward?.[i],cfg,direction,profile);
  for(let n=0;n<2;n++){
   const k=which[n],s=(n===0)!==cfg.swap?'N':'F';
   leg(p,f,k,s,cfg,m,direction);
   previous[s]=arm(p,f,k,s,cfg,chest,profile,cfg.stabilize?previous[s]:null,scale);
  }
  p.x=cfg.travel?(side(f.Hips)-side(first.Hips))*scale:0;
  p.y=-(f.Hips[1]-first.Hips[1])*scale;
  p.options.prone=0;prone(p,f,m,cfg);
  states.push(p);
 }
 if(cfg.stabilize){
  const initial=states.map(({angles:a})=>({N:a.ShoulderN,F:a.ShoulderF}));
  limitMotion(states,clip.fps);
  states.forEach((p,i)=>recoverReach(p,frames[i],axis(cfg.yaw+turns[i]),cfg.swap,initial[i]));
  limitMotion(states,clip.fps,['Elbow']);
 }
 // Detect an actual matching endpoint in root-relative 3D coordinates.
 const end=frames.at(-1);
 // Matching the start pose does not make a takeoff or landing periodic.
 const oneShot=/(?:^|[ _-])(jump|land|drop|fall|turn|start|stop|dying)(?:$|[ _-])/i.test(clip.name);
 const cyclic=!oneShot&&frames.length>4&&Math.abs(first.Hips[1]-end.Hips[1])*scale<6&&
  (!clip.forward||gap(clip.forward[0],clip.forward.at(-1))<.12)&&which.every(k=>['Hand','Foot','Leg','Arm'].every(j=>{
  const a=first[k+j],b=end[k+j];
  return Math.hypot(...a.map((v,n)=>v-first.Hips[n]-b[n]+end.Hips[n]))*scale<7;
 }));
 const windowIndex=j=>cyclic?(j%(states.length-1)+states.length-1)%(states.length-1):clamp(j,0,states.length-1);
 // Symmetric smoothing has no history, so scrubbing and offline exports agree.
 const poses=states.map((state,i)=>{
  const p={...state,angles:{...state.angles},options:{...state.options}};
  for(const group of ['angles','options'])for(const id in p[group]){
   let sum=0,weight=0;
   for(let j=-cfg.smoothing;j<=cfg.smoothing;j++){
    const w=cfg.smoothing+1-Math.abs(j);
    sum+=w*states[windowIndex(i+j)][group][id];weight+=w;
   }
   p[group][id]=sum/weight;
  }
  return p;
 });
 if(cfg.grounding&&cfg.plant)stance(poses,m);
 const locks=plant(poses,m,cfg,side,clip.fps,cyclic);
 if(cfg.grounding)support(poses,m,locks,cfg,sole,windowIndex,clip.fps);
 if(cfg.secondary)followThrough(poses,clip.fps,cyclic);
 if(cyclic){
  const first=poses[0],last=poses.at(-1);
  last.y=first.y;
  last.angles={...first.angles};last.options={...first.options};
  const travel=(side(end.Hips)-side(frames[0].Hips))*scale;
  locks[locks.length-1]=Object.fromEntries(Object.entries(locks[0]).map(([s,l])=>[s,{worldX:l.worldX+travel,rootX:travel}]));
 }
 return {poses,locks,turns,cyclic,...m};
}
// Estimate the lower envelope using extrema of the actual cubic sole curves.
export function soleSampler(paths,deform){
 const soles=paths.filter(p=>/foot-.*-base/.test(p.id));
 return (r,side)=>{
  let bottom=-Infinity;
  for(const path of soles){
   if(side&&path.s!==side)continue;
   let a;
   for(const seg of path.segments){
    if(!seg.points.length)continue;
    const pts=seg.points.map(q=>deform(r,q)[1]),d=pts.at(-1);
    bottom=Math.max(bottom,d);
    if(pts.length===3){
     const [b,c]=pts,A=-a+3*b-3*c+d,B=2*(a-2*b+c),C=b-a;
     const det=B*B-4*A*C;
     if(det>=0)for(const t of Math.abs(A)<1e-8?[-C/B]:[(-B+Math.sqrt(det))/(2*A),(-B-Math.sqrt(det))/(2*A)]){
      if(t>0&&t<1){const u=1-t;bottom=Math.max(bottom,u*u*u*a+3*u*u*t*b+3*u*t*t*c+t*t*t*d)}
     }
    }
    a=d;
   }
  }
  return bottom;
 };
}

