import {limitArms,flexion,plant,settle} from './stabilize.mjs';
import {at} from './source.mjs';
import {neutral,solve,byId,setAngle,rad,angle,wrap,clamp,ground,dist,rotate,add,sub,transform} from '../rig-v6/rig.mjs';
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
 return {frames,first,scale,base,low,flat:footAngles[Math.floor(footAngles.length/2)]??38};
}
export const defaults={yaw:0,swap:false,gain:1,arm:1,grounding:true,plant:true,stabilize:true,travel:false,smoothing:1};
export function convert(clip,settings={},sole){
 const cfg={...defaults,...settings},m=metrics(clip),{frames,first,base,low,scale}=m;
 const yaw=cfg.yaw*rad,side=v=>v[2]*Math.cos(yaw)+v[0]*Math.sin(yaw);
 const states=[],last={};
 for(const f of frames){
  const p=neutral(),A=p.angles;
  function direction(a,b,fallback=0){
   const u=f[a],v=f[b],x=side(v)-side(u),y=u[1]-v[1],key=a+'>'+b;
   const size=Math.hypot(x,y)/Math.max(.00001,gap(u,v));
   const prev=last[key]??fallback;
   return last[key]=prev+wrap(angle([x,y])-90-prev)*clamp(size/.24,0,1);
  }
  const lower=wrap(direction('Hips','Spine1',-180)+180)*cfg.gain;
  const upper=wrap(direction('Spine1','Neck',-180)+180)*cfg.gain;
  setAngle(p,'Lumbar',lower*.72);setAngle(p,'Mid',(upper-lower*.72)*.62);setAngle(p,'Chest',upper-A.Lumbar-A.Mid);
  const chest=A.Lumbar+A.Mid+A.Chest;
  const neck=wrap(direction('Neck','Head',-180)+180);
  setAngle(p,'Neck',.44*(neck-13-chest));setAngle(p,'Head',.22*(neck-13-chest));
  for(let n=0;n<2;n++){
   const k=which[n],s=(n===0)!==cfg.swap?'N':'F';
   const hip=direction(k+'UpLeg',k+'Leg'),shin=direction(k+'Leg',k+'Foot');
   const foot=direction(k+'Foot',k+'ToeBase',m.flat-90)+90-m.flat;
   setAngle(p,'Hip'+s,wrap(hip)*cfg.gain);
   setAngle(p,'Knee'+s,wrap(shin-hip)*cfg.gain);
   const pitch=clamp(wrap(foot),-42,74)*cfg.gain;
   setAngle(p,'Ankle'+s,pitch-A['Hip'+s]-A['Knee'+s]);
   const toeHeight=(f[k+'ToeBase'][1]-base)*scale;
   setAngle(p,'Ball'+s,-clamp(pitch,0,32)*clamp(1-toeHeight/32,0,1));
   const arm=direction(k+'Arm',k+'ForeArm'),fore=direction(k+'ForeArm',k+'Hand',arm);
   const swing=wrap(arm-chest);
   setAngle(p,'Shoulder'+s,(swing>125?swing-360:swing)*cfg.arm+3);
   let bend=wrap(fore-arm);
   if(cfg.stabilize){
    const depthBend=flexion(f[k+'Arm'],f[k+'ForeArm'],f[k+'Hand']);
    const uncertainty=Math.max(clamp(bend/35,0,1),clamp((Math.abs(bend)-135)/35,0,1));
    bend+=(-depthBend-bend)*uncertainty;
   }
   setAngle(p,'Elbow'+s,bend*cfg.arm+4);
   setAngle(p,'Wrist'+s,clamp(-A['Elbow'+s]*.13,0,19));
  }
  p.x=cfg.travel?(side(f.Hips)-side(first.Hips))*scale:0;
  p.y=-(f.Hips[1]-first.Hips[1])*scale;
  states.push(p);
 }
 if(cfg.stabilize)limitArms(states,clip.fps);
 // Symmetric smoothing has no history, so scrubbing and offline exports agree.
 const poses=states.map((state,i)=>{
  const p={...state,angles:{...state.angles}};
  for(const id in p.angles){
   let sum=0,weight=0;
   for(let j=-cfg.smoothing;j<=cfg.smoothing;j++){
    const w=cfg.smoothing+1-Math.abs(j);
    sum+=w*states[clamp(i+j,0,states.length-1)].angles[id];weight+=w;
   }
   p.angles[id]=sum/weight;
  }
  if(cfg.stabilize)for(const s of ['N','F'])setAngle(p,'Wrist'+s,clamp(-p.angles['Elbow'+s]*.13,0,19));
  return p;
 });
 const locks=plant(poses,m,cfg,side,clip.fps);
 poses.forEach((p,i)=>{
  if(cfg.grounding){
   settle(p,locks[i],sole);
   const r=solve(p),floor=sole?sole(r):Math.max(...['HeelN','HeelF','ToeN','ToeF','BallN','BallF'].map(k=>r[k].at[1]));
   const lift=Math.max(0,(low(frames[i])-base)*scale-4);
   p.y+=ground-floor-lift;
  }
 });
 return {poses,locks,...m};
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
