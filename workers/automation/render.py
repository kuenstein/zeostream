"""Render an approved local source into a validated Facebook MP4."""
import argparse
import json
import pathlib
import subprocess
import tempfile
import os
import math
import unicodedata


END_CARD_SECONDS = 5
END_CARD_VERSION = "series-promo-v1"
END_CARD_FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"


def _card_title(value):
    if not isinstance(value, str):
        raise ValueError("Invalid end card title")
    # Treat all text as data. Remove controls/bidi/surrogates and normalize
    # compatibility ligatures before wrapping; no text is evaluated by FFmpeg.
    normalized = unicodedata.normalize("NFKC", value)
    normalized = "".join(" " if char.isspace() else char for char in normalized
                         if char.isspace() or not unicodedata.category(char).startswith("C"))
    normalized = " ".join(normalized.split())
    if not normalized:
        raise ValueError("Invalid end card title")
    return normalized if len(normalized) <= 240 else normalized[:237].rstrip() + "..."


def _wrap_title(title, columns):
    # A conservative glyph budget fits even wide Latin letters. Long words are
    # split as well, so an unbroken title cannot extend beyond the frame.
    lines, current = [], ""
    for word in title.split():
        while len(word) > columns:
            if current:
                lines.append(current)
                current = ""
            lines.append(word[:columns])
            word = word[columns:]
        if not word:
            continue
        if current and len(current) + len(word) + 1 > columns:
            lines.append(current)
            current = word
        else:
            current = (current + " " + word).strip()
    if current:
        lines.append(current)
    return lines


def _card_filter(directory, title, width, height):
    """Create a fixed five-second card. Filter syntax contains no title text."""
    scale = width / 720
    title_size = 42
    while title_size > 26:
        columns = max(1, int((width - 112 * scale) / (title_size * scale * 1.1)))
        lines = _wrap_title(title, columns)
        if len(lines) * title_size * 1.25 <= 510:
            break
        title_size -= 2
    columns = max(1, int((width - 112 * scale) / (title_size * scale * 1.1)))
    lines = _wrap_title(title, columns)
    title_height = len(lines) * title_size * 1.25
    title_start = 180 + max(0, (510 - title_height) / 2)
    blocks = [("ZeoStream", 30, 100, "0x93c5fd")]
    blocks.extend((line, title_size, title_start + index * title_size * 1.25, "white")
                  for index, line in enumerate(lines))
    blocks.extend([
        ("Continue watching", 44, 770, "white"),
        ("Episode 2", 48, 830, "white"),
        ("zeoz.me", 64, 960, "0x93c5fd"),
        ("Series link in the description", 30, 1100, "white"),
    ])
    filters = [f"color=c=0x0b1220:s={width}x{height}:r=30:d={END_CARD_SECONDS}",
               "setsar=1", "settb=AVTB"]
    for index, (text, size, y, color) in enumerate(blocks):
        name = f"card-{index}.txt"
        (directory / name).write_text(text, encoding="utf-8")
        filters.append(f"drawtext=fontfile={END_CARD_FONT}:textfile={name}:expansion=none:"
                       f"fontcolor={color}:fontsize={round(size * scale)}:"
                       f"x=(w-text_w)/2:y={round(y * scale)}:fix_bounds=1")
    return ",".join(filters)


def render(source, destination, duration=60, width=720, *, expected_duration=None,
           end_card_title=None):
    source = pathlib.Path(source).resolve(strict=True)
    destination = pathlib.Path(destination).resolve()
    if not source.is_file() or source == destination:
        raise ValueError("Invalid source or destination")
    full_episode = duration is None
    if (not full_episode and (type(duration) is not int or not 15 <= duration <= 90)) or width not in (720, 1080):
        raise ValueError("Unsupported clip settings")
    if end_card_title is not None and not full_episode:
        raise ValueError("End cards require a complete episode")
    title = _card_title(end_card_title) if end_card_title is not None else None
    expected = None
    has_audio = False
    if full_episode:
        source_info = json.loads(subprocess.check_output([
            "ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe",
            *(["-show_streams"] if title is not None else []),
            "-show_format", "-of", "json", str(source)
        ], timeout=30, stderr=subprocess.DEVNULL))
        expected = float(source_info["format"]["duration"])
        if not math.isfinite(expected) or not 0 < expected <= 900 or source.stat().st_size > 100 * 1024**2:
            raise ValueError("Full episode exceeds export bounds")
        if expected_duration is not None and (
                not isinstance(expected_duration, (int, float)) or not math.isfinite(expected_duration) or
                not 0 < expected_duration <= 900 or abs(expected - expected_duration) > 1):
            raise ValueError("Full episode source is incomplete")
        if title is not None:
            has_audio = any(stream.get("codec_type") == "audio" for stream in source_info.get("streams", []))
    height = width * 16 // 9
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination.parent) as tmp:
        directory = pathlib.Path(tmp)
        output = directory / "clip.mp4"
        command = [
            "ffmpeg", "-nostdin", "-v", "error", "-xerror",
            "-protocol_whitelist", "file,pipe",
        ]
        if title is not None:
            # Shift every source stream by the same input start time. Resetting
            # audio/video independently would erase an intentional A/V offset.
            command += ["-copyts", "-start_at_zero"]
        command += ["-i", str(source)]
        if not full_episode:
            command += ["-t", str(duration)]
        else:
            # Stop before filling the persistent volume. Duration/size checks
            # below reject a limited output instead of publishing it truncated.
            command += ["-fs", str(100 * 1024**2 + 1)]
        video_filter = f"scale={width}:{height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1"
        if title is None:
            command += ["-map", "0:v:0", "-map", "0:a:0?", "-vf", video_filter]
        else:
            # concat receives the complete episode stream and a distinct card;
            # no -t, source trim, or overlay can hide the episode's last frames.
            card_filter = _card_filter(directory, title, width, height)
            filters = (f"[0:v:0]{video_filter},fps=30:start_time=0,settb=AVTB[episode];"
                       f"{card_filter}[card];")
            if has_audio:
                # Joint concatenation waits for BOTH source streams to end.
                # If audio outlasts video, the final fps filter holds the last
                # episode frame until the card starts. Initial audio gaps stay
                # silent instead of being shifted away; no source is trimmed.
                filters += (
                    "[0:a:0]aresample=48000:first_pts=0,"
                    "aformat=sample_fmts=fltp:channel_layouts=stereo[episode_audio];"
                    f"anullsrc=channel_layout=stereo:sample_rate=48000:d={END_CARD_SECONDS}[card_audio];"
                    "[episode][episode_audio][card][card_audio]concat=n=2:v=1:a=1[joined_video][audio];"
                    "[joined_video]fps=30[video]"
                )
            else:
                filters += "[episode][card]concat=n=2:v=1:a=0[video]"
            command += ["-filter_complex_threads", "1", "-filter_complex", filters, "-map", "[video]"]
            if has_audio:
                command += ["-map", "[audio]"]
        command += [
            "-c:v", "libx264", "-preset", "fast", "-crf", "23",
            "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k",
            "-threads", "2", "-movflags", "+faststart", str(output)
        ]
        subprocess.run(command, check=True, timeout=1200 if full_episode else 300,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, cwd=directory)
        info = json.loads(subprocess.check_output([
            "ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe", "-show_streams", "-show_format",
            "-of", "json", str(output)
        ], timeout=30, stderr=subprocess.DEVNULL))
        video = next(s for s in info["streams"] if s["codec_type"] == "video")
        actual = float(info["format"]["duration"])
        extra = END_CARD_SECONDS if title is not None else 0
        if (video["codec_name"] != "h264" or video["width"] != width
                or video["height"] != height or not math.isfinite(actual) or actual <= 0
                or any(s.get("codec_name") != "aac" for s in info["streams"] if s.get("codec_type") == "audio")
                or (full_episode and (abs(actual - (expected + extra)) > 1 or actual > 901 + extra or output.stat().st_size > 100 * 1024**2))
                or (full_episode and expected_duration is not None and abs(actual - (expected_duration + extra)) > 1)
                or (title is not None and has_audio != any(s.get("codec_type") == "audio" for s in info["streams"]))
                or (not full_episode and actual > duration + 1)):
            raise ValueError("Output validation failed")
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-xerror",
                        "-protocol_whitelist", "file,pipe", "-i", str(output), "-f", "null", "-"],
                       check=True, timeout=300, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        os.replace(output, destination)
    result = {"duration": actual, "width": width, "height": height, "format": "mp4"}
    if title is not None:
        result.update(source_duration=expected, end_card_seconds=END_CARD_SECONDS,
                      end_card_version=END_CARD_VERSION)
    return result

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source")
    parser.add_argument("destination")
    parser.add_argument("--duration", type=int, default=60)
    parser.add_argument("--width", type=int, default=720)
    args = parser.parse_args()
    print(json.dumps(render(args.source, args.destination, args.duration, args.width)))

