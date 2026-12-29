// All bind points in Jay's local SVG coordinates, before translate(26 0).
export const rad=Math.PI/180, ground=1166, unit=220/1143;
export const add=(a,b)=>[a[0]+b[0],a[1]+b[1]], sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
export const mul=(a,k)=>[a[0]*k,a[1]*k], dist=(a,b)=>Math.hypot(...sub(a,b));
export const rotate=([x,y],d)=>[x*Math.cos(d*rad)-y*Math.sin(d*rad),x*Math.sin(d*rad)+y*Math.cos(d*rad)];
export const clamp=(x,a,b)=>Math.min(b,Math.max(a,x)), angle=v=>Math.atan2(v[1],v[0])/rad;
export const wrap=x=>((x+180)%360+360)%360-180;
export const joints=[], byId={}, sides=['N','F'];
function joint(id,parent,x,y,min=0,max=0,part='Body'){
 const bind=[x,y],delta=parent?sub(bind,byId[parent].bind):bind;
 const j={id,parent,bind,delta,min,max,part,length:Math.hypot(...delta)};
 joints.push(j);byId[id]=j;
}
joint('Root',null,227,ground);
joint('Balance','Root',227,743);
joint('Pelvis','Balance',227,821,-28,28);
joint('Lumbar','Pelvis',226,715,-32,52);
joint('Mid','Lumbar',224,602,-28,42);
joint('Chest','Mid',222,495,-28,40);
joint('Neck','Chest',222,409,-36,32);
joint('Head','Neck',222,377,-48,40,'Face');
joint('Skull','Head',237,282,0,0,'Face');
joint('Jaw','Head',259,341,-3,11,'Face');
joint('Brow','Head',281,251,-14,14,'Face');
joint('Lid','Head',290,279,-5,85,'Face');
joint('Hair','Head',211,277,-11,11,'Face');
joint('Mustache','Jaw',299,338,-12,12,'Face');
joint('Goatee','Jaw',283,375,-16,16,'Face');
joint('Brim','Head',211,235,-12,12,'Hat');
joint('Crown','Brim',205,180,-10,10,'Hat');
joint('Tip','Crown',145,98,-26,26,'Hat');
joint('HatEnd','Tip',53,78,0,0,'Hat');
joint('Collar','Chest',222,440,-8,8,'Cloth');
joint('Cord','Chest',289,510,-40,35,'Cloth');
joint('Badge','Cord',318,580,-26,26,'Cloth');
joint('BackPanel','Lumbar',169,696,-14,28,'Cloth');
joint('FrontPanel','Lumbar',279,696,-32,15,'Cloth');
joint('BackHem','BackPanel',126,884,-12,12,'Cloth');
joint('FrontHem','FrontPanel',317,871,-12,12,'Cloth');
for(const s of sides){
 const a=s==='N'?0:34, b=s==='N'?0:44, arm=s==='N'?'Near arm':'Far arm',leg=s==='N'?'Near leg':'Far leg';
 joint('Scapula'+s,'Chest',203+a,512,-26,26,arm);
 joint('Clavicle'+s,'Scapula'+s,222+a,482,-25,25,arm);
 joint('Shoulder'+s,'Clavicle'+s,205+a,497,-202,73,arm);
 joint('Elbow'+s,'Shoulder'+s,212+a,626,-153,0,arm);
 joint('Wrist'+s,'Elbow'+s,231+a,760,-72,62,arm);
 joint('Palm'+s,'Wrist'+s,232+a,809,-18,18,arm);
 joint('Fingers'+s,'Palm'+s,228+a,836,-39,34,arm);
 joint('Thumb'+s,'Palm'+s,249+a,809,-22,22,arm);
 joint('Sleeve'+s,'Shoulder'+s,203+a,552,-8,8,arm);
 joint('Cuff'+s,'Elbow'+s,215+a,718,-14,14,arm);
 joint('Hip'+s,'Pelvis',205+b,821,-135,62,leg);
 joint('Knee'+s,'Hip'+s,205+b,955,0,152,leg);
 joint('Ankle'+s,'Knee'+s,205+b,1098,-66,60,leg);
 joint('Arch'+s,'Ankle'+s,225+b,1141,-16,16,leg);
 joint('Heel'+s,'Ankle'+s,184+b,1166,-15,15,leg);
 joint('Ball'+s,'Ankle'+s,266+b,1166,-32,42,leg);
 joint('Toe'+s,'Ball'+s,323+b,1153,-14,14,leg);
 joint('Slipper'+s,'Ankle'+s,261+b,1126,-8,8,leg);
}
export const neutral=()=>({x:0,y:0,angles:{}});
export function setAngle(p,id,a){
 const j=byId[id];if(j&&Number.isFinite(a))p.angles[id]=clamp(a,j.min,j.max);
}
export function solve(p){
 const out={},option=p.options||{},gain=(option.correct??1),A=p.angles;
 const nudge={};
 for(const s of sides){
  const lift=-(A['Shoulder'+s]||0),u=clamp((lift-28)/126,0,1),f=u*u*(3-2*u);
  const roll=gain*(option.shoulder??1);
  nudge['Scapula'+s]=mul([Math.sin(lift*rad)*19,-28*f],roll);
  nudge['Scapula'+s][1]-=option['shrug'+s]||0;
  nudge['Scapula'+s][0]+=option['reach'+s]||0;
 }
 const flex=option.squash||0;
 nudge.Mid=[0,flex*15];nudge.Chest=[0,flex*13];nudge.Neck=[0,flex*6];
 for(const j of joints){
  const base=out[j.parent], at=base?add(base.at,rotate(nudge[j.id]?add(j.delta,nudge[j.id]):j.delta,base.d)):add(j.bind,[p.x,p.y]);
  const d=(base?.d||0)+clamp(p.angles[j.id]||0,j.min,j.max);
  out[j.id]={at,d,c:Math.cos(d*rad),s:Math.sin(d*rad)};
 }
 Object.defineProperty(out,'opts',{value:option});
 return out;
}
export function transform(r,id,point){
 const a=r[id],b=byId[id].bind,x=point[0]-b[0],y=point[1]-b[1];
 return [a.at[0]+x*a.c-y*a.s,a.at[1]+x*a.s+y*a.c];
}
// Ankle, ball and heel rotation keep the selected material pivot stationary.
export function pivotFoot(p,s,pivot,degrees){
 const key=pivot+s, old=solve(p)[key].at;
 setAngle(p,'Ankle'+s,degrees);
 const ankle='Ankle'+s,d=solve(p)[ankle].d;
 const target=add(solve(p)[ankle].at,sub(old,solve(p)[key].at));
 ik(p,ankle,target);setAngle(p,ankle,d-solve(p)['Knee'+s].d);
 return dist(old,solve(p)[key].at);
}
export const ends=['WristN','WristF','AnkleN','AnkleF'];
export function ik(p,id,target){
 const arm=id.startsWith('Wrist'), s=id.slice(-1);
 const A=(arm?'Shoulder':'Hip')+s,B=(arm?'Elbow':'Knee')+s;
 for(let i=0;i<(arm?14:1);i++){
 const r=solve(p),v=sub(target,r[A].at), a=byId[B], b=byId[id];
 const D=clamp(Math.hypot(...v),Math.abs(a.length-b.length)+.001,a.length+b.length);
 const phi=Math.acos(clamp((D*D-a.length*a.length-b.length*b.length)/(2*a.length*b.length),-1,1))/rad;
 const bend=angle(b.delta)-angle(a.delta);
 setAngle(p,B,(arm?-1:1)*phi-bend);
 const chain=add(a.delta,rotate(b.delta,p.angles[B]));
 const rot=wrap(angle(v)-angle(chain)-r[byId[A].parent].d);
 setAngle(p,A,arm&&rot>135?rot-360:rot);
 if(dist(solve(p)[id].at,target)<1e-7)break;
 }
 return dist(solve(p)[id].at,target);
}
export function mass(r){
 let p=[0,0];
 const weigh=(a,b,w)=>p=add(p,mul(add(r[a].at,r[b].at),w*.5));
 weigh('Pelvis','Chest',.39);weigh('Head','Skull',.19);
 for(const s of sides){
  weigh('Hip'+s,'Knee'+s,.09);weigh('Knee'+s,'Ankle'+s,.045);
  weigh('Heel'+s,'Toe'+s,.025);weigh('Shoulder'+s,'Elbow'+s,.028);weigh('Elbow'+s,'Palm'+s,.022);
 }
 return p;
}
// Relative segment angles transfer movement, never human joint positions.
export function retarget(source,rest){
 const p=neutral();
 const dir=(f,a,b)=>angle([f[b][2]-f[a][2],f[a][1]-f[b][1]]);
 const copy=(id,a,b)=>{
  const r=solve(p);
  setAngle(p,id,wrap(dir(source,a,b)-dir(rest,a,b)-r[byId[id].parent].d));
 };
 copy('Lumbar','pelvis','spine_02');copy('Chest','spine_02','neck_01');copy('Head','neck_01','head_leaf');
 for(const s of sides){
  const k=s==='N'?'_l':'_r';
  for(const [id,a,b] of [['Shoulder','upperarm','lowerarm'],['Elbow','lowerarm','hand'],['Wrist','hand','middle_01'],['Hip','thigh','calf'],['Knee','calf','foot'],['Ankle','foot','ball'],['Ball','ball','ball_leaf']])copy(id+s,a+k,b+k);
 }
 return p;
}
export function diagnostic(r){
 let drift=0;
 for(const j of joints)if(j.parent&&!/^(Scapula|Mid$|Chest$|Neck$)/.test(j.id))drift=Math.max(drift,Math.abs(dist(r[j.parent].at,r[j.id].at)-j.length));
 const seg=[];
 for(const s of sides)for(const [a,b] of [['Shoulder','Elbow'],['Elbow','Wrist'],['Hip','Knee'],['Knee','Ankle']])seg.push([a+s,b+s]);
 const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 const hits=[];
 for(let i=0;i<seg.length;i++)for(let j=i+1;j<seg.length;j++){
  const [a,b,c,d]=[...seg[i],...seg[j]].map(n=>r[n].at);
  if(cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0)hits.push(seg[i][0]+' × '+seg[j][0]);
 }
 const length=(name,s)=>dist(r[byId[name+s].parent].at,r[name+s].at);
 const diff=names=>Math.max(...names.map(n=>Math.abs(length(n,'N')-length(n,'F'))));
 return {drift,hits,mass:mass(r),armDelta:diff(['Elbow','Wrist','Palm']),legDelta:diff(['Knee','Ankle','Ball','Toe'])};
}
// Pins store end position and global orientation. An unreachable target stays visible.
export function constrain(p){
 let worst=0;
 for(const id of ends){
  const pin=p.pins?.[id];if(!pin)continue;
  const res=ik(p,id,pin.at),parent=byId[id].parent;
  setAngle(p,id,pin.d-solve(p)[parent].d);
  const pose=solve(p);
  worst=Math.max(worst,res,dist(transform(pose,id,add(byId[id].bind,[0,68])),add(pin.at,rotate([0,68],pin.d))));
 }
 return worst;
}
// Fixed-step response sampled at a chosen time, with no previous-frame state.
export function follow(p){
 const o=p.options||{},k=o.stiffness??16,d=o.damping??6;
 if(!o.secondary)return p;
 let x=0,v=0;
 for(let i=0;i<Math.round((o.time??.35)*120);i++){
  v+=(k*(1-x)-d*v)/120;x+=v/120;
 }
 const q={...p,angles:{...p.angles}},r=solve(p);
 for(const [id,w] of Object.entries({Tip:.35,Crown:.12,Brim:.06,Hair:.16,Collar:.07,Cord:.76,Badge:.22,Mustache:.12,Goatee:.29,BackHem:.17,FrontHem:.2,CuffN:.1,CuffF:.1})){
  setAngle(q,id,(p.angles[id]||0)-Math.sin(r[id].d*rad)*w*57*x*(o.gravity??1));
 }
 return q;
}
// Match sole heights without changing either shoe's orientation.
export function plantPair(p){
 const r=solve(p);
 const y=Math.min(r.AnkleN.at[1],r.AnkleF.at[1]);
 for(const id of ['AnkleN','AnkleF']){
  const a=r[id];
  if(a.at[1]-y>.001){
   ik(p,id,[a.at[0],y]);setAngle(p,id,a.d-solve(p)[byId[id].parent].d);
  }
 }
}
