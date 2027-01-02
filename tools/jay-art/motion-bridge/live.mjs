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
  const flex=profile?clamp(roll,0,42)*clamp(1-low*4,0,1):0;
  const rocker=rotate([profile?46:n?46:22,72],pitch);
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
  const wrist=clamp(fabric.sides[n].cuff*.77-fore.angle*.16,-32,32);
  return {dx,ay,lift:height,pitch,flex,pole:0,upper,fore,wrist};
 });
 const effort=motion==='sprint'||motion==='kick'||motion==='double';
 const blink=Math.exp(-(((clock%3.86-2.42)/.064)**2));
 const tip=clamp(fabric.flow*1.05+fabric.lift+fabric.energy*21*Math.sin(fabric.phase),-138,90);
 return {x,y,world:0,tilt,head,legs,tip,blink,gaze:0,effort:+effort,
  hand:effort||motion==='run'?'fist':motion==='jump'?'open':'',fabric};
}
