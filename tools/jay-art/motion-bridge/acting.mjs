// Secondary poses use clip time and source contacts. No frame history, so
// offline exports, random seeks and playback produce the same silhouettes.
import {add,rotate,clamp,rad} from '../rig-v6/rig.mjs';
const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
const bell=x=>Math.exp(-x*x);
const around=(point,center,a)=>add(center,rotate([point[0]-center[0],point[1]-center[1]],a));
export function toePoint(p,flex){
 return p[0]<=46?p:around(p,[46,75],-flex*smooth((p[0]-46)/21));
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
function shape(path){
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

export function slipper(part,art){
 const sock=part('SockToe'),insert=art.querySelector('#slipper').cloneNode(true);
 insert.removeAttribute('id');
 sock.querySelectorAll('path').forEach(p=>p.remove());
 sock.append(insert);
 const base=part('FootBase').querySelector('path');
 const paths=[base,...insert.querySelectorAll('path')].map(shape);
 let prev=-1;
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
 function height(a,flex){
  const sin=Math.sin(a*rad),cos=Math.cos(a*rad);
  let y=-Infinity,start=0;
  for(const {pts} of outline){
   const v=pts.map(p=>{
    const [x,y]=toePoint(p,flex);
    return x*sin+y*cos;
   });
   const end=v.at(-1);
   y=Math.max(y,end);
   if(v.length>=2&&Math.max(...v)>y){
    for(let j=1;j<32;j++){
     const t=j/32,u=1-t;
     y=Math.max(y,v.length===2?u*u*start+2*u*t*v[0]+t*t*end:
      u*u*u*start+3*u*u*t*v[0]+3*u*t*t*v[1]+t*t*t*end);
    }
   }
   start=end;
  }
  return y+ink;
 }
 return {draw,height};
}

export function performanceParts(get,art,profile){
 const panels=[];
 if(profile)for(const id of ['lining','rightPanel']){
  for(const path of get(id)?.querySelectorAll('path')??[])panels.push(shape(path));
 }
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
  const {blink,gaze,effort:strain,hem,luff}=q;
  for(const [eye,brow] of eyes){
   if(eye){
    const y=eye.dataset.y,k=1-.94*blink;
    eye.setAttribute('transform','translate('+gaze+' '+(y*(1-k))+') scale(1 '+k+')');
   }
   if(brow)brow.setAttribute('transform','translate(0 '+(5*strain-1.6*Math.abs(gaze))+') '+turn(brow,13*strain));
  }
  if(!profile)return;
  belt.setAttribute('transform','translate(277 614) rotate('+q.tilt*.45+')');
  effort.setAttribute('display',strain>.58?'inline':'none');
  smile?.setAttribute('display',strain>.58?'none':'inline');
  for(const path of panels)path(([x,y])=>{
   const weight=smooth((y-484)/280),front=smooth((x-186)/142);
   return [x-weight*(luff+front*hem*.16),y-weight*(hem*(.17+.83*front)+luff*.32*(1-front))];
  });
 };
}

export function animate(samples,projection,settings,clip,profile,depth){
 const name=clip.name.toLowerCase(),secondary=settings.secondary;
 const stock=/^(male|female) locomotion pack$/i.test(clip.pack);
 const run=stock&&/^(running|standard run)$/.test(name);
 const walk=stock&&name==='walking',jump=stock&&name==='jump',idle=stock&&name==='idle';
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
  q.hand=run?'fist':jump?'open':'';
  if(idle&&secondary){
   q.y+=3.8*breath;
   q.tilt+=1.75*breath;
   q.head+=2.3*Math.sin(phase*2-.5)-6.5*look;
   q.tip+=8*Math.sin(phase*2-1);
  }
  if(run)q.head+=depth*3;
  if(jump)q.head-=depth*12*flight;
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
   if(jump){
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
   l.flex=profile?clamp(l.pitch,0,43)*(1-.85*smooth(l.lift/26)):0;
  }
  const raised=Math.max(...q.legs.map(l=>l.lift));
  const delta=samples[Math.max(0,i-2)].y-q.y;
  q.hem=clamp(raised*.38+crouch*34+(run?22:walk?10:0),0,72);
  q.luff=secondary?clamp((run?24:walk?10:0)+delta*.4+flight*25+3*Math.sin(2*phase),-19,53):0;
 }
 // Continue a flat support into toe-off. In world space the ball stays
 // stationary while the ankle follows an arc. Fade into the free swing.
 if(!profile||!settings.plant||!settings.grounding)return;
 for(const n of [0,1]){
  for(let i=0;i<count;i++){
   const a=samples[i],leg=a.legs[n];
   if(!leg.locked)continue;
   if(i===span)continue;
   const pin=a.world+leg.dx+46;
   for(let j=1;j<=Math.ceil(.18*clip.fps);j++){
    const idx=i+j;
    if(idx>=count&&!projection.cyclic)break;
    const b=samples[idx<=span?idx:idx%span],l=b.legs[n];
    if(l.locked||l.pitch<0||l.lift>19)break;
    const drift=idx>span?samples[span].world-samples[0].world:0;
    const target=pin-drift-b.world-rotate([46,75],l.pitch)[0];
    l.dx+=clamp(target-l.dx,-39,39)*(1-smooth(l.lift/19));
   }
  }
 }
 if(projection.cyclic)for(const n of [0,1])samples[span].legs[n].dx=samples[0].legs[n].dx;
}
