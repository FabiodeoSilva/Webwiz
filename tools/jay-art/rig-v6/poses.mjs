import {neutral,solve,setAngle,sides} from './rig.mjs';
// Rotation keys for static deformation checks. Degrees in parent space.
const v5=[
 ['Neutral',{}],
 ['Arms horizontal',{ShoulderN:-87,ShoulderF:-87,ElbowN:-5}],
 ['Overhead',{ShoulderN:-178,ShoulderF:-163,Head:-12}],
 ['Elbow flexion',{ShoulderN:-12,ElbowN:-148,ShoulderF:24,ElbowF:-140}],
 ['Forward reach',{Lumbar:9,ShoulderN:-91,ElbowN:-12,ShoulderF:-58,ElbowF:-16,Head:-8}],
 ['Deep crouch',{Lumbar:24,Mid:6,Head:-22,HipN:-78,KneeN:130,AnkleN:-52,HipF:-78,KneeF:130,AnkleF:-52,ShoulderN:-74,ElbowN:-35,ShoulderF:-86,ElbowF:-14}],
 ['Seated',{HipN:-90,KneeN:90,HipF:-90,KneeF:90,ShoulderN:-28,ElbowN:-53,ShoulderF:-38,ElbowF:-48}],
 ['Kneeling',{HipN:-109.68,KneeN:120.68,AnkleN:-11,HipF:6,KneeF:119.18,AnkleF:-12,Lumbar:4,ShoulderN:-35,ElbowN:-37,ShoulderF:-16}],
 ['Balance',{HipF:-36,KneeF:92,AnkleF:-25,ShoulderN:49,ShoulderF:-74,ElbowN:-6,ElbowF:-15,Mid:-3}],
 ['High knee',{HipN:-100,KneeN:97,AnkleN:3,FrontPanel:12,ShoulderN:38,ShoulderF:-49,ElbowF:-37,Mid:-9}],
 ['Leg extension',{HipF:-51,AnkleF:46,ShoulderN:-43,ElbowN:-13,ShoulderF:23}],
 ['Forward fold',{Lumbar:39,Mid:24,Chest:15,Head:-22,ShoulderN:-63,ElbowN:-16,ShoulderF:-78,HipN:-12,KneeN:20,AnkleN:-8,HipF:-17,KneeF:25,AnkleF:-8}],
 ['Lean back',{Lumbar:-17,Mid:-9,Head:9,ShoulderN:7,ElbowN:-52,ShoulderF:12,HipF:-24,KneeF:18,AnkleF:6}],
 ['Head pitch',{Neck:-12,Head:-32}, {Neck:10,Head:30}],
 ['Contact and pass',{HipN:-21,KneeN:4,AnkleN:7,HipF:28.88,KneeF:12,AnkleF:4,BallF:-30,ShoulderN:20,ElbowN:-15,ShoulderF:-19,ElbowF:-23},{HipN:-7,KneeN:10,AnkleN:-3,HipF:-32,KneeF:69,AnkleF:-8,ShoulderN:4,ElbowN:-17,ShoulderF:-5,ElbowF:-14}],
 ['Load and land',{HipN:-55,KneeN:95,AnkleN:-40,HipF:-55,KneeF:95,AnkleF:-40,Lumbar:24,Mid:8,Head:-21,ShoulderN:15,ShoulderF:32,ElbowN:-9},{HipN:-68,KneeN:105,AnkleN:-37,HipF:-67.3,KneeF:105.3,AnkleF:-38,Lumbar:28,Mid:12,Head:-19,ShoulderN:-99,ShoulderF:-91,ElbowN:-13}],
 ['Crawl',{Lumbar:52,Mid:32.7,Chest:5,Neck:-27,Head:-30,HipN:-8,KneeN:134,AnkleN:-8,HipF:-7.935,KneeF:128.935,AnkleF:0,ClavicleN:-8.33,ShoulderN:-61.86,ElbowN:-15.08,ShoulderF:-83.7,ElbowF:-34.095,WristN:-11,WristF:-12}],
 ['Kick',{HipN:-93,KneeN:4,AnkleN:24,HipF:1,KneeF:6,AnkleF:-7,Lumbar:-14,Mid:-9,Head:17,ShoulderN:54,ElbowN:-32,ShoulderF:-54,ElbowF:-66}],
 ['Ledge hang',{ShoulderN:-178,ShoulderF:-169,ElbowN:-8,ElbowF:-7,WristN:53,WristF:42,HipN:-24,KneeN:47,AnkleN:4,HipF:8,KneeF:18,Head:-25}],
 ['Extreme reach',{Lumbar:24,Mid:8,Head:-36,ShoulderN:-164,ShoulderF:-151,ElbowF:-18,HipN:-26,KneeN:32,AnkleN:-6,HipF:26,KneeF:5,AnkleF:14,BallF:-29}]
];
export function preset(i,alt=false){
 const p=neutral(),spec=studies[i];
 for(const [id,v] of Object.entries(spec[1]))setAngle(p,id,v);
 p.options={...spec[2]};if(i===39)p.y=-152;
 return p;
}
const reuse=(i,name=v5[i][0],extra={},opts={})=>[name,{...v5[i][1],...extra},opts];
export const studies=[
 reuse(0),['Relaxed',{HipN:-12,KneeN:18,AnkleN:-6,ElbowN:-23,ShoulderN:11,Neck:7,Mid:-4,ShoulderF:-15}],
 ['Forward shift',{HipN:-12,KneeN:3,AnkleN:9,HipF:-11,AnkleF:11,Mid:8,ElbowN:-30,ShoulderN:17}],
 ['Backward shift',{HipN:12,AnkleN:-12,HipF:12,AnkleF:-12,Mid:-5,ElbowN:-18,ShoulderF:-36}],
 reuse(8,'Single-leg balance'),['On toes',{AnkleN:27,AnkleF:27,BallN:-26,BallF:-26,ShoulderN:16,ShoulderF:-30,Mid:5}],
 ['On heels',{AnkleN:-18,AnkleF:-18,ShoulderN:-42,ElbowN:-24,ShoulderF:-59,Mid:-6}],
 ['Wide stance',{HipN:-33,KneeN:10,AnkleN:23,HipF:23,KneeF:8,AnkleF:-31,ShoulderN:29,ShoulderF:-47}],
 reuse(1,'Horizontal arms',{ShoulderF:-93,ElbowN:-3}),reuse(2,'Overhead',{ShoulderN:-150,ShoulderF:-141,ElbowN:-6,Head:-18}),
 ['Folded arms',{ShoulderN:-42,ElbowN:-136,ShoulderF:-65,ElbowF:-148,Head:-7,WristN:-28}],
 reuse(3,'Elbow flexion',{ElbowN:-153,ShoulderN:15}),reuse(4),['Backward reach',{ShoulderN:73,ShoulderF:-33,ElbowF:-22,Chest:-9,Head:12}],
 reuse(11,'Reach down',{HipN:-93,KneeN:130,AnkleN:-37,HipF:-93,KneeF:130,AnkleF:-37,ShoulderN:-75,ElbowN:-3,ShoulderF:-95}),
 ['Hands on hips',{ShoulderN:49,ElbowN:-101,WristN:32,ShoulderF:41,ElbowF:-88,Head:-9}],
 ['Shrug',{ShoulderN:-10,ElbowN:-86,ShoulderF:-35,ElbowF:-91,Head:9},{shrugN:34,shrugF:27}],
 ['Shoulder elevation',{ShoulderN:-174,ShoulderF:-126,Neck:-17,ElbowF:-19},{shrugN:16}],
 reuse(11),reuse(12),['Compressed',{HipN:-26,KneeN:51,AnkleN:-25,HipF:-26,KneeF:51,AnkleF:-25,Mid:12,Neck:16,ElbowN:-71},{squash:1}],
 ['Extended',{ShoulderN:-146,ShoulderF:-164,Chest:-8,Neck:-12,AnkleN:15,AnkleF:15},{squash:-1}],
 ['C-curve',{Pelvis:-25,Lumbar:18,Mid:27,Chest:23,Head:18,HipN:17,HipF:25,KneeN:12,AnkleN:-4,ElbowN:-47}],
 ['S-curve',{Pelvis:22,Lumbar:-31,Mid:-18,Chest:35,Neck:21,Head:-18,HipN:-22,HipF:-22,ElbowN:-18,ShoulderF:-53}],
 reuse(15,'Shallow crouch',{HipN:-33,KneeN:55,AnkleN:-22,HipF:-33,KneeF:55,AnkleF:-22,Lumbar:13}),
 reuse(5),reuse(5,'Full squat',{HipN:-96,KneeN:152,AnkleN:-56,HipF:-96,KneeF:152,AnkleF:-56,Mid:15,ElbowN:-8},{squash:.6}),
 reuse(6,'Seated',{ElbowN:-77,ShoulderN:-22},{seat:1}),reuse(7),reuse(9,'High knee',{FrontPanel:0,ShoulderN:26,ElbowN:-23}),reuse(10,'Forward extension',{HipF:-78}),['Backward extension',{HipF:57,KneeF:14,AnkleF:-21,Mid:23,ElbowN:-34,ShoulderN:-45,ShoulderF:55}],
 reuse(14,'Contact'),['Passing',{...v5[14][2],KneeF:85,AnkleF:-24}],['Running extension',{HipN:-61,KneeN:23,AnkleN:25,HipF:47,KneeF:29,AnkleF:-32,Mid:14,Head:-9,ShoulderN:59,ElbowN:-75,ShoulderF:-72,ElbowF:-58}],
 reuse(15,'Anticipation'),['Landing',v5[15][2]],reuse(16,'Crawl',{}, {shoulder:0}),reuse(17),reuse(18,'Ledge hang',{ShoulderN:-146,ShoulderF:-134,ElbowN:-5,ElbowF:-6})
];
// Coordinated profile acting directions, adjustable after applying a preset.
export const expressions=[
 ['Neutral',0,0,0,0,0,0,0,0,0,0,0],
 ['Happy',-8,-5,29,2,0,1,7,4,1,1,5],
 ['Confident',9,2,31,3,-2,.78,0,1,.3,-7,5],
 ['Curious',-12,-6,0,5,-2,.2,4,1,.35,0,-3],
 ['Suspicious',12,6,59,-5,1,-.36,0,0,0,7,-5],
 ['Confused',-13,-4,20,-5,2,-.57,4,2,.3,-2,7],
 ['Worried',-14,3,4,2,-4,-.8,3,2,.15,8,4],
 ['Frightened',-6,-9,0,4,1,-.9,13,9,.1,10,10],
 ['Angry',14,8,37,4,2,-1,6,4,.89,-10,-9],
 ['Exhausted',-9,4,73,0,3,-.2,5,7,.3,10,11],
 ['Determined',14,6,26,5,-2,-.4,0,-2,.4,-8,-5],
 ['Surprised',0,-9,0,0,-1,0,14,10,.5,6,11],
 ['Mischievous',13,3,50,-4,2,1,3,1,.9,-11,6]
];
export function express(p,i){
 const [,Brow,brow,Lid,lookX,lookY,smile,gap,Jaw,cheek,Mustache,Goatee]=expressions[i];
 Object.assign(p.angles,{Brow,Lid,Jaw,Mustache,Goatee});
 Object.assign(p.options??={},{brow,lookX,lookY,smile,gap,cheek,expression:i});
}
