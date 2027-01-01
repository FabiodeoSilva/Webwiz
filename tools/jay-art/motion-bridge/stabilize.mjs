import {solve,clamp,setAngle,rad,dist,ground,byId,angle,rotate,add,wrap} from '../rig-v6/rig.mjs';

// Midpoint of the smallest upper and largest lower bounded-slope envelopes.
// Both passes are symmetric so the result is independent of playback direction.
export function limitMotion(states,fps,joints=['Shoulder','Elbow','Wrist','Palm','Hip','Knee','Ankle','Ball']){
 for(const s of ['N','F'])for(const joint of joints){
  const key=joint+s,step=({Shoulder:710,Elbow:860,Wrist:590,Palm:140,Hip:690,Knee:910,Ankle:850,Ball:480}[joint])/fps;
  const lo=states.map(p=>p.angles[key]),hi=lo.slice();
  function constrain(i,j){
   lo[i]=Math.min(lo[i],lo[j]+step);
   hi[i]=Math.max(hi[i],hi[j]-step);
  }
  for(let i=1;i<lo.length;i++)constrain(i,i-1);
  for(let i=lo.length-2;i>=0;i--)constrain(i,i+1);
  states.forEach((p,i)=>setAngle(p,key,(lo[i]+hi[i])/2));
 }
}

// A bent elbow pointing into the camera can appear hyperextended in profile.
// Recover its flexion from the original 3D lengths when the sign is ambiguous.
export function flexion(a,b,c){
 const length=(u,v)=>Math.hypot(...u.map((x,i)=>x-v[i]));
 const u=length(a,b),v=length(b,c),w=length(a,c);
 return Math.acos(clamp((w*w-u*u-v*v)/Math.max(1e-10,2*u*v),-1,1))/rad;
}

// Find low, nearly stationary feet in source world space. Never anchor the
// backwards-moving foot of a treadmill clip to a fixed screen coordinate.
export function plant(poses,m,cfg,side,fps,cyclic=false){
 const {frames,first,base,scale}=m;
 const locks=frames.map(()=>({}));
 if(!cfg.plant||!cfg.grounding)return locks;
 const roots=frames.map(f=>(side(f.Hips)-side(first.Hips))*scale);
 const rigs=poses.map(solve);
 for(const [n,k] of ['Left','Right'].entries()){
  const s=(n===0)!==cfg.swap?'N':'F',ankle='Ankle'+s,hip='Hip'+s;
  const sample=frames.map((f,i)=>{
   const a=f[k+'Foot'],t=f[k+'ToeBase'],r=rigs[i];
   const low=(t[1]-base)*scale<9&&(a[1]-base)*scale<37;
   return {a,valid:low&&Math.abs(r[ankle].d)<12,x:r[ankle].at[0]-poses[i].x+roots[i]};
  });
  const correction=poses.map(()=>null);
  for(let start=0,end;start<poses.length;start=end){
   end=start+1;
   if(!sample[start].valid)continue;
   const a=sample[start].a;
   while(end<poses.length&&sample[end].valid){
    const b=sample[end].a;
    if(Math.hypot(a[0]-b[0],a[2]-b[2])*scale>9)break;
    end++;
   }
   if(end-start<Math.max(3,Math.round(fps*.09)))continue;
   const xs=sample.slice(start,end).map(q=>q.x).sort((a,b)=>a-b);
   const anchor=xs[Math.floor(xs.length/2)];
   if(xs.at(-1)-xs[0]>24)continue;
   for(let i=start;i<end;i++)correction[i]={anchor,dx:anchor-sample[i].x};
  }
  // The head and tail of a continuous support phase share a single
  // anchor even if the two partial medians differ. Shift the whole tail,
  // before the IK pass, rather than teleporting the duplicate endpoint.
  if(cyclic&&correction[0]&&correction.at(-1)){
   const tail=correction.at(-1).anchor;
   const target=correction[0].anchor+roots.at(-1);
   for(let i=poses.length-1;i>0&&correction[i]?.anchor===tail;i--){
    if(tail===correction[0].anchor)break;
    correction[i]={anchor:target,dx:target-sample[i].x};
   }
  }
  poses.forEach((p,i)=>{
   let dx=correction[i]?.dx,weight=1;
   if(dx===undefined){
    for(let j=1;j<=2;j++){
     const edge=correction[i-j]??correction[i+j];
     if(edge){weight=(3-j)/3;dx=edge.dx*weight;break}
    }
   }
   if(dx===undefined)return;
   const r=rigs[i],a=r[ankle],h=r[hip],len=dist(h.at,a.at);
   if(a.at[1]-h.at[1]<.48*len)return;
   // Rotate the complete two-link chain about the hip. The original knee
   // bend survives near extension, where position-only IK can cause pops.
   const x=a.at[0]-h.at[0];
   const arc=v=>Math.asin(clamp(v/len,-1,1))/rad;
   const delta=arc(x)-arc(x+dx);
   if(Math.abs(delta)>6)return;
   setAngle(p,hip,p.angles[hip]+delta);
   setAngle(p,ankle,p.angles[ankle]-delta-weight*a.d);
   setAngle(p,'Ball'+s,p.angles['Ball'+s]*(1-weight));
   if(correction[i]){
    const actual=solve(p)[ankle];
    if(Math.abs(actual.at[0]-a.at[0]-dx)<.01&&Math.abs(actual.d)<.01)
     locks[i][s]={worldX:correction[i].anchor,rootX:roots[i]};
   }
  });
 }
 return locks;
}

// In long, narrow stances Jay's offset hip sockets can cancel the recorded
// spacing. Keep the silhouettes legible without stretching either leg.
export function stance(poses,m){
 const widths=m.frames.map(f=>Math.abs(f.LeftFoot[2]-f.RightFoot[2])*m.scale);
 if(Math.max(...widths)>84)return;
 const r=solve(poses[0]);
 const space=r.AnkleF.at[0]-r.AnkleN.at[0];
 const shift=clamp((53-space)/9.5,0,5);
 if(space<0||!shift)return;
 for(const p of poses)for(const s of ['N','F']){
  const d=s==='N'?shift:-shift;
  setAngle(p,'Hip'+s,p.angles['Hip'+s]+d);
  setAngle(p,'Ankle'+s,p.angles['Ankle'+s]-d);
 }
}

const bottom=(sole,r,s)=>sole?sole(r,s):Math.max(...['Heel','Ball','Toe'].map(k=>r[k+s].at[1]));
const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t)};

// Position the ankle in hip space. Keep the foot's global pitch while
// changing the knee, and reject solutions that flip the chain.
function place(p,s,dx,dy,pitch){
 const thigh=byId['Knee'+s],shin=byId['Ankle'+s],a=thigh.length,b=shin.length;
 const bend=Math.acos(clamp((dx*dx+dy*dy-a*a-b*b)/(2*a*b),-1,1))/rad;
 const chain=add(thigh.delta,rotate(shin.delta,bend));
 const hip=wrap(angle([dx,dy])-angle(chain)-p.angles.Pelvis);
 if(hip < -136||hip>63||bend>153)return;
 setAngle(p,'Hip'+s,hip);
 setAngle(p,'Knee'+s,bend);
 setAngle(p,'Ankle'+s,pitch-p.angles.Pelvis-p.angles['Hip'+s]-p.angles['Knee'+s]);
}

// Fit the two shoes to one pelvis height. Previously the lower shoe (even
// during swing) drove the entire torso, and the IK correction switched off
// at an arbitrary 36-unit gap. Smooth the pelvis prior before contact IK.
export function support(poses,m,locks,cfg,sole,indexAt,fps){
 const {frames,scale,base,rest}=m;
 const reference=rest?(rest.Hips[1]-Math.min(rest.LeftToeBase[1],rest.RightToeBase[1]))*scale:325;
 const samples=poses.map((p,i)=>{
  const f=frames[i],r=solve(p);
  const desired=reference-(f.Hips[1]-base)*scale;
  const legs=['N','F'].map((s,n)=>{
   const k=(n===0)!==cfg.swap?'Left':'Right';
   const foot=f[k+'Foot'],toe=f[k+'ToeBase'],tip=f[k+'Toe_End']??toe;
   const raw=Math.min((foot[1]-base)*scale-23,(toe[1]-base)*scale,(tip[1]-base)*scale);
   const lift=locks[i][s]?0:Math.max(0,raw-5);
   const a=r['Ankle'+s],hip=r['Hip'+s];
   const x=a.at[0]-hip.at[0],y=a.at[1]-hip.at[1];
   const stand=p.y+ground-bottom(sole,r,s)-lift;
   const reach=Math.sqrt(Math.max(0,276.7**2-x*x));
   return {s,x,y,stand,pitch:a.d,lift,minimum:stand+y-reach};
  });
  const low=Math.min(...legs.map(l=>l.lift));
  const nearest=Math.min(...legs.map(l=>l.stand));
  const preferred=desired+clamp(nearest-desired,-14,14)*.28;
  const bound=Math.max(...legs.map(l=>l.minimum-90*smooth((l.lift-low)/25)));
  return {legs,low,preferred,bound:Math.min(bound,desired+24)};
 });
 const radius=Math.max(1,Math.round(fps*.055));
 poses.forEach((p,i)=>{
  const {legs,low,bound}=samples[i];
  let sum=0,w=0;
  for(let j=-radius;j<=radius;j++){
   const t=samples[indexAt(i+j)],weight=radius+1-Math.abs(j);
   sum+=Math.max(t.preferred,t.bound)*weight;w+=weight;
  }
  p.y=Math.max(sum/w,bound);
  for(const {s,x,y,pitch,stand,lift} of legs){
   const delta=stand-p.y;
   // Respect a high swing, but clear the floor for the entire sole.
   const adjustment=delta<0?Math.min(delta*(1-.86*smooth(lift/35)),delta+Math.max(0,lift-4)):
     delta*(1-smooth((lift-low)/20));
   if(y>12&&Math.abs(adjustment)>.001)place(p,s,x,y+adjustment,pitch);
  }
  let r=solve(p);
  const heights={N:bottom(sole,r,'N'),F:bottom(sole,r,'F')};
  // Shoe tips can extend below the expected height once the *other*
  // ankle reaches its rotation limit. Extend the planted leg first. Only
  // change the free chain when the support is already fully extended.
  const s=heights.N<heights.F?'N':'F',other=s==='N'?'F':'N';
  if(locks[i][s]&&heights[other]-heights[s]>.02){
   for(const key of [s,other]){
    const gap=heights[other]-heights[s];
    if(gap<=.02)break;
    const h=r['Hip'+key].at,a=r['Ankle'+key],x=a.at[0]-h[0];
    const candidate={...p,angles:{...p.angles}};
    place(candidate,key,x,a.at[1]-h[1]+(key===s?gap:-gap),a.d);
    const next=solve(candidate),ankle=next['Ankle'+key];
    if(Math.abs(ankle.at[0]-a.at[0])>.01||Math.abs(ankle.d-a.d)>.01)continue;
    const y=bottom(sole,next,key);
    if(Math.abs(y-heights[key===s?other:s])<gap){
     heights[key]=y;p.angles=candidate.angles;r=next;
    }
   }
  }
  const floor=Math.max(heights.N,heights.F);
  const residual=ground-floor;
  // In flight keep the recorded rise. Blend back to ground contact
  // as the torso drops into a supported prone pose.
  p.y+=low<.01||residual<0?residual:p.options.prone*residual;
  // An ankle at its joint stop can no longer meet the planted target.
  for(const s in locks[i]){
   const a=r['Ankle'+s],pin=locks[i][s];
   if(Math.abs(a.d)>.01||Math.abs(a.at[0]-p.x+pin.rootX-pin.worldX)>.01)delete locks[i][s];
  }
 });
}

