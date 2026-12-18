"""Offline Basis/UASTC transcode and self-check; PNG path requires no Node."""
import hashlib,json,os,shutil,subprocess
from pathlib import Path
def encode_ktx(side,rgb_bottom,count,config=None):
    import numpy as np
    root=Path(__file__).resolve().parent
    node=config or shutil.which('node')
    if not node or Path(node).name.lower() not in ('node','node.exe') or not Path(node).is_file():
        raise ValueError("压缩需要本机 Node.js。安装或在插件首选项选 node.exe/node，也可手动选择 PNG。不会自动下载。")
    hashes={'basis_encoder.cjs':'9244d4b6b277ab4f2b4a411e6b19e9e6fdf15a1df0b0da171c4b4b542019d888','basis_encoder.wasm':'360b23bb28f9fe08e7078dfaaed7a3eaef3966e659942bab7137d99fa5291cc5'}
    for name,expected in hashes.items():
        if hashlib.sha256((root/'vendor'/name).read_bytes()).hexdigest()!=expected:
            raise ValueError('Basis 压缩组件校验未通过；请重新安装原 ZIP。')
    rgb=np.frombuffer(rgb_bottom,dtype='B').reshape(side,side,3)
    top=np.full((side,side,4),255,'B');top[:,:,:3]=rgb[::-1]
    # The local command consumes only RGB bytes through stdin; no scene/asset paths are passed.
    env={k:v for k,v in os.environ.items() if not k.upper().startswith('NODE_')}
    r=subprocess.run([str(node),str(root/'ktx_worker.cjs'),str(side),str(count)],input=top.tobytes(),capture_output=True,
                     env=env,timeout=300,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),check=False)
    diag=r.stderr.decode('utf8','replace')
    if r.returncode or 'SL_KTX_OK ' not in diag:raise RuntimeError('本机 KTX2 编码/回读失败：'+diag[-350:])
    stats=json.loads(diag.split('SL_KTX_OK ')[-1].splitlines()[0])
    return r.stdout,stats
