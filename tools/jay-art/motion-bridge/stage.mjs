// Exercise the actual extension renderer with synthetic input and terrain.
// This little stage has no connection to page physics or the save file.
import {makeRig} from '../../../packages/render/src/jay/skeleton.ts';
import {makeMovement,PORTAL_KICK} from '../../../packages/render/src/jay/motion.ts';
import {createJayDriver,jayRest} from '../../../packages/render/src/jay/driver.ts';
import {createJayLook,readJayArt} from '../../../packages/render/src/jay/look.ts';
import clips from '../../../apps/extension/assets/jay/clips.json';

export function initStage(svg,pause,resume){
 const $=id=>document.getElementById(id),dialog=$('stage'),actor=$('actor'),canvas=$('terrain');
 const ctx=canvas.getContext('2d');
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
  const floor=ground(x);
  const y0=328+Math.max(0,h-floor-65);
  const strike=kick>=0?{dx:32*face,dy:-5,facing:face,progress:kick/PORTAL_KICK.total}:null;
  const f=driver.step({contact:h?'air':'ground',side:0,vx:v,vy,facing:face,
   posture:crouch?'crouch':'stand',locomotion:sliding?'slide':Math.abs(v)>300?'sprint':'walk',
   carrying:false,airJumpsLeft:air,dropping:false,climb:null,ledge:null,kick:strike,look:null,width:54,
   floor:dx=>ground(x+dx)-floor+h},dt);
  const w=canvas.clientWidth;
  if(canvas.width!==w*2){canvas.width=w*2;canvas.height=824}
  ctx.setTransform(2,0,0,2,0,0);
  ctx.clearRect(0,0,w,412);
  ctx.beginPath();
  for(let j=0;j<=w;j++)ctx.lineTo(j,y0+ground(x+j-w/2));
  ctx.strokeStyle='#a1eed4';ctx.lineWidth=1.5;ctx.stroke();
  ctx.lineTo(w,412);ctx.lineTo(0,412);ctx.fillStyle='#263a49';ctx.fill();
  for(let j=w/2-x%50-Math.ceil(w/100)*50;j<w;j+=50){
   ctx.fillStyle='#638295';ctx.fillRect(j,y0+ground(x+j-w/2)+4,1.2,10);
  }
  actor.style.transform='translate('+w/2+'px,'+(y0+floor-h)+'px)';
  look.draw(f.pose,f.facing,f.motion,dt,undefined,strike?{x:32,y:-5,progress:strike.progress}:undefined,f.slopes);
  $('readout').textContent=f.motion.toUpperCase()+'   /   '+Math.round(v)+' px/s';
 }
 function tick(now){
  advance(Math.min(.05,(now-then)/1000));then=now;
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
 $('hop').onclick=jump;$('hit').onclick=hit;$('duck').onclick=low;
 $('stageButton').onclick=()=>{
  pause();
  if(!driver){
   const motion=makeMovement(makeRig(clips));
   driver=createJayDriver(motion,()=>speeds);
   look=createJayLook(actor,readJayArt(window,svg),jayRest(motion));look.place(0,0);
  }
  driver.reset();keys.clear();v=vy=h=x=0;face=air=1;kick=-1;sliding=crouch=false;
  $('duck').setAttribute('aria-pressed','false');
  dialog.showModal();dialog.focus();then=performance.now();advance(0);raf=requestAnimationFrame(tick);
 };
 dialog.onkeydown=e=>{
  if(e.target.tagName==='SELECT'&&['ArrowUp','ArrowDown'].includes(e.key))return;
  if(['ArrowLeft','ArrowRight'].includes(e.key))e.preventDefault();
  if(['ArrowLeft','ArrowRight','Shift'].includes(e.key))keys.add(e.key);
  if(e.key===' '){e.preventDefault();if(!e.repeat)jump()}
 };
 dialog.onkeyup=e=>keys.delete(e.key);
 window.addEventListener('blur',()=>keys.clear());
 dialog.onclose=()=>{cancelAnimationFrame(raf);resume()};
}
