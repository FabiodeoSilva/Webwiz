function inspectJay(){
 const {skin,rig:r,diagnostic,pose}=studio;
 const result={drift:diagnostic(r).drift,miss:[],crossings:diagnostic(r).hits,floor:1166-skin.floor(),support:{},width:{},outlines:studio.contours(skin.g)};
 const xy=n=>new DOMPoint(...r[n].at);
 for(const s of ['N','F']){
  const side=s==='N'?'near':'far';
  const legs=document.querySelector('#leg-'+side),arm=document.querySelector('#arm-'+side);
  function fits(n,group){
   const pt=xy(n);
   const shapes=Array.from(group.querySelectorAll('path')).filter(e=>getComputedStyle(e).fill!=='none');
   if(!shapes.some(e=>e.isPointInFill(pt)||e.isPointInStroke(pt)))result.miss.push(n);
  }
  for(const n of ['Shoulder','Elbow','Wrist','Palm','Fingers','Thumb'])fits(n+s,arm);
  for(const n of ['Hip','Knee','Ankle','Heel','Ball','Toe'])fits(n+s,legs);
  for(const [key,e] of [['foot',legs.querySelector('[data-slot^=foot-] path')],['hand',arm.querySelector('[data-slot^=hand-] path')],['leg',legs.querySelector('[data-slot^=leg-] path')]]){
   const b=e.getBBox();result.support[key+s]=+(1166-b.y-b.height).toFixed(2);
  }
  for(const [key,root] of [['arm',arm],['leg',legs]]){const b=root.getBBox();result.width[key+s]=[b.width,b.height]}
 }
 function test(n,id){const pt=xy(n);if(!Array.from(document.querySelectorAll('#'+id+' path')).some(e=>e.isPointInFill(pt)))result.miss.push(n)}
 test('Skull','slot-face-skin');test('Pelvis','robe-back');test('Chest','robe-back');test('Lumbar','robe-back');test('Mid','robe-back');
 const sleeveBounds=Array.from(document.querySelectorAll('#jay [data-slot*="sleeve-"] path')).map(e=>e.getBBox());
 result.sleeveClearance=Math.min(...sleeveBounds.map(b=>1166-b.y-b.height));
 const garment=document.querySelector("#slot-robe-lining path").getBBox();result.hemClearance=1166-garment.y-garment.height;
 result.invalid=skin.paths.filter(path=>/NaN|Infinity/.test(path.e.getAttribute("d"))).length;
 return result;
}
// Run after opening the studio, from neutral with all layers enabled.
function auditJay(count=50){
 const {show,render,studies,skin,solve,pose}=studio;
 const rows=[],random=[],sweeps=[];
 for(let i=0;i<studies.length;i++){
  show(i);rows.push({study:studies[i][0],...inspectJay()});
 }
 let seed=781;
 function choose(a,b){seed=(1664525*seed+1013904223)>>>0;return a+(b-a)*seed/4294967296}
 for(let i=0;i<count;i++){
  show(0);
  for(const side of ['N','F'])for(const [k,low,high] of [['Shoulder',-161,59],['Elbow',-148,0],['Hip',-104,45],['Knee',0,145],['Ankle',-52,52],['Wrist',-32,35]])studio.setAngle(studio.pose,k+side,choose(low,high));
  studio.pose.angles.Lumbar=choose(-18,45);studio.pose.angles.Mid=choose(-16,28);
  studio.snap();render();random.push({angles:studio.pose.angles,...inspectJay()});
 }
 for(const key of ['ElbowN','KneeN','ShoulderN','AnkleN']){
  show(0);let before;
  const j=studio.byId[key];
  for(let a=j.min;a<=j.max;a+=3){
   studio.setAngle(studio.pose,key,a);render();
   const points=skin.paths.flatMap(t=>t.segments.flatMap(z=>z.points.map(v=>v.xy)));
   const jump=before?Math.max(...points.map((q,i)=>studio.dist(q,before[i]))):0;
   const keyPart=key==='ElbowN'||key==='ShoulderN'?'sleeve-near-cloth':key==='KneeN'?'leg-near-skin':'foot-near-base';
   const verts=document.querySelector('#slot-'+keyPart+' path').boundCurves.flatMap(e=>e.points.length?[e.points.at(-1).xy]:[]);
   const area=Math.abs(verts.reduce((s,v,j)=>{const b=verts[(j+1)%verts.length];return s+v[0]*b[1]-v[1]*b[0]},0))*.5;
   const row={key,a,jump,area,intersections:studio.contours(skin.g)};
   sweeps.push(row);before=points;
  }
 }
 show(0);
 const timings=[];
 for(let i=0;i<75;i++){
  studio.pose.angles.ShoulderN=-i;let start=performance.now();render();skin.g.getBBox();timings.push(performance.now()-start);
 }
 show(0);timings.sort((a,b)=>a-b);
 return {rows,random,sweeps,benchmark:{medianMs:timings[37],p95Ms:timings[71]}};
}
