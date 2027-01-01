// Local rotations in degrees. Source transforms and join patches stay intact.
const rad=Math.PI/180, sides=['right','left']
function bind(svg){
 const bones=JSON.parse(svg.dataset.bones),get=id=>svg.querySelector('#'+id)
 const profile=svg.dataset.rig.startsWith('Profile'),back=svg.dataset.rig.startsWith('Back')
 const depth=profile?1:svg.dataset.rig.startsWith('Quarter')?.72:.14
 const rotate=(id,a,x=0,y=0)=>get(id)?.setAttribute('transform','rotate('+[a,x,y].join(' ')+')')
 const rotateBody=a=>{
  rotate('spine',a,288,550)
  for(const id of ['lining',...sides.map(s=>s+'Arm')]){
   let e=get(id)
   if(!e||get('spine').contains(e))continue
   while(e.parentNode!==get('root'))e=e.parentNode
   if(!e.hasAttribute('data-rest'))e.dataset.rest=e.getAttribute('transform')||''
   e.setAttribute('transform','rotate('+a+' 288 550) '+e.dataset.rest)
  }
 }
 function drive(p){
  get('root').setAttribute('transform','translate(0 '+p.y+')')
  rotateBody(p.lean)
  rotate('head',p.head-p.lean,288,312)
  rotate('hatTip',p.tip,290,112)
  for(const s of sides){
   const q=p[s]
   for(const k of ['Arm','Elbow','Hand','Knee','Foot'])rotate(s+k,q[k])
   const thigh=get(s+'Thigh').parentNode
   if(!thigh.hasAttribute('data-rest'))thigh.dataset.rest=thigh.getAttribute('transform')
   thigh.setAttribute('transform',thigh.dataset.rest+' rotate('+q.Hip+')')
  }
 }
 function gait(t,run,style,idle){
  const cycle=t*Math.PI*2,beat=cycle*2
  const y=idle?0:15+style*9+(run?15:0)+(9+style*7)*Math.sin(beat)
  const lean=idle?2*Math.sin(cycle): (run?15:4)*depth+style*3*Math.sin(beat-.7)
  const p={y,lean,head:lean*.35+style*4*Math.sin(beat-1),tip:style*10*Math.sin(beat-1.5)}
  for(const s of sides){
   const b=bones[s].leg,sign=s==='right'?1:-1
   const f=(t+(sign===1?0:.5))%1,u=f*2,swing=u>1
   const wave=Math.cos(cycle)*sign,arc=swing?Math.sin(Math.PI*(u-1))**2:0
   const stride=(run?89:66)*depth
   const forward=stride*(swing?-Math.cos(Math.PI*(u-1)):1-2*u)
   const x=-253*Math.sin(b.a*rad)+forward
   const h=253*Math.cos(b.a*rad)-y-arc*(run?96:54)*(1+.34*style)
   const bend=Math.acos(Math.max(-1,Math.min(1,(x*x+h*h-b.L1*b.L1-b.L2*b.L2)/(2*b.L1*b.L2))))
   const thigh=(-Math.atan2(x,h)-Math.atan2(b.L2*Math.sin(bend),b.L1+b.L2*Math.cos(bend)))/rad
   const Hip=idle?0:thigh-b.a,Knee=idle?0:bend/rad
   const outward=sign*(back?-1:1)
   const Arm=idle?outward*3*Math.sin(cycle):wave*(run?49:29)*depth*(.8+.4*style)+outward*(1-depth)*12
   const Elbow=idle?0:(-depth*(run?69:19)+outward*(1-depth)*15)*(1-.25*wave)
   p[s]={Hip,Knee,Foot:-Hip-Knee+arc*19,Arm,Elbow,Hand:style*7*Math.sin(cycle-.4)*sign}
   // Frontal poses compress depth along the leg instead of bending sideways.
   if(!idle&&depth<.3){
    p[s].Hip=outward*arc*5;p[s].Knee=-outward*arc*8;p[s].Foot=outward*arc*3
    p[s].compression=h/(253*Math.cos(b.a*rad))
   }
  }
  return p
 }
 return {drive:p=>{
  drive(p)
  for(const s of sides)get(s+'Hip').setAttribute('transform','scale(1 '+(p[s].compression||1)+')')
 },gait,get}
}

function fromBridge(frame,view){
 const {angles:a,y}=frame.pose
 const lean=['Pelvis','Lumbar','Mid','Chest'].reduce((n,k)=>n+(a[k]||0),0)
 const scale={Profile:1,Quarter:.72,Front:.16,Back:-.16}[view]
 const p={lean:lean*scale,y:y*253/277,head:(lean+(a.Neck||0)+(a.Head||0))*scale,tip:a.Tip||0}
 for(const side of sides){
  const s=side==='right'?'N':'F',val=k=>(a[k+s]||0)*scale
  p[side]={Hip:val('Hip')+(a.Pelvis||0)*scale,Knee:val('Knee'),Foot:val('Ankle'),Arm:val('Shoulder'),Elbow:val('Elbow'),Hand:val('Wrist')}
  if(Math.abs(scale)<.3){
   const j=frame.joints
   p[side].compression=Math.max(.4,Math.min(1.1,(j['Ankle'+s][1]-j['Hip'+s][1])/277))
  }
 }
 return p
}
