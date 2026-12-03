"""Loopback worker for pinned Depth Anything V2 and Depth Anything 3 checkpoints."""

import argparse
import hashlib
import hmac
import json
import math
import os
import re
import shutil
import sys
import tempfile
import threading
import time
from fractions import Fraction
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import av
import cv2
import numpy as np
import torch
from PIL import Image, ImageOps


MODELS = {model["name"]: model for model in json.loads(
    Path(__file__).with_name("models.json").read_text(encoding="utf-8")
)}
RESOLUTIONS = {str(preset["longEdge"]): preset for preset in json.loads(
    Path(__file__).with_name("resolutions.json").read_text(encoding="utf-8")
)}
DEFAULT_LONG_EDGE = next(iter(RESOLUTIONS))
JOB_PATH = re.compile(r"/v1/(depth|image-depth)/([A-Za-z0-9_-]{1,128})")
MAX_BYTES = 47 * 1024 * 1024
MAX_IMAGE_PIXELS = 16_777_216
MAX_FRAMES = 900
MAX_SECONDS = 30
MAX_DECODED_PIXELS = 500_000_000
WINDOW = 12
OVERLAP = 4


class ModelPool:
    def __init__(self, upstreams, weights_dir, names):
        if not torch.cuda.is_available():
            raise RuntimeError("CUDA PyTorch and a supported GPU are required")
        self.paths = {}
        for name in names:
            spec = MODELS[name]
            weights = weights_dir / name / spec["weights"]
            with weights.open("rb") as source:
                if hashlib.file_digest(source, "sha256").hexdigest() != spec["sha256"]:
                    raise ValueError(f"{name} checkpoint SHA-256 does not match")
            self.paths[name] = weights
        for upstream in upstreams:
            sys.path.insert(0, str(upstream))
        self.name = None
        self.model = None

    def get(self, name):
        if name == self.name:
            return self.model
        # Requests share one slot and only one checkpoint occupies the GPU.
        self.name, self.model = None, None
        torch.cuda.empty_cache()
        spec = MODELS[name]
        load = load_da3 if spec["family"] == "da3" else load_da2
        self.model = load(spec, self.paths[name])
        self.name = name
        return self.model


def load_da3(spec, weights):
    from depth_anything_3.cfg import create_object, load_config
    from depth_anything_3.registry import MODEL_REGISTRY
    from depth_anything_3.utils.io.input_processor import InputProcessor
    from safetensors.torch import load_file

    model = create_object(load_config(MODEL_REGISTRY[spec["preset"]]))
    tensors = load_file(weights)
    if any(not key.startswith("model.") for key in tensors):
        raise ValueError("unexpected Depth Anything 3 checkpoint keys")
    state = {key.removeprefix("model."): value for key, value in tensors.items()}
    mismatch = model.load_state_dict(state, strict=False)
    # Official checkpoints omit unused intermediate auxiliary heads.
    auxiliary = r"head\.scratch\.output_conv2_aux\.[123]\.2\.(weight|bias)"
    if mismatch.unexpected_keys or any(not re.fullmatch(auxiliary, key) for key in mismatch.missing_keys):
        raise ValueError("checkpoint does not match the pinned DA3 architecture")
    preprocess = InputProcessor()

    def prepare(frames, input_size):
        images, _, _ = preprocess(frames, process_res=input_size, num_workers=2)
        return images

    return model.cuda().eval(), prepare


def load_da2(spec, weights):
    from depth_anything_v2.dpt import DepthAnythingV2
    from depth_anything_v2.util.transform import NormalizeImage, PrepareForNet, Resize
    from torchvision.transforms import Compose

    model = DepthAnythingV2(encoder=spec["encoder"], features=spec["features"], out_channels=spec["out_channels"])
    model.load_state_dict(torch.load(weights, map_location="cpu", weights_only=True))

    def prepare(frames, input_size):
        transform = Compose([
            Resize(input_size, input_size, resize_target=False, keep_aspect_ratio=True,
                   ensure_multiple_of=14, resize_method="upper_bound", image_interpolation_method=cv2.INTER_CUBIC),
            NormalizeImage(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
            PrepareForNet(),
        ])
        return torch.from_numpy(np.stack([transform({"image": frame / 255.0})["image"] for frame in frames]))

    return model.cuda().eval(), prepare


class Canceled(Exception):
    pass


def decode(path, long_edge, check_cancel):
    frames, pts = [], []
    with av.open(str(path), format="mov", options={"enable_drefs": "0"}) as video:
        if not video.streams.video:
            raise ValueError("video track required")
        stream = video.streams.video[0]
        rate = stream.average_rate
        if not rate or rate > 120:
            raise ValueError("video frame rate is unsupported")
        final_duration = None
        time_base = stream.time_base
        if not time_base or time_base.denominator > 1_000_000_000:
            raise ValueError("video time base is unsupported")
        for frame in video.decode(stream):
            check_cancel()
            if frame.pts is None or frame.time_base != time_base:
                raise ValueError("video frame timestamp is unavailable")
            if pts and frame.pts <= pts[-1]:
                raise ValueError("video frame timestamps must increase")
            if len(frames) == MAX_FRAMES or pts and (frame.pts - pts[0]) * time_base >= MAX_SECONDS:
                raise ValueError("video exceeds frame or duration limit")
            if (frame.width * frame.height > 4096 * 2160 or frame.rotation != 0
                    or not 1 / 4 <= frame.width / frame.height <= 4):
                raise ValueError("video dimensions or rotation are unsupported")
            scale = min(1, long_edge / max(frame.width, frame.height))
            width = max(2, min(round(frame.width * scale / 2), frame.width // 2) * 2)
            height = max(2, min(round(frame.height * scale / 2), frame.height // 2) * 2)
            if (len(frames) + 1) * width * height > MAX_DECODED_PIXELS:
                raise ValueError("video exceeds decoded pixel budget")
            if frames and frames[0].shape[:2] != (height, width):
                raise ValueError("video frame dimensions changed")
            frames.append(frame.to_ndarray(format="rgb24", width=width, height=height))
            pts.append(frame.pts)
            final_duration = frame.duration
        if not frames:
            raise ValueError("video has no decoded frames")
        if not final_duration:
            final_duration = pts[-1] - pts[-2] if len(pts) > 1 else round(1 / rate / time_base)
        if not final_duration or (pts[-1] - pts[0] + final_duration) * time_base > MAX_SECONDS:
            raise ValueError("video exceeds duration limit")
        start = pts[0]
        return frames, [(value - start) for value in pts], final_duration, time_base, rate


def decode_image(path, long_edge, check_cancel):
    check_cancel()
    try:
        with Image.open(path, formats=("PNG", "JPEG", "WEBP")) as image:
            width, height = image.size
            if (width * height > MAX_IMAGE_PIXELS or not 1 / 4 <= width / height <= 4
                    or getattr(image, "n_frames", 1) != 1):
                raise ValueError("image dimensions or frame count are unsupported")
            oriented = ImageOps.exif_transpose(image).convert("RGB")
            oriented.thumbnail((long_edge, long_edge), Image.Resampling.LANCZOS)
            check_cancel()
            return np.asarray(oriented)
    except (OSError, Image.DecompressionBombError) as error:
        raise ValueError("unsupported or invalid image") from error


def infer(network, frames, input_size, multiview, check_cancel):
    model, preprocess = network
    stride = WINDOW - OVERLAP if multiview else WINDOW
    use_autocast = torch.cuda.get_device_capability()[0] >= 7
    dtype = torch.bfloat16 if torch.cuda.is_bf16_supported(including_emulation=False) else torch.float16
    depths = None
    previous_end = 0
    gpu_seconds = 0.0
    started = time.perf_counter()
    torch.cuda.reset_peak_memory_stats()
    try:
        with torch.inference_mode():
            for start in range(0, len(frames), stride):
                check_cancel()
                end = min(start + WINDOW, len(frames))
                images = preprocess(frames[start:end], input_size)
                input_height, input_width = images.shape[-2:]
                images = images.to("cuda")
                before = torch.cuda.Event(enable_timing=True)
                after = torch.cuda.Event(enable_timing=True)
                before.record()
                with torch.autocast("cuda", dtype=dtype, enabled=use_autocast):
                    if multiview:
                        prediction = model(images.unsqueeze(0), ref_view_strategy="middle").depth[0].squeeze(-1)
                    else:
                        prediction = model(images)
                after.record()
                current = prediction.float().cpu().numpy()
                gpu_seconds += before.elapsed_time(after) / 1000
                del prediction, images
                check_cancel()
                if (current.ndim != 3 or len(current) != end - start or not np.isfinite(current).all()
                        or multiview and (current <= 0).any()):
                    raise RuntimeError("invalid depth prediction")
                if depths is None:
                    depths = np.empty((len(frames), *current.shape[1:]), dtype=np.float32)
                overlap = previous_end - start
                if overlap > 0:
                    # DA3 window scales may differ. Match depth on the same source frames.
                    reference = depths[start:previous_end]
                    ratio = reference[:, ::4, ::4] / current[:overlap, ::4, ::4]
                    current *= np.median(ratio)
                    blend = np.linspace(0, 1, overlap + 2, dtype=np.float32)[1:-1, None, None]
                    current[:overlap] = reference * (1 - blend) + current[:overlap] * blend
                depths[start:end] = current
                previous_end = end
                if end == len(frames):
                    break
        return (
            depths, (input_width, input_height), gpu_seconds,
            time.perf_counter() - started, torch.cuda.max_memory_allocated(),
        )
    finally:
        torch.cuda.synchronize()


def encode(path, signal, size, pts, last_duration, time_base, rate, invert, check_cancel):
    if len(signal) != len(pts):
        raise RuntimeError("invalid depth result")
    low, multiplier = depth_levels(signal)
    # Encode with a rational track time base and explicit display durations.
    tick = Fraction(1, time_base.denominator)
    ticks = [value * time_base.numerator for value in pts]
    end = ticks[-1] + last_duration * time_base.numerator
    durations = dict(zip(ticks, (b - a for a, b in zip(ticks, ticks[1:] + [end]))))
    with av.open(str(path), "w", format="mp4", options={
        "movflags": "+faststart", "video_track_timescale": str(tick.denominator),
    }) as video:
        stream = video.add_stream("libx264", rate=rate, options={
            "crf": "18", "preset": "fast", "bf": "0",
        })
        stream.width, stream.height = size
        stream.pix_fmt = "yuv420p"
        stream.time_base = stream.codec_context.time_base = tick

        def write(packets):
            for packet in packets:
                packet.duration = durations[packet.pts]
                video.mux(packet)

        for depth, timestamp in zip(signal, ticks):
            check_cancel()
            gray = to_gray(depth, size, low, multiplier, invert)
            frame = av.VideoFrame.from_ndarray(gray, format="gray")
            frame = frame.reformat(format="yuv420p")
            frame.pts, frame.time_base = timestamp, tick
            write(stream.encode(frame))
        write(stream.encode())
    if path.stat().st_size > MAX_BYTES:
        raise ValueError("depth MP4 exceeds output limit")


def depth_levels(signal):
    low, high = np.percentile(signal[:, ::4, ::4], [2, 98])
    if not math.isfinite(low) or not math.isfinite(high):
        raise RuntimeError("invalid depth result")
    return low, 255 / (high - low) if high > low else 0


def to_gray(depth, size, low, multiplier, invert):
    resized = cv2.resize(depth, size, interpolation=cv2.INTER_LINEAR)
    gray = np.rint((resized - low) * multiplier).clip(0, 255).astype(np.uint8)
    return 255 - gray if invert else gray


def convert(pool, name, job, source, output, invert, resolution, check_cancel, *, kind="video"):
    started = time.perf_counter()
    if kind == "image":
        frames = [decode_image(source, resolution["longEdge"], check_cancel)]
    else:
        frames, pts, duration, time_base, rate = decode(source, resolution["longEdge"], check_cancel)
    size = frames[0].shape[1], frames[0].shape[0]
    frame_count = len(frames)
    decode_seconds = time.perf_counter() - started
    loading = time.perf_counter()
    model = pool.get(name)
    load_seconds = time.perf_counter() - loading
    check_cancel()
    input_size = resolution["inputSize"]
    multiview = MODELS[name]["family"] == "da3"
    print(json.dumps({"state": "inference", "job": job, "model": name}), flush=True)
    depths, input_shape, gpu_seconds, inference_seconds, peak = infer(model, frames, input_size, multiview, check_cancel)
    del frames
    encoding = time.perf_counter()
    # DA3 predicts optical depth. DA2 relative depth already increases near the camera.
    signal = np.reciprocal(np.maximum(depths, 1e-6)) if multiview else depths
    if kind == "image":
        low, multiplier = depth_levels(signal)
        Image.fromarray(to_gray(signal[0], size, low, multiplier, invert)).save(output, format="PNG")
    else:
        encode(output, signal, size, pts, duration, time_base, rate, invert, check_cancel)
    check_cancel()
    print(json.dumps({
        "job": job, "model": name, "inputSize": input_size, "modelLoadSeconds": round(load_seconds, 3),
        "longEdge": resolution["longEdge"], "inputWidth": input_shape[0], "inputHeight": input_shape[1],
        "kind": kind, "frames": frame_count, "width": size[0], "height": size[1],
        "gpu": torch.cuda.get_device_name(), "gpuForwardSeconds": round(gpu_seconds, 3),
        "inferenceSeconds": round(inference_seconds, 3), "peakCudaAllocatedBytes": peak,
        "decodeSeconds": round(decode_seconds, 3), "encodeSeconds": round(time.perf_counter() - encoding, 3),
        "workerSeconds": round(time.perf_counter() - started, 3),
    }), flush=True)


def serve(pool, listen, port, token):
    guard = threading.Lock()
    active = None
    bearer = "Bearer " + token

    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            self.request.settimeout(20)
            super().setup()

        def authorized_job(self):
            match = JOB_PATH.fullmatch(self.path)
            if not match:
                self.send_error(404)
                return None
            authorization = self.headers.get("Authorization", "").encode()
            if not hmac.compare_digest(authorization, bearer.encode()):
                self.send_error(403)
                return None
            return match[1], match[2]

        def do_DELETE(self):
            identity = self.authorized_job()
            if identity is None:
                return
            with guard:
                found = active is not None and active[0] == identity
                if found:
                    active[1].set()
            if not found:
                self.send_error(404)
                return
            self.send_response(202)
            self.end_headers()

        def do_POST(self):
            nonlocal active
            identity = self.authorized_job()
            if identity is None:
                return
            route, job = identity
            kind = "image" if route == "image-depth" else "video"
            content_type = "image/png" if kind == "image" else "video/mp4"
            length = self.headers.get("Content-Length", "")
            polarity = self.headers.get("X-Depth-Polarity", "")
            name = self.headers.get("X-Depth-Model", "")
            resolution = RESOLUTIONS.get(self.headers.get("X-Depth-Long-Edge", DEFAULT_LONG_EDGE))
            if (not length.isascii() or not length.isdecimal() or len(length) > 8
                    or not 0 < int(length) <= MAX_BYTES
                    or polarity not in ("near-white", "near-black") or name not in pool.paths
                    or resolution is None):
                self.send_error(400, "invalid depth request")
                return
            stopped = threading.Event()
            with guard:
                busy = active is not None
                if not busy:
                    active = (identity, stopped)
            if busy:
                self.send_error(429, "GPU busy")
                return

            def check_cancel():
                if stopped.is_set():
                    raise Canceled()

            try:
                with tempfile.TemporaryDirectory(prefix="ordiweft-depth-") as directory:
                    source, output = Path(directory) / "source", Path(directory) / "depth"
                    try:
                        remaining = int(length)
                        with source.open("wb") as destination:
                            while remaining:
                                check_cancel()
                                block = self.rfile.read(min(remaining, 1 << 20))
                                if not block:
                                    raise ValueError("incomplete media upload")
                                destination.write(block)
                                remaining -= len(block)
                        convert(pool, name, job, source, output, polarity == "near-black", resolution, check_cancel, kind=kind)
                    finally:
                        with guard:
                            active = None
                    check_cancel()
                    self.send_response(200)
                    self.send_header("Content-Type", content_type)
                    self.send_header("Content-Length", str(output.stat().st_size))
                    self.end_headers()
                    with output.open("rb") as result:
                        shutil.copyfileobj(result, self.wfile)
            except Canceled:
                print(json.dumps({"state": "canceled", "job": job, "model": name}), flush=True)
                self.send_error(409, "depth processing canceled")
            except (av.FFmpegError, ValueError) as error:
                print(f"{kind} rejected: {type(error).__name__}", file=sys.stderr, flush=True)
                self.send_error(422, f"unsupported or invalid {kind}")
            except (BrokenPipeError, ConnectionResetError, TimeoutError):
                return
            except Exception as error:
                print(f"Depth processing failed: {type(error).__name__}", file=sys.stderr, flush=True)
                self.send_error(500, "depth processing failed")
            finally:
                with guard:
                    if active is not None and active[1] is stopped:
                        active = None

        def do_GET(self):
            if self.path != "/healthz":
                self.send_error(404)
                return
            self.send_response(204)
            self.end_headers()

    with ThreadingHTTPServer((listen, port), Handler) as server:
        print(f"Depth worker ready on {listen}:{port}", flush=True)
        server.serve_forever()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--upstream", type=Path, help="Depth Anything 3 checkout")
    parser.add_argument("--da2-upstream", type=Path, help="Depth Anything V2 checkout")
    parser.add_argument("--weights-dir", type=Path, required=True)
    parser.add_argument("--models", default=",".join(MODELS), help="installed checkpoints, comma separated")
    parser.add_argument("--listen", choices=("127.0.0.1", "0.0.0.0"), default="127.0.0.1", help="bind all interfaces only inside a private service container")
    parser.add_argument("--port", type=int, default=28743)
    args = parser.parse_args()
    token = os.environ.get("VIDEO_DEPTH_TOKEN", "")
    if len(token) < 32 or not token.isascii():
        parser.error("VIDEO_DEPTH_TOKEN must contain at least 32 ASCII characters")
    cv2.setNumThreads(1)
    torch.set_num_threads(4)
    names = args.models.split(",")
    if len(set(names)) != len(names) or any(name not in MODELS for name in names):
        parser.error("select distinct models from " + ",".join(MODELS))
    families = {MODELS[name]["family"] for name in names}
    upstreams = []
    if "da3" in families:
        if args.upstream is None:
            parser.error("--upstream is required for DA3 models")
        upstreams.append((args.upstream / "src").resolve(strict=True))
    if "da2" in families:
        if args.da2_upstream is None:
            parser.error("--da2-upstream is required for DA2 models")
        upstreams.append(args.da2_upstream.resolve(strict=True))
    serve(ModelPool(upstreams, args.weights_dir, names), args.listen, args.port, token)


if __name__ == "__main__":
    main()
