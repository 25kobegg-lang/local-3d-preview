"""Strand topology, byte-level glTF packing. No Blender or network dependency."""
import json
import math
import struct
import zlib
from collections import defaultdict

SIZE_OPTIONS = (256, 512, 1024, 2048)

def capacity(n, side):
    if n <= 0 or side not in SIZE_OPTIONS or 4*n > side*side:
        raise ValueError(f"全量需要 {4*n:,} 个独立色点；{side}² 只能放 {side*side:,} 个。请选择足够大的分辨率。")
    return side * side // 4

def topology(n, edges, ids=None, slots=None, root_rule=None):
    """Return (actual_strand_ids, vertex rows) in stable strand/slot order.
    Unlabelled data must explicitly state how to choose root endpoint.
    """
    if not n or n % 4:
        raise ValueError("源点数必须为非零的 4 的倍数。")
    if (ids is None) != (slots is None): raise ValueError("稳定毛束编号和根尖序号必须成对出现。")
    neigh=[[] for _ in range(n)]
    for a,b in edges:
        a,b=int(a),int(b)
        if not (0 <= a < n and 0 <= b < n) or a==b or b in neigh[a]:
            raise ValueError("不合法或重复的线段。")
        neigh[a].append(b);neigh[b].append(a)
    rows=[];seen=set()
    for i,ns in enumerate(neigh):
        if len(ns) not in (1,2): raise ValueError("存在孤点或分叉；不猜测毛束。")
        if len(ns)!=1 or i in seen: continue
        row=[];prev=-1;cur=i
        while cur>=0:
            if cur in seen: raise ValueError("网格存在环或交叉路径。")
            seen.add(cur);row.append(cur)
            f=[j for j in neigh[cur] if j!=prev]
            if len(f)>1: raise ValueError("分叉毛束。")
            prev,cur=cur,(f[0] if f else -1)
        if len(row)!=4: raise ValueError(f"发现 {len(row)} 点毛束；本格式每根必须恰好 4 点，不会自动重采样。")
        if ids is not None:
            sid=int(ids[row[0]])
            if sid<0 or any(ids[v]!=sid for v in row): raise ValueError("同束的稳定编号不一致。")
            if slots[row[0]]==3: row.reverse()
            if [int(slots[v]) for v in row] != list(range(4)): raise ValueError("稳定点序不符合连续根到尖 0..3。")
        else:
            if root_rule is None: raise ValueError("线段没有根尖属性。请选择明确的根端规则。")
            if root_rule(row[0],row[-1])==row[-1]: row.reverse()
            sid=min(row) # stable persistent seed on initial capture, not a spatial sort
        rows.append((sid,row))
    if len(seen)!=n: raise ValueError("存在闭环，不是独立四点线。")
    rows.sort(key=lambda r:r[0])
    if len({s for s,r in rows})!=len(rows): raise ValueError("稳定毛束编号重复。")
    return [s for s,r in rows],[r for s,r in rows]

def atlas_uv(slot,side):
    # canonical Blender origin bottom-left; a strand never wraps two rows.
    return ((slot%side+0.5)/side,(slot//side+0.5)/side)

def make_png(side, rgb_bottom):
    if len(rgb_bottom)!=3*side**2: raise ValueError("RGB 字节数不符。")
    def chunk(typ,dat):
        return struct.pack(">I",len(dat))+typ+dat+struct.pack(">I",zlib.crc32(typ+dat)&0xffffffff)
    raw=b"".join(b'\0'+rgb_bottom[r*3*side:(r+1)*3*side] for r in reversed(range(side)))
    return (b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',side,side,8,2,0,0,0))
            +chunk(b'sRGB',b'\0')+chunk(b'IDAT',zlib.compress(raw,6))+chunk(b'IEND',b''))

def hair_glb(xyz,uv_gl,indices,texture,width,ktx=False):
    """Little-endian numeric numpy arrays, metres/Y-up preconverted. Embedded texture only."""
    import numpy as np
    xyz=np.ascontiguousarray(xyz,dtype="<f4").reshape(-1,3)
    uv=np.ascontiguousarray(uv_gl,dtype="<f4").reshape(-1,2)
    idx=np.ascontiguousarray(indices,dtype="<u4").reshape(-1)
    if (not len(xyz) or len(xyz)!=len(uv) or not len(idx) or len(idx)%2 or idx.max()>=len(xyz)
        or not np.isfinite(xyz).all() or not np.isfinite(uv).all()
        or (uv<0).any() or (uv>1).any()): raise ValueError("GLB 顶点、UV 或索引不合法。")
    uv=uv.copy();uv[:,1]=1-uv[:,1]
    if ktx:
        if not texture.startswith(b'\xABKTX 20\xBB\r\n\x1A\n'): raise ValueError("无效的 KTX2 头。")
    else:
        if not texture.startswith(b'\x89PNG\r\n\x1a\n') or struct.unpack(">2I",texture[16:24])!=(width,width): raise ValueError("PNG 尺寸与 UV 不匹配。")
    buf=bytearray();views=[]
    for blk,target in [(xyz.tobytes(),34962),(uv.tobytes(),34962),(idx.tobytes(),34963),(texture,None)]:
        off=len(buf);buf.extend(blk);buf.extend(b'\0'*(-len(buf)%4))
        views.append(dict(buffer=0,byteOffset=off,byteLength=len(blk)))
        if target: views[-1]["target"]=target
    tex={"sampler":0}
    used=["KHR_materials_unlit"]
    if ktx:
        tex["extensions"]={"KHR_texture_basisu":{"source":0}};used.append("KHR_texture_basisu")
    else:tex["source"]=0
    d={"asset":{"version":"2.0","generator":"StrandLight Baker"},"scene":0,"scenes":[{"nodes":[0]}],
       "nodes":[{"mesh":0}],"meshes":[{"primitives":[{"mode":1,"attributes":{"POSITION":0,"TEXCOORD_0":1},"indices":2,"material":0}]}],
       "buffers":[{"byteLength":len(buf)}],"bufferViews":views,"accessors":[
          {"bufferView":0,"componentType":5126,"count":len(xyz),"type":"VEC3","min":xyz.min(axis=0).tolist(),"max":xyz.max(axis=0).tolist()},
          {"bufferView":1,"componentType":5126,"count":len(uv),"type":"VEC2"},
          {"bufferView":2,"componentType":5125,"count":len(idx),"type":"SCALAR"}],
       "samplers":[{"magFilter":9729,"minFilter":9729,"wrapS":33071,"wrapT":33071}],
       "images":[{"bufferView":3,"mimeType":"image/ktx2" if ktx else "image/png"}],"textures":[tex],
       "materials":[{"name":"Baked hair / unlit","pbrMetallicRoughness":{"baseColorTexture":{"index":0,"texCoord":0},"metallicFactor":0,"roughnessFactor":1},"extensions":{"KHR_materials_unlit":{}}}],
       "extensionsUsed":used}
    if ktx: d["extensionsRequired"]=["KHR_texture_basisu"]
    js=json.dumps(d,separators=(",",":"),allow_nan=False).encode();js+=b' '*(-len(js)%4)
    return struct.pack("<4sII",b"glTF",2,28+len(js)+len(buf))+struct.pack("<I4s",len(js),b"JSON")+js+struct.pack("<I4s",len(buf),b"BIN\0")+buf
