// Secondary poses use clip time and source contacts. No frame history, so
// offline exports, random seeks and playback produce the same silhouettes.
import {add,rotate,clamp,rad} from '../rig-v6/rig.mjs';
const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
const bell=x=>Math.exp(-x*x);
const around=(point,center,a)=>add(center,rotate([point[0]-center[0],point[1]-center[1]],a));
export function toePoint(p,flex){
 // Keep the canvas fold and scale the whole slipper about the ankle.
 const x=p[0]*(p[0]<0?42/31:1.5),y=p[1]*68/75;
 const point=around([x,y],[54,51],-flex*smooth((x-24)/68));
 return [point[0]*.83,point[1]*.83];
}
// Only the authored profile panels and slipper use these absolute commands.
function commandsOf(path){
 const parts=path.getAttribute('d').match(/[MLQCZ]|-?[0-9.]+/g);
 const commands=[];
 for(let i=0;i<parts.length;){
  const op=parts[i++],pts=[];
  for(let k=0;k<({M:1,L:1,Q:2,C:3,Z:0})[op];k++)pts.push([+parts[i++],+parts[i++]]);
  commands.push({op,pts});
 }
 return commands;
}
export function shape(path){
 const commands=commandsOf(path);
 return warp=>{
  let d='';
  for(const {op,pts} of commands){
   d+=op;
   for(const p of pts){const [x,y]=warp(p);d+=x.toFixed(3)+' '+y.toFixed(3)+' ';}
  }
  path.setAttribute('d',d);
 };
}

// Leave the visible outline, wrist overlap and artist's mirror intact.
// Only the near hand shows the backs of the fingers. The articulated
// flex option is already assembled from individual digits.
export function backOfHand(hand,art){
 for(const pose of hand.querySelectorAll('[data-option]')){
  const name=pose.dataset.option;
  if(name==='flex')continue;
  const silhouette=pose.querySelector('path');
  const layer=silhouette.parentNode;
  for(const node of [...layer.children])if(node!==silhouette&&node.localName!=='ellipse')node.remove();
  const marks=art.querySelector('#knuckles').cloneNode(true);
  marks.removeAttribute('id');
  for(const path of [...marks.children])if(path.dataset.pose!==name)path.remove();
  if(marks.children.length)layer.append(marks);
  pose.dataset.surface='back';
 }
}

export function slipper(part,art,turned=false){
 const sock=part('SockToe'),insert=art.querySelector(turned?'#turnedSlipper':'#slipper').cloneNode(true);
 insert.removeAttribute('id');
 sock.querySelectorAll('path').forEach(p=>p.remove());
 sock.append(insert);
 const base=part('FootBase').querySelector('path');
 // The skin underpaint and the pink outline have identical contours.
 base.setAttribute('d',insert.querySelector('[data-sole]').getAttribute('d'));
 const paths=[base,...insert.querySelectorAll('path')].map(shape);
 let prev=NaN;
 function draw(flex){
  if(flex===prev)return;
  prev=flex;
  for(const path of paths)path(p=>toePoint(p,flex));
 }
 // Continuous support of the toe and heel arcs, sampled in shoe space.
 // When the heel rises, roll about the ball and keep the toe flat.
 const path=insert.querySelector('[data-sole]');
 const ink=Number(path.getAttribute('stroke-width'))/2;
 const outline=commandsOf(path);
 function height(a,flex,floor){
  const sin=Math.sin(a*rad),cos=Math.cos(a*rad);
  let max=-Infinity,start;
  for(const {op,pts} of outline){
   const v=pts.map(p=>{
    const [x,y]=toePoint(p,flex);
    return [x*cos-y*sin,x*sin+y*cos];
   });
   const end=v.at(-1);
   max=Math.max(max,end[1]-(floor?floor(end[0]):0));
   // On a hill even a straight section of sole can touch between
   // endpoints. Evaluate the ground under the rotated curve itself.
   if(op!=='M'&&(floor||v.some(p=>p[1]>max))){
    for(let j=1;j<32;j++){
     const t=j/32,u=1-t;
     const coord=k=>v.length===1?u*start[k]+t*end[k]:
      v.length===2?u*u*start[k]+2*u*t*v[0][k]+t*t*end[k]:
      u*u*u*start[k]+3*u*u*t*v[0][k]+3*u*t*t*v[1][k]+t*t*t*end[k];
     max=Math.max(max,coord(1)-(floor?floor(coord(0)):0));
    }
   }
   start=end;
  }
  return max+ink;
 }
 return {draw,height};
}

export function performanceParts(get,art,profile){
 const mount=(id,slot)=>{
  const node=art.querySelector('#'+id).cloneNode(true);
  get(slot).append(node);return node;
 };
 const belt=profile&&mount('waistband','pelvis');
 const effort=profile&&mount('effort','mouth');
 const smile=get('mouth')?.querySelector('[data-option="smile"]');
 const eyes=['left','right'].map(key=>[get(key+'Eye'),get(key+'Brow')]);
 const turn=(e,a)=>'rotate('+[a,e.dataset.x,e.dataset.y].join(' ')+')';
 return q=>{
  const {blink,gaze,effort:strain}=q;
  for(const [eye,brow] of eyes){
   if(eye){
    const y=eye.dataset.y,k=1-.94*blink;
    eye.setAttribute('transform','translate('+gaze+' '+(y*(1-k)-4*(q.hat?.air??0))+') scale(1 '+k+')');
   }
   if(brow)brow.setAttribute('transform','translate(0 '+(5*strain-1.6*Math.abs(gaze))+') '+turn(brow,13*strain));
  }
  if(!profile){
   const neutral=get('mouth')?.querySelector('[data-option="neutral"]');
   if(neutral&&smile){
    neutral.setAttribute('display',strain>.58?'inline':'none');
    smile.setAttribute('display',strain>.58?'none':'inline');
   }
   return;
  }
  belt.setAttribute('transform','translate(277 614) rotate('+q.tilt*.45+')');
  effort.setAttribute('display',strain>.58?'inline':'none');
  smile?.setAttribute('display',strain>.58?'none':'inline');
 };
}

export function isLocomotionJump(clip){
 return /^(male|female) locomotion pack$/i.test(clip.pack)&&/^jump$/i.test(clip.name);
}

function easeWalkTake(samples){
 // Center on each arm's own pose, including the projected shoulder offset.
 for(const side of [0,1]){
  for(const joint of ['upper','fore']){
   const mean=samples.reduce((s,q)=>s+q.legs[side][joint].angle,0)/samples.length;
   for(const q of samples){
    const arm=q.legs[side][joint];
    arm.angle=mean+.68*(arm.angle-mean);
   }
  }
 }
}
export function animate(samples,projection,settings,clip,rollToes,depth){
 const name=clip.name.toLowerCase(),secondary=settings.secondary;
 const stock=/^(male|female) locomotion pack$/i.test(clip.pack);
 const run=stock&&/^(running|standard run)$/.test(name);
 const walk=stock&&name==='walking',jump=isLocomotionJump(clip),idle=stock&&name==='idle';
 const count=samples.length,span=Math.max(1,count-1);
 const maxY=Math.max(...samples.map(q=>q.y)),minY=Math.min(...samples.map(q=>q.y));
 for(const [i,q] of samples.entries()){
  const t=clip.duration*i/span,u=i/span,phase=u*2*Math.PI;
  const breath=Math.sin(phase*2),look=smooth((u-.18)/.065)*smooth((.41-u)/.09);
  const flight=jump?smooth((maxY-q.y)/(maxY-minY||1)*1.9-.85):0;
  const crouch=jump?smooth((q.y-8)/55):0;
  q.blink=secondary&&idle?Math.max(bell((t-1.2)/.064),bell((t-5.2)/.065),bell((t-5.47)/.05)):0;
  q.gaze=secondary&&idle?3*look:0;
  q.effort=run ? .85 : Math.max(flight,crouch);
  q.hand=run?'fist':jump?'relaxed':'';
  q.wrapCoat=idle||walk?1:0;
  if(idle&&secondary){
   q.y+=3.8*breath;
   q.tilt+=1.75*breath;
   q.head+=2.3*Math.sin(phase*2-.5)-6.5*look;
   q.tip+=8*Math.sin(phase*2-1);
  }
  if(run)q.head+=depth*3;
  if(jump&&settings.stylizeJump)q.head-=depth*12*flight;
  for(const [n,l] of q.legs.entries()){
   const side=n?-1:1;
   if(idle&&secondary)l.upper.angle+=side*depth*(3*breath+7*look);
   if(run){
    const fold=smooth((l.lift-3)/48)*smooth((52-l.dx)/118);
    l.lift+=fold*39;
    l.wrist*=.32;
    l.fore.angle-=depth*7;
    l.upper.angle+=depth*5*Math.sin(phase+Math.PI*n);
   }
   if(walk){
    if(l.pitch<0)l.pitch*=.63;
    l.lift+=smooth((l.lift-1)/10)*5;
    l.wrist*=.65;
   }
   if(jump&&settings.stylizeJump){
    // Lead with one knee and counter-swing the opposite arm. Never
    // separate a planted foot or add time before takeoff.
    const clear=smooth((l.lift-1)/62);
    l.dx+=side*depth*clear*72;
    l.upper.angle+=depth*((n?-78:94)-l.upper.angle)*flight;
    l.fore.angle+=depth*((n?-104:43)-l.fore.angle)*flight;
    if(n){
     l.upper.angle+=depth*34*crouch;
     l.fore.angle+=depth*29*crouch;
    }
    l.wrist*=.48;
   }
   l.flex=rollToes?clamp(l.pitch,-15,45)*(1-.55*smooth(l.lift/40)):0;
  }
 }
 if(walk&&rollToes)easeWalkTake(samples);
 // Continue a flat support into toe-off. In world space the ball stays
 // stationary while the ankle follows an arc. Fade into the free swing.
 if(!rollToes||!settings.plant||!settings.grounding)return;
 for(const n of [0,1]){
  for(let i=0;i<count;i++){
   const a=samples[i],leg=a.legs[n];
   if(!leg.locked)continue;
   if(i===span)continue;
   const pin=a.world+leg.dx+toePoint([36,75],0)[0];
   for(let j=1;j<=Math.ceil(.18*clip.fps);j++){
    const idx=i+j;
    if(idx>=count&&!projection.cyclic)break;
    const b=samples[idx<=span?idx:idx%span],l=b.legs[n];
    if(l.locked||l.pitch<0||l.lift>19)break;
    const drift=idx>span?samples[span].world-samples[0].world:0;
    const target=pin-drift-b.world-rotate(toePoint([36,75],l.flex),l.pitch)[0];
    l.dx+=clamp(target-l.dx,-39,39)*(1-smooth(l.lift/19));
   }
  }
 }
 if(projection.cyclic)for(const n of [0,1])samples[span].legs[n].dx=samples[0].legs[n].dx;
}
