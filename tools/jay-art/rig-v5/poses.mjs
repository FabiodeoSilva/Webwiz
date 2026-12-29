import {neutral,solve,setAngle,sides} from './rig.mjs';
// Rotation keys for static deformation checks. Degrees in parent space.
export const studies=[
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
 for(const [id,v] of Object.entries((alt&&spec[2])||spec[1]))setAngle(p,id,v);
 if(i===18)p.y=-152;
 return p;
}
