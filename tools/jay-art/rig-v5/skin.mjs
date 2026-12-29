import {byId,transform,add,sub,mul,rotate,dist,rad,clamp,wrap,ground,solve} from './rig.mjs';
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
 return {v,influences,eye:g==='slot-eye',arm:g.includes('sleeve'),s};
}
export function deform(r,point){
 const {v,influences:w,s}=point;
 if(point.eye){
   const lid=r.Lid;
   return add(lid.at,rotate([(v[0]-290),(v[1]-279)*Math.cos((lid.d-r.Head.d)*rad)],r.Head.d));
 }
 if(point.arm&&v[1]<695){
   const sh=r['Shoulder'+s],el=r['Elbow'+s],t=smooth(sh.d-el.d,35,85);
   if(t>0){
    const corrected=add(el.at,rotate([v[0]-byId['Elbow'+s].bind[0],(v[1]-626)*(.23+.77*smooth(v[1],520,695))],el.d));
    return mix(deform(r,{...point,arm:false}),corrected,t);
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
function refine(segs){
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
   paths.push({e,id,s,segments});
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
 function apply(r){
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
  for(const s of ['N','F']){
   const a=r['Hip'+s].at,b=r['Knee'+s].at;
   const n=rotate([30,0],r['Hip'+s].d);
   const l=add(a,n),h=sub(a,n),k=add(b,n),v=sub(b,n);
   const d='M'+l+'L'+k+'A30 30 0 0 1 '+v+'L'+h+'Z';
   thighs[s].setAttribute('d',d);caps[s].setAttribute('d',d);
   const base=(s==='N'?near:far).querySelector('[data-slot] path');
   under[s].setAttribute('d',base.getAttribute('d'));
   const sh=r['Shoulder'+s],el=r['Elbow'+s],t=smooth(sh.d-el.d,35,85);
   const armPt=(x,y)=>add(sh.at,rotate([x,y],sh.d));
   upper[s].style.opacity=t;
   upper[s].setAttribute('d',t===0?'': 'M'+armPt(-44,12)+'C'+armPt(-40,-51)+' '+armPt(33,-47)+' '+armPt(44,8)+'L'+armPt(57,126*t)+'Q'+armPt(7,126*t+75)+' '+armPt(-57,126*t)+'Z');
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
  const n=Math.ceil(path.getTotalLength()/6),a=Array.from({length:n},(_,i)=>path.getPointAtLength(i*path.getTotalLength()/n));
  for(let i=0;i<n;i++)for(let j=i+2;j<n;j++){
   const p=a[i],q=a[(i+1)%n],r=a[j],s=a[(j+1)%n];
   if(cross(p,q,r)*cross(p,q,s)<0&&cross(r,s,p)*cross(r,s,q)<0)res.push(path.parentNode.id);
  }
 }
 return res;
}
