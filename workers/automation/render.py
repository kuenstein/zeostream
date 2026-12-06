"""Render an approved local source into a validated Facebook MP4."""
import argparse
import json
import pathlib
import subprocess
import tempfile
import os
import math

def render(source, destination, duration=60, width=720, *, expected_duration=None):
    source = pathlib.Path(source).resolve(strict=True)
    destination = pathlib.Path(destination).resolve()
    if not source.is_file() or source == destination:
        raise ValueError("Invalid source or destination")
    full_episode = duration is None
    if (not full_episode and (type(duration) is not int or not 15 <= duration <= 90)) or width not in (720, 1080):
        raise ValueError("Unsupported clip settings")
    expected = None
    if full_episode:
        source_info = json.loads(subprocess.check_output([
            "ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe",
            "-show_format", "-of", "json", str(source)
        ], timeout=30, stderr=subprocess.DEVNULL))
        expected = float(source_info["format"]["duration"])
        if not math.isfinite(expected) or not 0 < expected <= 900 or source.stat().st_size > 100 * 1024**2:
            raise ValueError("Full episode exceeds export bounds")
        if expected_duration is not None and (
                not isinstance(expected_duration, (int, float)) or not math.isfinite(expected_duration) or
                not 0 < expected_duration <= 900 or abs(expected - expected_duration) > 1):
            raise ValueError("Full episode source is incomplete")
    height = width * 16 // 9
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination.parent) as tmp:
        output = pathlib.Path(tmp) / "clip.mp4"
        command = [
            "ffmpeg", "-nostdin", "-v", "error", "-xerror",
            "-protocol_whitelist", "file,pipe", "-i", str(source),
        ]
        if not full_episode:
            command += ["-t", str(duration)]
        else:
            # Stop before filling the persistent volume. Duration/size checks
            # below reject a limited output instead of publishing it truncated.
            command += ["-fs", str(100 * 1024**2 + 1)]
        command += ["-map", "0:v:0", "-map", "0:a:0?",
            "-vf", f"scale={width}:{height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1",
            "-c:v", "libx264", "-preset", "fast", "-crf", "23",
            "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k",
            "-threads", "2", "-movflags", "+faststart", str(output)
        ]
        subprocess.run(command, check=True, timeout=1200 if full_episode else 300,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        info = json.loads(subprocess.check_output([
            "ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe", "-show_streams", "-show_format",
            "-of", "json", str(output)
        ], timeout=30, stderr=subprocess.DEVNULL))
        video = next(s for s in info["streams"] if s["codec_type"] == "video")
        actual = float(info["format"]["duration"])
        if (video["codec_name"] != "h264" or video["width"] != width
                or video["height"] != height or not math.isfinite(actual) or actual <= 0
                or any(s.get("codec_name") != "aac" for s in info["streams"] if s.get("codec_type") == "audio")
                or (full_episode and (abs(actual - expected) > 1 or actual > 901 or output.stat().st_size > 100 * 1024**2))
                or (full_episode and expected_duration is not None and abs(actual - expected_duration) > 1)
                or (not full_episode and actual > duration + 1)):
            raise ValueError("Output validation failed")
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-xerror",
                        "-protocol_whitelist", "file,pipe", "-i", str(output), "-f", "null", "-"],
                       check=True, timeout=300, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        os.replace(output, destination)
    return {"duration": actual, "width": width, "height": height, "format": "mp4"}

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source")
    parser.add_argument("destination")
    parser.add_argument("--duration", type=int, default=60)
    parser.add_argument("--width", type=int, default=720)
    args = parser.parse_args()
    print(json.dumps(render(args.source, args.destination, args.duration, args.width)))

