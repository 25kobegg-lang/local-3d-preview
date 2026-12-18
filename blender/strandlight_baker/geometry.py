import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from .core import topology, capacity

SID="sl_strand_id"; SLOT="sl_point_slot"; UV="sl_bake_uv"
def attr(data,name,domain='POINT'):
    a=data.attributes.get(name) if name else None
    if a is None or a.domain!=domain:return None
    return a

def npattr(a):
    typ,prop,n={'FLOAT2':('f','vector',2),'FLOAT_VECTOR':('f','vector',3),'INT':('i','value',1),
                'FLOAT':('f','value',1),'FLOAT_COLOR':('f','color',4),'BYTE_COLOR':('f','color',4)}[a.data_type]
    result=np.empty(len(a.data)*n,dtype=typ);a.data.foreach_get(prop,result)
    return result.reshape(-1,n) if n>1 else result

def set_attr(data,name,dtype,domain,vals,field):
    a=data.attributes.get(name) or data.attributes.new(name,dtype,domain)
    a.data.foreach_set(field,np.ascontiguousarray(vals,dtype=np.int32 if dtype=='INT' else np.float32).ravel())

def resolve_body(body,dg):
    if not body or body.type!='MESH':raise ValueError("需要选择有效的身体网格。")
    e=body.evaluated_get(dg);m=e.data
    if not len(m.polygons):raise ValueError("身体网格没有面。")
    a=np.empty(len(m.vertices)*3,'f');m.vertices.foreach_get('co',a);mat=np.array(e.matrix_world)
    points=a.reshape(-1,3)@mat[:3,:3].T+mat[:3,3]
    # A world-space tree correctly handles nonuniformly scaled bodies.
    return BVHTree.FromPolygons(points.tolist(),[p.vertices[:] for p in m.polygons])

def read(obj,settings,dg):
    if not obj:raise ValueError("请指定毛发源物体。")
    e=obj.evaluated_get(dg);d=e.data
    if e.type not in ('MESH','CURVES'):raise ValueError("请选择无面的线网格，或现代毛发曲线（Curves），不能选择身体网格。")
    sattr=attr(d,SID); tattr=attr(d,SLOT)
    if any(a and a.data_type!='INT' for a in (sattr,tattr)): raise ValueError("稳定 ID/序号不是整数点属性。")
    if bool(sattr)!=bool(tattr):raise ValueError("稳定 ID 与根尖序号必须成对出现。")
    ids=npattr(sattr) if sattr else None;slots=npattr(tattr) if tattr else None
    mat=e.matrix_world.copy();m=np.asarray(mat)
    if e.type=='MESH':
        if d.polygons:raise ValueError("源网格包含面；请只选独立的四点毛发线。")
        n=len(d.vertices);p=np.empty(n*3,'f');d.vertices.foreach_get('co',p);p=p.reshape(-1,3)
        edges=np.empty(len(d.edges)*2,'i');d.edges.foreach_get('vertices',edges)
        if ids is None and settings.root_rule=='UNSET':
            raise ValueError("此线网没有根尖属性。请按工程事实选择「较小端点索引是根」或「离身体近的端点是根」。")
        if ids is None and settings.root_rule=='BODY':
            tree=resolve_body(settings.body,dg)
            def root(i,j):
                ai=tree.find_nearest(tuple(m[:3,:3]@p[i]+m[:3,3]))[3];aj=tree.find_nearest(tuple(m[:3,:3]@p[j]+m[:3,3]))[3]
                if abs(ai-aj)<=1e-8:raise ValueError("两端到身体等距，无法判断根端；请提供已确认的根端规则。")
                return i if ai<aj else j
        else:root=min
        sids,rows=topology(n,edges.reshape(-1,2),ids,slots,root)
        rows=np.asarray(rows,dtype=np.int32)
    else:
        offsets=np.array([v.value for v in d.curve_offset_data],dtype=np.int32)
        if len(offsets)<2 or (np.diff(offsets)!=4).any():raise ValueError("曲线必须每根恰好 4 个控制点；本工具不会重采样。")
        cyclic=attr(d,'cyclic','CURVE')
        if cyclic and any(x.value for x in cyclic.data):raise ValueError("不接受闭合曲线。")
        n=len(d.points);p=np.empty(n*3,'f');d.position_data.foreach_get('vector',p);p=p.reshape(-1,3)
        rows=np.arange(n,dtype=np.int32).reshape(-1,4)
        if ids is not None:
            if (ids[rows]!=ids[rows[:,0]][:,None]).any():raise ValueError("曲线编号不一致。")
            sc=slots[rows]
            ok=(sc==np.arange(4)).all(axis=1);rev=(sc==np.arange(4)[::-1]).all(axis=1)
            if not (ok|rev).all():raise ValueError("曲线的稳定根尖点序不连续。")
            rows[rev]=rows[rev,::-1];si=ids[rows[:,0]]
            if len(set(si.tolist()))!=len(si) or (si<0).any():raise ValueError("曲线 ID 重复或为负。")
            order=np.argsort(si);rows=rows[order];sids=si[order]
        else:sids=np.arange(len(rows),dtype=np.int32)
    if not np.isfinite(p).all():raise ValueError("含非有限顶点。")
    out={'id':np.array(sids,dtype=np.int32),'p':p[rows].reshape(-1,3),'mat':mat,'rows':rows}
    if (np.linalg.norm(np.diff(out['p'].reshape(-1,4,3),axis=1),axis=2)<1e-12).any():
        raise ValueError("发现零长度线段；请检查源数据。")
    for name,key in [(getattr(settings,'input_uv',''),'source_uv'),(getattr(settings,'color_attribute',''),'color'),('radius','radius')]:
        a=attr(d,name)
        if a and a.data_type in ('FLOAT2','FLOAT_VECTOR','FLOAT_COLOR','BYTE_COLOR','FLOAT'):
            v=npattr(a);out[key]=v[rows.ravel()]
    return out

def uv_layout(n,side):
    capacity(n//4,side)
    i=np.arange(n)
    return np.column_stack(((i%side+.5)/side,(i//side+.5)/side)).astype('f')

def make_geo(ctx,h,mode,side):
    """Generate distinct new current-pose geometry; never mutate source."""
    p=h['p'];n=len(p);ids=np.repeat(h['id'],4);slots=np.tile(np.arange(4),n//4);uv=uv_layout(n,side)
    ng=None
    if mode=='CURVES':
        d=bpy.data.hair_curves.new("SL_PolyHair");d.add_curves([4]*(n//4))
        d.position_data.foreach_set('vector',p.ravel())
        if 'radius' in h: set_attr(d,'radius','FLOAT','POINT',h['radius'],'value')
    else:
        d=bpy.data.meshes.new("SL_FourPointLines")
        first=np.arange(n).reshape(-1,4)[:,:-1].ravel()
        edges=np.column_stack((first,first+1)).astype('i')
        d.vertices.add(n);d.vertices.foreach_set('co',p.ravel());d.edges.add(len(edges));d.edges.foreach_set('vertices',edges.ravel());d.update()
        if 'radius' in h:set_attr(d,'radius','FLOAT','POINT',h['radius'],'value')
    set_attr(d,SID,'INT','POINT',ids,'value');set_attr(d,SLOT,'INT','POINT',slots,'value')
    set_attr(d,UV,'FLOAT_VECTOR','POINT',np.column_stack((uv,np.zeros(n))),'vector')
    if 'source_uv' in h and h['source_uv'].ndim==2 and h['source_uv'].shape[1]>=2:
        set_attr(d,'sl_source_uv','FLOAT_VECTOR','POINT',np.column_stack((h['source_uv'][:,:2],np.zeros(n))),'vector')
    if 'color' in h and h['color'].ndim==2 and h['color'].shape[1] in (3,4):
        cc=h['color']
        if cc.shape[1]==3:cc=np.column_stack((cc,np.ones(n)))
        set_attr(d,'sl_albedo','FLOAT_COLOR','POINT',cc,'color')
    o=bpy.data.objects.new(d.name,d);ctx.collection.objects.link(o);o.matrix_world=h['mat']
    if mode=='CURVES':
        ng=bpy.data.node_groups.new('StrandLight · 保留四点','GeometryNodeTree')
        ng.interface.new_socket(name='Geometry',in_out='INPUT',socket_type='NodeSocketGeometry')
        ng.interface.new_socket(name='Geometry',in_out='OUTPUT',socket_type='NodeSocketGeometry')
        ni=ng.nodes.new('NodeGroupInput');no=ng.nodes.new('NodeGroupOutput');ni.location.x=-420
        to_poly=ng.nodes.new('GeometryNodeCurveSplineType');to_poly.spline_type='POLY';to_poly.location.x=-200
        ng.links.new(ni.outputs['Geometry'],to_poly.inputs['Curve']);ng.links.new(to_poly.outputs['Curve'],no.inputs['Geometry'])
        o.modifiers.new('可编辑几何节点','NODES').node_group=ng
        # Materialize through Blender's native type switch: writing curve_type RNA directly
        # can leave 4.4 type caches inconsistent. Keep a pass-through modifier for editing.
        ctx.view_layer.update()
        polyd=o.evaluated_get(ctx.evaluated_depsgraph_get()).data.copy()
        o.data=polyd;bpy.data.hair_curves.remove(d);ng.nodes.remove(to_poly)
        ng.links.new(ni.outputs['Geometry'],no.inputs['Geometry'])
    return o

def world_points(h):
    m=np.array(h['mat'])
    return h['p']@m[:3,:3].T+m[:3,3]

def normalized(a,fallback=None):
    l=np.linalg.norm(a,axis=1,keepdims=True);out=a/np.maximum(l,1e-16)
    if fallback is not None:out[l[:,0]<1e-12]=fallback
    return out
