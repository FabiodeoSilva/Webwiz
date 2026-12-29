Object.assign(studio,{anatomy,studies,byId,ik,setAngle,preset,dist,pivotFoot});
Object.assign(studio,{express,expressions});
const priorRig=previous.mount($('v5art'),artwork,look.parsePath);
for(const e of $('v5art').querySelectorAll('*')){
 if(e.id)e.id='old-'+e.id;
 for(const a of ['fill','clip-path','stroke'])if(e.getAttribute(a)?.includes('url(#'))e.setAttribute(a,e.getAttribute(a).replace('url(#','url(#old-'));
}
// Keep the comparison rig in a separate document fragment while it computes its paths.
const controls={
 'Body & shoulders':{squash:[-1,1],shoulder:[0,1,1],shrugN:[-25,42],shrugF:[-25,42],reachN:[-38,38],reachF:[-38,38]},
 'Fabric & shoes':{correct:[0,1,1],fabric:[0,1,1],panelN:[0,1.15,1],panelF:[0,1.15,1],waist:[-18,25],fold:[0,1,1],sleeve:[0,1,1],open:[-1,1],drape:[0,2,1],loadN:[0,1],loadF:[0,1]},
 'Face & hat':{lookX:[-7,7],lookY:[-5,5],brow:[-10,10],cheek:[0,1],smile:[-1,1],gap:[0,15],star:[-24,24]},
 'Secondary response':{secondary:[0,1],time:[0,2,.35],stiffness:[4,60,16],damping:[1,18,6],gravity:[0,1.25,1]}
};
const ranges=Object.assign({},...Object.values(controls));
for(const [name,group] of Object.entries(controls)){
 const el=document.createElement('details');el.innerHTML='<summary>'+name+'</summary>';
 for(const [key,[min,max]] of Object.entries(group)){
  const label=document.createElement('label');
  label.innerHTML=key+'<input id="o-'+key+'" type="range" min="'+min+'" max="'+max+'" step="'+(key==='secondary'?1:max>4?.1:.01)+'"><output></output>';
  const input=label.querySelector('input');input.onpointerdown=remember;input.onkeydown=remember;
  input.oninput=()=>{(p.options??={})[key]=+input.value;render()};el.append(label);
 }
 $('channels').append(el);
}
expressions.forEach(([name],i)=>$('expression').add(new Option(name,i)));
$('expression').onchange=()=>{remember();express(p,+$('expression').value);render()};
for(const id of ends){
 $('pins').insertAdjacentHTML('beforeend',toggle('pin'+id,id));
 $('pin'+id).onchange=()=>{remember();p.pins??={};if(on('pin'+id))p.pins[id]={at:r[id].at,d:r[id].d};else delete p.pins[id];render()};
}
function loadExtras(q,v){
 q.options={};q.pins={};
 for(const [key,[min,max]] of Object.entries({...ranges,expression:[0,12],seat:[0,1]})){
  const x=v.options?.[key];if(Number.isFinite(x))q.options[key]=clamp(x,min,max);
 }
 for(const id of ends){
  const pin=v.pins?.[id];
  if(Array.isArray(pin?.at)&&pin.at.length===2&&[...pin.at,pin.d].every(Number.isFinite))q.pins[id]=pin;
 }
}
function updateStudio(view,residual){
 const art=$('art'),pr=$('previous'),side=view===5||view===15,comparing=view>=4&&view<=7||view===15;
 stage.parentElement.classList.toggle('split',side);
 for(const [key,[,,def=0]] of Object.entries(ranges)){
  const input=$('o-'+key);input.value=p.options?.[key]??def;input.nextSibling.value=input.value;
 }
 $('expression').value=p.options?.expression??0;
 for(const id of ends)$('pin'+id).checked=!!p.pins?.[id];
 $('pinReport').textContent=residual>.01?'Limit reached · '+fmt(residual)+' u pin error':'';
 pr.style.display=comparing?'block':'none';
 pr.style.opacity=view===6?$('blend').value/100:1;
 art.style.mixBlendMode=view===7?'difference':'normal';
 stage.style.mixBlendMode=view===7?'difference':'normal';
 art.setAttribute('class',({9:'costume',10:'sil',12:'wire'})[view]||'');
 if(view>=5)art.style.display='';
 if(view===8)art.style.display='none';
 if(view===11)art.style.opacity=.24;
 if(view===7||view===16||view===10)art.style.opacity=1;
 if(view===6)art.style.opacity=1-$('blend').value/100;
 $('anatomy').innerHTML=view===8||view===11?anatomy(r):'';
 const dim=[8,9,10,14,15,16].includes(view);
 $('bones').style.display=dim?'none':'';
 if(view===14){
  const w=stage.clientWidth/unit,h=stage.clientHeight/unit;stage.setAttribute('viewBox',[r.Pelvis.at[0]-w/2,r.Pelvis.at[1]-220-h/2,w,h].join(' '));
 }else stage.setAttribute('viewBox',box.join(' '));
 if(comparing){
  if(view===15){
   
   if(!$('mirror6')){
    const group=document.createElementNS(ns,'g');group.id='mirror6';for(const name of ['stroke','stroke-linejoin','stroke-width','stroke-linecap'])group.setAttribute(name,skin.g.getAttribute(name));pr.append(group);
    
   }
   for(const id of Object.keys(layers))$(id).style.display=id.endsWith('-near')?'':'none';
   for(const id of ['arm-far','leg-far'])$(id).style.display='';
   $('arm-far').style.visibility=$('leg-far').style.visibility='hidden';
   $('mirror6').innerHTML=['arm-far','leg-far'].map(id=>new XMLSerializer().serializeToString($(id)).replaceAll(/ id="[^"]*"/g,'').replace('visibility: hidden','visibility: visible').replace('display: none','display: inline')).join('');
  }else priorRig.apply(previous.solve(p));
  pr.setAttribute('viewBox',box.join(' '));
  if(view===5||view===6||view===7){
   const b=priorRig.g.getBBox();
   if(box[3]>1000&&b.x<box[0]){
    const wide=[b.x-32,box[1],box[2]+box[0]-b.x+32,box[3]].join(' ');
    pr.setAttribute('viewBox',wide);stage.setAttribute('viewBox',wide);
   }
  }
 }
 if(view!==15)$('arm-far').style.visibility=$('leg-far').style.visibility='';
 if($('mirror6'))$('mirror6').style.display=view===15?'':'none';
 $('v5art').style.display=view===15?'none':'';
 let x='';
 for(const pin of Object.values(p.pins||{}))x+=dot(pin.at,23,'none','#cb206a');
 if(on('collision'))for(const pair of diagnostic(r).hits)for(const n of pair.split(' × '))x+=dot(r[n].at,26,'#ed33703b','#dc2454');
 if(on('support')){
  const contact=[];
  for(const e of skin.g.querySelectorAll('[data-slot^="foot-"][data-slot$="-base"] path,[data-slot^="hand-"] path:first-child,[data-slot^="leg-"][data-slot$="-skin"] path:first-child')){
   const l=e.getTotalLength();
   for(let t=0;t<l;t+=4){const a=e.getPointAtLength(t);if(Math.abs(a.y-ground)<3)contact.push(a.x)}
  }
  if(contact.length)x+=pathLine([Math.min(...contact),ground],[Math.max(...contact),ground],'#008e77',11);
 }
 if(view===13){
  for(const path of skin.paths)for(const {points} of path.segments)for(const t of points){
   const offset=dist(linear(r,t),t.xy);if(offset>1)x+=dot(t.xy,4,'hsl('+Math.max(0,200-offset*3)+' 85% 46%)');
  }
 }
 $('extras').innerHTML=x;
}
$('blend').oninput=render;
Object.assign(studio,{priorRig,constrain,follow,controls,fit,snap,restore,getBox:()=>box});
show(0);
Object.assign(studio,{baseSolve:previous.solve});
