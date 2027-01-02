// Bind once to the rest curves. Keep the top seam, lower join and their
// tangents fixed. All three paths share exactly the same deformation.
export function bindHatTip(node,parseShape){
 if(!node)return ()=>{};
 const paths=Array.from(node.querySelectorAll('path'),parseShape);
 const root=+node.dataset.x;
 // Local x of the last point shared with the crown and free length.
 const [seam,length]=({244:[207,82],252:[208,61],265:[236,72],292:[337,-77]})[root]??[];
 if(!length)return ()=>{};
 return pose=>{
  const f=pose.fabric;
  const lift=pose.gradeLean!=null?pose.tip:(pose.tip||0)*.35+(f?hatLift(f):0);
  const amount=Math.max(-23,Math.min(89,lift||0));
  const side=Math.sign(length);
  const warp=([x,y])=>{
   const u=Math.min(1,Math.max(0,(seam-x)/length));
   const bend=u*u*(2-u);
   // Extend the silhouette as it unfurls. The fold above the band
   // stays fixed even during flight, which moves the parent hat.
   return [x-side*bend*amount*.31,y-bend*amount*(.45+.55*Math.min(1,y/105))];
  };
  for(const draw of paths)draw(warp);
 };
}

// The cloth driver already uses wind minus velocity. Saturate the
// mean deflection before adding flutter so a sprint can't freeze it.
export function hatLift(f){
 const mean=60*Math.tanh(-f.flow/72);
 const wave=Math.sin(f.phase-1.4)+.25*Math.sin(2*f.phase+.6);
 return Math.max(-12,mean)+.15*f.lift+(2+21*f.energy)*wave;
}
