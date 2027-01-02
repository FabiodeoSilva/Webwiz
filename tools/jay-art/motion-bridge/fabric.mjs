// A single field moves the coat, lining and trim. Cache original curves so
// applying a pose twice (or scrubbing backwards) never distorts the mesh.
import {parsePath,pathD} from '../../../packages/render/src/jay/look.ts';
import {clothPoint,makeFabric} from '../../../packages/render/src/jay/fabric.ts';
import {clamp,smooth} from '../../../packages/render/src/jay/skeleton.ts';
import {rad} from '../rig-v6/rig.mjs';

const half=([x,y],[a,b])=>[(x+a)/2,(y+b)/2];
function subdivide(segs){
 const out=[];
 let last,start;
 function split(a,b,c,d){
  if(Math.hypot(d[0]-a[0],d[1]-a[1])<=36){
   out.push({c:'C',p:[b,c,d]});return;
  }
  const u=half(a,b),v=half(b,c),w=half(c,d),l=half(u,v),r=half(v,w),m=half(l,r);
  split(a,u,l,m);split(m,r,w,d);
 }
 for(const s of segs){
  if(s.c==='M'){out.push(s);last=start=s.p[0]}
  if(s.c==='C'){split(last,...s.p);last=s.p[2]}
  if(s.c==='Z'){
   if(Math.hypot(last[0]-start[0],last[1]-start[1])>36)split(last,last,start,start);
   out.push(s);last=start;
  }
 }
 return out;
}
const map=(m,[x,y])=>[m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f];
function mesh(root,paths=root?.querySelectorAll('path')??[]){
 const curves=Array.from(paths,path=>{
  let m=new DOMMatrix();
  for(let p=path;p!==root;p=p.parentNode){
   const t=p.transform.baseVal.consolidate();
   if(t)m.preMultiplySelf(t.matrix);
  }
  const inv=m.inverse(),segs=parsePath(path.getAttribute('d'));
  for(const s of segs)s.p=s.p.map(p=>map(m,p));
  const dense=subdivide(segs);
  return warp=>path.setAttribute('d',pathD(dense,p=>map(inv,warp(...p))));
 });
 return warp=>curves.forEach(draw=>draw(warp));
}

export function bindFabric(get,limbs,profile){
 const panels=['lining','rightPanel','leftPanel'].map(id=>mesh(get(id)));
 const shirt=get('shirt'),tee=mesh(shirt,shirt?.querySelectorAll(':scope > path'));
 const shorts=limbs.map(l=>mesh(l.part('Shorts')));
 const center=profile?254:278,span=profile?87:138;
 return q=>{
  const s=q.fabric;
  // Fan the loose hem away from the stride. A continuous displacement
  // across velvet, outer panels and trim keeps their shared edges joined.
  const spread=Math.abs(q.legs[0].dx-q.legs[1].dx);
  const closed=profile?(q.wrapCoat??0):0;
  const sweep=(12+24*smooth(spread/235)+16*s.energy)*(1-.72*closed);

  for(const panel of panels)panel((x,y)=>{
   const [dx,dy]=clothPoint(s,(y-395)/365,(x-center)/span);
   const loose=smooth((y-603)/168);
   const edge=smooth((x-center+span)/(2*span));
   const pinned=.18+.82*smooth((y-564)/185);
   // A tailwind fills the skirt under the belt. Limit forward travel
   // at the opening and turn the remaining impulse into lift. Use a
   // continuous field for the lining, outer edge and flame trim.
   const forward=Math.max(0,dx*pinned);
   const limit=profile?29:23;
   const excess=forward-limit*Math.tanh(forward/limit);
   const hold=closed*edge*loose*Math.min(0,dx)*.44;
   return [x+dx*pinned-excess-hold-loose*sweep*(.55+.76*edge),
    y+dy-loose*sweep*.13-excess*.26];
  });
  tee((x,y)=>{
   const t=smooth((y-424)/140),e=clamp((x-290)/64,-1,1);
   return [x+t*(s.top*.075+e*s.stride*3),y+t*(s.energy*4*Math.sin(s.phase+2*e)-s.lift*.09)];
  });
  limbs.forEach(({part},n)=>{
   const l=q.legs[n],{lag,cuff}=s.sides[n];
   // The checks and their clipping outline share the same moving inseam.
   const bend=clamp(.83*l.hip*rad-lag,-1.13,1.13);
   shorts[n]((x,y)=>{
    const w=smooth((y+48)/84),a=q.tilt*rad*.55*(1-w)+bend*w;
    const breeze=w*(s.mid*.048+s.energy*3*Math.sin(s.phase+n*3));
    return [x*Math.cos(a*.65)-y*Math.sin(a)+breeze,
     y*Math.cos(a)+x*Math.sin(a)*.54-w*(.07*s.lift+4*Math.abs(bend))];
   });
   // Move the lining and bell together, pivot at the elbow, keep the hand on its joint.
   const fold=clamp((Math.abs(wrapAngle(l.fore.angle-l.upper.angle))-30)/76);
   const trail=Math.sin(s.phase-1+n*3);
   const pull=cuff+s.energy*4*trail+(1-s.energy)*(cuff*.55+4*trail);
   const t='matrix('+(1-.13*fold)+' '+(-pull/245)+' '+(pull/108)+' '+(1-.085*fold)+' 0 0)';
   for(const id of ['Cuff','CuffInside'])part(id)?.setAttribute('transform',t);
  });
 };
}
const wrapAngle=d=>Math.atan2(Math.sin(d*rad),Math.cos(d*rad))/rad;

// Pre-roll a cyclic take from its own tail. Phase, derivatives and state are
// baked once, so playback, random access and SVG exports agree.
export function bakeFabric(samples,cyclic,duration,secondary){
 const last=samples.length-1,dt=duration/Math.max(1,last)||1/30;
 const fabric=makeFabric(),count=cyclic&&last?last:samples.length;
 const period=Math.max(1,Math.round(duration*2));
 for(let j=cyclic?-Math.ceil(.95/dt):0;j<count;j++){
  const i=(j%count+count)%count,q=samples[i],a=samples[i?i-1:cyclic?count-1:0];
  const b=cyclic&&!i?samples[last]:q;
  const input={
   vx:(b.world-a.world)*.24/dt,vy:(b.y-a.y)*.24/dt,facing:1,
   sides:q.legs.map(l=>({thigh:l.hip*rad,arm:l.fore.angle*rad})),
   wave:cyclic?2*Math.PI*period*i/count:undefined,
  };
  if(!secondary)fabric.reset();
  q.fabric=fabric.step(secondary?input:{...input,vx:0,vy:0},dt);
  if(!secondary){q.fabric.energy=0;q.fabric.stride=0}
 }
 if(cyclic)samples[last].fabric=samples[0].fabric;
}
