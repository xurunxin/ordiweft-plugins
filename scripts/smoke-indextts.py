"""Opt-in real IndexTTS generation. Never retries a submitted generation."""

import argparse
import hashlib
import io
import json
import os
import time
import urllib.request
import urllib.parse
import uuid
import wave
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default=os.getenv("ITT_URL", "http://127.0.0.1:8095"))
    parser.add_argument("--key-file", type=Path)
    parser.add_argument("--reference", type=Path, required=True)
    parser.add_argument("--emotion-reference", type=Path)
    parser.add_argument("--emotion", choices=("speaker", "vector", "text", "audio", "auto"), default="vector")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--overwrite", action="store_true")
    parser.add_argument("--wait", type=int, default=600)
    args = parser.parse_args()
    if args.output.exists() and not args.overwrite:
        parser.error("output already exists; choose a new path or explicitly use --overwrite")
    key = os.getenv("ITT_API_KEY", "")
    if args.key_file:
        key = args.key_file.read_text(encoding="utf-8").strip()
        if key.startswith("ITT_API_KEY="):
            key = key.split("=", 1)[1].strip()
    if not key:
        parser.error("set ITT_API_KEY or --key-file")
    url = args.url.rstrip("/")
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc or parsed.username or parsed.password:
        parser.error("URL must be HTTP(S) without embedded credentials")

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None

    opener = urllib.request.build_opener(NoRedirect)

    def request(path, body=None, binary=False, idem=None):
        headers = {"Authorization": "Bearer " + key}
        if body is not None:
            headers["Content-Type"] = "application/octet-stream" if binary else "application/json"
            if not binary:
                body = json.dumps(body, ensure_ascii=False).encode()
        if idem:
            headers["Idempotency-Key"] = idem
        req = urllib.request.Request(url + path, data=body, headers=headers)
        with opener.open(req, timeout=60) as response:
            raw = response.read()
            return raw if path.endswith("/audio") else json.loads(raw)

    status = request("/v1/status")
    caps = request("/v1/capabilities")
    if (status.get("state") != "ready" or status.get("service") != "indextts-agent"
            or status.get("backend") != "indextts" or caps.get("backend") != "indextts"
            or caps.get("model") != "IndexTeam/IndexTTS-2.5"):
        raise RuntimeError("real model must be ready; transport fixtures are rejected")
    if args.emotion in ("text", "auto") and not caps["text_emotion_enabled"]:
        raise RuntimeError("text emotion is not enabled on the server")
    asset = request("/v1/assets", args.reference.read_bytes(), binary=True)
    body = {"speaker": asset["id"], "text": "欢迎使用本地语音合成。", "seed": 42,
            "duration_factor": 1, "num_beams": 1}
    if args.emotion == "vector":
        body["emotion_vector"] = [0.4, 0, 0, 0, 0, 0, 0, 0.2]
    elif args.emotion == "text":
        body.update(emotion_text="平静而友好", emotion_alpha=0.6)
    elif args.emotion == "auto":
        body.update(emotion_auto=True, emotion_alpha=0.6)
    elif args.emotion == "audio":
        if not args.emotion_reference:
            parser.error("audio mode requires --emotion-reference")
        emotion = request("/v1/assets", args.emotion_reference.read_bytes(), binary=True)
        body.update(emotion_audio=emotion["id"], emotion_alpha=0.6)
    job = request("/v1/jobs", body, idem="docker-smoke-" + uuid.uuid4().hex)["job"]
    print(json.dumps({"job_id": job["id"], "backend": caps["backend"], "emotion": args.emotion}), flush=True)
    deadline = time.monotonic() + args.wait
    previous = None
    while time.monotonic() < deadline:
        job = request("/v1/jobs/" + job["id"])
        if job["state"] != previous:
            print(json.dumps({"job_id": job["id"], "state": job["state"]}), flush=True)
            previous = job["state"]
        if job["state"] == "succeeded":
            break
        if job["state"] in ("failed", "cancelled", "interrupted"):
            code = (job.get("error") or {}).get("code", "GENERATION_TERMINATED")
            raise RuntimeError("remote generation terminated: " + str(code))
        time.sleep(2)
    if job["state"] != "succeeded":
        raise TimeoutError("job continues remotely; inspect its ID before submitting anything else")
    audio = request("/v1/jobs/" + job["id"] + "/audio")
    digest = hashlib.sha256(audio).hexdigest()
    with wave.open(io.BytesIO(audio)) as wav:
        duration = wav.getnframes() / wav.getframerate()
        rate, channels = wav.getframerate(), wav.getnchannels()
    result = job["result"]
    if (result["sha256"] != digest or result["bytes"] != len(audio)
            or result["sample_rate"] != rate or result["channels"] != channels
            or abs(result["duration_seconds"] - duration) >= 0.001):
        raise RuntimeError("downloaded WAV does not match the server's reported metadata")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("wb" if args.overwrite else "xb") as destination:
        destination.write(audio)
    print(json.dumps({"job_id": job["id"], "sha256": digest, "bytes": len(audio),
                      "duration_seconds": duration, "sample_rate": rate,
                      "generation_seconds": result["generation_seconds"],
                      "peak_gpu_allocated_mb": result.get("peak_gpu_allocated_mb"),
                      "output": str(args.output)}), flush=True)


if __name__ == "__main__":
    main()
