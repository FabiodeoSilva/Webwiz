// No uploads or texture requests. Only bone origins enter the motion cache.
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';
import {AnimationMixer,LoadingManager,LoopOnce,Texture,TextureLoader} from 'three';
import {unzipSync} from 'three/addons/libs/fflate.module.js';
export const names=['Hips','Spine','Spine1','Spine2','Neck','Head',...['Left','Right'].flatMap(s=>['Shoulder','Arm','ForeArm','Hand','UpLeg','Leg','Foot','ToeBase'].map(x=>s+x))];
export const links=[['Hips','Spine','Spine1','Spine2','Neck','Head'],...['Left','Right'].flatMap(s=>[['Spine2',s+'Shoulder',s+'Arm',s+'ForeArm',s+'Hand'],['Hips',s+'UpLeg',s+'Leg',s+'Foot',s+'ToeBase']])];
export const key=n=>n.replace(/.*[|:]/,'').replace(/[^a-z0-9]/gi,'').replace(/^mixamorig\d*/i,'').toLowerCase();
// Some 7.7 exporters leave 177 bytes after the root terminator. Three expects
// at most 176. Locate the terminator from absolute top-level record offsets,
// then bound only the in-memory reader. Never modify the supplied file.
function bounded(bytes){
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 let end=bytes.byteLength;
 if(end>27&&d.getUint32(0)===0x4b617964){
  const wide=d.getUint32(23,true)>=7500,stride=wide?25:13;
  let i=27;
  while(i+stride<=end){
   const next=wide?Number(d.getBigUint64(i,true)):d.getUint32(i,true);
   if(!next){end=Math.min(end,i+stride+160);break}
   if(next<i+stride||next>end)throw Error('Invalid FBX record length');
   i=next;
  }
 }
 return bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+end);
}
export function readFBX(bytes,name,pack){
 if(bytes.length>64*1024*1024)throw Error('FBX exceeds 64 MiB');
 const manager=new LoadingManager();
 const blank=new TextureLoader(manager);blank.load=()=>new Texture();manager.addHandler(/.*/,blank);
 const root=new FBXLoader(manager).parse(bounded(bytes),'');
 try{
  const bones=new Map();root.traverse(o=>{if(o.isBone)bones.set(key(o.name),o)});
  const order=names.map(n=>bones.get(key(n)));
  const missing=names.filter((n,i)=>!order[i]);if(missing.length)throw Error('Missing joints: '+missing.join(', '));
  const animations=root.animations.filter(c=>c.duration>0);
  return (animations.length?animations:[null]).map((clip,index)=>{
   const mix=new AnimationMixer(root);
   let start=0,end=0;
   if(clip){
    const action=mix.clipAction(clip);action.setLoop(LoopOnce,1);action.clampWhenFinished=true;action.play();
    start=Math.min(...clip.tracks.map(t=>t.times[0]));end=clip.duration;
   }
   const duration=end-start;
   if(!Number.isFinite(duration)||duration>120||duration<0)throw Error('Clip must be at most 120 seconds');
   const fps=clip&&clip.tracks.some(t=>t.times.length>2&&(t.times.at(-1)-t.times[0])/(t.times.length-1)<.025)?60:30;
   const count=Math.max(1,Math.round(duration*fps)+1),frames=[];
   for(let i=0;i<count;i++){
    if(clip)mix.setTime(start+duration*i/Math.max(count-1,1));
    root.updateMatrixWorld(true);
    const frame=order.flatMap(o=>o.matrixWorld.elements.slice(12,15));
    if(!frame.every(Number.isFinite))throw Error('Invalid transform');
    frames.push(frame);
   }
   mix.stopAllAction();mix.uncacheRoot(root);
   return {name:name.replace(/\.fbx$/i,'')+(animations.length>1?' · '+(index+1):''),pack,duration,fps,frames};
  });
 }finally{root.traverse(o=>{o.geometry?.dispose();for(const m of [].concat(o.material||[]))m.dispose()})}
}
export function unpack(bytes,file){
 if(!/\.zip$/i.test(file))return [[file,bytes]];
 let size=0,count=0;
 return Object.entries(unzipSync(bytes,{filter:e=>{
  if(!/\.fbx$/i.test(e.name)||/(^|\/)(__MACOSX|\._)/.test(e.name))return false;
  if((size+=e.originalSize)>200*1024*1024||++count>250)throw Error('Archive exceeds 200 MiB or 250 clips');
  return true;
 }})).map(([path,data])=>[path.split('/').at(-1),data]);
}
export function at(clip,i){
 const v=clip.frames[i];return Object.fromEntries(names.map((n,k)=>[n,v.slice(k*3,k*3+3)]));
}
