// Reduce the private Clip Studio export to the airborne 2D drawing targets.
// Do not copy source landmarks, reference poses, root travel or pack data.
import { readFileSync, writeFileSync } from 'node:fs';
const file=process.argv[2];
if(!file)throw Error('Pass the path to the Quarter / Coat 2D JSON export.');
const clip=JSON.parse(readFileSync(file,'utf8'));
if(clip.schema!=='webwiz.poses.v1'||clip.pack!=='Male Locomotion Pack'||
   clip.name!=='jump'||clip.frames.length!==66||clip.fps!==30||
   clip.art?.view!=='Quarter'||clip.art?.outfit!=='Coat'||clip.settings.travel||
   clip.settings.stylizeJump)throw Error('Expected the 66-frame standing jump in three-quarter, coat, without root travel or stylization.');
const take=clip.frames.slice(22,46).map(({contours:q})=>({
 x:q.x,y:q.y,head:q.head,tilt:q.tilt,effort:q.effort,hand:'relaxed',view:q.view,
 world:0,blink:q.blink,gaze:q.gaze,tip:q.tip,wrapCoat:0,
 legs:q.legs.map(({dx,lift,pitch,flex,pole,upper,fore,wrist,locked})=>
   ({dx,lift,pitch,flex,pole,upper,fore,wrist,locked})),
}));
writeFileSync(new URL('../../../apps/extension/assets/jay/jump-local.json',import.meta.url),JSON.stringify(take));
