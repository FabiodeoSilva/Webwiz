import {byId,sides,transform,add,sub,mul,rotate,dist,rad,clamp,wrap,ground,solve} from './rig.mjs';
const ns='http://www.w3.org/2000/svg';
const smooth=(v,a,b)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t)};
const pair=(a,b,t)=>t<=0?[[a,1]]:t>=1?[[b,1]]:[[a,1-t],[b,t]];
const rigid=n=>[[n,1]];
const idOf=e=>e.closest('[data-slot]')?.id||e.closest('clipPath')?.id||'';
const mix=(a,b,t)=>add(a,mul(sub(b,a),t));
function weights(group,[x,y],s){
 const id=group.replace('-far','-near');
 if(id.includes('leg-near'))return rigid('Knee'+s);
 if(id.includes('foot-near')||id.includes('sock-near')){
   if(y<1094)return pair('Knee'+s,'Ankle'+s,smooth(y,1037,1094));
   if(x<201)return pair('Ankle'+s,'Heel'+s,1-smooth(x,178,201));
   if(x>302)return pair('Ball'+s,'Toe'+s,smooth(x,302,344));
   if(x>237&&y<1125)return pair('Slipper'+s,'Ball'+s,smooth(x,245,293));
   return pair('Ankle'+s,'Ball'+s,smooth(x,232,280));
 }
 if(id.includes('hand-near')){
   if(y<809)return pair('Wrist'+s,'Palm'+s,smooth(y,778,809));
   if(x>248)return pair('Palm'+s,'Thumb'+s,smooth(x,248,272));
   return pair('Palm'+s,'Fingers'+s,smooth(y,809,861));
 }
 if(id.includes('sleeve')||id.includes('cuff')){
   if(y<560)return pair('Shoulder'+s,'Sleeve'+s,smooth(y,500,560));
   if(y<695)return pair('Sleeve'+s,'Elbow'+s,smooth(y,560,695));
   return pair('Elbow'+s,'Cuff'+s,smooth(y,695,802));
 }
 if(id.includes('robe-')&&!id.includes('clasp')||id.includes('coat-clip')){
   if(y<570)return pair('Chest','Mid',smooth(y,504,570));
   if(y<707)return pair('Mid','Lumbar',smooth(y,599,707));
   const front=smooth(x,161,300),h=smooth(y,803,936);
   const v=[['BackPanel',(1-front)*(1-h)],['FrontPanel',front*(1-h)],['BackHem',(1-front)*h],['FrontHem',front*h]];
   const t=smooth(y,707,784);
   return [['Lumbar',1-t],...v.map(([n,k])=>[n,k*t])].filter(a=>a[1]>0);
 }
 if(id==='slot-neck')return pair('Neck','Chest',smooth(y,364,408));
 if(id.includes('collar'))return rigid('Collar');
 if(id.includes('badge-'))return rigid(id.includes('lanyard')?'Cord':'Badge');
 if(id.includes('clasp'))return rigid('Chest');
 if(id.includes('hat')){
   if(id.includes('brim'))return rigid('Brim');
   if(y<155)return pair('Crown','Tip',1-smooth(y,80,155));
   return pair('Crown','Brim',smooth(y,155,218));
 }
 if(id==='slot-hair')return pair('Hair','Head',smooth(x,100,228));
 if(id==='slot-eyebrow')return rigid('Brow');
 if(id==='slot-eye')return rigid('Lid');
 if(id==='slot-mouth')return rigid('Jaw');
 if(id==='slot-mustache')return rigid('Mustache');
 if(id==='slot-goatee')return rigid('Goatee');
 if(id==='slot-face-skin')return pair('Head','Jaw',smooth(y,321,379));
 return rigid('Head');
}
function bind(g,q,s){
 const influences=weights(g,q,s),v=add(q,[s==='F'?(g.includes('sleeve')||g.includes('hand')?34:44):0,0]);
 return {group:g,v,influences,eye:g==='slot-eye',arm:g.includes('sleeve'),s};
}
// Correct adjacent features in material coordinates so decoration and masks stay together.
export function deform(r,point){
 const {group:id,s,v:[xx,y]}=point, opt=r.opts||{},gain=opt.correct??1;
 const x=xx-(s==='F'?44:0),pos=linear(r,point);
 if(id.includes('robe-')||id.includes('coat-clip'))return clothPoint(r,point.v,pos);
 if(id.includes('hat-star'))return add(transform(r,'Crown',[252,129]),rotate(sub(pos,transform(r,'Crown',[252,129])),opt.star||0));
 if(id==='slot-eye')return add(pos,rotate([opt.lookX||0,opt.lookY||0],r.Head.d));
 if(id==='slot-mustache'&&opt.smile)return add(pos,rotate([0,-6*Math.max(0,opt.smile)],r.Head.d));
 if(id==='slot-eyebrow')return add(pos,rotate([0,opt.brow||0],r.Head.d));
 if(id==='slot-face-skin'&&opt.cheek)return add(pos,rotate([opt.cheek*5*smooth(y,295,340),0],r.Head.d));
 if(/foot-|sock-/.test(id)){
  const a=r['Ankle'+s],u=r['Knee'+s],ball=r['Ball'+s],arch=r['Arch'+s];
  const t=smooth(y,1034,1098);
  if(y<1098){
   const q=add(a.at,rotate(sub(point.v,byId['Ankle'+s].bind),u.d+t*(a.d-u.d)));
   return mix(pos,q,.78*gain);
  }
  const flex=clamp((a.d-ball.d)/32,-1,1),load=opt['load'+s]??0;
  const h=Math.sin(Math.PI*clamp((x-172)/96,0,1))*smooth(y,1115,1166);
  const lift=-h*((arch.d-a.d)*.67+Math.max(0,flex)*7);
  return add(pos,rotate([load*(x-238)*.055*t,lift+load*(1166-y)*.16],a.d));
 }
 if(point.arm){
  const a=r['Shoulder'+s],b=r['Elbow'+s],fold=smooth(a.d-b.d,20,110)*gain*(opt.sleeve??1);
  const q=xx-(s==='F'?34:0);
  const amount=Math.sin(clamp((y-510)/203,0,1)*Math.PI);
  const drape=(opt.drape??1)*smooth(y,600,800)*Math.abs(Math.sin(b.d*rad));
  const open=(opt.open??0)*smooth(y,675,761);
  // A hanging sleeve rides back along a raised forearm. Apply the same
  // displacement to the cuff, its decoration and the clipping path.
  const raised=smooth(-Math.cos(b.d*rad),-.1,.87);
  const gather=smooth(y,620,773)*raised*gain;
  const out=add(add(pos,rotate([(q-211)*(.1*open-.085*fold*amount-.12*gather),-8*amount*fold-35*gather],b.d)),[0,drape*13]);
  if(out[1]>ground-23)out[1]=ground-23+22*Math.tanh((out[1]-ground+23)/22);
  return out;
 }
 return pos;
}
function linear(r,point){
 const {v,influences:w,s}=point;
 if(point.eye){
   const lid=r.Lid;
   return add(lid.at,rotate([(v[0]-290),(v[1]-279)*Math.cos((lid.d-r.Head.d)*rad)],r.Head.d));
 }
 if(point.arm&&v[1]<695){
   const sh=r['Shoulder'+s],el=r['Elbow'+s],t=smooth(sh.d-el.d,40,78)*(r.opts.correct??1);
   if(t>0){
    const corrected=add(el.at,rotate([v[0]-byId['Elbow'+s].bind[0],(v[1]-626)*(.31+.69*smooth(v[1],520,695))],el.d));
    return mix(linear(r,{...point,arm:false}),corrected,t);
   }
 }
 if(point.arm&&w.length===2&&w[0][0]==='Sleeve'+s){
   const a=r['Sleeve'+s],b=r['Elbow'+s],t=w[1][1];
   const elbow=byId['Elbow'+s].bind;
   return add(b.at,rotate(sub(v,elbow),a.d+(b.d-a.d)*t));
 }
 let x=0,y=0;
 for(const [n,k] of w){
   const [u,vv]=transform(r,n,v);x+=u*k;y+=vv*k;
 }
 return [x,y];
}
// De Casteljau subdivision preserves the source cubic exactly before posing.
function divide(a,b,c,d,n,out){
 if(n<=0){out.push({c:'C',p:[b,c,d]});return}
 const ab=mix(a,b,.5),bc=mix(b,c,.5),cd=mix(c,d,.5),e=mix(ab,bc,.5),f=mix(bc,cd,.5),g=mix(e,f,.5);
 divide(a,ab,e,g,n-1,out);divide(g,f,cd,d,n-1,out);
}
// Carry straight edges and the implicit closing seam through the same warp.
function refine(segs){
 let origin,cur;const list=[];
 for(const item of segs){
  if(item.c==='M')origin=item.p[0];
  if(item.c==='L'||item.c==='Z'){
   const end=item.c==='Z'?origin:item.p[0];
   if(cur&&end&&dist(cur,end)>55){
    const n=Math.ceil(dist(cur,end)/32);
    for(let i=1;i<n;i++)list.push({c:'L',p:[mix(cur,end,i/n)]});
   }
  }
  list.push(item);cur=item.c==='Z'?origin:item.p.at(-1);
 }
 segs=list;
 let a=[0,0],out=[];
 for(const item of segs){
  if(item.c==='C')divide(a,...item.p,Math.min(4,Math.max(0,Math.ceil(Math.log2(dist(a,item.p[2])/45)))),out);
  else out.push(item);
  if(item.p.length)a=item.p.at(-1);
 }
 return out;
}
export function mount(root,svg,parsePath){
 const src=new DOMParser().parseFromString(svg,'image/svg+xml');
 const g=src.getElementById('jay'),defs=src.querySelector('defs');
 g.removeAttribute('transform');
 const near=g.querySelector('#leg-near'),arm=g.querySelector('#arm-near');
 const far=near.cloneNode(true),rear=arm.cloneNode(true);
 far.id='leg-far';rear.id='arm-far';
 for(const el of [far,rear]){
   for(const child of el.querySelectorAll('[id]'))child.id=child.id.replace('near','far')+'-copy';
   el.style.filter='brightness(.89)';
 }
 g.querySelector('#leg-far').replaceWith(far);
 g.insertBefore(rear,far);
 const clip=defs.querySelector('#sleeve-clip').cloneNode(true);clip.id='sleeve-clip-far';defs.append(clip);
 for(const n of rear.querySelectorAll('[clip-path]'))n.setAttribute('clip-path','url(#sleeve-clip-far)');
 // The chest badge belongs under the near sleeve. Its outline should
 // never float over the elbow during a forward swing.
 // Keep the foreground hand visible when it passes the face.
 g.append(arm);
 // Keep the sock trim inside each deformed shoe, including deep bends.
 for(const [leg,suffix] of [[near,'near'],[far,'far']]){
  const base=leg.querySelector('[data-slot^="foot-"][data-slot$="-base"] path');
  const stripe=leg.querySelector('[data-slot^="sock-"]');
  if(!base||!stripe)continue;
  base.id='shoe-base-'+suffix;
  const mask=document.createElementNS(ns,'clipPath'),use=document.createElementNS(ns,'use');
  mask.id='shoe-clip-'+suffix;use.setAttribute('href','#'+base.id);
  mask.append(use);defs.append(mask);stripe.setAttribute('clip-path','url(#'+mask.id+')');
 }
 const original=new DOMParser().parseFromString(svg,'image/svg+xml');
 const audit=Array.from(original.querySelectorAll('path'),(el,i)=>{
   const segs=parsePath(el.getAttribute('d')),pts=segs.flatMap(e=>e.p);
   return {i,slot:idOf(el),commands:segs.length,cubics:segs.filter(e=>e.c==='C').length,points:pts.length,segments:segs};
 });
 root.replaceChildren(defs,g);
 // Round the hidden upper shin to meet the thigh at any bend. Keep the
 // authored sock seam. Two cubic quarter circles share the knee centre.
 for(const leg of [near,far])leg.querySelector('path').setAttribute('d',
  'M175 955 C175 938.431 188.431 925 205 925 C221.569 925 235 938.431 235 955 L231 1038 L174 1037 Z');
 const paths=[];
 for(const e of root.querySelectorAll('path')){
   const id=idOf(e),s=e.closest('#arm-far,#leg-far,#sleeve-clip-far')?'F':'N';
   const segments=refine(parsePath(e.getAttribute('d'))).map(seg=>({c:seg.c,points:seg.p.map(q=>bind(id,q,s))}));
   e.boundCurves=segments;paths.push({e,id,s,segments});
 }
 const thighs={},caps={},under={},upper={};
 for(const s of ['N','F']){
   const leg=s==='N'?near:far,base=leg.querySelector('path');
   const thigh=document.createElementNS(ns,'path');
   thigh.setAttribute('fill','url(#skin)');thigh.setAttribute('stroke-width','7.4');
   const outline=base.cloneNode(false);
   outline.removeAttribute('id');outline.setAttribute('fill','none');
   const cover=thigh.cloneNode(false);cover.setAttribute('stroke','none');
   leg.prepend(thigh,outline,cover);
   caps[s]=cover;under[s]=outline;base.setAttribute('stroke','none');
   const sleeve=document.createElementNS(ns,'path');
   sleeve.setAttribute('fill','url(#robe)');
   (s==='N'?arm:rear).prepend(sleeve);
   upper[s]=sleeve;thighs[s]=thigh;
   base.setAttribute('stroke-linejoin','round');
 }
 const cheeks=document.createElementNS(ns,'path');
 cheeks.setAttribute('fill','#dc6b4b');cheeks.setAttribute('stroke','none');
 g.querySelector('#slot-face-skin').append(cheeks);
 const lip=g.querySelector('#slot-mouth path');
 const pleats=document.createElementNS(ns,'g');
 pleats.setAttribute('stroke','none');
 g.querySelector('#slot-robe-body-shading').append(pleats);
 function apply(r){
  const fold=clothState(r);r.fabric=fold;
  const pt=(x,y)=>clothPoint(r,[x,y],transform(r,'Lumbar',[x,y]));
  pleats.innerHTML=fold.power<.01?'':[[309,666,-1],[133,714,1],[318,751,-1]].map(([x,y,sign],i)=>{
   const l=fold.power*(i===0?101:70);
   return '<path opacity=".23" fill="#4b410c" d="M'+pt(x,y)+' Q'+pt(x+sign*l*.25,y+14)+' '+pt(x+sign*l,y+54)+' Q'+pt(x+sign*l*.35,y+11)+' '+pt(x,y-12)+'Z"/>';
  }).join('');
  for(const path of paths){
   let d='';
   for(const seg of path.segments){
     d+=seg.c;
     for(const point of seg.points){
      const p=point.xy=deform(r,point);d+=p[0].toFixed(3)+' '+p[1].toFixed(3)+' ';
     }
   }
   path.e.setAttribute('d',d);
  }
  const f=r.opts,sm=f.smile||0,gap=f.gap||0;
  const jaw=(x,y)=>transform(r,'Jaw',[x,y]);
  lip.setAttribute('stroke',sm||gap?'#5d2230':'#c57745');
  lip.setAttribute('fill',gap?'#8b3138':'none');
  if(sm||gap)lip.setAttribute('d','M'+jaw(281,352-9*sm)+' Q'+jaw(298,349+13*sm)+' '+jaw(312,350-3*sm)+(gap?' Q'+jaw(299,352+10*sm+gap*1.7)+' '+jaw(281,352-9*sm)+'Z':''));
  if(gap>12&&Math.abs(sm)<.2)lip.setAttribute('d','M'+jaw(299,346)+'c-12 1 -12 21 0 21c13 0 13 -21 0 -21Z');
  cheeks.setAttribute('opacity',Math.max(0,f.cheek||0)*.35);
  cheeks.setAttribute('d','M'+jaw(243,322)+'q9 -10 27 0q-9 11 -27 0');
  for(const s of ['N','F']){
   const a=r['Hip'+s].at,b=r['Knee'+s].at;
   const n=rotate([30,0],r['Hip'+s].d);
   const l=add(a,n),h=sub(a,n),k=add(b,n),v=sub(b,n);
   const d='M'+l+'L'+k+'A30 30 0 0 1 '+v+'L'+h+'Z';
   thighs[s].setAttribute('d',d);caps[s].setAttribute('d',d);
   const base=(s==='N'?near:far).querySelector('[data-slot] path');
   under[s].setAttribute('d',base.getAttribute('d'));
   const sh=r['Shoulder'+s],el=r['Elbow'+s],t=smooth(sh.d-el.d,40,78)*(r.opts.correct??1);
   const armPt=(x,y)=>add(sh.at,rotate([x,y],sh.d));
   upper[s].style.opacity=smooth(sh.d-el.d,14,38)*(r.opts.correct??1);
   upper[s].setAttribute('d',sh.d-el.d<=14?'': 'M'+armPt(-44,12)+'C'+armPt(-40,-51)+' '+armPt(33,-47)+' '+armPt(44,8)+'L'+armPt(54,126)+'Q'+armPt(7,216)+' '+armPt(-57,126)+'Z');
  }
 }
 function floor(){
   return Math.max(...Array.from(g.querySelectorAll('[data-slot*="foot-"][data-slot$="-base"] path,[data-slot^="hand-"] path:first-child,[data-slot^="leg-"][data-slot$="-skin"] path:first-child'),e=>{
    const b=e.getBBox();return b.y+b.height;
   }));
 }
 return {paths,audit,apply,g,thighs,floor};
}

export function contours(root){
 const res=[];
 const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
 for(const path of root.querySelectorAll('[data-slot$="-cloth"] path,[data-slot$="-base"] path,[data-slot="robe-body"] path,[data-slot^="hand-"] path:first-child')){
  const a=[];let last;
  for(const seg of path.boundCurves||[]){
   const pts=seg.points.map(t=>t.xy);if(!pts.length)continue;
   if(pts.length===3){
    const [b,c,d]=pts,n=Math.max(3,Math.ceil((dist(last,b)+dist(b,c)+dist(c,d))/6));
    for(let i=1;i<n;i++){
     const t=i/n,u=1-t;
     const f=k=>last[k]*u*u*u+3*b[k]*u*u*t+3*c[k]*u*t*t+d[k]*t*t*t;
     a.push({x:f(0),y:f(1)});
    }
   }
   last=pts.at(-1);a.push({x:last[0],y:last[1]});
  }
  const n=a.length;
  for(let i=0;i<n;i++)for(let j=i+2;j<n;j++){
   const p=a[i],q=a[(i+1)%n],r=a[j],s=a[(j+1)%n];
   if(cross(p,q,r)*cross(p,q,s)<0&&cross(r,s,p)*cross(r,s,q)<0)res.push(path.parentNode.id);
  }
 }
 return res;
}
// A shared material warp keeps the hem ornament, masks and lining registered.
function clothState(r){
 const o=r.opts, hip=r.Pelvis,lum=r.Lumbar;
 const strength=(o.correct??1)*(o.fabric??1);
 const lifts=sides.map(s=>clamp((-r['Hip'+s].d+hip.d)/96,0,1)*(o['panel'+s]??1));
 const lift=Math.max(...lifts),bend=smooth(lum.d-hip.d,2,60),curl=smooth(r.Chest.d-hip.d,20,90);
 const power=clamp(Math.max(lift,bend,curl,Math.abs(o.squash||0))*(o.fold??1),0,1);
 const pressure=Math.max(...sides.map(s=>smooth(r['Knee'+s].d-r['Hip'+s].d,25,122)));
 const rear=Math.max(...sides.map(s=>smooth(r['Hip'+s].d,5,70)));
 return {strength,power,bend,curl,lift,pressure,rear,gravity:o.gravity??1};
}
function clothPoint(r,q,base){
 const [x,y]=q,o=r.opts,f=r.fabric,{lift,bend,pressure,rear,power,curl}=f;
 const h=smooth(y,601,944),u=clamp((x-90)/278,0,1),front=smooth(x,117,358);
 const swing=clamp(r.Lumbar.d,-48,64);
 const hip=r.Pelvis.at,orient=r.Lumbar.d-swing*f.gravity*.73;
 const offset=rotate(sub(base,transform(r,'Lumbar',q)),-r.Lumbar.d);
 const w=Math.sin(Math.PI*clamp((y-580)/349,0,1));
 const crease=power*w*(8*Math.sin((y-630)*.049)+6);
 const spread=(o.waist||0)+16*(o.squash||0);
 const fabric=add(hip,rotate(add([x-227+(2*u-1)*(spread*w-crease),y-821],offset),orient));
 let a=mix(base,fabric,smooth(y,568,860));
 // Front panel is supported by the lifted thigh. Rear edge trails the pelvis.
 const push=lift*(67+14*pressure),gather=lift*(116+22*pressure);
 const dx=h*(front*push-(1-front)*54*rear+26*lift)+(2*u-1)*w*spread*.36;
 const dy=h*(-front*gather-53*rear*(1-front)-lift*24*(1-front)+13*Math.sin(u*Math.PI)*power);
 a=add(a,rotate([dx,dy],orient));
 const bottom=Math.min(ground-6,o.seat?hip[1]+43+55*smooth(x,245,370):Infinity);
 const limit=bottom-18;
 if(a[1]>limit)a[1]=limit+18*Math.tanh((a[1]-limit)/18);
 return mix(base,a,f.strength);
}
