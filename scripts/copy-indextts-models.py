"""Mirror pinned models from native Windows storage to a fresh WSL ext4 directory."""

import argparse
import hashlib
import io
import json
import re
import stat
import subprocess
import sys
import tarfile
import time
from pathlib import Path, PurePosixPath


MANIFEST = ".indextts-copy-sha256.json"
PREPARE = """
import sys
from pathlib import Path
assert sys.version_info >= (3,11), 'WSL Python 3.11 or newer is required'
base=Path('/opt/imgcanvas-indextts')
base.mkdir(mode=0o700,parents=True,exist_ok=True)
assert base.resolve()==base, 'Deployment root must not be a symlink'
target=Path(sys.argv[1])
assert target.parent.resolve().is_relative_to(base), 'Target escapes deployment root'
target.mkdir(mode=0o700,parents=True,exist_ok=False)
"""
VERIFY = """
import hashlib,json,os,re,sys
from pathlib import Path,PurePosixPath
root=Path(sys.argv[1]);manifest='.indextts-copy-sha256.json'
rows=json.loads((root/manifest).read_text())
expected=set()
for row in rows:
    rel=PurePosixPath(row['path'])
    assert not rel.is_absolute() and '..' not in rel.parts
    assert row['path'] not in expected and re.fullmatch('[0-9a-f]{64}',row['sha256'])
    expected.add(row['path'])
    path=root/row['path']
    assert not path.is_symlink() and path.is_file()
    with path.open('rb') as stream: digest=hashlib.file_digest(stream,'sha256').hexdigest()
    assert path.stat().st_size==row['bytes'] and digest==row['sha256'], 'Model byte/hash mismatch'
actual=set()
for path in root.rglob('*'):
    assert not path.is_symlink(), 'Unexpected copied link'
    os.chmod(path,0o700 if path.is_dir() else 0o600)
    if path.is_file():actual.add(path.relative_to(root).as_posix())
assert actual-{manifest}==expected, 'Copied file set differs'
print(json.dumps({'verified':True,'files':len(rows),'bytes':sum(r['bytes'] for r in rows)}),flush=True)
"""


class HashReader:
    def __init__(self, stream):
        self.stream, self.digest, self.bytes = stream, hashlib.sha256(), 0

    def read(self, size=-1):
        data = self.stream.read(size)
        self.digest.update(data)
        self.bytes += len(data)
        return data


def linked(path):
    return (path.is_symlink()
            or bool(getattr(path.lstat(), "st_file_attributes", 0)
                    & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 1024)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--distribution", required=True)
    parser.add_argument("--target", required=True, help="Fresh directory under /opt/imgcanvas-indextts")
    args = parser.parse_args()
    if sys.platform != "win32":
        parser.error("run this helper with native Windows Python, not a WSL Python")
    if sys.version_info < (3, 11):
        parser.error("native Windows Python 3.11 or newer is required")
    if not re.fullmatch(r"[A-Za-z0-9._-]+", args.distribution):
        parser.error("invalid WSL distribution name")
    target = PurePosixPath(args.target)
    if (not target.is_relative_to("/opt/imgcanvas-indextts")
            or target == PurePosixPath("/opt/imgcanvas-indextts") or ".." in target.parts):
        parser.error("target must be a fresh child of /opt/imgcanvas-indextts")
    if linked(args.source):
        parser.error("source must not be a link or reparse point")
    source = args.source.resolve(strict=True)
    if not re.fullmatch(r"[A-Za-z]:", source.drive):
        parser.error("source must be on a native Windows drive")
    if (source / MANIFEST).exists():
        parser.error("source contains a prior transfer receipt; use the original model directory")
    pinned = json.loads((source / ".itt-model-manifest.json").read_text(encoding="utf-8"))
    for entry in pinned["files"].values():
        rel = PurePosixPath(entry["path"])
        if rel.is_absolute() or ".." in rel.parts or "\\" in entry["path"]:
            parser.error("invalid pinned model path")
        path = source / entry["path"]
        if not path.is_file() or path.stat().st_size != entry["size"]:
            parser.error("model manifest is incomplete; finish the download or resumed transfer first")
    entries = sorted(source.rglob("*"))
    if any(linked(p) for p in entries):
        parser.error("source contains links; inspect them explicitly before copying")
    # The old CLI lock omits four tokenizer resources present at the same model
    # revision. Bundle only missing, hash-pinned resources into the fresh mirror.
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "deploy" / "indextts"))
    from qwen_resources import resources_for_model
    supplements = [entry for entry in resources_for_model(source) if entry["missing"]]
    wsl = ["wsl.exe", "-d", args.distribution, "-u", "root", "--"]
    subprocess.run(wsl + ["python3", "-c", PREPARE, str(target)], check=True)
    receiver = subprocess.Popen(wsl + ["tar", "--no-same-owner", "-xf", "-", "-C", str(target)],
                                stdin=subprocess.PIPE)
    rows, total, began = [], 0, time.monotonic()
    try:
        with tarfile.open(fileobj=receiver.stdin, mode="w|", bufsize=8 * 1024 * 1024,
                          dereference=True) as archive:
            for path in entries:
                if linked(path):
                    raise RuntimeError("source became a link during transfer")
                rel = path.relative_to(source).as_posix()
                info = archive.gettarinfo(str(path), arcname=rel)
                info.uid = info.gid = 0
                info.uname = info.gname = "root"
                info.mode = 0o700 if path.is_dir() else 0o600
                if path.is_dir():
                    archive.addfile(info)
                    continue
                if not path.is_file():
                    raise RuntimeError("unexpected model file kind")
                before = path.stat()
                with path.open("rb", buffering=8 * 1024 * 1024) as stream:
                    reader = HashReader(stream)
                    archive.addfile(info, reader)
                after = path.stat()
                if before.st_size != after.st_size or reader.bytes != before.st_size or before.st_mtime_ns != after.st_mtime_ns:
                    raise RuntimeError("source changed during transfer; preserve target for diagnosis")
                total += reader.bytes
                rows.append({"path": rel, "bytes": reader.bytes, "sha256": reader.digest.hexdigest()})
                if reader.bytes > 1_000_000:
                    print(json.dumps({"streamed": rel, "bytes": reader.bytes, "total_bytes": total,
                                      "elapsed_seconds": round(time.monotonic() - began, 1)}), flush=True)
            for supplement in supplements:
                info = tarfile.TarInfo(supplement["path"])
                info.size, info.mode = supplement["bytes"], 0o600
                archive.addfile(info, io.BytesIO(supplement["raw"]))
                rows.append({k: v for k, v in supplement.items() if k not in ("raw", "missing")})
                total += supplement["bytes"]
            raw = json.dumps(rows, indent=2).encode()
            info = tarfile.TarInfo(MANIFEST)
            info.size, info.mode = len(raw), 0o600
            archive.addfile(info, io.BytesIO(raw))
        receiver.stdin.close()
        if receiver.wait() != 0:
            raise RuntimeError("WSL receiver failed; preserve the incomplete target")
    except BaseException:
        receiver.stdin.close()
        receiver.wait()
        raise
    subprocess.run(wsl + ["python3", "-c", VERIFY, str(target)], check=True)
    print(json.dumps({"target": str(target), "files": len(rows), "bytes": total,
                      "seconds": round(time.monotonic() - began, 1)}), flush=True)


if __name__ == "__main__":
    main()
