// No uploads or texture requests. Cache joint positions and the neutral pose for calibration.
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';
import {Quaternion,Vector3,AnimationMixer,LoadingManager,LoopOnce,Texture,TextureLoader} from 'three';
import {unzipSync} from 'three/addons/libs/fflate.module.js';
export const names=['Hips','Spine','Spine1','Spine2','Neck','Head',...['Left','Right'].flatMap(s=>['Shoulder','Arm','ForeArm','Hand','UpLeg','Leg','Foot','ToeBase'].map(x=>s+x))];
const optional=['HeadTop_End',...['Left','Right'].flatMap(s=>[
 s+'Toe_End',...['Thumb','Index','Middle','Ring','Pinky'].flatMap(d=>[1,2,3,4].map(i=>s+'Hand'+d+i))
])];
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
  const missing=names.filter(n=>!bones.has(key(n)));if(missing.length)throw Error('Missing joints: '+missing.join(', '));
  const markers=names.concat(optional.filter(n=>bones.has(key(n))));
  const nodes=markers.map(n=>bones.get(key(n)));
  const sample=()=>{
   root.updateMatrixWorld(true);
   const v=nodes.flatMap(o=>o.matrixWorld.elements.slice(12,15));
   if(!v.every(Number.isFinite))throw Error('Invalid transform');
   return v;
  };
  const rest=sample();
  // A head origin cannot encode rotation. Transport the rest forward axis
  // using the FBX bone orientation, independent of its local bind axes.
  const head=bones.get('head'),inverse=head.getWorldQuaternion(new Quaternion()).invert();
  const gaze=()=>new Vector3(0,0,1).applyQuaternion(head.getWorldQuaternion(new Quaternion()).multiply(inverse)).toArray();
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
   // Use a modal key interval. Dividing the total duration by the key
   // count underestimates the rate when a channel holds for several frames.
   const rates=new Map();
   if(clip)for(const track of clip.tracks){
    const t=track.times;
    for(let i=1;i<t.length;i++){
     const hz=Math.round(1/(t[i]-t[i-1]));
     if(hz>=23&&hz<=120)rates.set(hz,(rates.get(hz)??0)+1);
    }
   }
   const hz=[...rates].sort((a,b)=>b[1]-a[1])[0]?.[0]??30;
   const nominal=[24,25,30,48,50,60,90,120].find(rate=>Math.abs(rate-hz)<.2)??(hz>40?60:30);
   // Retain the denser sampling grid for subframe keys in 30 Hz clips.
   const dense=clip?.tracks.some(({times:t})=>t.length>2&&(t.at(-1)-t[0])/(t.length-1)<.025);
   const fps=nominal===30&&dense?60:nominal;
   const count=Math.max(1,Math.round(duration*fps)+1),frames=[],forward=[];
   for(let i=0;i<count;i++){
    if(clip)mix.setTime(start+duration*i/Math.max(count-1,1));
    frames.push(sample());forward.push(gaze());
   }
   mix.stopAllAction();mix.uncacheRoot(root);
   return {name:name.replace(/\.fbx$/i,'')+(animations.length>1?' · '+(index+1):''),pack,duration,fps,markers,rest,frames,forward};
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
 const v=i===-1?clip.rest:clip.frames[i];return Object.fromEntries((clip.markers??names).map((n,k)=>[n,v.slice(k*3,k*3+3)]));
}
