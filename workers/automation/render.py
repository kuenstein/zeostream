"""Render an approved local source into a Facebook-compatible promotional clip."""
import argparse
import json
import pathlib
import subprocess
import tempfile
import os

def render(source, destination, duration=60, width=720):
    source = pathlib.Path(source).resolve(strict=True)
    destination = pathlib.Path(destination).resolve()
    if not source.is_file() or source == destination:
        raise ValueError("Invalid source or destination")
    if not 15 <= duration <= 90 or width not in (720, 1080):
        raise ValueError("Unsupported clip settings")
    height = width * 16 // 9
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination.parent) as tmp:
        output = pathlib.Path(tmp) / "clip.mp4"
        subprocess.run([
            "ffmpeg", "-nostdin", "-v", "error", "-xerror",
            "-protocol_whitelist", "file,pipe", "-i", str(source),
            "-t", str(duration), "-map", "0:v:0", "-map", "0:a:0?",
            "-vf", f"scale={width}:{height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1",
            "-c:v", "libx264", "-preset", "fast", "-crf", "23",
            "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k",
            "-movflags", "+faststart", str(output)
        ], check=True, timeout=300)
        info = json.loads(subprocess.check_output([
            "ffprobe", "-v", "error", "-show_streams", "-show_format",
            "-of", "json", str(output)
        ], timeout=30))
        video = next(s for s in info["streams"] if s["codec_type"] == "video")
        actual = float(info["format"]["duration"])
        if (video["codec_name"] != "h264" or video["width"] != width
                or video["height"] != height or not 0 < actual <= duration + 1):
            raise ValueError("Output validation failed")
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-xerror",
                        "-i", str(output), "-f", "null", "-"],
                       check=True, timeout=300)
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
