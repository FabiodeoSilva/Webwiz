"""Blender 4.3: generate a private, original calibration armature. No third-party motion."""
import bpy, math, json
from pathlib import Path
from mathutils import Matrix
here=Path(__file__).parent
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.render.fps=30
scene.frame_start=1
scene.frame_end=91
data=bpy.data.armatures.new('Calibration')
obj=bpy.data.objects.new('Calibration',data)
scene.collection.objects.link(obj)
bpy.context.view_layer.objects.active=obj
obj.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
def name(s):return 'mixamorig:'+s
def bone(s,parent,a,b):
 t=data.edit_bones.new(name(s));t.head=a;t.tail=b
 if parent:t.parent=data.edit_bones[name(parent)]
bone('Hips',None,(0,0,.94),(0,0,1.04))
for s,parent,z,h in [('Spine','Hips',1.04,1.2),('Spine1','Spine',1.2,1.36),('Spine2','Spine1',1.36,1.49),('Neck','Spine2',1.49,1.59),('Head','Neck',1.59,1.83)]:
 bone(s,parent,(0,0,z),(0,0,h))
for side,x in [('Left',-.18),('Right',.18)]:
 bone(side+'Shoulder','Spine2',(0,0,1.46),(x,0,1.46))
 for k,par,z,h in [('Arm','Shoulder',1.46,1.15),('ForeArm','Arm',1.15,.87),('Hand','ForeArm',.87,.7)]:
  bone(side+k,side+par,(x,0,z),(x,0,h))
 x*=.52
 bone(side+'UpLeg','Hips',(x,0,.94),(x,0,.51))
 bone(side+'Leg',side+'UpLeg',(x,0,.51),(x,0,.08))
 bone(side+'Foot',side+'Leg',(x,0,.08),(x,-.17,.02))
 bone(side+'ToeBase',side+'Foot',(x,-.17,.02),(x,-.25,.02))
bpy.ops.object.mode_set(mode='POSE')
bones=obj.pose.bones
for frame in range(1,92):
 t=(frame-1)/90
 f=math.sin(t*math.pi)**2
 scene.frame_set(frame)
 poses={'Spine':f*6,'Spine1':4*f,'Neck':-8*f,'LeftArm':-85*f,'LeftForeArm':-35*f,'RightArm':34*f,'RightForeArm':-17*f,'LeftUpLeg':-27*f,'LeftLeg':52*f,'LeftFoot':-25*f,'RightUpLeg':-27*f,'RightLeg':52*f,'RightFoot':-25*f}
 for b in bones:
  rest=b.bone.matrix_local.to_3x3()
  rot=Matrix.Rotation(math.radians(poses.get(b.name.split(':')[-1],0)),3,'X')
  if b.name.endswith('Arm'):rot=Matrix.Rotation(math.radians(9*f),3,'Y')@rot
  b.rotation_quaternion=(rest.inverted()@rot@rest).to_quaternion()
  b.keyframe_insert('rotation_quaternion',frame=frame)
 hips=bones[name('Hips')]
 hips.location=(0,-.09*f,0);hips.keyframe_insert('location',frame=frame)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.export_scene.fbx(filepath=str(here/'calibration.fbx'),object_types={'ARMATURE'},add_leaf_bones=False,bake_anim_use_all_actions=False,bake_anim_use_nla_strips=False,bake_anim_simplify_factor=0,axis_forward='-Z',axis_up='Y')
truth=[]
for frame in [1,16,31,46,61,76,91]:
 scene.frame_set(frame)
 truth.append({b.name.split(':')[-1]:[b.head.x,b.head.z,-b.head.y] for b in bones})
(here/'reference.json').write_text(json.dumps(truth))
