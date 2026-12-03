"""Download and verify the selected checkpoints during deployment."""

import argparse
import hashlib
import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen


def download(model, weights_dir):
    name = model["name"]
    destination = weights_dir / name / model["weights"]
    if destination.exists():
        with destination.open("rb") as source:
            if hashlib.file_digest(source, "sha256").hexdigest() != model["sha256"]:
                raise ValueError(f"{name}: existing checkpoint SHA-256 mismatch at {destination}")
        print(f"{name}: existing checkpoint verified", flush=True)
        return

    destination.parent.mkdir(parents=True, exist_ok=True)
    print(f"{name}: downloading checkpoint", flush=True)
    digest = hashlib.sha256()
    temporary = None
    try:
        with urlopen(model["url"], timeout=60) as source:
            with NamedTemporaryFile(dir=destination.parent, suffix=".download", delete=False) as output:
                temporary = Path(output.name)
                while block := source.read(1 << 20):
                    output.write(block)
                    digest.update(block)
        if digest.hexdigest() != model["sha256"]:
            raise ValueError(f"{name}: downloaded checkpoint SHA-256 mismatch")
        temporary.replace(destination)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
    print(f"{name}: checkpoint verified and saved", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models", required=True, help="enabled model names, comma separated")
    parser.add_argument("--weights-dir", type=Path, default=Path("weights"))
    args = parser.parse_args()
    models = {model["name"]: model for model in json.loads(
        Path(__file__).with_name("models.json").read_text(encoding="utf-8")
    )}
    names = args.models.split(",")
    if len(set(names)) != len(names) or any(name not in models for name in names):
        parser.error("select distinct models from " + ",".join(models))
    try:
        for name in names:
            download(models[name], args.weights_dir)
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
