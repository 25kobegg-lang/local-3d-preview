import os, time, math, tempfile
from pathlib import Path
from uuid import uuid4
import numpy as np
import bpy
from .core import make_png,hair_glb,capacity
from .geometry import world_points, normalized, uv_layout, resolve_body

def image_data(image):
    if image is None or not image.has_data and not image.size[0]:raise ValueError("请选择已载入的图像。")
    w,h=image.size;pixels=np.empty(w*h*4,dtype='f')
    image.pixels.foreach_get(pixels)
    return pixels.reshape(h,w,4)

def lookup(image,uv,wrap=False,nearest=False):
    # Blender Image.pixels is scene-linear, bottom-up. Sample explicit mip 0.
    a=image_data(image);h,w=a.shape[:2]
    uv=np.array(uv,dtype='f',copy=True)
    if not np.isfinite(uv).all(): raise ValueError("输入映射含非法坐标。")
    if wrap: uv[:,0]%=1
    uv=np.clip(uv,0,1);x=uv[:,0]*w-.5;y=uv[:,1]*h-.5
    if nearest: return a[np.clip(np.rint(y).astype(int),0,h-1),np.clip(np.rint(x).astype(int),0,w-1)]
    ix=np.floor(x).astype(int);iy=np.floor(y).astype(int);fx=(x-ix)[:,None];fy=(y-iy)[:,None]
    u0=ix%w if wrap else np.clip(ix,0,w-1);u1=(ix+1)%w if wrap else np.clip(ix+1,0,w-1)
    v0=np.clip(iy,0,h-1);v1=np.clip(iy+1,0,h-1)
    return (a[v0,u0]*(1-fx)+a[v0,u1]*fx)*(1-fy)+(a[v1,u0]*(1-fx)+a[v1,u1]*fx)*fy

def colors(h,st):
    n=len(h['p']);mode=st.color_mode
    if mode=='IMAGE':
        if 'source_uv' not in h or h['source_uv'].ndim!=2 or h['source_uv'].shape[1]<2:
            raise ValueError("原图模式需要源物体真正的逐点 UV（FLOAT2/FLOAT_VECTOR）；不会猜贴图排列或用身体 UV 替代。")
        uv=h['source_uv'][:,:2].copy()
        if (uv < 0).any() or (uv > 1).any():raise ValueError("原图模式要求 0–1 的逐点 UV；未自动截断。")
        if st.flip_v:uv[:,1]=1-uv[:,1]
        rgb=lookup(st.source_image,uv,nearest=True)[:,:3]
    elif mode=='ATTR':
        if 'color' not in h or h['color'].ndim!=2 or h['color'].shape[1] not in (3,4):raise ValueError("找不到指定的逐点 RGB(A) 颜色。")
        rgb=h['color'][:,:3].copy()
    else: rgb=np.tile(np.array(st.tint[:3],dtype='f'),(n,1))
    if st.pattern:
        if st.pattern_image is None:raise ValueError("请选图案源图（只在烘焙时采样，不会加入 GLB）。")
        p=h['p'].astype(float);lo=p.min(axis=0);hi=p.max(axis=0);ctr=(lo+hi)/2
        # Local Z up, front = -Y. Normalize ellipsoid bounds; wrap all around.
        rel=(p-ctr)/np.maximum((hi-lo)/2,1e-8)
        u=(.5+np.arctan2(rel[:,0],-rel[:,1])/(2*math.pi)+st.pattern_turn/360)%1
        v=.5+np.arctan2(rel[:,2],np.hypot(rel[:,0],rel[:,1]))/math.pi
        pat=lookup(st.pattern_image,np.stack((u,v),axis=1),wrap=True)
        al=np.clip(pat[:,3:4],0,1)
        # Original opacity is only an offline authoring mask; runtime RGB only.
        rgb=rgb*(1-al)+pat[:,:3]*al
    if not np.isfinite(rgb).all():raise ValueError("毛发颜色异常。")
    return np.maximum(rgb,0)

def quad_mesh(name,coords):
    n=len(coords)//4;me=bpy.data.meshes.new(name)
    me.vertices.add(n*4);me.vertices.foreach_set('co',np.ascontiguousarray(coords,'f').ravel())
    me.loops.add(n*4);me.loops.foreach_set('vertex_index',np.arange(n*4,dtype=np.int32))
    me.polygons.add(n);me.polygons.foreach_set('loop_start',np.arange(0,n*4,4,dtype=np.int32))
    # loop_total read-only in some releases, Blender derives from consecutive starts.
    me.update(calc_edges=True)
    return me

def write_new(path,data):
    with path.open('xb') as f:f.write(data)

def bake(ctx,h,st,folder,stem):
    from mathutils import Matrix
    now=time.perf_counter()
    if not folder.is_dir():raise ValueError("选择现有的本机输出文件夹。")
    png=folder/(stem+'.png');glb=folder/(stem+'.glb')
    use_ktx=(st.texture_format=='KTX2');ktx=folder/(stem+'.ktx2')
    if png.exists() or glb.exists() or (use_ktx and ktx.exists()):raise ValueError("同名输出已存在；请选择新名称，不覆盖旧成果。")
    scene=ctx.scene;dg=ctx.evaluated_depsgraph_get();side=int(st.resolution);n=len(h['p']);capacity(n//4,side)
    p=world_points(h);uv=uv_layout(n,side);rgb=colors(h,st);normal=None
    if st.body:
        tree=resolve_body(st.body,dg)
        # One body reference normal per root; stable under hair deformation and independent of view.
        norms=np.array([tree.find_nearest(q)[1][:] for q in p[::4]])
        normal=np.repeat(normalized(norms,(0,0,1)),4,axis=0)
    elif st.occlusion:raise ValueError("开启身体遮挡时需要指定身体网格；没有身体请关闭。")
    if normal is None:
        normal=normalized(p-(p.min(axis=0)+p.max(axis=0))*.5,(0,0,1))
    # Small non-overlapping sample receivers in world space; extent is capped per strand.
    size=np.linalg.norm(np.diff(p.reshape(-1,4,3),axis=1),axis=2).min(axis=1).repeat(4)*.02
    size=np.maximum(size,1e-8)
    a=np.tile([0.,0.,1.],(n,1));a[np.abs(normal[:,2])>.9]=(0,1,0)
    x=normalized(np.cross(a,normal))*size[:,None]; y=np.cross(normal,normalized(x))*size[:,None]
    q=p+normal*(size[:,None]*.02)
    cos=np.stack((q-x-y,q+x-y,q+x+y,q-x+y),axis=1).astype('f')
    # Texel centers correspond 1:1 to vertices. Face occupies interior of one texel.
    uv4=(uv[:,None,:]+np.array([[-.49,-.49],[.49,-.49],[.49,.49],[-.49,.49]],dtype='f')/side)
    owned=[];tmp=bpy.data.scenes.new('SL_private_bake');win=ctx.window
    try:
        tmp.world=scene.world
        for light in scene.objects:
            if light.type=='LIGHT' and not light.hide_render and (light.name in ctx.view_layer.objects):
                el=light.evaluated_get(dg)
                ob=bpy.data.objects.new("SL_light",el.data.copy());owned.extend((ob,ob.data));tmp.collection.objects.link(ob);ob.matrix_world=el.matrix_world
        if st.occlusion:
            body=st.body.evaluated_get(dg);d=bpy.data.meshes.new_from_object(body,depsgraph=dg)
            ob=bpy.data.objects.new('SL_occluder',d);owned.extend((ob,d));tmp.collection.objects.link(ob);ob.matrix_world=body.matrix_world
        if st.surroundings:
            for other in ctx.view_layer.objects:
                if other==st.source or other==st.body or other.type!='MESH' or other.hide_render or not other.visible_get(view_layer=ctx.view_layer):continue
                eo=other.evaluated_get(dg)
                if not len(eo.data.polygons):continue
                dd=bpy.data.meshes.new_from_object(eo,depsgraph=dg)
                copied=bpy.data.objects.new('SL_environment_geo',dd);owned.extend((copied,dd));tmp.collection.objects.link(copied);copied.matrix_world=eo.matrix_world
        d=quad_mesh("SL_receivers",cos.reshape(-1,3));owned.append(d)
        layer=d.uv_layers.new(name='BakeAtlas');layer.data.foreach_set('uv',uv4.ravel())
        color=d.color_attributes.new(name='SL_albedo',type='FLOAT_COLOR',domain='CORNER')
        rgba=np.column_stack((rgb,np.ones(n,dtype='f'))).astype('f');color.data.foreach_set('color',np.repeat(rgba,4,axis=0).ravel())
        ob=bpy.data.objects.new('SL_receivers',d);owned.append(ob);tmp.collection.objects.link(ob)
        # Invisible to indirect/shadow rays so sample tiles don't cast artificial shadows on each other.
        ob.visible_shadow=False;ob.visible_diffuse=False;ob.visible_glossy=False;ob.visible_transmission=False
        img=bpy.data.images.new('SL_target',width=side,height=side,alpha=False,float_buffer=True);owned.append(img)
        mat=bpy.data.materials.new('SL_diffuse');owned.append(mat);mat.use_nodes=True;tree=mat.node_tree
        tree.nodes.clear();out=tree.nodes.new('ShaderNodeOutputMaterial')
        sh=tree.nodes.new('ShaderNodeBsdfDiffuse');vc=tree.nodes.new('ShaderNodeVertexColor');vc.layer_name='SL_albedo'
        tree.links.new(vc.outputs['Color'],sh.inputs['Color']);tree.links.new(sh.outputs[0],out.inputs['Surface'])
        im=tree.nodes.new('ShaderNodeTexImage');im.image=img;tree.nodes.active=im;im.select=True;d.materials.append(mat)
        tmp.render.engine='CYCLES';tmp.cycles.device='CPU';tmp.cycles.samples=int(st.samples);tmp.cycles.use_adaptive_sampling=False
        tmp.render.threads_mode='FIXED';tmp.render.threads=int(st.threads)
        tmp.cycles.max_bounces=4;tmp.cycles.diffuse_bounces=3
        tmp.render.bake.margin=0;tmp.render.bake.use_clear=True
        win.scene=tmp;view=win.view_layer;view.objects.active=ob;ob.select_set(True);view.update()
        res=bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT','COLOR'},margin=0,use_clear=True)
        if res!={'FINISHED'}:raise RuntimeError("Cycles 没有完成烘焙。")
        raw=np.empty(side*side*4,'f');img.pixels.foreach_get(raw);lin=raw.reshape(-1,4)[:,:3].copy()
        if not np.isfinite(lin).all():raise ValueError("烘焙输出含异常数值。")
        # Save standard sRGB unlit reflectance, not display AgX or double tone-mapped output.
        valid=lin[:n]
        high=float(valid.max());l=np.clip(lin,0,1)
        s=np.where(l<=.0031308,12.92*l,1.055*l**(1/2.4)-.055)
        rgb8=np.clip(np.rint(255*s),0,255).astype(np.uint8).tobytes()
        outpng=make_png(side,rgb8);tex=outpng;quality={}
        if use_ktx:
            from .codec import encode_ktx
            prefs=ctx.preferences.addons.get(__package__);configured=prefs.preferences.node_path if prefs else ''
            tex,quality=encode_ktx(side,rgb8,n,configured)
        idx=np.arange(n,dtype=np.uint32).reshape(-1,4)[:,[0,1,1,2,2,3]].flatten()
        # World-space positions, Blender Z-up to right-handed glTF +Y up.
        pos=p[:,[0,2,1]].copy();pos[:,2]*=-1
        if scene.unit_settings.system!='NONE':pos*=scene.unit_settings.scale_length
        outglb=hair_glb(pos,uv,idx,tex,side,ktx=use_ktx)
        # Stage both outputs and commit without replacing another process's files.
        tmp1=folder/(stem+"."+uuid4().hex+".tmp");tmp2=folder/(stem+"."+uuid4().hex+".tmp")
        pairs=[(tmp1,png,outpng),(tmp2,glb,outglb)]
        if use_ktx:pairs.append((folder/(stem+'.'+uuid4().hex+'.tmp'),ktx,tex))
        committed=[]
        try:
            for src,_,blob in pairs:write_new(src,blob)
            for src,dst,_ in pairs:
                # Atomic no-clobber hard link; same-directory local filesystem.
                try:os.link(src,dst)
                except OSError:
                    # E.g. FAT volumes. Exclusive create still refuses overwrite.
                    write_new(dst,src.read_bytes())
                committed.append(dst)
        except:
            for f in committed:f.unlink(missing_ok=True)
            raise
        finally:
            for src,_,_ in pairs:src.unlink(missing_ok=True)
        return {'strands':n//4,'points':n,'edges':len(idx)//2,'width':side,'max_linear':round(high,5),
                'nonblack':int((valid.max(axis=1)>1e-6).sum()),'sec':round(time.perf_counter()-now,2),'png':png.name,'glb':glb.name,'embedded':st.texture_format,'codec_metrics':quality}
    finally:
        if win.scene==tmp:win.scene=scene
        # Only remove temporary datablocks created by this invocation.
        bpy.data.batch_remove(ids=[tmp]+owned)
