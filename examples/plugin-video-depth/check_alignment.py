"""Compare decoded video frame timestamps and durations using ffprobe."""

import argparse
import json
import subprocess
from fractions import Fraction
from pathlib import Path


def probe(path):
    result = subprocess.run([
        "ffprobe", "-v", "error", "-show_frames", "-show_streams", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,time_base,duration_ts,codec_name,pix_fmt:"
        "frame=best_effort_timestamp", "-of", "json", str(path),
    ], check=True, capture_output=True)
    data = json.loads(result.stdout)
    stream = data["streams"][0]
    time_base = Fraction(stream["time_base"])
    frames = data["frames"]
    start = frames[0]["best_effort_timestamp"]
    pts = [(frame["best_effort_timestamp"] - start) * time_base for frame in frames]
    duration = stream["duration_ts"] * time_base
    return stream, pts, duration


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    _, source_pts, source_duration = probe(args.input)
    stream, output_pts, output_duration = probe(args.output)
    if stream["codec_name"] != "h264" or stream["pix_fmt"] != "yuv420p":
        raise SystemExit("The depth MP4 must be H.264/yuv420p")
    if len(source_pts) != len(output_pts):
        raise SystemExit(f"Frame counts differ: {len(source_pts)} input / {len(output_pts)} output")
    max_error = max(abs(source - output) for source, output in zip(source_pts, output_pts))
    duration_error = abs(source_duration - output_duration)
    print(json.dumps({
        "frames": len(output_pts), "width": stream["width"], "height": stream["height"],
        "sourceDurationSeconds": float(source_duration), "outputDurationSeconds": float(output_duration),
        "maxFramePTSErrorSeconds": float(max_error), "durationErrorSeconds": float(duration_error),
    }, indent=2))
    if max_error != 0 or duration_error != 0:
        raise SystemExit("Video timelines differ")


if __name__ == "__main__":
    main()
