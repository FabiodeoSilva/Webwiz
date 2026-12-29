function inspect(){
 const {skin,rig:r,diagnostic,pose}=studio;
 const result={drift:diagnostic(r).drift,miss:[],crossings:diagnostic(r).hits,floor:1166-skin.floor(),support:{},width:{}};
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
 return result;
}

// With the built studio open at rest, run this file in the browser console.
(()=>{
 const {skin,show,old,joints}=studio;
 const measurements=[];
 for(let i=0;i<23;i++){
  const index=i<20?i:i-7,alt=i>=20;
  show(index,alt);
  const row=inspect();
  row.outlines=studio.contours(skin.g);
  Object.assign(row,{index,alt,pose:studio.pose,name:document.querySelector('#pose').selectedOptions[0].text.slice(3)});
  measurements.push(row);
  console.assert(!row.miss.length&&!row.outlines.length&&row.drift<1e-8&&(index===18||Math.abs(row.floor)<.001),row);
 }
 show(0);
 const bindings=skin.paths.map(({id,s,segments})=>({id,s,segments:segments.map(({c,points})=>({c,points:points.map(({xy,...a})=>a)}))}));
 const data={hierarchy:joints,projection:old,measurements,bindings,sourceAudit:skin.audit};
 console.table(measurements.map(({name,floor,drift,miss,outlines})=>({name,floor,drift,miss:miss.length,outlines:outlines.length})));
 return data;
})();
