// Project the game's final skeleton into the same local coordinates as the
// clip fitter. Keep the game clock, phase, terrain solver and cloth state.
import {JAY_M_PER_PX} from '../../../packages/render/src/jay/driver.ts';
import {heelLength} from '../../../packages/render/src/jay/walk.ts';
import {clamp,rad,rotate} from '../rig-v6/rig.mjs';

import {hatLift} from './hat.mjs';
import {toePoint} from './acting.mjs';
import {PORTAL_KICK} from '../../../packages/render/src/jay/motion.ts';
const ramp=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
export const metresToArt=264;
export const artPerPixel=JAY_M_PER_PX*metresToArt;
// Keep the counter-swing synchronized with the opposite foot. A shorter
// arc reduces angular velocity without introducing a second walk clock.
function quietWalkArms(leg,depth,far){
 const turn=(far?-1:1)*Math.sqrt(1-depth*depth);
 const shoulder=12*depth+21*turn;
 const elbow=-23*depth+4*turn;
 leg.upper.angle=shoulder+.68*(leg.upper.angle-shoulder);
 leg.fore.angle=elbow+.68*(leg.fore.angle-elbow);
 leg.wrist*=.68;
}
export function projectLive(frame,limbs,profile,clock,floorAt){
 const {pose:p,motion,fabric,facing}=frame;
 const depth=profile?1:.78,across=profile?0:.63;
 // The studio projects its ruler into depth. A page scrolls one full
 // CSS pixel per pixel of travel, even when the drawing is turned.
 const travel=frame.pageTravel?1:depth;
 const U=metresToArt;
 const axis=(a,b)=>depth*(b[2]-a[2])-across*(b[0]-a[0]);
 const angle=(a,b)=>Math.atan2(axis(a,b),b[1]-a[1])/rad;
 let tilt=clamp(angle(p.pelvis,p.neck_01)-8*depth,-36,64);
 let head=clamp(angle(p.neck_01,p.head_leaf)-18*depth,-38,48);
 const x=p.pelvis[2]*U*depth;
 let y=242-p.pelvis[1]*U;
 const legs=limbs.map(({support,leg},n)=>{
  const s=n?'r':'l',joint=k=>p[k+'_'+s];
  const ball=joint('ball'),toe=joint('ball_leaf'),ankle=joint('foot');
  const sole=Math.atan2(ball[1]-toe[1],toe[2]-ball[2]);
  const roll=Math.atan2(ankle[1]-ball[1],ball[2]-ankle[2])/rad-.45/rad;
  const low=Math.min(ball[1],toe[1])-(motion==='walk'?heelLength*Math.sin(Math.max(0,-sole)):0);
  const grade=Math.atan(frame.slopes[s]/depth)/rad;
  // The ankle and the forefoot have independent local rotations.
  // Anticipate impact before the short extension, then uncurl on recovery.
  const ms=frame.phase*PORTAL_KICK.total;
  const strike=motion==='kick'&&!n?ramp(ms/PORTAL_KICK.contact)*
   (1-ramp((ms-PORTAL_KICK.commit)/(PORTAL_KICK.total-PORTAL_KICK.commit))):0;
  // Tilt only the trailing airborne foot. Fade to the source landing
  // as it passes underneath the pelvis, independent of facing.
  const recover=motion==='run'||motion==='sprint'?
   ramp((low-.025)/.13)*ramp((p.pelvis[2]-ball[2]-.015)/.19):0;
  const rise=Math.max(0,(motion==='sprint'?58:48)-roll)*recover*.65;
  const pitch=(grade+roll+rise)*(1-strike)-38*strike;
  const flex=clamp(roll-sole/rad,-15,45)*(1-strike)+24*strike;
  const rocker=rotate(toePoint([36,75],flex),pitch);
  // In stance the world ball stays fixed as the ankle rolls over it.
  const anchor=ball[2]*U*travel+(leg.x-288)+(profile?0:(n?8:-8));
  const dx=clamp(anchor-x-(leg.x-288)-rocker[0],-244,244);
  const at=(anchor/(artPerPixel*travel))*facing;
  const gap=floorAt(at);
  // Measure clearance before displacing the contact for perspective.
  const clearance=low*U+floorAt(ball[2]*facing/JAY_M_PER_PX)*artPerPixel;
  const lift=Math.max(-gap*artPerPixel,low*U);
  const contact=ramp(1-Math.max(0,clearance)/19);
  const height=lift*(1-contact)-gap*artPerPixel*contact;
  // Trace the visible sole over the hill, keeping the ankle attached
  // through heel roll and toe flex. Airborne feet don't follow the grade.
  const surface=px=>(floorAt(at+(px-rocker[0])*facing/(artPerPixel*travel))-gap)*artPerPixel;
  const bottom=support(pitch,flex,clearance<48?px=>surface(px)*(1-ramp((clearance-12)/36)):null);
  const ay=944-height-bottom;
  y=Math.max(y,ay-leg.y-Math.sqrt(252.95**2-dx*dx));
  const arm=(a,b,len)=>{
   const h=axis(a,b)+(n?1:-1)*across*.05,v=a[1]-b[1];
   return {angle:Math.atan2(-h,v)/rad,length:clamp(Math.hypot(h,v)/len,.62,1.03)};
  };
  const upper=arm(joint('upperarm'),joint('lowerarm'),.25);
  const fore=arm(joint('lowerarm'),joint('hand'),.24);
  // Keep the hand aligned to the forearm. Sleeve inertia belongs to
  // the fabric and must never reverse the wrist when an elbow turns.
  const wrist=clamp(-fore.angle*.10,-11,11);
  // A forward kick points partly into the camera. Retain its projected
  // knee bend rather than forcing a short screen-space leg into a squat.
  const hip=joint('thigh'),knee=joint('calf');
  const az=ankle[2]-hip[2],ayUp=hip[1]-ankle[1];
  const kneeOffset=(ayUp*(knee[2]-hip[2])-az*(hip[1]-knee[1]))/Math.max(.001,az*az+ayUp*ayUp);
  const extension=motion==='kick'&&n===0?clamp((az-.28)/.45,0,1):0;
  return {dx,ay,lift:height,pitch,flex,pole:0,upper,fore,wrist,extension,kneeOffset};
 });
 const cycle=frame.phase*2*Math.PI;
 let gaze=0;
 if(motion==='walk'){
  // The walk already has weight shift and head tracking. Keep the
  // line of sight steady and leave the secondary beat to the eyes.
  const notice=Math.exp(-(((clock%5.6-2.35)/.44)**2));
  gaze=3.6*notice;
  head=depth*(-2.7)+.28*head;
  tilt=depth*2.5+.36*tilt;
  legs.forEach((l,n)=>{
   const swing=Math.cos(cycle-(n?.31:.53))*(n?-1:1);
   l.upper.angle+=depth*(swing*6+(n?-3:2));
   l.fore.angle+=depth*(swing*5-5+(n?3:-4)*notice);
   l.wrist+=5*Math.sin(cycle-.85)*(n?-1:1);
   quietWalkArms(l,depth,n);
  });
 }else if(motion==='run'){
  // Counter the leading knee. A bent elbow clears the ribs at passing.
  tilt+=depth*6;
  head-=depth*4;
  legs.forEach((l,n)=>{
   const drive=(n?-1:1)*Math.cos(cycle+.15);
   l.upper.angle+=.7*((profile?1:.91)*(15+50*drive)-l.upper.angle);
   l.fore.angle+=.65*((profile?1:.94)*(-72+43*drive)-l.fore.angle);
  });
 }
 // Slopes are signed in facing space and fade out on raised feet.
 // Follow the supporting leg, not the alternating average of both feet.
 const {l,r}=frame.slopes;
 const gradeLean=['walk','run','sprint'].includes(motion)?
  clamp(-Math.atan(Math.abs(l)>Math.abs(r)?l:r)/rad*.34,-6,6):0;
 tilt+=gradeLean*depth;
 head+=gradeLean*depth*.23;
 const effort=motion==='sprint'||motion==='kick'||motion==='double';
 const blink=Math.exp(-(((clock%3.86-2.42)/.064)**2));
 const tip=hatLift(fabric);
 return {walking:motion==='walk',gradeLean:gradeLean*depth,x,y,world:0,tilt,head,legs,tip,blink,gaze,effort:+effort,
  wrapCoat:motion==='idle'||motion==='walk'?1:0,
  hand:effort||motion==='run'?'fist':motion==='jump'?'relaxed':'',fabric};
}

// Filter projected joints, never world contacts. A small 3D change can be
// a large apparent turn when the forearm points directly into the camera.
// Time constants use simulation seconds so slow playback follows the pose.
export function easeLive(q,last,dt){
 if(!last||dt<0||dt>.1)return;
 const mix=(a,b,tau)=>a+(b-a)*(1-Math.exp(-dt/tau));
 const turn=(a,b,tau,rate)=>{
  const d=Math.atan2(Math.sin((b-a)*rad),Math.cos((b-a)*rad))/rad;
  return a+clamp(mix(0,d,tau),-rate*dt,rate*dt);
 };
 const slope=mix(last.gradeLean,q.gradeLean,.14);
 q.tilt+=slope-q.gradeLean;
 q.gradeLean=slope;
 q.wrapCoat=mix(last.wrapCoat,q.wrapCoat,.079);
 q.tilt=turn(last.tilt,q.tilt,.024,590);
 q.head=turn(last.head,q.head,.032,440);
 q.y=mix(last.y,q.y,.032);
 q.tip=mix(last.tip,q.tip,.047);
 for(const [n,l] of q.legs.entries()){
  const prev=last.legs[n];
  for(const k of ['upper','fore']){
   l[k].angle=turn(prev[k].angle,l[k].angle,q.walking?.04:.02,780);
   l[k].length=mix(prev[k].length,l[k].length,.027);
  }
  l.wrist=turn(prev.wrist,l.wrist,.033,q.recorded?135:220);
  // Never smooth through full extension. Lower the pelvis just enough.
  q.y=Math.max(q.y,l.ay-614-Math.sqrt(252.95**2-l.dx**2));
 }
}

// Transfer the recorded shape once. Both feet share a vertical flight
// component already provided by the game, so keep only their difference.
export function applyTake(q,pose,take,limbs,profile,facing,floorAt,height){
 q.recorded=true;
 q.wrapCoat=0;
 const t=take.weight**2*(3-2*take.weight);
 const mix=(a,b,w=t)=>a+w*(b-a);
 const turn=(a,b)=>a+t*Math.atan2(Math.sin((b-a)*rad),Math.cos((b-a)*rad))/rad;
 const common=Math.max(0,Math.min(...pose.legs.map(l=>l.lift)));
 q.tilt=turn(q.tilt,pose.tilt);
 q.head=turn(q.head,pose.head);
 q.y=mix(q.y,pose.y+common);
 q.effort=mix(q.effort,pose.effort);
 if(t>.4)q.hand=pose.hand;
 // A running take-off retains the stance leg until it leaves the floor.
 const weight=take.moving?t*clamp(height/25,0,1):t;
 const depth=profile?1:.78;
 q.legs.forEach((l,n)=>{
  const r=pose.legs[n],{leg,support}=limbs[n];
  for(const part of ['upper','fore']){
   l[part].angle=turn(l[part].angle,r[part].angle);
   l[part].length=mix(l[part].length,r[part].length);
  }
  l.wrist=turn(l.wrist,r.wrist);
  if(!weight)return;
  for(const k of ['pitch','flex','dx','pole'])l[k]=mix(l[k],r[k],weight);
  const px=facing/(artPerPixel*depth);
  const at=(leg.x-288+l.dx+q.x)*px;
  const terrain=x=>(floorAt(at+x*px)-height)*artPerPixel;
  const gap=terrain(0);
  const surface=x=>terrain(x)-gap;
  l.lift=mix(l.lift,r.lift-common-gap,weight);
  l.ay=944-l.lift-support(l.pitch,l.flex,height<6?surface:null);
  q.y=Math.max(q.y,l.ay-leg.y-Math.sqrt(252.95**2-l.dx**2));
 });
}

// Wind is in page space. Store the release direction there so a turn
// cannot throw the hat to the other side of Jay. One release per gust.
export function hatInWind(){
 let start=-Infinity,sign=1,armed=true,lean=0,previous=0;
 return (q,frame,clock,dt)=>{
  const wind=frame.wind??0,force=Math.abs(wind);
  const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
  // A second gust can arrive on top of a sustained tailwind.
  if(force<290||wind*sign<0||(previous<620&&force>=620))armed=true;
  previous=force;
  const free=['idle','walk','run','sprint'].includes(frame.motion);
  if(free&&armed&&force>=435&&clock-start>2.1){
   sign=Math.sign(wind);start=clock;armed=false;
  }
  const elapsed=clock-start;
  const side=sign*frame.facing;
  const t=clamp(elapsed/1.38,0,1);
  const rise=smooth(t/.31),fall=smooth((1-t)/.37);
  const air=rise*fall;
  const arc=4*t*(1-t);
  const drift=smooth(t/.52)*smooth((1-t)/.48);
  const settle=Math.max(0,elapsed-1.38);
  const bounce=Number.isFinite(settle)?Math.sin(settle*26)*Math.exp(-settle*11):0;
  const pressure=smooth((force-70)/370)*Math.sign(wind)*frame.facing;
  lean+=(pressure-lean)*(1-Math.exp(-Math.max(0,dt)/.14));
  q.head+=-3.5*lean-11*air+2*bounce;
  q.gaze+=side*3*air;
  q.blink=Math.max(q.blink,Math.exp(-(((elapsed-1.365)/.054)**2)));
  q.hat={x:side*drift*256,y:-air*(213+54*arc)+9*bounce,
   turn:side*((t<.77?360*smooth((t-.18)/.59):0)+5*bounce)+lean*3,air};
 };
}
