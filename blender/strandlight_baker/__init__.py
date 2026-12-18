bl_info = {
    "name": "StrandLight · 四点毛发光影烘焙", "author": "StrandLight", "version": (0, 1, 0),
    "blender": (4, 4, 0), "location": "3D View > N > 毛发烘焙",
    "description": "四点线网与几何节点毛发互转，在本地生成单张 RGB 光照色图及静态线段 GLB。",
    "category": "Object",
}
import bpy, time
from pathlib import Path
from bpy.props import (PointerProperty,BoolProperty,EnumProperty,IntProperty,FloatProperty,FloatVectorProperty,StringProperty)
from . import core,geometry,baking

def geo_filter(_s,obj):return obj.type in {'CURVES','MESH'}
def mesh_filter(_s,obj):return obj.type=='MESH'
class SL_Prefs(bpy.types.AddonPreferences):
    bl_idname=__package__
    node_path:StringProperty(name='本机 Node.js（可选）',subtype='FILE_PATH',description='仅 KTX2 压缩需要；为空时查找 PATH 中的 node')
    def draw(self,_ctx):self.layout.prop(self,'node_path')

class SL_Settings(bpy.types.PropertyGroup):
    source:PointerProperty(name='毛发源',type=bpy.types.Object,poll=geo_filter)
    body:PointerProperty(name='身体表面',type=bpy.types.Object,poll=mesh_filter)
    root_rule:EnumProperty(name='无根尖属性时',items=[
        ('UNSET','需确认根端（默认）','不自动猜测方向'),
        ('INDEX','较小端点编号是根','仅在确认原工程按根到尖编号时使用'),
        ('BODY','两端中离身体近的是根','需要指定身体。距离打平则中止。')],default='UNSET')
    color_mode:EnumProperty(name='底色来源',items=[
        ('TINT','指定底色','线性底色，参与直接与间接光照'),
        ('ATTR','点颜色属性','取指定点域色彩，不读骨骼权重'),
        ('IMAGE','已有条纹图 + 真逐点 UV','用实际源 UV 查原图，再烘焙光照。已烘焙色图会二次受光。')],default='TINT')
    tint:FloatVectorProperty(name="毛发底色",subtype='COLOR',size=3,min=0,max=1,default=(.17,.40,.72))
    color_attribute:StringProperty(name="点颜色字段",default="sl_albedo")
    input_uv:StringProperty(name='源逐点 UV 字段',default="sl_source_uv")
    source_image:PointerProperty(name='原条纹图',type=bpy.types.Image)
    flip_v:BoolProperty(name='源 UV 是左上原点',default=False)
    pattern:BoolProperty(name='烘入环绕图案',default=False)
    pattern_image:PointerProperty(name='环绕源图（仅制作时）',type=bpy.types.Image)
    pattern_turn:FloatProperty(name='水平方位（度）',min=-180,max=180,default=0)
    resolution:EnumProperty(name="条纹图分辨率",items=[(str(n),f'{n} × {n}',f'最多 {n*n//4:,} 根四点毛') for n in core.SIZE_OPTIONS],default='512')
    samples:IntProperty(name='Cycles 每像素采样',min=1,max=1024,default=32)
    threads:IntProperty(name='CPU 线程上限',min=1,max=32,default=2)
    surroundings:BoolProperty(name='其他可渲染网格参与遮挡',default=False,description='复制当前可见、可渲染的其他网格到临时烘焙场景；复杂工程更耗时。身体仅由下方的独立选项控制。')
    occlusion:BoolProperty(name='身体参与遮挡 / 间接光照',default=False)
    texture_format:EnumProperty(name='GLB 内唯一贴图',items=[
        ('KTX2','KTX2 / UASTC','本机压缩，回读核对；需要 Node.js，保留 PNG 作为本地母版'),
        ('PNG','无损 PNG','不用外部运行时，便于比对原色')],default='KTX2')
    directory:StringProperty(name='输出文件夹',subtype='DIR_PATH',default='//')
    basename:StringProperty(name='新文件名',default='strandlight_bake')
    message:StringProperty(name='状态',default='请选择毛发源，然后检查拓扑。')

class SL_OT_Check(bpy.types.Operator):
    bl_idname='strandlight.check';bl_label='检查四点结构与容量'
    def execute(self,ctx):
        s=ctx.scene.strandlight_bake
        try:
            h=geometry.read(s.source,s,ctx.evaluated_depsgraph_get());n=len(h['id']);maxn=core.capacity(n,int(s.resolution))
            s.message=f"{n:,} 根 · {4*n:,} 点 · 需要 {4*n:,}/{int(s.resolution)**2:,} 像素"
            self.report({'INFO'},s.message);return {'FINISHED'}
        except Exception as e:s.message=str(e);self.report({'ERROR'},s.message);return {'CANCELLED'}

class SL_OT_Convert(bpy.types.Operator):
    bl_idname='strandlight.convert';bl_label='生成新的几何体';bl_options={'REGISTER','UNDO'}
    mode:EnumProperty(items=[('CURVES','几何节点毛发',''),('MESH','线网格','')],default='CURVES')
    def execute(self,ctx):
        s=ctx.scene.strandlight_bake
        try:
            h=geometry.read(s.source,s,ctx.evaluated_depsgraph_get());o=geometry.make_geo(ctx,h,self.mode,int(s.resolution))
            s.message=f"已生成 {o.name}，保留 {len(h['id']):,} 根的四点顺序；原物体未替换。"
            self.report({'INFO'},s.message);return {'FINISHED'}
        except Exception as e:s.message=str(e);self.report({'ERROR'},s.message);return {'CANCELLED'}

class SL_OT_Bake(bpy.types.Operator):
    bl_idname='strandlight.bake';bl_label='烘焙并导出条纹图 + GLB'
    def execute(self,ctx):
        s=ctx.scene.strandlight_bake
        try:
            if s.directory.startswith('//') and not bpy.data.filepath:
                raise ValueError("未保存的工程请先指定绝对输出文件夹。")
            path=Path(bpy.path.abspath(s.directory));stem=s.basename.strip()
            if not stem or any(c in stem for c in '<>:"/\\|?*') or stem in ('.','..'):
                raise ValueError("文件名不可包含路径，请单独选择文件夹。")
            h=geometry.read(s.source,s,ctx.evaluated_depsgraph_get())
            res=baking.bake(ctx,h,s,path,stem)
            s.message=f"{res['strands']:,} 根 · {res['width']}² · {res['sec']} 秒 · "+('全黑，请检查灯光与 World' if not res['nonblack'] else s.texture_format+' + GLB 已导出')
            self.report({'WARNING'} if not res['nonblack'] else {'INFO'},s.message);return {'FINISHED'}
        except Exception as e:s.message=str(e);self.report({'ERROR'},s.message);return {'CANCELLED'}

class SL_PT_Main(bpy.types.Panel):
    bl_label='StrandLight | 四点毛发';bl_idname='SL_PT_four_point';bl_space_type='VIEW_3D';bl_region_type='UI';bl_category='毛发烘焙'
    def draw(self,ctx):
        s=ctx.scene.strandlight_bake;l=self.layout
        b=l.box();b.label(text='01  来源与检查',icon='CURVES');b.prop(s,'source');b.prop(s,'body');b.prop(s,'root_rule');b.operator('strandlight.check')
        b=l.box();b.label(text='02  生成新副本（无需先转换）')
        row=b.row(align=True);row.operator('strandlight.convert',text='→ 节点毛发').mode='CURVES';row.operator('strandlight.convert',text='→ 四点线网').mode='MESH'
        b=l.box();b.label(text='03  底色与环绕图案');b.prop(s,'color_mode')
        if s.color_mode=='TINT':b.prop(s,'tint')
        elif s.color_mode=='ATTR':b.prop(s,'color_attribute')
        else:b.prop(s,'source_image');b.prop(s,'input_uv');b.prop(s,'flip_v')
        b.prop(s,'pattern')
        if s.pattern:b.prop(s,'pattern_image');b.prop(s,'pattern_turn')
        b=l.box();b.label(text='04  烘焙当前帧的漫射光影');b.prop(s,'occlusion');b.prop(s,'surroundings');b.prop(s,'samples');b.prop(s,'threads');b.prop(s,'resolution')
        b.label(text='取当前场景可渲染灯与世界环境')
        b=l.box();b.label(text='05  本机输出 · 静态毛发');b.prop(s,'texture_format');b.prop(s,'directory');b.prop(s,'basename');b.operator('strandlight.bake',icon='RENDER_STILL')
        l.label(text=s.message,icon='INFO')

classes=(SL_Prefs,SL_Settings,SL_OT_Check,SL_OT_Convert,SL_OT_Bake,SL_PT_Main)
def register():
    for cls in classes:bpy.utils.register_class(cls)
    bpy.types.Scene.strandlight_bake=PointerProperty(type=SL_Settings)
def unregister():
    del bpy.types.Scene.strandlight_bake
    for cls in reversed(classes):bpy.utils.unregister_class(cls)
