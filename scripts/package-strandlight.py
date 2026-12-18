"""Build (or verify) the exact offline Blender add-on ZIP, using Python 3.8+."""
from io import BytesIO
from pathlib import Path
import argparse, hashlib, zipfile

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "blender/strandlight_baker"
ZIP = ROOT / "downloads/strandlight-baker-0.1.0.zip"
FILES = (
    "__init__.py", "baking.py", "codec.py", "core.py", "geometry.py",
    "ktx_worker.cjs", "GUIDE.md", "vendor/basis_encoder.cjs", "vendor/basis_encoder.wasm",
    "vendor/LICENSE", "vendor/NOTICE", "vendor/SOURCES.txt", "vendor/THIRD_PARTY.txt", "vendor/zstd_LICENSE",
)

def build():
    buffer = BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_STORED) as z:
        for name in sorted(FILES):
            source = SRC / name
            if source.resolve() != source or not source.is_file():
                raise ValueError("Missing or unsafe package input: " + name)
            info = zipfile.ZipInfo("strandlight_baker/" + name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            z.writestr(info, source.read_bytes())
    return buffer.getvalue()

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="verify committed ZIP without writing")
    args = parser.parse_args()
    blob = build()
    if args.check:
        if not ZIP.is_file() or ZIP.read_bytes() != blob:
            raise SystemExit("Installer mismatch; rebuild with scripts/package-strandlight.py.")
    else:
        ZIP.parent.mkdir(exist_ok=True)
        ZIP.write_bytes(blob)
    print(hashlib.sha256(blob).hexdigest(), ZIP.name)
