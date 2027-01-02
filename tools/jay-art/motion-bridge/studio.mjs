import {isLocomotionJump} from './acting.mjs';
import {initStage} from './stage.mjs';
import {wardrobe} from './contours.mjs';
import {links,readFBX,unpack} from './source.mjs';
import {defaults,convert,soleSampler} from './project.mjs';
import {ground,solve,rad,add,rotate,clamp} from '../rig-v6/rig.mjs';
import {mount,deform} from '../rig-v6/skin.mjs';
import {gunzipSync,zipSync,strFromU8,strToU8} from 'three/addons/libs/fflate.module.js';
const $=id=>document.getElementById(id),on=id=>$(id).checked;
const skin=mount($('mesh'),artwork,parsePath),sole=soleSampler(skin.paths,deform);
let adapter,fit,loopOffset=0;
function dress(){
 const outfit=$('outfit').value;
 $('costumes').replaceChildren();
 adapter=outfit==='legacy'?null:wardrobe($('costumes'),contourArt,performanceArt,$('angle').value,outfit,rearArt);
 $('angle').disabled=$('hands').disabled=!adapter;
 adapter?.hand($('hands').value);
}
for(const item of ['relaxed','edge','open','point','fist','peace','thumbsUp','pinch','grip','flex'])$('hands').add(new Option(item,item));
dress();
const clips=JSON.parse(strFromU8(gunzipSync(Uint8Array.from(atob(archive),c=>c.charCodeAt(0)))));
const mint='#75e1c6',amber='#ffbb62',ink='#17232f',white='#e6eff9';
let compare=false,raf=0,current,clip,projection,index=0,mode='stick',orbit=36,playing=false,start=0,speed=1,busy=false;
const settings={...defaults},ch={yaw:['Projection',-180,180,1,'°'],gain:['Body motion',.4,1.4,.05,'×'],arm:['Arm swing',.3,1.6,.05,'×'],smoothing:['Smoothing',0,5,1,' fr']};
const one=(n)=>Math.round(n*10)/10;
const nameOf=s=>s.replace(/[_-]/g,' ').replace(/^./,c=>c.toUpperCase());
const status=s=>$('status').textContent=s;
const waitPaint=()=>new Promise(done=>requestAnimationFrame(done));
const point=(p,r,c)=>'<circle cx="'+one(p[0])+'" cy="'+one(p[1])+'" r="'+r+'" fill="'+c+'" stroke="'+ink+'" stroke-width="4"/>';
const poly=(pts,c,w)=>'<polyline points="'+pts.map(a=>a.map(one).join(',')).join(' ')+'" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke="'+c+'" stroke-width="'+w+'"/>';
function chain(map,ids,color,width=19){
 const list=ids.map(k=>map[k]);
 return poly(list,ink,width+7)+poly(list,color,width)+list.map((a,i)=>point(a,i===0?15:13,color)).join('');
}
function head(a,turn=0,size=66){
 const tip=add(a,rotate([size*.98,6],turn));
 return '<circle cx="'+one(a[0])+'" cy="'+one(a[1])+'" r="'+size+'" stroke="'+white+'" stroke-width="13" fill="'+ink+'"/>'+point(tip,10,mint);
}
function labels(map,ids){
 let s='';
 for(const [i,n] of ids.entries()){
  const a=map[n],b=[a[0]+(i%2?-1:1)*120,a[1]-32];
  s+=poly([a,b],'#97afc2',2)+'<text x="'+b[0]+'" y="'+b[1]+'" fill="white" stroke="'+ink+'" stroke-width="7" paint-order="stroke" font-size="35" text-anchor="'+(i%2?'end':'start')+'">'+n+'</text>';
 }
 return s;
}
function stick(r,withLabels){
 const m=Object.fromEntries(Object.entries(r).map(([n,v])=>[n,v.at]));
 let html='';
 for(const s of ['F','N']){
  const c=s==='N'?mint:amber;
  html+=chain(m,['Hip','Knee','Ankle'].map(n=>n+s),c);
  html+=poly([m['Heel'+s],m['Ankle'+s],m['Ball'+s]],c,10);
  html+=chain(m,['Heel','Ball','Toe'].map(n=>n+s),c,15);
  if(s==='N')html+=chain(m,['HipF','Pelvis','HipN'],white)+chain(m,['Pelvis','Lumbar','Mid','Chest','Neck','Head','Skull'],white,24)+chain(m,['ShoulderF','Chest','ShoulderN'],white)+head(m.Skull,r.Head.d,90);
  html+=chain(m,['Shoulder','Elbow','Wrist','Palm','Fingers'].map(n=>n+s),c);
  html+=poly([m['Palm'+s],m['Thumb'+s]],c,9);
 }
 return html+(withLabels?labels(m,['ShoulderN','ElbowN','WristN','HipN','KneeN','AnkleN']):'');
}
function project(f,deg,depth=false){
 const {first,base,scale}=projection,origin=settings.travel?first.Hips:f.Hips;
 const a=deg*rad,sz=scale*1.58;
 return Object.fromEntries(Object.entries(f).map(([k,v])=>{
  const x=v[0]-origin[0],z=v[2]-origin[2];
  return [k,[227+sz*(Math.sin(a)*x+Math.cos(a)*z),ground-sz*(v[1]-base)+(depth?.16*sz*(Math.cos(a)*x-Math.sin(a)*z):0)]];
 }));
}
function trace(v,tags=false,frame=index,deg=settings.yaw){
 let html='';
 const near=settings.swap?'Right':'Left';
 for(const pass of [0,1,2]){
  for(const ids of links){
   const part=ids[1]==='Spine'?1:ids[1].startsWith(near)?2:0;
   if(part===pass)html+=chain(v,ids,[amber,white,mint][pass],pass===1?22:18);
  }
  if(pass===1){
   const top=v.HeadTop_End;
   const center=top?v.Head.map((n,j)=>n+.48*(top[j]-n)):add(v.Head,[0,-42]);
   const look=clip.forward?.[frame];
   const aim=look?Math.atan2(-look[1],look[0]*Math.sin(deg*rad)+look[2]*Math.cos(deg*rad))/rad:0;
   html+=head(center,aim,66);
  }else{
   const k=pass===2?near:near==='Left'?'Right':'Left',c=pass===2?mint:amber;
   if(v[k+'Toe_End'])html+=poly([v[k+'ToeBase'],v[k+'Toe_End']],c,13);
   for(const d of ['Thumb','Index','Middle','Ring','Pinky']){
    const points=[v[k+'Hand'],...[1,2,3,4].map(i=>v[k+'Hand'+d+i]).filter(Boolean)];
    if(points.length>1)html+=poly(points,c,5);
   }
  }
 }
 return html+(tags?labels(v,['LeftArm','LeftForeArm','LeftHand','LeftUpLeg','LeftLeg','LeftFoot']):'');
}
function grid(perspective,x){
 let s='';
 for(let n=-5;n<=5;n++){
  const y=ground+n*23;
  if(perspective)s+=poly([[x-760,y],[x+760,y]],'#2e3b49',2)+poly([[x+n*155-100,ground-115],[x+n*155+100,ground+115]],'#2e3b49',2);
  else s+=poly([[x+n*140,ground],[x+n*140,ground-17]],'#526579',3);
 }
 return s+poly([[x-15000,ground],[x+15000,ground]],'#53677e',3);
}
// A fixed camera preserves displacement in exported SVG sequences.
function camera(deg,zoom,fitted=false){
 let min=227,max=227;
 if(settings.travel){
  const xs=fitted?(projection.contourXs??projection.poses.map(p=>solve(p).Pelvis.at[0])):projection.frames.map(f=>project({Hips:f.Hips},deg).Hips[0]);
  min=Math.min(...xs);max=Math.max(...xs);
 }
 const cx=(min+max)/2,z=Math.max(zoom,(max-min+(fitted?projection.rigSpan:1260))/1400);
 return {cx,box:[cx-700*z,ground-1299*z,1400*z,1500*z].join(' ')};
}
function draw(i,inBetween=null){
 index=clamp(i,0,clip.frames.length-1);
 const f=projection.frames[index],pose=projection.poses[index],r=solve(pose);
 const q=inBetween??fit?.[index];
 const sk=adapter?adapter.joints(q):r;
 const src=project(f,orbit,true),raw=project(f,settings.yaw);
 if(projection.orbit!==orbit){
  projection.orbit=orbit;
  projection.camera=camera(orbit,projection.srcZoom);
 }
 const left=compare?projection.rigView:projection.camera,right=mode==='trace'?projection.flatView:projection.rigView;
 $('source').setAttribute('viewBox',left.box);
 $('target').setAttribute('viewBox',right.box);
 if(!compare)$('source').innerHTML=grid(true,left.cx)+trace(src,false,index,orbit);
 $('orbit').textContent=compare?'Fitted pose':one(orbit)+'°';
 const dressed=!!q&&mode==='costume';
 $('mesh').style.display=mode==='costume'&&!q?'':'none';
 $('costumes').style.display=dressed?'':'none';
 let floorHtml=grid(false,right.cx);
 if(dressed){
  adapter.apply(q);
  if(on('marks')){
   const offset=(q.world-q.x+loopOffset)/adapter.unit;
   floorHtml=poly([[right.cx-15000,ground],[right.cx+15000,ground]],'#7994a8',3);
   for(let n=-10;n<=10;n++){
    const z=right.cx+100*n-(offset%100);
    floorHtml+=poly([[z,ground],[z,ground+19]],'#7390a6',3);
   }
   for(const [n,l] of q.legs.entries())if(l.locked){
    const x=227+(q.x+adapter.hips(q)[n]+l.dx-288)/adapter.unit;
    floorHtml+=poly([[x-24,ground+6],[x+24,ground+6]],n?amber:mint,7);
   }
  }
 }else if(mode==='costume')skin.apply(r);
 $('floor').innerHTML=floorHtml;
 if(compare)$('source').innerHTML=floorHtml+stick(sk,on('overlay'));
 let html='';
 if(on('ghost')&&index){
  const j=Math.max(0,index-3);
  html='<g opacity=".22">'+(mode==='trace'?trace(project(projection.frames[j],settings.yaw),false,j):stick(adapter?adapter.joints(fit[j]):solve(projection.poses[j])))+'</g>';
 }
 const tags=on('overlay');
 if(mode==='trace')html+=trace(raw,tags);
 else if(mode==='stick'||tags)html+=stick(sk,tags);
 $('lines').innerHTML=html;
 $('time').textContent=(index+1)+' / '+clip.frames.length+'　'+(clip.duration*index/Math.max(1,clip.frames.length-1)).toFixed(2)+' s';
 $('track').value=index;
 const contacts=Object.keys(projection.locks[index]).map(k=>k==='N'?'near':'far');
 $('mode').textContent=mode!=='trace'&&contacts.length?'X lock · '+contacts.join(' + '):({trace:'Direct projection',stick:adapter?'Contours joints':'V6 lengths',costume:adapter?q.view+' · '+$('outfit').value:'V6 skin'})[mode];
}
function pause(){
 cancelAnimationFrame(raf);playing=false;$('play').textContent='Play'}
function toggle(){
 if(playing){pause();draw(index);return}
 if(clip.frames.length<2)return;
 if(index===clip.frames.length-1)draw(0);
 playing=true;$('play').textContent='Pause';start=performance.now()-index*clip.duration*1000/(clip.frames.length-1)/speed;
 raf=requestAnimationFrame(tick);
}
function tick(now){
 if(!playing)return;
 let t=(now-start)*speed/1000;
 if(t>=clip.duration){
  if(!on('loop')){pause();draw(clip.frames.length-1);return}
  const count=Math.floor(t/clip.duration);
  if(fit&&!settings.travel)loopOffset=(loopOffset+count*(fit.at(-1).world-fit[0].world))%(100*adapter.unit);
  start+=count*clip.duration*1000/speed;
  t%=clip.duration;
 }
 const at=Math.max(0,t/clip.duration*(clip.frames.length-1));
 const j=Math.floor(at),nearest=Math.round(at);
 if(fit&&mode!=='trace'&&fit[j]?.fabric&&fit[j+1]?.view===fit[j].view){
  draw(nearest,adapter.tween(fit[j],fit[j+1],at-j));
 }else if(nearest!==index)draw(nearest);
 raf=requestAnimationFrame(tick);
}
function rebuild(){
 $('styleOption').hidden=!adapter||!isLocomotionJump(clip);
 pause();loopOffset=0;projection=convert(clip,settings,sole);
 fit=adapter?.fit(projection,settings,sole,clip);
 const {frames,scale,base}=projection;
 const highest=Math.max(...frames.map(f=>Math.max(...Object.values(f).map(v=>v[1]))));
 projection.srcZoom=Math.max(.83,((highest-base)*scale*1.58+182)/1260);
 // Reserve space for the entire hat and extended fingers at every frame.
 const rigs=projection.poses.map(solve);
 const overhead=Math.min(...rigs.map(r=>Math.min(r.HatEnd.at[1]-88,r.Crown.at[1]-124,r.FingersN.at[1]-65,r.FingersF.at[1]-65)));
 const lateral=Math.max(...rigs.map(r=>Math.max(...['HatEnd','FingersN','FingersF','ToeN','ToeF','Skull'].map(k=>Math.abs(r[k].at[0]-r.Pelvis.at[0])))));
 projection.zoom=Math.max(.94,(ground-overhead+60)/1299,(lateral+158)/700);
 projection.rigSpan=Math.max(1260,2*(lateral+158));
 if(fit){
  const xs=fit.map(q=>227+q.x/adapter.unit);
  projection.rigSpan=Math.max(1350,projection.rigSpan, ...fit.map(q=>Math.abs(q.tilt)>65?2010:Math.abs(q.tilt)>37?1550:1350));
  projection.zoom=Math.max(.95,(1040-Math.min(...fit.map(q=>q.y)))/1120);
  projection.contourXs=xs;
 }else projection.contourXs=null;
 projection.flatView=camera(settings.yaw,projection.srcZoom);
 projection.rigView=camera(settings.yaw,projection.zoom,true);
 for(const [k,[,,,,unit]] of Object.entries(ch))$('val'+k).textContent=settings[k]+unit;
 const lanes=['Left','Right'].map((s,n)=>{
  const color=(n===0)!==settings.swap?mint:amber;
  return frames.map((f,i)=>{
   const y=Math.min(f[s+'ToeBase'][1],f[s+'Foot'][1]-.072*277/scale);
   const side=(n===0)!==settings.swap?'N':'F';
   const locked=projection.locks[i][side];
   return (y-base)*scale<10?'<rect x="'+i+'" y="'+n*7+'" width="1" height="4" opacity="'+(locked?1:.35)+'" fill="'+color+'"/>':'';
  }).join('');
 });
 $('contacts').innerHTML='<svg width="100%" height="11" viewBox="0 0 '+frames.length+' 11" preserveAspectRatio="none" aria-label="Estimated foot contacts">'+lanes.join('')+'</svg>';
 draw(index);
}
function choose(i){
 current=i;clip=clips[i];index=0;
 $('title').textContent=nameOf(clip.name);$('meta').textContent=clip.pack+'  /  '+clip.fps+' fps  /  '+clip.duration.toFixed(2)+' s  /  '+(clip.markers?.length??22)+' joints';
 $('track').max=clip.frames.length-1;$('play').disabled=clip.frames.length===1;
 $('notice').textContent=/strafe|turn|arc|side/i.test(clip.name)?'Sideways motion · try rotating the projection.':'';
 rebuild();list();
 $('loop').checked=projection.cyclic;
 if(adapter?.view==='Auto'&&/turn/i.test(clip.name))$('notice').textContent='Auto view · drawings follow the hip turn.';
 const active=$('clips').querySelector('.active');
 if(active){
  const y=active.getBoundingClientRect().top-$('clips').getBoundingClientRect().top;
  if(y<0||y+active.offsetHeight>$('clips').clientHeight)$('clips').scrollTop+=y-$('clips').clientHeight*.45;
 }
}
function list(){
 const hits=clips.map((c,i)=>({c,i})).filter(({c})=>(!$('pack').value||c.pack===$('pack').value)&&c.name.toLowerCase().includes($('search').value.trim().toLowerCase()));
 $('total').textContent=hits.length;$('clips').replaceChildren();
 for(const {c,i} of hits){
  const b=document.createElement('button'),small=document.createElement('small');
  b.textContent=nameOf(c.name);small.textContent=c.pack.replace(/ Pack$/i,'')+' · '+c.duration.toFixed(2)+'s';
  b.append(small);b.className=i===current?'active':'';b.onclick=()=>{const resume=playing;choose(i);if(resume)toggle()};$('clips').append(b);
 }
 if(!hits.length)$('clips').textContent='No matching clips';
}
function showJumps(){
 const i=clips.findIndex(c=>isLocomotionJump(c)&&/^male /i.test(c.pack));
 const j=i>=0?i:clips.findIndex(c=>/jump/i.test(c.name));
 if(j<0)return false;
 $('pack').value='';$('search').value='jump';
 $('angle').value=$('angle').value==='Profile'?'Profile':'Quarter';
 $('outfit').value=$('wardrobe').value==='Shirt'?'Shirt':'Coat';
 $('hands').value='';
 $('stylizeJump').checked=settings.stylizeJump=false;
 dress();choose(j);view('costume');toggle();
 return true;
}
function packs(){
 const count=clips.filter(c=>/jump/i.test(c.name)).length;
 $('jumpClips').hidden=!count;
 $('jumpClips').textContent='Jump clips ('+count+') ↗';
 $('search').value='';$('pack').replaceChildren(new Option('All packs',''));
 for(const pack of new Set(clips.map(c=>c.pack)))$('pack').add(new Option(pack,pack));
}
for(const [k,[title,min,max,step]] of Object.entries(ch)){
 const l=document.createElement('label');l.innerHTML=title+'<output id="val'+k+'"></output><input type="range" id="'+k+'" min="'+min+'" max="'+max+'" step="'+step+'">';
 $('params').append(l);$(k).value=settings[k];$(k).oninput=()=>{settings[k]=+$(k).value;rebuild()};
}
for(const k of ['swap','grounding','travel','plant','stabilize','follow','secondary','stylizeJump'])$(k).onchange=()=>{settings[k]=on(k);rebuild()};
for(const k of ['overlay','ghost'])$(k).onchange=()=>draw(index);
function view(id,pair=false){
 mode=id;compare=pair;
 for(const b of document.querySelectorAll('.tabs button'))b.classList.toggle('active',b.id===id);
 $('compare').classList.toggle('active',pair);
 $('compare').setAttribute('aria-pressed',String(pair));
 $('compare').textContent=pair?'Show source':'Compare Jay';
 $('source').style.cursor=pair?'default':'grab';
 $('source').setAttribute('aria-label',pair?'Fitted skeleton':'Orbitable 3D motion');
 $('leftTitle').textContent=pair?'01　Stick':'01　3D source';
 $('hint').textContent=pair?(adapter?'Contours joints':'V6 lengths'):'Drag to orbit';
 $('cam').hidden=pair;
 document.querySelector('.views').classList.toggle('pair',pair);
 draw(index);
}
$('compare').onclick=()=>view('costume',!compare);
for(const k of ['trace','stick','costume'])$(k).onclick=()=>view(k);
$('search').oninput=$('pack').onchange=list;
$('reset').onclick=()=>{
 orbit=36;Object.assign(settings,defaults);
 for(const [k,v] of Object.entries(defaults))if(typeof v==='boolean')$(k).checked=v;else $(k).value=v;
 $('ghost').checked=$('overlay').checked=false;rebuild();
};
$('play').onclick=toggle;
$('track').oninput=()=>{pause();draw(+$('track').value)};
$('speed').onchange=()=>{const resume=playing;pause();speed=+$('speed').value;if(resume)toggle()};
$('prev').onclick=()=>{pause();draw(index-1)};$('next').onclick=()=>{pause();draw(index+1)};
$('cam').onclick=()=>{orbit=0;draw(index)};
let drag;
$('source').onpointerdown=e=>{if(compare)return;drag=[e.clientX,orbit];$('source').setPointerCapture(e.pointerId)};
$('source').onpointermove=e=>{if(drag){orbit=(drag[1]+(e.clientX-drag[0])*.55)%360;draw(index)}};
$('source').onpointerup=$('source').onpointercancel=()=>drag=null;
document.onkeydown=e=>{
 if(busy||$('stage').open||$('guide').open||/INPUT|SELECT/.test(e.target.tagName)||(e.key===' '&&e.target.tagName==='BUTTON'))return;
 const action={ArrowLeft:'prev',ArrowRight:'next',' ':'play'}[e.key];if(action){e.preventDefault();$(action).click()}
};
$('help').onclick=()=>$('guide').showModal();
function download(data,file,type){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=file;a.click();
 setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function stem(){return (clip.pack+'-'+clip.name).replace(/[^a-zA-Z0-9_-]+/g,'-')}
function num(i){return String(i+1).padStart(4,'0')}
function svgFrame(){
 const el=$('target').cloneNode(true);
 el.querySelector('#floor').remove();
 if(mode!=='costume'||adapter)el.querySelector('#mesh').remove();
 if(mode!=='costume'||!adapter)el.querySelector('#costumes').remove();
 el.setAttribute('width',700);el.setAttribute('height',750);el.removeAttribute('id');
 return new XMLSerializer().serializeToString(el);
}
$('svg').onclick=()=>download(svgFrame(),stem()+'-'+num(index)+'.svg','image/svg+xml');
$('save').onclick=()=>{
 const data={schema:'webwiz.poses.v1',art:adapter?{view:adapter.view,outfit:$('outfit').value,hands:$('hands').value}:null,name:clip.name,pack:clip.pack,duration:clip.duration,fps:clip.fps,cyclic:projection.cyclic,settings,
  coordinates:'SVG units, y down, angles clockwise local degrees',frames:projection.poses.map((pose,i)=>{
   const r=solve(pose);
   return {contours:fit?.[i],contourJoints:adapter?.joints(fit[i]),locks:projection.locks[i],profileYaw:settings.yaw+projection.turns[i],t:clip.duration*i/Math.max(1,clip.frames.length-1),pose,trace:project(projection.frames[i],settings.yaw),joints:Object.fromEntries(Object.entries(r).map(([k,v])=>[k,v.at]))};
  })};
 download(JSON.stringify(data,(_,v)=>typeof v==='number'?Math.round(v*1e5)/1e5:v),stem()+'.json','application/json');
};
async function task(callback){
 if(busy)return;
 busy=true;pause();$('app').inert=true;document.querySelector('header').inert=true;
 try{await callback()}catch(e){status('Could not finish · '+e.message)}
 finally{busy=false;$('app').inert=false;document.querySelector('header').inert=false}
}
$('frames').onclick=()=>task(async()=>{
 const saved=index,data={};
 try{
  for(let i=0;i<clip.frames.length;i++){
   draw(i);data[num(i)+'.svg']=strToU8(svgFrame());
   if(i%8===0){status('Rendering frame '+(i+1)+' of '+clip.frames.length);await waitPaint()}
  }
  data['timing.json']=strToU8(JSON.stringify({fps:clip.fps,duration:clip.duration,mode,settings}));
  download(zipSync(data,{level:3}),stem()+'-'+mode+'.zip','application/zip');status('Sequence ready · '+clip.frames.length+' SVG frames');
 }finally{draw(saved)}
});
function ingest(files){return task(async()=>{
 const start=clips.length,problems=[];let skipped=0;
 for(const file of files){
  if(!/\.(fbx|zip)$/i.test(file.name)){problems.push(file.name+' · Select an FBX or ZIP');continue}
  const pack=/\.zip$/i.test(file.name)?file.name.slice(0,-4):'Local files';
  try{
   if(file.size>200*1024*1024)throw Error('File exceeds 200 MiB');
   const items=unpack(new Uint8Array(await file.arrayBuffer()),file.name);
   if(!items.length)throw Error('No FBX entries');
   for(const [name,data] of items){
    if(items.length>1&&/^x bot\.fbx$/i.test(name)){skipped++;continue}
    status('Reading '+name);await waitPaint();
    try{
     for(const item of readFBX(data,name,pack)){
      convert(item,defaults);
      if(clips.some(c=>c.name===item.name&&c.pack===item.pack&&Math.abs(c.duration-item.duration)<.0001&&c.frames.length===item.frames.length&&c.frames.every((f,i)=>f.length===item.frames[i].length&&f.every((v,k)=>Math.abs(v-item.frames[i][k])<.0001)))){skipped++;continue}
      clips.push(item);
     }
    }catch(e){problems.push(name+' · '+e.message)}
   }
  }catch(e){problems.push(file.name+' · '+e.message)}
 }
 if(clips.length>start){packs();choose(start)}
 status((clips.length-start)+' added · '+skipped+' skipped · '+problems.length+' errors');
 $('diagnosis').textContent=problems.join('\n');if(problems.length)$('guide').showModal();
})}
$('add').onclick=()=>$('files').click();
$('files').onchange=e=>{ingest(Array.from(e.target.files));e.target.value=''};
document.ondragover=e=>{e.preventDefault();document.body.classList.add('drop')};
document.ondragleave=()=>document.body.classList.remove('drop');
document.ondrop=e=>{e.preventDefault();document.body.classList.remove('drop');ingest([...e.dataTransfer.files])};
for(const id of ['outfit','angle'])$(id).onchange=()=>{
 const resume=playing;dress();rebuild();view('costume',compare);
 if(resume)toggle();
};
$('hands').onchange=()=>{adapter?.hand($('hands').value);draw(index)};
$('marks').onchange=()=>draw(index);
packs();choose(Math.max(0,clips.findIndex(c=>c.pack==='Male Locomotion Pack'&&c.name==='walking')));
status(clips.length+' clips · Stored locally in this file');


// Only use a compatible standing jump. No private samples in the build
// unless the user imports them or explicitly builds with --private.
function liveJump(){
 const clip=clips.find(c=>isLocomotionJump(c)&&/^male /i.test(c.pack))??
  clips.find(isLocomotionJump)??clips.find(c=>/^jump$/i.test(c.name));
 if(!clip||clip.frames.length<3)return null;
 const projection=convert(clip,defaults,sole);
 const {frames,low,base,scale}=projection;
 const air=frames.map(f=>(low(f)-base)*scale>8);
 const peak=frames.reduce((j,f,i)=>f.Hips[1]>frames[j].Hips[1]?i:j,0);
 if(!air[peak])return null;
 let launch=peak,land=peak;
 while(launch>0&&air[launch])launch--;
 while(land<air.length-1&&air[land])land++;
 if(!launch||land===air.length-1)return null;
 return {clip,projection,settings:defaults,sole,launch,peak,land,
  fps:(frames.length-1)/clip.duration,last:frames.length-1};
}
let resumeStage;
initStage(artwork,contourArt,performanceArt,()=>{resumeStage=playing;pause()},action=>{
 if(action==='jumps'&&showJumps())return;
 if(resumeStage&&!playing)toggle();
},liveJump);
view('costume');toggle();
if(location.hash==='#jumps')showJumps();
else if(location.hash!=='#clips')$('stageButton').click();
