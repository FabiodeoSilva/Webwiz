const $=id=>document.getElementById(id),stage=$('stage'),skin=mount($('art'),artwork,look.parsePath);
const movement=motion.makeMovement(skeleton.makeRig(clips)),rest=driver.jayRest(movement);
const actor=look.createJayLook(document.createElement('div'),look.readJayArt(window,artwork),rest);
actor.draw(rest,1,'idle',0);
$('legacy').setAttribute('href',actor.el.toDataURL());
$('original').setAttribute('href','data:image/svg+xml;charset=utf-8,'+encodeURIComponent(artwork));
const old=skeleton.JOINTS.map((id,i)=>({id,parent:clips.bones[i].parent,at:[264+rest[id][2]/driver.JAY_M_PER_PX/unit,1170-rest[id][1]/driver.JAY_M_PER_PX/unit]}));
const on=id=>$(id).checked, toggle=(key,name,state=false)=>'<label><input id="'+key+'" type="checkbox" '+(state?'checked':'')+'>'+name+'</label>';
$('switches').innerHTML=[['rig','Fitted skeleton',true],['prior','28-joint reference'],['labels','Joint names'],['limits','Joint limits'],['dots','Vertices'],['curves','Bézier handles'],['weights','Selected weights'],['check','Outline crossings'],['grid','Grid'],['baseline','Floor',true],['com','Mass estimate'],['support','Support interval'],['collision','Collision markers'],['ruler','Measure distance'],['shadow','Depth shading',true]].map(a=>toggle(...a)).join('');
const layers={'arm-far':'Far arm','leg-far':'Far leg','leg-near':'Near leg','robe-back':'Robe',neck:'Neck',collar:'Collar','arm-near':'Near arm',accessories:'Badge',head:'Head'};
for(const [id,name] of Object.entries(layers)){
 $('isolate').add(new Option(name,id));$('layers').insertAdjacentHTML('beforeend',toggle('v'+id,name,true));
}
studies.forEach(([name],i)=>$('pose').add(new Option(String(i+1).padStart(2,'0')+'　'+name,i)));
let p=neutral(),r=solve(p),selected='ElbowN',mode='ik',drag=null,historyBack=[],ahead=[],line=[],goal=null;
const fmt=n=>n.toFixed(1),msg=s=>$('status').textContent=s;
function tree(id){
 const children=joints.filter(j=>j.parent===id);
 const item='<button data-id="'+id+'">'+id+'</button>';
 return children.length?'<details '+(byId[id].part==='Body'?'open':'')+'><summary>'+id+'</summary><div style="margin-left:8px;border-left:1px solid #ddd">'+item+children.map(j=>tree(j.id)).join('')+'</div></details>':item;
}
$('tree').innerHTML=tree('Root');
for(const el of $('tree').querySelectorAll('button'))el.onclick=()=>{selected=el.dataset.id;render()};
const xy=(x,y)=>new DOMPoint(x,y).matrixTransform(stage.getScreenCTM().inverse());
const pos=e=>{let a=xy(e.clientX,e.clientY);return [a.x,a.y]};
let box=[-480,-90,1414,1400];
function frame(arr){box=arr;stage.setAttribute('viewBox',arr.join(' '))}
function fit(){
 const b=skin.g.getBBox(),w=Math.max(720,b.width+150),h=Math.max(500,b.height+245);
 frame([b.x+(b.width-w)/2,b.y-108,w,h]);
}
function zoom(k,q=[box[0]+box[2]/2,box[1]+box[3]/2]){
 if(box[3]*k<65||box[3]*k>5000)return;
 frame([q[0]+(box[0]-q[0])*k,q[1]+(box[1]-q[1])*k,box[2]*k,box[3]*k]);render();
}
const pathLine=(a,b,c,w=3,d='')=>'<path d="M'+a+'L'+b+'" fill="none" stroke="'+c+'" stroke-width="'+w+'" stroke-dasharray="'+d+'"/>';
const dot=(a,k,fill,stroke='none',id='')=>'<circle cx="'+a[0]+'" cy="'+a[1]+'" r="'+k+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="3" '+(id?'data-j="'+id+'"':'')+'/>';
const txt=(a,str,c,size)=>'<text x="'+a[0]+'" y="'+a[1]+'" font-size="'+size+'" font-family="monospace" fill="'+c+'" stroke="#fffdf5" stroke-width="5" paint-order="stroke">'+str+'</text>';
function displayPoint(id){
 const j=byId[id];
 if(/(Panel|Hem)$/.test(id))return clothPoint(r,j.bind,r[id].at);
 return r[id].at;
}
function overlay(){
 let lines='',marks='',names='',guides='',detail='';
 const z=1/stage.getScreenCTM().a;
 if(on('grid'))for(let i=-3000;i<=3000;i+=100)guides+=pathLine([i,-3000],[i,3000],'#d6d7dd',z*.6)+pathLine([-3000,i],[3000,i],'#d6d7dd',z*.6);
 if(on('baseline')&&r.opts.seat)guides+=pathLine(add(r.Pelvis.at,[-220,43]),add(r.Pelvis.at,[58,43]),'#77778c',8);
 if(on('baseline'))guides+=pathLine([-5000,ground],[5000,ground],'#999795',z*1.4);
 if(on('com')){
  const m=mass(r);marks+=pathLine(m,[m[0],ground],'#ce3380',3,'7 6')+dot(m,15,'white','#ce3380')+dot(m,7,'#ce3380');
 }
 if(on('prior'))for(const j of old){
   if(old[j.parent])lines+=pathLine(old[j.parent].at,j.at,'#ef4935',4,'10 4');
   marks+=dot(j.at,7,'#ff603c','#832535');
 }
 const iso=$('isolate').value;
 const named=[];
 if(on('rig')||$('view').selectedIndex===3)for(const j of joints){
  if(iso&&layers[iso]!==j.part&&!(iso==='head'&&['Face','Hat'].includes(j.part))&&!(['robe-back','collar','neck','accessories'].includes(iso)&&['Body','Cloth'].includes(j.part)))continue;
  const a=displayPoint(j.id),c=j.id===selected?'#dc216e':j.part.startsWith('Far')?'#5a4ccf':j.part==='Cloth'||j.part==='Hat'?'#bd6800':'#00687b';
  if(j.parent&&j.id!=='Balance')lines+=pathLine(displayPoint(j.parent),a,'white',7)+pathLine(displayPoint(j.parent),a,c,4);
  const k=Math.max(5,Math.min(12,z*4.3));
  marks+=dot(a,k,'#fff',c,j.id);
  if(mode==='ik'&&ends.includes(j.id))marks+=dot(a,k*1.95,'transparent',c,j.id);
  if(on('labels')||j.id===selected&&on('limits'))named.push({a,c,id:j.id});
 }
 for(const side of [-1,1]){
  let y=-1e4;
  for(const {a,c,id} of named.filter(n=>((n.id.endsWith('F')||n.a[0]<r.Chest.at[0])?-1:1)===side).sort((a,b)=>a.a[1]-b.a[1])){
   y=Math.max(a[1],y+z*13);const q=[r.Chest.at[0]+side*Math.max(225,z*127),y];
   names+=pathLine(a,q,c,z*.7)+txt([q[0]+(side<0?-id.length*6.5:3)*z,y],id,c,z*10.5);
  }
 }
 if(on('limits')){
  const j=byId[selected],a=displayPoint(selected),ref=(r[j.parent]?.d||0)+angle(joints.find(v=>v.parent===selected)?.delta||[0,1]);
  for(let d=j.min;d<=j.max;d+=3)marks+=pathLine(a,add(a,rotate([87,0],ref+d)),'#df408143',4);
 }
 if(goal)marks+=pathLine(r[goal.id].at,goal.q,'#cc2857',3)+dot(goal.q,13,'none','#cc2857');
 if(on('ruler')&&line.length===2){
   const len=dist(...line);marks+=pathLine(...line,'#dc216e',4)+txt(line[1],fmt(len)+' u / '+fmt(len*unit)+' px','#ad1556',12*z);
 }
 if(on('dots')||on('curves')||on('weights'))for(const path of skin.paths){
  if(!skin.g.contains(path.e)||path.e.closest('[style*="display: none"]'))continue;
  let last;
  for(const seg of path.segments){
   const pts=seg.points;if(!pts.length)continue;
   if(pts.length===3&&on('curves'))detail+=pathLine(last,pts[0].xy,'#bb3479',z)+pathLine(pts[1].xy,pts[2].xy,'#bb3479',z);
   for(const t of pts){
    const anchor=t===pts.at(-1),wt=t.influences.find(a=>a[0]===selected)?.[1]||0;
    if(on('weights'))detail+=dot(t.xy,z*(wt?3:1),wt?'hsl('+200*(1-wt)+' 90% 47%)':'#989ca8');
    else if(anchor?on('dots'):on('curves'))detail+=dot(t.xy,z*2,anchor?'#126fc1':'#bb3479');
   }
   last=pts.at(-1).xy;
  }
 }
 $('guides').innerHTML=guides;$('detail').innerHTML=detail;$('bones').innerHTML=lines+marks+names;
}
function render(){
 const residual=constrain(p);r=solve(follow(p));skin.apply(r);
 const view=$('view').selectedIndex,iso=$('isolate').value;
 for(const id of Object.keys(layers)){
   const el=$(id);el.style.display=on('v'+id)&&(!iso||id===iso)?'':'none';
   if(id.endsWith('-far'))el.style.filter=on('shadow')?'brightness(.89)':'none';
 }
 ['art','original','legacy'].forEach((id,i)=>{$(id).style.display=view===i?'':'none';$(id).style.opacity=$('opacity').value/100});
 updateStudio(view,residual);overlay();
 const j=byId[selected],a=p.angles[selected]||0,stats=diagnostic(r);
 $('current').textContent=selected;$('degrees').textContent=fmt(a)+'°';$('bounds').textContent=j.min+'° … '+j.max+'°';
 Object.assign($('angle'),{min:j.min,max:j.max,value:a,disabled:j.max===j.min});
 $('coords').textContent='x '+fmt(displayPoint(selected)[0])+'   y '+fmt(displayPoint(selected)[1])+'   L '+fmt(j.parent?j.length:0);
 $('pivot').hidden=!selected.startsWith('Ankle');
 $('hint').textContent=on('weights')?'Red = full influence · blue = low · grey = unbound to selection.':mode==='ik'?'Drag wrist or ankle rings. Use slider for local rotation.':mode==='fk'?'Drag a joint around its parent or rotate the selection with the slider.':'Drag to pan. Scroll to zoom.';
 $('report').textContent='Length drift  '+stats.drift.toFixed(4)+' u\nFloor gap     '+(iso||view!==0?'—':fmt(ground-skin.floor())+' u')+'\nArm / leg Δ   '+fmt(stats.armDelta)+' / '+fmt(stats.legDelta)+' u\nCrossings     '+stats.hits.length+'\n'+stats.hits.join('\n');
 if(on('check')){
  const hits=contours(skin.g);
  $('report').textContent+='\nOutline hits  '+hits.length+'\n'+hits.join('\n');
 }
 $('caption').textContent=$('pose').selectedOptions[0].text+'   /   '+$('view').value;
 $('measure').textContent=joints.length+' controls   ·   '+skin.paths.length+' bound paths';
 for(const el of $('tree').querySelectorAll('button'))el.classList.toggle('on',el.dataset.id===selected);
}
function snapshot(){return {p:structuredClone(p),index:$('pose').selectedIndex,alt:on('alt')}}
function remember(){historyBack.push(snapshot());if(historyBack.length>100)historyBack.shift();ahead=[]}
function snap(){skin.apply(solve(follow(p)));p.y+=ground-skin.floor()}
function show(i,alt=false){
 $('pose').selectedIndex=i;$('alt').disabled=!studies[i][2];$('alt').checked=alt&&!!studies[i][2];
 $('view').selectedIndex=0;$('isolate').value='';goal=null;line=[];
 for(const id of Object.keys(layers)){$('v'+id).checked=true;$(id).style.display=''}
 p=preset(i,alt);if([1,7,18,19,22,23].includes(i))plantPair(p);if(i!==39)snap();skin.apply(solve(p));fit();render();
}
function rotateSelected(a){
 if(selected.startsWith('Ankle')&&$('pivot').value!=='Ankle')pivotFoot(p,selected.at(-1),$('pivot').value,a);
 else setAngle(p,selected,a);
}
for(const key of ['ik','fk','pan'])$(key).onclick=()=>{
 mode=key;for(const id of ['ik','fk','pan'])$(id).classList.toggle('on',id===mode);render();
};
stage.onpointerdown=e=>{
 stage.setPointerCapture(e.pointerId);
 const id=e.target.dataset.j,q=pos(e),type=on('ruler')?'line':!id||mode==='pan'?'pan':id==='Root'||id==='Balance'||id==='Pelvis'&&mode==='ik'?'root':mode==='ik'&&ends.includes(id)?'ik':'rotate';
 if(id&&type!=='pan'&&type!=='line'){selected=id;remember()}
 drag={q,id,type,p:structuredClone(p),box,k:stage.getScreenCTM().a,x:e.clientX,y:e.clientY};
 if(type==='line')line=[q,q];render();
};
stage.onpointermove=e=>{
 if(!drag)return;
 const d=drag,q=pos(e);
 if(d.type==='pan'){frame([d.box[0]-(e.clientX-d.x)/d.k,d.box[1]-(e.clientY-d.y)/d.k,...d.box.slice(2)]);render();return}
 if(d.type==='line')line[1]=q;
 if(d.type==='root'){p.x=d.p.x+q[0]-d.q[0];p.y=d.p.y+q[1]-d.q[1]}
 if(d.type==='ik'){if(p.pins?.[d.id])p.pins[d.id].at=q;goal={id:d.id,q};msg('IK residual '+fmt(ik(p,d.id,q))+' u')}
 if(d.type==='rotate'){
  if(dist(q,d.q)<2)return;
  selected=byId[d.id].parent||d.id;
  const o=solve(d.p)[selected].at;
  p=structuredClone(d.p);rotateSelected((p.angles[selected]||0)+wrap(angle(sub(q,o))-angle(sub(d.q,o))));
 }
 render();
};
stage.onpointerup=stage.onpointercancel=()=>{drag=null;goal=null;render()};
stage.onwheel=e=>{e.preventDefault();zoom(e.deltaY>0?1.15:1/1.15,pos(e))};
$('angle').onpointerdown=remember;$('angle').onkeydown=remember;
$('angle').oninput=()=>{rotateSelected(+$('angle').value);render()};
for(const el of document.querySelectorAll('#switches input,#layers input,#isolate,#opacity,#view'))el.oninput=render;
$('view').oninput=()=>{
 if([1,2].includes($('view').selectedIndex)){
  remember();p=neutral();$('pose').selectedIndex=0;$('alt').checked=false;$('alt').disabled=true;
  $('isolate').value='';frame([-220,-90,900,1400]);msg('Reference artwork is fixed at rest. The pose controls move the fitted overlay.');
 }
 render();
};
$('fit').onclick=()=>{fit();render()};$('minus').onclick=()=>zoom(1.25);$('plus').onclick=()=>zoom(.8);
$('snap').onclick=()=>{remember();snap();render()};
$('clear').onclick=()=>{$('view').selectedIndex=0;for(const el of $('switches').querySelectorAll('input'))el.checked=el.id==='shadow';$('opacity').value=100;render()};
$('pose').onchange=$('alt').onchange=()=>{remember();show($('pose').selectedIndex,on('alt'))};
$('next').onclick=()=>{remember();show(($('pose').selectedIndex+1)%studies.length)};
$('prev').onclick=()=>{remember();show(($('pose').selectedIndex+studies.length-1)%studies.length)};
$('reset').onclick=()=>{remember();show(0)};
function recall(from,to){if(from.length){to.push(snapshot());const saved=from.pop();p=saved.p;$('pose').selectedIndex=saved.index;$('alt').disabled=!studies[saved.index][2];$('alt').checked=saved.alt;skin.apply(solve(p));fit();render()}}
$('undo').onclick=()=>recall(historyBack,ahead);$('redo').onclick=()=>recall(ahead,historyBack);
function restore(data){
 const v=JSON.parse(data);if(!v||![v.x,v.y].every(Number.isFinite)||!v.angles)throw Error('Invalid pose');
 const fresh=neutral();loadExtras(fresh,v);fresh.x=v.x;fresh.y=v.y;
 for(const j of joints)setAngle(fresh,j.id,v.angles[j.id]);
 remember();p=fresh;skin.apply(solve(p));fit();render();msg('Pose loaded');
}
$('save').onclick=()=>{try{localStorage.jayRig6=JSON.stringify(p);msg('Saved locally')}catch{msg('Local storage unavailable. Export a JSON pose.')}};
$('load').onclick=()=>{try{restore(localStorage.jayRig6)}catch{msg('No local pose available')}};
$('exporter').onclick=()=>{const a=document.createElement('a');a.href='data:application/json,'+encodeURIComponent(JSON.stringify(p,null,2));a.download='Jay-pose.json';a.click()};
$('importer').onclick=()=>$('file').click();
$('file').onchange=async()=>{try{restore(await $('file').files[0].text())}catch{msg('Invalid pose file')}$('file').value=''};
window.studio={show,render,skin,old,rest,joints,contours,frame,retarget,solve,diagnostic,get pose(){return p},get rig(){return r},movement};
