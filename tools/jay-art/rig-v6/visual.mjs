// Construction volumes follow the solved joints, including the hidden hips.
function anatomy(r){
 const stroke='#304161',blue='#aad3e0',gold='#f7b865',pink='#ef9879';
 let html='';
 function capsule(a,b,w,h,c){
  const x=r[a].at,y=r[b].at;
  html+='<path d="M'+x+' L'+y+'" stroke="'+stroke+'" stroke-width="'+(w+6)+'" stroke-linecap="round"/><path d="M'+x+' L'+y+'" stroke="'+c+'" stroke-width="'+w+'" stroke-linecap="round"/>';
  if(h)ellipse(b,h,h,0,gold);
 }
 function ellipse(key,w,h,ang,c){
  const a=r[key];html+='<ellipse rx="'+w+'" ry="'+h+'" transform="translate('+a.at+') rotate('+(a.d+ang)+')" fill="'+c+'" stroke="'+stroke+'" stroke-width="4"/>';
 }
 function limb(s){
  const col=s==='N'?blue:'#8c9fc0';
  for(const [a,b,w,h] of [['Hip','Knee',58,29],['Knee','Ankle',51,24],['Ankle','Heel',43,0],['Heel','Arch',30,0],['Arch','Ball',30,11],['Ball','Toe',31,0],['Scapula','Clavicle',28,0],['Clavicle','Shoulder',24,23],['Shoulder','Elbow',48,20],['Elbow','Wrist',39,14],['Wrist','Palm',34,22],['Palm','Fingers',37,0],['Palm','Thumb',18,0]])capsule(a+s,b+s,w,h,col);
 }
 limb('F');capsule('Pelvis','Lumbar',127,0,pink);capsule('Lumbar','Mid',132,0,pink);ellipse('Pelvis',85,56,0,gold);
 capsule('Mid','Chest',141,0,blue);capsule('Chest','Head',56,0,pink);
 ellipse('Skull',108,101,0,blue);capsule('Jaw','Goatee',55,0,pink);
 for(const k of ['Mid','Chest'])for(let y=-20;y<=30;y+=25)html+='<path d="M-53 '+y+' q49 28 106 0" transform="translate('+r[k].at+') rotate('+r[k].d+')" stroke="'+stroke+'" fill="none" stroke-width="4"/>';
 limb('N');return html;
}
