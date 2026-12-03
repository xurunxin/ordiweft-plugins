"""Restore omitted tokenizer resources from the unchanged pinned model revision."""

import argparse
import hashlib
import json
import os
from pathlib import Path

REVISION = "c39ce5ba981572cb187443877ff559dfb246ce63"
NAMES = ("chat_template.jinja", "added_tokens.json", "generation_config.json", "special_tokens_map.json")
TRANSPORT_MANIFEST = ".indextts-copy-sha256.json"


def resources_for_model(root):
    root = Path(root)
    pinned = json.loads((root / ".itt-model-manifest.json").read_text(encoding="utf-8"))
    if pinned.get("revisions", {}).get("IndexTeam/IndexTTS-2.5") != REVISION:
        return []
    packaged = Path(__file__).with_name("qwen-resources")
    provenance = json.loads((packaged / "provenance.json").read_text(encoding="utf-8"))
    if provenance["model_revision"] != REVISION or set(provenance["files"]) != set(NAMES):
        raise RuntimeError("unexpected pinned Qwen resource manifest")
    resources = []
    for name in NAMES:
        raw = (packaged / name).read_bytes()
        expected = provenance["files"][name]
        digest = hashlib.sha256(raw).hexdigest()
        blob = hashlib.sha1(f"blob {len(raw)}\0".encode() + raw).hexdigest()
        if digest != expected["sha256"] or blob != expected["git_blob_sha1"] or len(raw) != expected["bytes"]:
            raise RuntimeError("packaged tokenizer resource hash mismatch")
        rel = "qwen0.6bemo4-merge/" + name
        target = root / rel
        if target.is_symlink() or not target.parent.resolve().is_relative_to(root.resolve()):
            raise RuntimeError("Qwen resource path escapes model directory")
        if target.exists() and (not target.is_file() or target.read_bytes() != raw):
            raise RuntimeError("existing Qwen resource differs; preserve it for review")
        resources.append({"path": rel, "raw": raw, "bytes": len(raw), "sha256": digest,
                          "git_blob_sha1": blob, "origin": "pinned_qwen_resource",
                          "model_revision": REVISION, "source": expected["source"],
                          "missing": not target.exists()})
    return resources


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models", type=Path, required=True)
    args = parser.parse_args()
    root = args.models.absolute()
    base = Path("/opt/imgcanvas-indextts")
    if os.name == "nt" or root.resolve() != root or not root.is_relative_to(base) or root == base:
        parser.error("only an owned ext4 mirror under /opt/imgcanvas-indextts may be supplemented")
    manifest = root / TRANSPORT_MANIFEST
    if not manifest.is_file() or manifest.is_symlink():
        parser.error("verified model-copy receipt is required; original model directories are never modified")
    rows = json.loads(manifest.read_text(encoding="utf-8"))
    resources = resources_for_model(root)
    if not resources:
        parser.error("this resource supplement only applies to the pinned IndexTTS-2.5 revision")
    by_path = {row["path"]: row for row in rows}
    destination = root.parent / (root.name + "-qwen-resources.json")
    if destination.is_symlink():
        raise RuntimeError("resource receipt must not be a symbolic link")
    if destination.exists():
        previous = json.loads(destination.read_text(encoding="utf-8"))
        if previous.get("kind") != "indextts-pinned-qwen-resources" or previous.get("models") != str(root):
            raise RuntimeError("unowned resource receipt already exists")
    for resource in resources:
        previous = by_path.get(resource["path"])
        if previous and (previous["sha256"] != resource["sha256"] or previous["bytes"] != resource["bytes"]):
            raise RuntimeError("existing transfer receipt differs; preserve it for review")
    added = []
    for resource in resources:
        target = root / resource["path"]
        if resource["missing"]:
            with target.open("xb") as stream:
                stream.write(resource["raw"])
            os.chmod(target, 0o600)
            added.append(resource["path"])
        if hashlib.sha256(target.read_bytes()).hexdigest() != resource["sha256"]:
            raise RuntimeError("installed resource hash mismatch")
        row = {key: value for key, value in resource.items() if key not in ("raw", "missing")}
        if row["path"] in by_path:
            previous = by_path[row["path"]]
            if previous["sha256"] != row["sha256"] or previous["bytes"] != row["bytes"]:
                raise RuntimeError("existing transfer receipt differs; preserve it for review")
        else:
            rows.append(row)
    # Replace only this mirror's known transfer manifest, retaining every original row.
    temporary = manifest.with_name(manifest.name + ".qwen-update")
    with temporary.open("x", encoding="utf-8") as stream:
        json.dump(rows, stream, indent=2)
    os.chmod(temporary, 0o600)
    os.replace(temporary, manifest)
    receipt = {"kind": "indextts-pinned-qwen-resources", "models": str(root),
               "model_revision": REVISION, "added": added,
               "resources": [{k: v for k, v in r.items() if k not in ("raw", "missing")} for r in resources]}
    destination.write_text(json.dumps(receipt, indent=2), encoding="utf-8")
    os.chmod(destination, 0o600)
    print(json.dumps({"added": added, "verified_resources": len(resources), "revision": REVISION}), flush=True)


if __name__ == "__main__":
    main()
