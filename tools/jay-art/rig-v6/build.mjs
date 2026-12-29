import {readFileSync as read,writeFileSync as write} from 'node:fs';
import {stripTypeScriptTypes as strip} from 'node:module';
const get=f=>read(new URL(f,import.meta.url),'utf8');
const js=get('rig.mjs')+get('poses.mjs')+get('skin.mjs');
const game=name=>strip(get('../../../packages/render/src/jay/'+name+'.ts'));
const modules=['skeleton','motion','walk','driver','look'].map(n=>{
 const src=game(n);
 const names=[...src.matchAll(/^export const (\w+)/gm)].map(m=>m[1]);
 return 'const '+n+'=(()=>{'+src.replace(/^import \{([^}]+)\} from "\.\/(\w+)\.js";/gm,'const {$1}=$2;').replace(/^export const /gm,'const ')+'\nreturn {'+names.join(',')+'}})();';
});
const raw=get('../../../apps/extension/assets/jay/jay-profile.svg');
const clips=get('../../../apps/extension/assets/jay/clips.json');
const data='const artwork='+JSON.stringify(raw).replaceAll('<','\\u003c')+';\nconst clips='+clips+';\n';
const stripModule=x=>x.replace(/^import .*$/gm,'').replace(/^export /gm,'');
const baseline=stripModule(get('../rig-v5/rig.mjs')+get('../rig-v5/skin.mjs'));
const script='const previous=(()=>{'+baseline+';return {mount,solve}})();\n'+modules.join('\n')+'\n'+data+js.replace(/^import .*$/gm,'').replace(/^export /gm,'')+'\n'+stripModule(get('visual.mjs'))+'\n'+get('editor.mjs')+'\n'+get('studio.mjs');
write(process.argv[2]??'Jay-Rig-V6.html',get('lab.html').replace('/*BUNDLE*/',()=>script));
