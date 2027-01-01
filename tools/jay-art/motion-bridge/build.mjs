import {build} from 'esbuild';
import {readFileSync as read,writeFileSync as write} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {gzipSync} from 'node:zlib';
import {readFBX} from './source.mjs';
const text=f=>read(f,'utf8');
const personal=process.argv.includes('--private');
const demo=personal?JSON.parse(text('private.json')):readFBX(read('calibration.fbx'),'Rig calibration','Studio sample');
const archive=gzipSync(JSON.stringify(demo)).toString('base64');
const code=text('../../../packages/render/src/jay/look.ts');
const parse=stripTypeScriptTypes(code.slice(code.indexOf('const TOKENS ='),code.indexOf('const f1 =')));
const output=await build({stdin:{resolveDir:process.cwd(),contents:parse+'\n'+text('studio.mjs')},bundle:true,platform:'browser',write:false,minify:true,legalComments:'inline',target:'es2022'});
const lic=text('node_modules/three/LICENSE')+'\n'+text('NOTICES');
const art=text('../../../apps/extension/assets/jay/jay-profile.svg');
const contours={};
for(const view of ['Profile','Front','Quarter','Back'])for(const suit of ['Coat','Shirt']){
 const name=view+'-'+suit;
 contours[name]=text('../contours/Rigs/'+name+'.svg');
}
const contents='const rearArt='+JSON.stringify(text('rear-quarter.svg'))+',performanceArt='+JSON.stringify(text('performance.svg'))+',contourArt='+JSON.stringify(contours)+',artwork='+JSON.stringify(art)+',archive="'+archive+'";\n'+output.outputFiles[0].text;
write(process.argv.find(s=>s.endsWith('.html'))||'Jay-Motion-Bridge.html',text('studio.html').replace('/*CODE*/',()=>contents.replace(/<\/script/gi,'<\\/script')).replace('<!--LICENSE-->',()=>'<!--'+lic+'-->'));

