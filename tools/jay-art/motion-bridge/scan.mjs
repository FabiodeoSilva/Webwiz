import {readFileSync as read,writeFileSync as write} from 'node:fs';
import {basename} from 'node:path';
import {readFBX,unpack} from './source.mjs';
let clips=[],errors=[];
for(const file of process.argv.slice(2)){
 const pack=basename(file).replace(/\.zip$/i,'');
 for(const [name,data] of unpack(read(file),file)){
  if(/^x bot\.fbx$/i.test(name))continue;
  try{clips.push(...readFBX(data,name,pack))}catch(e){errors.push([file,name,e.message])}
 }
}
console.log(clips.length,clips.reduce((n,c)=>n+c.frames.length,0),errors);
write('private.json',JSON.stringify(clips,(k,v)=>typeof v==='number'?Math.round(v*10000)/10000:v));
