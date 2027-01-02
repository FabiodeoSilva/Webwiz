// Project the game's final skeleton into the same local coordinates as the
// clip fitter. Keep the game clock, phase, terrain solver and cloth state.
import {JAY_M_PER_PX} from '../../../packages/render/src/jay/driver.ts';
import {heelLength} from '../../../packages/render/src/jay/walk.ts';
import {clamp,rad,rotate} from '../rig-v6/rig.mjs';

export const metresToArt=264;
export const artPerPixel=JAY_M_PER_PX*metresToArt;
export function projectLive(frame,limbs,profile,clock,floorAt){
 const {pose:p,motion,fabric,facing}=frame;
 const depth=profile?1:.78,across=profile?0:.63;
 const U=metresToArt;
 const axis=(a,b)=>depth*(b[2]-a[2])-across*(b[0]-a[0]);
 const angle=(a,b)=>Math.atan2(axis(a,b),b[1]-a[1])/rad;
 const tilt=clamp(angle(p.pelvis,p.neck_01)-8*depth,-36,64);
 const head=clamp(angle(p.neck_01,p.head_leaf)-18*depth,-38,48);
 const x=p.pelvis[2]*U*depth;
 let y=242-p.pelvis[1]*U;
 const legs=limbs.map(({support,leg},n)=>{
  const s=n?'r':'l',joint=k=>p[k+'_'+s];
  const ball=joint('ball'),toe=joint('ball_leaf'),ankle=joint('foot');
  const sole=Math.atan2(ball[1]-toe[1],toe[2]-ball[2]);
  const roll=Math.atan2(ankle[1]-ball[1],ball[2]-ankle[2])/rad-27.3;
  const low=Math.min(ball[1],toe[1])-(motion==='walk'?heelLength*Math.sin(Math.max(0,-sole)):0);
  const grade=Math.atan(frame.slopes[s]/depth)/rad;
  const pitch=clamp(roll*depth+grade,-44,72);
  const flex=clamp(roll*depth,0,42)*clamp(1-Math.max(0,low)*4,0,1);
  const rocker=rotate([46,75],pitch);
  // In stance the world ball stays fixed as the ankle rolls over it.
  const anchor=ball[2]*U*depth+(leg.x-288)+(profile?0:(n?8:-8));
  const dx=clamp(anchor-x-(leg.x-288)-rocker[0],-244,244);
  const at=(anchor/(artPerPixel*depth))*facing;
  const gap=floorAt(at);
  // Measure clearance before displacing the contact for perspective.
  const clearance=low*U+floorAt(ball[2]*facing/JAY_M_PER_PX)*artPerPixel;
  const lift=Math.max(-gap*artPerPixel,low*U);
  const contact=clamp(1-Math.max(0,clearance)/19,0,1);
  const height=lift*(1-contact)-gap*artPerPixel*contact;
  // Trace the visible sole over the hill, keeping the ankle attached
  // through heel roll and toe flex. Airborne feet don't follow the grade.
  const surface=px=>(floorAt(at+(px-rocker[0])*facing/(artPerPixel*depth))-gap)*artPerPixel;
  const bottom=support(pitch,flex,clearance<28?surface:null);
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
 const effort=motion==='sprint'||motion==='kick'||motion==='double';
 const blink=Math.exp(-(((clock%3.86-2.42)/.064)**2));
 const tip=clamp(fabric.flow*1.05+fabric.lift+fabric.energy*21*Math.sin(fabric.phase),-138,90);
 return {x,y,world:0,tilt,head,legs,tip,blink,gaze:0,effort:+effort,
  hand:effort||motion==='run'?'fist':motion==='jump'?'open':'',fabric};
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
 q.tilt=turn(last.tilt,q.tilt,.024,590);
 q.head=turn(last.head,q.head,.032,440);
 q.y=mix(last.y,q.y,.019);
 for(const [n,l] of q.legs.entries()){
  const prev=last.legs[n];
  for(const k of ['upper','fore']){
   l[k].angle=turn(prev[k].angle,l[k].angle,.02,780);
   l[k].length=mix(prev[k].length,l[k].length,.027);
  }
  l.wrist=turn(prev.wrist,l.wrist,.033,220);
  // Never smooth through full extension. Lower the pelvis just enough.
  q.y=Math.max(q.y,l.ay-614-Math.sqrt(252.95**2-l.dx**2));
 }
}
