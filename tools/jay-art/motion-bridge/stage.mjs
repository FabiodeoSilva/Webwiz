// Exercise the actual extension renderer with synthetic input and terrain.
// This little stage has no connection to page physics or the save file.
import {makeRig} from '../../../packages/render/src/jay/skeleton.ts';
import {makeMovement,PORTAL_KICK} from '../../../packages/render/src/jay/motion.ts';
import {createJayDriver,jayRest} from '../../../packages/render/src/jay/driver.ts';
import {createJayLook,readJayArt} from '../../../packages/render/src/jay/look.ts';
import {bindContours} from './contours.mjs';
import {artPerPixel} from './live.mjs';
import clips from '../../../apps/extension/assets/jay/clips.json';

export function initStage(svg,contours,extras,pause,resume){
 const $=id=>document.getElementById(id),dialog=$('stage'),actor=$('actor');
 let clock=0,gust=0,paused=false,frame,cameraHeight=0;
 const panes=['Profile','Quarter','Game'].map(view=>{
  const pane=$(view.toLowerCase()),canvas=pane.querySelector('canvas'),ctx=canvas.getContext('2d');
  const host=pane.querySelector('.live');
  // Isolate local IDs (especially the checkered shorts' clip paths).
  const shadow=host?.attachShadow({mode:'open'});
  let rig,art;
  function mount(){
   const outfit=$('wardrobe').value;
   pane.hidden=(view==='Game')!==(outfit==='Game');
   if(!shadow||pane.hidden)return;
   const suit=outfit==='Split'?(view==='Quarter'?'Shirt':'Coat'):outfit;
   art=document.createElementNS('http://www.w3.org/2000/svg','svg');
   shadow.replaceChildren(art);
   rig=bindContours(art,contours[view+'-'+suit],extras);
   art.setAttribute('viewBox','-473 -234 1400 1600');
   art.style.cssText='position:absolute;left:-700px;top:-1400px;width:1400px;height:1600px';
  }
  function draw(f,dt,strike){
   if(pane.hidden)return;
   const w=canvas.clientWidth,H=canvas.clientHeight,depth=view==='Quarter'?.78:1;
   const zoom=host?Math.min(1.40,w/254,(H*.85-22)/(232+cameraHeight)):1;
   const sx=depth*zoom,base=H*.85,top=base-ground(x)*zoom+Math.max(0,h*zoom-(base-232*zoom-22));
   if(canvas.width!==w*2||canvas.height!==H*2){canvas.width=w*2;canvas.height=H*2}
   ctx.setTransform(2,0,0,2,0,0);
   ctx.clearRect(0,0,w,H);
   const y=j=>top+zoom*ground(x+(j-w/2)/sx);
   ctx.beginPath();
   for(let j=0;j<=w;j++)ctx.lineTo(j,y(j));
   ctx.strokeStyle='#a1eed4';ctx.lineWidth=1.5;ctx.stroke();
   ctx.lineTo(w,H);ctx.lineTo(0,H);ctx.fillStyle='#263a49';ctx.fill();
   for(let j=w/2-((x*sx)%(50*sx))-Math.ceil(w/(100*sx))*50*sx;j<w;j+=50*sx){
    ctx.fillStyle='#638295';ctx.fillRect(j,y(j)+4,1.2,10);
   }
   const pos='translate('+w/2+'px,'+(y(w/2)-h*zoom)+'px)';
   if(host){
    const k=zoom*rig.unit/artPerPixel;
    host.style.transform=pos+' scale('+(f.facing*k)+','+k+')';
    rig.live(f,clock,dx=>ground(x+dx)-ground(x)+h);
   }else{
    actor.style.transform=pos;
    look.draw(f.pose,f.facing,f.motion,dt,undefined,strike?{x:strike.dx*strike.facing,y:strike.dy,progress:strike.progress}:undefined,f.slopes,f.fabric);
   }
  }
  return {mount,draw};
 });
 function dress(){panes.forEach(p=>p.mount())}
 $('wardrobe').onchange=()=>{dress();if(frame)render(0)};
 const speeds={walkSpeed:220,runSpeed:290,sprintSpeed:420,jumpSpeed:720,maxFallSpeed:1100};
 let driver,look,raf,then,v=0,vy=0,h=0,x=0,face=1,air=1,kick=-1,crouch=false,sliding=false;
 const keys=new Set();
 const ground=t=>$('grade').value==='flat'?0:21*Math.sin(t/121)+6*Math.sin(t/57);
 
 function advance(dt){
  const manual=keys.has('ArrowLeft')||keys.has('ArrowRight');
  const target=manual?(keys.has('ArrowLeft')?-1:1)*(keys.has('Shift')?420:290):+$('pace').value;
  if(!sliding){
   const change=(target===0?2600:2400)*dt;
   v+=Math.max(-change,Math.min(change,(crouch?Math.sign(target)*110:target)-v));
  }else{
   v=Math.sign(v)*Math.max(0,Math.abs(v)-500*dt);
   if(Math.abs(v)<=110)sliding=false;
  }
  if(v)face=Math.sign(v);
  x+=v*dt;
  if(vy||h){
   vy=Math.min(1100,vy+2200*dt*(vy>0?1.7:1));
   h=Math.max(0,h-vy*dt);
   if(!h){vy=0;air=1}
  }
  if(kick>=0){kick+=dt*1000;if(kick>=PORTAL_KICK.total)kick=-1}
  cameraHeight=Math.max(h,cameraHeight-dt*340);
  const floor=ground(x);
  clock+=dt;gust=Math.max(0,gust-dt);
  const ambient=+$('wind').value;
  const wind=ambient+(ambient>0?1:-1)*520*Math.sin(Math.PI*gust/.85)**2;
  $('airflow').textContent=(wind<0?'← ':wind>0?'→ ':'')+Math.round(Math.abs(wind))+' px/s';
  const strike=kick>=0?{dx:58*face,dy:-29,facing:face,progress:kick/PORTAL_KICK.total}:null;
  const f=driver.step({wind,contact:h?'air':'ground',side:0,vx:v,vy,facing:face,
   posture:crouch?'crouch':'stand',locomotion:sliding?'slide':Math.abs(v)>300?'sprint':'walk',
   carrying:false,airJumpsLeft:air,dropping:false,climb:null,ledge:null,kick:strike,look:null,width:54,
   floor:dx=>ground(x+dx)-floor+h},dt);
  frame={f,strike};render(dt);
 }
 function render(dt){
  const {f,strike}=frame;
  for(const pane of panes)pane.draw(f,dt,strike);
  $('readout').textContent=f.motion.toUpperCase()+'   /   '+Math.round(v)+' px/s';
 }
 function tick(now){
  if(!paused)advance(Math.min(.05,Math.max(0,(now-then)/1000))*Number($('tempo').value));
  then=now;
  raf=requestAnimationFrame(tick);
 }
 function jump(){
  if(sliding||crouch)return;
  if(h&&air===0)return;
  if(h)air--;
  vy=-720;kick=-1;
 }
 function hit(){if(!h&&!crouch&&kick<0)kick=0}
 function low(){
  crouch=!crouch;sliding=crouch&&Math.abs(v)>300&&!h;
  $('duck').setAttribute('aria-pressed',String(crouch));
 }
 function freeze(state){paused=state;$('freeze').textContent=paused?'Play':'Pause'}
 $('freeze').onclick=()=>freeze(!paused);
 $('single').onclick=()=>{freeze(true);advance(1/60)};
 $('calm').onclick=()=>{gust=0;$('wind').value='0';$('airflow').textContent='0 px/s'};
 $('gust').onclick=()=>{gust=.85;freeze(false)};
 $('wind').oninput=()=>{$('airflow').textContent=$('wind').value+' px/s'};
 $('hop').onclick=jump;$('hit').onclick=hit;$('duck').onclick=low;
 $('stageButton').onclick=()=>{
  pause();
  if(!driver){
   const motion=makeMovement(makeRig(clips));
   driver=createJayDriver(motion,()=>speeds);
   look=createJayLook(actor,readJayArt(window,svg),jayRest(motion));look.place(0,0);
  }
  dress();freeze(false);clock=gust=cameraHeight=0;driver.reset();keys.clear();v=vy=h=x=0;face=air=1;kick=-1;sliding=crouch=false;
  $('duck').setAttribute('aria-pressed','false');
  dialog.returnValue='';dialog.showModal();dialog.focus();then=performance.now();advance(0);raf=requestAnimationFrame(tick);
 };
 dialog.onkeydown=e=>{
  if(e.target.tagName==='INPUT'&&e.key!==' '||e.target.tagName==='SELECT'&&['ArrowUp','ArrowDown'].includes(e.key))return;
  if(['ArrowLeft','ArrowRight'].includes(e.key))e.preventDefault();
  if(['ArrowLeft','ArrowRight','Shift'].includes(e.key))keys.add(e.key);
  if(e.key===' '){e.preventDefault();if(!e.repeat)jump()}
 };
 dialog.onkeyup=e=>keys.delete(e.key);
 window.addEventListener('blur',()=>keys.clear());
 dialog.onclose=()=>{cancelAnimationFrame(raf);resume(dialog.returnValue)};
}
