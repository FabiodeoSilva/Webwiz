"""Build 16 articulated SVG walk poses with secondary deformation from Jay's V7 master."""
from pathlib import Path
from xml.etree import ElementTree as E
from copy import deepcopy
import math,json,re
D=Path(__file__).resolve().parent
V=D/'base'
NS='http://www.w3.org/2000/svg';E.register_namespace('',NS)
def N(x):return '{'+NS+'}'+x
def by(r,id):return next(e for e in r.iter() if e.get('id')==id)
def F(x):return f'{float(x):.2f}'.rstrip('0').rstrip('.') if abs(x)>.005 else '0'
def XY(pt):return ' '.join(F(x) for x in pt)
def add(a,b):return (a[0]+b[0],a[1]+b[1])
def sub(a,b):return (a[0]-b[0],a[1]-b[1])
def mul(a,s):return (a[0]*s,a[1]*s)
def mix(a,b,s):return add(a,mul(sub(b,a),s))
def norm(a):
 l=math.hypot(*a);return (a[0]/l,a[1]/l) if l else (0,0)
def normal(a,b):
 v=norm(sub(b,a));return (-v[1],v[0])
def rot(a,theta):
 t=math.radians(theta);return (a[0]*math.cos(t)-a[1]*math.sin(t),a[0]*math.sin(t)+a[1]*math.cos(t))
def P(d,fill='none',**a):
 props={'d':d,'fill':fill};props.update({k.replace('_','-'):str(v) for k,v in a.items()})
 return E.Element(N('path'),props)
def G(id,children=(),**attrs):
 t=E.Element(N('g'),{'id':id,**attrs});t.extend(children);return t
def dark(c,t=.13):
 if not re.fullmatch('#[0-9a-fA-F]{6}',c or ''):return c
 r,g,b=[int(c[i:i+2],16) for i in (1,3,5)]
 return '#'+''.join(f'{round(v*(1-t)):02x}' for v in (r,g,b))
def clone_dark(r,node,prefix):
 # A properly opaque far-side sleeve; gradients are local copies, not an opacity trick.
 a=deepcopy(node);defs=r.find(N('defs'));dmap={x.get('id'):x for x in defs}
 dep=set(re.findall(r'url\(#([^)]*)\)',E.tostring(a,encoding='unicode')))
 maps={}
 for id in sorted(dep):
  q=deepcopy(dmap[id]);new=prefix+'-'+id;maps[id]=new;q.set('id',new)
  for x in q.iter():
   for k in ('fill','stop-color'):
    if x.get(k):x.set(k,dark(x.get(k),.14))
  defs.append(q)
 for x in a.iter():
  if x.get('id'):x.set('id',prefix+'-'+x.get('id'))
  x.attrib.pop('data-slot',None)
  for k,v in list(x.attrib.items()):
   for old,new in maps.items():v=v.replace('url(#'+old+')','url(#'+new+')')
   if k=='fill' and v.startswith('#'):v=dark(v,.14)
   x.set(k,v)
 return a
# Foot geometry uses the original long pink slipper/sock silhouette, with a round toe.
# Shape coordinates in an ankle-centred local system; foot can roll independently of calf.
FOOT_SEG=[('M',(-29,0)),('C',(-33,19),(-46,42),(-42,58)),('Q',(-40,67),(-20,68)),
 ('C',(8,68),(31,68),(55,68)),('C',(78,68),(113,69),(133,64)),
 ('Q',(140,61),(139,56)),('C',(137,42),(124,28),(106,18)),
 ('Q',(77,5),(51,16)),('Q',(28,10),(26,0))]
def cubic(points,t):
 a,b,c,d=points;u=1-t
 return add(add(mul(a,u*u*u),mul(b,3*u*u*t)),add(mul(c,3*u*t*t),mul(d,t*t*t)))
def cubic_from(prev,cmd,pts):
 if cmd=='L':return prev,mix(prev,pts[0],1/3),mix(prev,pts[0],2/3),pts[0]
 if cmd=='Q':return prev,mix(prev,pts[0],2/3),mix(pts[1],pts[0],2/3),pts[1]
 if cmd=='C':return prev,*pts
 raise ValueError(cmd)
def warp_cubic(c,fn,t0=0,t1=1,depth=0):
 # Fit the actual nonlinear deformation, not just the original Bézier controls.
 # Match endpoints and local tangents; subdivide until below one art-unit error.
 def f(t):return fn(cubic(c,t))
 a=f(t0);d=f(t1);dt=t1-t0;h=min(dt/1000,.0001)
 ta=mul(sub(f(t0+h),a),dt/(3*h));td=mul(sub(d,f(t1-h)),dt/(3*h))
 curve=(a,add(a,ta),sub(d,td),d)
 err=max(math.hypot(*sub(f(t0+dt*q),cubic(curve,q))) for q in (.25,.5,.75))
 if err>.65 and depth<5:
  m=(t0+t1)/2
  return warp_cubic(c,fn,t0,m,depth+1)+warp_cubic(c,fn,m,t1,depth+1)
 return [curve]
def convert_segments(seg,fn):
 # Keep subpath boundaries, return editable cubic paths and exact sampled geometry.
 out=[];prev=None;start=None;samples=[]
 for cmd,*pts in seg:
  if cmd=='M':
   out.append(('M',fn(pts[0])));prev=start=pts[0];continue
  if cmd=='Z':
   if prev!=start:
    for a,b,c,d in warp_cubic(cubic_from(prev,'L',[start]),fn):
     out.append(('C',b,c,d));samples.extend(cubic((a,b,c,d),i/48) for i in range(49))
   out.append(('Z',));prev=start;continue
  for a,b,c,d in warp_cubic(cubic_from(prev,cmd,pts),fn):
   out.append(('C',b,c,d));samples.extend(cubic((a,b,c,d),i/48) for i in range(49))
  prev=pts[-1]
 return out,samples
def seg_d(seg):return ' '.join(cmd+(' '+' '.join(XY(p) for p in pts) if pts else '') for cmd,*pts in seg)
# 16 samples, 20 fps, one relaxed and continuous 0.8-second stride.
COUNT=16
FPS=20
GROUND=1170
STANCE=.57
TRAVEL=350.0 # artwork units travelled during a full gait at the authored cadence
PHASE_NAMES=['contact','settle','down','recover','passing','rise','up','push',
             'opposite-contact','opposite-settle','opposite-down','opposite-recover',
             'opposite-passing','opposite-rise','opposite-up','opposite-push']
def clamp(x,a=0,b=1):return min(b,max(a,x))
def smooth(x):x=clamp(x);return x*x*(3-2*x)
def blend(a,b,t):return a+(b-a)*t
def gait(t):
 t=t%1
 if t<STANCE:
  # One fixed movement distance per phase: the contact foot counters root travel.
  x=100-TRAVEL*t
  a=-13*(1-smooth(t/.105))+27*smooth((t-.34)/(STANCE-.34))
  return ('stance',x,0,a)
 q=(t-STANCE)/(1-STANCE)
 # Swing exits travelling backward, arcs through, then arrives matching stance velocity.
 # Stance feet have one constant local speed: -TRAVEL units per cycle.
 start=100-TRAVEL*STANCE;end=100;v=-TRAVEL*(1-STANCE)
 x=(2*q**3-3*q*q+1)*start+(q**3-2*q*q+q)*v+(-2*q**3+3*q*q)*end+(q**3-q*q)*v
 clearance=86*math.sin(math.pi*q)**1.32
 # Toe-off, relaxed pointed toe through the first half, then heel leads before contact.
 angle=blend(27,-13,smooth(q))
 return ('swing',x,clearance,angle)
def pose(t):
 # Both steps have one loading and one rising phase. Hip has a small fore/aft weight shift.
 k=t*math.tau;step=2*k
 # low ~1/8 cycle, highest just before opposite contact; smooth continuous values.
 bob=18*math.sin(step+.15)
 return {'bob':bob,'hipX':4.8*math.sin(step-.35),
   'lean':3.8+1.6*math.sin(step-.52),'head':-(3.8+1.6*math.sin(step-.52))+1.5*math.sin(step-.10),
   'hat':1.3*math.sin(step-1.02),'hatX':14*math.sin(step-1.26)+8*math.sin(k-.7),
   'hatY':2+3*math.cos(step-1.08),'hemX':37*math.sin(k-.75)-11,
   'hemLift':10*math.sin(k-1.0),'hemFlare':7*math.sin(step-.8),
   'badge':-6*math.sin(k-.6)+3*math.sin(step-1.2)}
# The base paths of cloth/crown use only absolute M/L/Q/C/Z commands.
# Warp both their outlines and their decoration/clip contours, preserving path editability.
TOK=re.compile(r'[MLQCZ]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?')
def warp_path(e,fn):
 tokens=TOK.findall(e.get('d',''));i=0;segments=[]
 while i<len(tokens):
  cmd=tokens[i];i+=1;assert cmd in ('M','L','Q','C','Z'),cmd
  n={'M':1,'L':1,'Q':2,'C':3,'Z':0}[cmd]
  pts=[(float(tokens[i+j*2]),float(tokens[i+j*2+1])) for j in range(n)];i+=2*n
  segments.append((cmd,*pts))
 e.set('d',seg_d(convert_segments(segments,fn)[0]))
def warp_group(g,fn):
 for e in g.iter():
  if e.get('d'):warp_path(e,fn)
def around(pt,pivot,angle):return add(pivot,rot(sub(pt,pivot),angle))
def animate_arm(root,arm,clip_id,t):
 k=t*math.tau
 shoulder=19*math.cos(k+.18)
 if shoulder>0:shoulder*=.85
 elbow=-4-14*max(0,-math.cos(k-.36))
 # Largely stable shoulder, delayed heavy sleeve with independent hanging cuff corners.
 pivot=(209,620)
 lag=math.sin(k-.88);cuff_wave=math.sin(k-1.42)
 def bend(pt):
  x,y=pt;q=smooth((y-548)/222);edge=clamp((x-205)/105,-1,1)
  a=around(pt,pivot,elbow*smooth((y-555)/155))
  # Waves travel down the fold; the back corner sags while the front edge rolls upward.
  dx=22*q*q*lag+11*q*q*math.sin(k-1.6*q+edge*1.3)
  dy=q*q*(17*cuff_wave*edge-13+17*math.sin(k-1.1+edge*2.3))
  return (a[0]+dx,a[1]+dy)
 # Add a coordinated fabric crease before outline: its thickness follows compression.
 slot=next(g for g in arm if g.get('id','').endswith('slot-sleeve-near-decoration'))
 prefix=arm.get('id')+'-'
 crease=G(prefix+'moving-fold',[
   P('M174 552 C164 602 146 650 136 695 Q164 658 181 601 Q184 575 174 552Z','#718c00',stroke='none',opacity=F(.10+.14*(lag+1)/2)),
   P('M235 572 C258 611 269 651 276 688 Q252 658 242 622Z','#f3ff59',stroke='none',opacity=F(.11+.10*(1-lag)/2)),
   P('M116 737 Q156 697 188 690 Q151 713 129 756Z','#687f05',stroke='none',opacity=F(.09+.14*(1+lag)/2))],
   **{'clip-path':'url(#'+clip_id+')'})
 slot.append(crease)
 for g in arm:
  if g.get('id','').endswith('slot-hand-near'):
   center=(231,760);target=bend(center)
   g.set('transform',f'translate({XY(target)}) rotate({F(elbow+9*math.sin(k-.52))}) translate(-231 -760)')
  else:warp_group(g,bend)
 warp_group(by(root,clip_id),bend)
 arm.set('transform',f'rotate({F(shoulder)} 205 497)')
 return shoulder,elbow
def solve(hip,ankle,l1=100,l2=175):
 vec=sub(ankle,hip);dist=math.hypot(*vec);u=norm(vec)
 # Knee bends toward travel; near-straight only at contact, flexed while swinging.
 d=min(max(dist,abs(l1-l2)+1),l1+l2-.35)
 proj=(l1*l1-l2*l2+d*d)/(2*d)
 h=math.sqrt(max(l1*l1-proj*proj,0))
 perpendicular=(u[1],-u[0])
 return add(hip,add(mul(u,proj),mul(perpendicular,h)))
def leg(r,phase,side,bodydy,met):
 # Separate hips in the two depth planes, retaining original proportions.
 near=side=='near';cx=205 if near else 241;hip=(cx+met['hipX'],843+bodydy+(0 if near else 7))
 ph,offset,clear,angle=gait(phase)
 # The slipper is fabric around an articulated heel/ball/toe, not a rotating plank.
 fac=1 if near else .88;g=phase%1
 if g<STANCE:
  loading=smooth(g/.07)*(1-smooth((g-.11)/.15))
  flex=-8*(1-smooth(g/.11))-39*smooth((g-.29)/(STANCE-.29))
 else:
  q=(g-STANCE)/(1-STANCE)
  loading=0
  # The toe peels away, droops during swing, then flips up before contacting the heel.
  flex=blend(-39,12,smooth(q/.36))*(1-smooth((q-.65)/.35))-8*smooth((q-.65)/.35)
 def flex_local(pt):
  x,y=pt
  y=y*(1-.19*loading)
  x=x+7*loading*smooth((x-10)/125)
  # Ball hinge near x=53. A graduated hinge avoids an angular sole kink.
  # Whole foot still rotates, but forefoot counter-rotates at toe-off.
  wt=smooth((x-24)/68)
  cx,cy=around((x,y),(54,51*(1-.19*loading)),flex*wt)
  # Plush toe cap compresses under load and rebounds in the air.
  cy+=3.8*loading*smooth((x-50)/70)*(1-y/76)
  return cx,cy
 def local_world(pt):return rot(mul(flex_local(pt),fac),angle)
 foot_seg,samples=convert_segments(FOOT_SEG,local_world)
 max_y=max(q[1] for q in samples)
 # Contact-pivot correction follows the deformed heel/ball, not the original rigid shoe.
 pivot=((-33,60) if angle<0 else (107,66))
 xshift=pivot[0]*fac-local_world(pivot)[0]
 ankle=(cx+offset+xshift,GROUND-4.2-max_y-clear)
 knee=solve(hip,ankle)
 calf_len=math.hypot(*sub(ankle,knee))
 top=mix(knee,ankle,1-min((62 if near else 55)/calf_len,.80))
 wH=29 if near else 23;wK=26 if near else 21;wS=27 if near else 22
 n1=normal(hip,knee);n2=normal(knee,ankle);nk=norm(add(n1,n2))
 hl=add(hip,mul(n1,wH));hr=add(hip,mul(n1,-wH))
 kl=add(knee,mul(nk,wK));kr=add(knee,mul(nk,-wK))
 sl=add(top,mul(n2,wS));sr=add(top,mul(n2,-wS))
 # A smooth continuous skin silhouette from hidden hip to calf.
 skinD='M'+XY(hl)+' L'+XY(mix(hl,kl,.74))+' Q'+XY(kl)+' '+XY(mix(kl,sl,.40))+' L'+XY(sl)+' L'+XY(sr)+' L'+XY(mix(sr,kr,.60))+' Q'+XY(kr)+' '+XY(mix(kr,hr,.27))+' L'+XY(hr)+'Z'
 skin=P(skinD,'url(#skin)' if near else 'url(#walk-far-skin-tone)',stroke_width='7.4',id='walk-'+side+'-skin')
 # Short tapered leg hairs stick to the calf/thigh rather than float in world coordinates.
 hairs=[]
 for seg,a,b,nn in [('thigh',hip,knee,n1),('calf',knee,top,n2)]:
  for i,(t,across) in enumerate([(0.63,-.47),(.78,.44),(.91,-.17)] if seg=='thigh' else [(.16,.37),(.48,-.48),(.78,.2)]):
   loc=add(mix(a,b,t),mul(nn,wK*across))
   v=norm(sub(b,a));end=add(loc,mul(v,7 if near else 5))
   hairs.append('M'+XY(loc)+' Q'+XY(add(mix(loc,end,.5),mul(nn,1.1)))+' '+XY(end))
 hair=P(' '.join(hairs),'none',stroke='#a06943' if near else '#845231',stroke_width='3.8' if near else '3.2',stroke_linecap='round',id='walk-'+side+'-leg-hair')
 # Attach shaft directly into the foot contour, so there is no seam across the ankle.
 def wp(q):return add(ankle,local_world(q))
 left=add(ankle,foot_seg[0][1]);right=add(ankle,foot_seg[-1][-1])
 # Sock fabric collapses slightly into the instep at toe-off.
 sl_ctrl=mix(sl,left,.57);sr_ctrl=mix(sr,right,.57)
 sl_ctrl=add(sl_ctrl,mul(n2,6*loading+3*abs(flex)/39))
 sr_ctrl=add(sr_ctrl,mul(n2,-5*loading))
 sockD='M'+XY(sl)+' Q'+XY(sl_ctrl)+' '+XY(left)
 for cmd,*pts in foot_seg[1:]:sockD+=' '+cmd+' '+' '.join(XY(add(ankle,q)) for q in pts)
 sockD+=' Q'+XY(sr_ctrl)+' '+XY(sr)+'Z'
 id='walk-'+side+'-sock'
 sock=P(sockD,'url(#sock)' if near else 'url(#walk-far-sock-tone)',stroke_width='8.2' if near else '7.4',id=id)
 # Bands follow calf rotation; clipping catches extreme flexion.
 clip=E.Element(N('clipPath'),{'id':id+'-clip'});clip.append(P(sockD,'white'));r.find(N('defs')).append(clip)
 strip=[]
 for a,b in ((.1,.31),(.47,.68)):
  l0=mix(sl,left,a);l1=mix(sl,left,b);r0=mix(sr,right,a);r1=mix(sr,right,b)
  strip.append('M'+XY(l0)+' L'+XY(r0)+' L'+XY(r1)+' L'+XY(l1)+'Z')
 stripes=P(' '.join(strip),'#f3268d' if near else '#db1f79',stroke='none',clip_path='url(#'+id+'-clip)',id=id+'-stripes')
 foot_high='M-26 18 Q-24 32 -34 52 Q-35 61 -21 63 L88 64 Q26 68 -21 66 Q-36 65 -37 58 Q-39 41 -26 18Z M76 19 Q113 20 127 43 Q108 28 76 26Z'
 finish=G(id+'-finish',[P(foot_high,'url(#sock-shine)',stroke='none'),P('M26 1 Q36 11 51 16','none',stroke_width='4.3')],transform='translate('+XY(ankle)+')')
 warp_group(finish,local_world)
 # Dynamic soft crease at the ball and a secondary sock wrinkle when weight collects.
 fold=clamp(abs(flex)/39+loading*.4)
 if fold>.06:
  p=P('M58 18 Q66 23 73 35','none',stroke='#b75185' if near else '#9d4070',
      stroke_width=F(3+1.7*fold),opacity=F(.25+.5*fold),id=id+'-ball-fold')
  warp_path(p,local_world);finish.append(p)
 if loading>.06:
  wr=P('M'+XY(mix(sl,left,.79))+' Q'+XY(add(mix(sl_ctrl,sr_ctrl,.5),mul(n2,5)))+' '+XY(mix(sr,right,.79)),
       'none',stroke='#c46f9c',opacity=F(.4*loading),stroke_width='3.5',id=id+'-shaft-fold')
  # Wrinkle path is already in artboard coordinates.
  outwr=G(id+'-compression',[wr],**{'clip-path':'url(#'+id+'-clip)'})
 else:outwr=G(id+'-compression')
 out=G('walk-leg-'+side,[skin,hair,sock,stripes,finish,outwr],**{'data-gait':ph})
 met[side]={'phase':ph,'hip':list(hip),'knee':list(knee),'ankle':list(ankle),'footAngle':angle,'toeFlex':flex,'compression':loading,'clearance':clear}
 return out
def make(i):
 root=E.parse(V/'jay-profile.svg').getroot();defs=root.find(N('defs'));j=by(root,'jay')
 # Far-side opaque colors; no transparent limbs over the actual page.
 for old in ('skin','sock'):
  g=deepcopy(by(root,old));g.set('id','walk-far-'+old+'-tone')
  for x in g.iter():
   if x.get('stop-color'):x.set('stop-color',dark(x.get('stop-color'),.12))
  defs.append(g)
 t=i/COUNT;v=pose(t)
 group={x.get('id'):x for x in j};meta={'name':PHASE_NAMES[i],'index':i,'phase':t,'bodyYOffset':v['bob'],'hipX':v['hipX']}
 far=leg(root,t+.5,'far',v['bob'],meta);near=leg(root,t,'near',v['bob'],meta)
 arm=group['arm-near'];fararm=clone_dark(root,arm,'walk-far-arm')
 meta['nearArm']=animate_arm(root,arm,'sleeve-clip',t)
 # Clone shares the original artwork but has its own independently deforming clip.
 meta['farArm']=animate_arm(root,fararm,'walk-far-arm-sleeve-clip',t+.5)
 fararm.set('transform','translate(22 -8) '+fararm.get('transform'))
 robe=group['robe-back'];k=t*math.tau
 # The robe is a hanging, loose sheet anchored at the shoulders. Flex travels along
 # its length from the waist to the hem, with independently fluttering front/back tips.
 # A mid-panel gathering fold and larger corner travel give a real silhouette change.
 def cloth(pt):
  x,y=pt;q=smooth((y-500)/440);edge=clamp((x-222)/142,-1,1)
  front=max(0,edge);back=max(0,-edge)
  lift_front=23+30*math.sin(k-1.0)+12*math.sin(2*k-.35)
  lift_back=21-30*math.sin(k-1.6)+12*math.sin(2*k-1.4)
  sway=-12+32*math.sin(k-1.15*q)+9*math.sin(2*k-1.5*q)
  wave=17*math.sin(k-2.4*q+2.7*edge)
  # Corners move out and curl inward out of phase, hem center stays weighted.
  dx=q*q*(sway+wave*edge+edge*(16+14*math.sin(k-1.7+edge)))
  dy=q*q*(-front*front*lift_front-back*back*lift_back+
       10*math.sin(2*k-1.5+edge*3.4)+14*(1-edge*edge))
  return x+dx,y+dy
 # Added soft internal gathering folds: their shapes travel with and shade the cloth.
 # Kept clipped, with original flames undisturbed as distinct vector artwork.
 deco=by(root,'slot-robe-body-decoration')
 folds=G('robe-moving-folds',[
   P('M166 578 C153 662 146 767 118 852 Q147 817 163 720 Q171 650 176 595Z','#708900',stroke='none',opacity=F(.12+.11*(1+math.sin(k-.5))/2)),
   P('M238 604 C238 672 249 758 219 857 Q237 820 252 760 Q253 678 238 604Z','#f2ff5b',stroke='none',opacity=F(.13+.09*(1+math.sin(k-1))/2)),
   P('M291 633 C302 708 314 788 302 846 Q286 800 280 731 Q288 682 291 633Z','#718300',stroke='none',opacity=F(.10+.12*(1+math.sin(k+1.1))/2))],
   **{'clip-path':'url(#back-coat-clip)'})
 # Fold shading behind the decorative flame band.
 deco.insert(0,folds)
 warp_group(robe,cloth);warp_group(by(root,'back-coat-clip'),cloth)
 # Neck, facial features and hatband remain recognisable: only the loose crown flexes.
 head=group['head'];head.set('transform',f'translate(0 {F(max(0,-v["bob"])*.32)}) rotate({F(v["head"])} 222 377)')
 hat=by(root,'hat-group');hat.set('transform',f'rotate({F(v["hat"])} 198 230)')
 def hat_tip(pt):
  x,y=pt;q=smooth((155-y)/125)
  return (x+v["hatX"]*q,y+v["hatY"]*q)
 warp_group(by(root,'slot-hat-crown'),hat_tip)
 warp_group(by(root,'slot-hat-outline'),hat_tip)
 # Badge and cord swing together from the clasp rather than separating.
 badge=by(root,'slot-badge-profile');cord=by(root,'slot-badge-lanyard')
 for g in [badge,cord]:g.set('transform',f'rotate({F(v["badge"])} 290 520)')
 # Weight settles over support; torso leans, head counterbalances.
 body=G('walk-body',[fararm,robe,group['neck'],group['collar'],arm,group['accessories'],head],transform=f'translate({F(v["hipX"])} {F(v["bob"])}) rotate({F(v["lean"])} 223 843) translate(223 843) scale(1 {1-.010*(1+math.sin(2*t*math.tau+.15)):.4f}) translate(-223 -843)')
 j[:]=[far,near,body]
 by(root,'title').text='Jay walking — right '+PHASE_NAMES[i];by(root,'desc').text='Vector walking pose; corrected V7 character design, ground-registered.'
 return root,meta
frameinfo=[]
for i in range(COUNT):
 root,meta=make(i);frameinfo.append(meta)
 for direction in ('right','left'):
  rr=deepcopy(root)
  if direction=='left':
   by(rr,'jay').set('transform','translate(554 0) scale(-1 1)')
   h=by(rr,'hat-group');h.remove(by(rr,'slot-hat-star-pin'))
   by(rr,'title').text='Jay walking — left '+PHASE_NAMES[i]
  # Keep one identical transparent artboard per pose and stable foot anchor.
  E.indent(rr,space='  ');out=D/'frames'/direction/f'walk-{i+1:02d}.svg';E.ElementTree(rr).write(out,encoding='unicode')
  ids=[e.get('id') for e in rr.iter() if e.get('id')];assert len(ids)==len(set(ids)),out
  assert set(re.findall(r'url\(#([^)]*)\)',E.tostring(rr,encoding='unicode')))<=set(ids)
  assert not any(e.tag in [N('image'),N('text'),N('script'),N('foreignObject')] for e in rr.iter())
manifest={'version':4,'name':'jay-walk','artboard':[580,1194],'anchor':[290,1170],'directionOrder':['right','left'],'frameCount':COUNT,'previewFps':FPS,'cycleDurationMs':800,'authoredTravelPerCycle':TRAVEL,'correspondence':PHASE_NAMES,'frames':{d:[f'frames/{d}/walk-{i+1:02d}.svg' for i in range(COUNT)] for d in ('right','left')},'poses':frameinfo,'notes':'All pose coordinates are local artwork units. Right has the pin; left has no pin. Foot clearances are above artboard ground, not physics coordinates. Preview timing is provisional.'}
(D/'walk-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
