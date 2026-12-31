import {ik,solve,clamp,setAngle,rad,dist} from '../rig-v6/rig.mjs';

// Midpoint of the smallest upper and largest lower bounded-slope envelopes.
// Both passes are symmetric so the result is independent of playback direction.
export function limitArms(states,fps){
 for(const s of ['N','F'])for(const joint of ['Shoulder','Elbow']){
  const key=joint+s,step=(joint==='Shoulder'?810:960)/fps;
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
export function plant(poses,m,cfg,side,fps){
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

// Match the lowest shoe to the supporting one by shortening the longer
// vertical reach. Extending the shorter chain can exceed its full length.
export function settle(p,lock,sole){
 const supports=Object.keys(lock);
 if(!supports.length)return;
 const r=solve(p);
 const bottom=s=>sole?sole(r,s):Math.max(...['Heel','Ball','Toe'].map(k=>r[k+s].at[1]));
 const n=bottom('N'),f=bottom('F'),s=n>f?'N':'F';
 const gap=Math.abs(n-f);
 if((lock[s]&&supports.length===1)||gap<.1||gap>36)return;
 const key='Ankle'+s,a=r[key],k='Knee'+s;
 const candidate={...p,angles:{...p.angles}};
 const error=ik(candidate,key,[a.at[0],a.at[1]-gap]);
 const delta=candidate.angles[k]-p.angles[k];
 if(error>.01||delta<0||delta>28)return;
 setAngle(candidate,key,a.d-solve(candidate)[k].d);
 if(Math.abs(solve(candidate)[key].d-a.d)<.01)p.angles=candidate.angles;
}
