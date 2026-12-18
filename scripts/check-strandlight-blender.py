"""Run in a disposable Blender instance with isolated user preferences, never an open project."""
import os
from pathlib import Path
import sys
import bpy

def run():
    root = Path(__file__).resolve().parents[1]
    out = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
    # Only install into a fresh temporary Blender script directory.
    assert Path(os.environ["BLENDER_USER_SCRIPTS"]).resolve() == out / "scripts"
    out.mkdir(parents=True, exist_ok=True)
    assert not (out / "scripts/addons/strandlight_baker").exists()
    assert bpy.ops.preferences.addon_install(filepath=str(root / "downloads/strandlight-baker-0.1.0.zip"), overwrite=False) == {"FINISHED"}
    assert bpy.ops.preferences.addon_enable(module="strandlight_baker") == {"FINISHED"}
    import strandlight_baker
    assert Path(strandlight_baker.__file__).resolve().is_relative_to(out)
    # Two generated strands, four points each. No external data or screenshots.
    me = bpy.data.meshes.new("Test lines")
    xyz = [(x + j * .035, .015 * j, .03 * j) for x in (-.3, .3) for j in range(4)]
    me.from_pydata(xyz, [(k+j,k+j+1) for k in (0,4) for j in range(3)], [])
    me.update()
    o = bpy.data.objects.new("Test lines", me)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.update()
    s = bpy.context.scene.strandlight_bake
    s.source = o
    s.root_rule = 'INDEX'
    s.directory = str(out)
    s.resolution = '512'
    s.threads = 1
    s.samples = 4
    assert bpy.ops.strandlight.check() == {'FINISHED'}
    before = set(bpy.data.objects)
    assert bpy.ops.strandlight.convert(mode="CURVES") == {'FINISHED'}
    converted = list(set(bpy.data.objects) - before)
    assert len(converted) == 1 and converted[0].type == 'CURVES'
    s.source = converted[0]
    bpy.context.view_layer.update()
    for fmt in ('KTX2','PNG'):
        s.texture_format = fmt
        s.basename = "synthetic-" + fmt.lower()
        assert bpy.ops.strandlight.bake() == {'FINISHED'}
        assert (out / (s.basename + '.glb')).is_file()
    print('STRANDLIGHT_SMOKE_OK', bpy.app.version_string, flush=True)

run()
