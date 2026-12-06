"""Actual FFmpeg exports for full-episode promotional end cards."""

import array
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest import mock

import render as renderer


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"),
                     "FFmpeg and FFprobe are required for render integration")
class PromotionRenderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not Path(renderer.END_CARD_FONT).is_file():
            raise RuntimeError("The packaged DejaVu font is required for promotion rendering")
        cls.fixtures = tempfile.TemporaryDirectory(prefix="promo-render-fixtures-")
        cls.root = Path(cls.fixtures.name)
        cls.silent = cls.root / "silent.mp4"
        cls.audio = cls.root / "audio.mp4"
        for path, audio in ((cls.silent, False), (cls.audio, True)):
            command = ["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi",
                       "-i", "color=c=red:s=90x160:r=10:d=2"]
            if audio:
                command += ["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=2"]
            command += ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"]
            if audio:
                command += ["-c:a", "aac", "-shortest"]
            subprocess.run(command + [str(path)], check=True, capture_output=True, timeout=30)

    @classmethod
    def tearDownClass(cls):
        cls.fixtures.cleanup()

    def probe(self, path):
        return json.loads(subprocess.check_output([
            "ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path),
        ], timeout=15))

    def frame(self, path, at):
        data = subprocess.check_output([
            "ffmpeg", "-nostdin", "-v", "error", "-ss", str(at), "-i", str(path),
            "-frames:v", "1", "-vf", "scale=180:320", "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1",
        ], timeout=15)
        self.assertEqual(len(data), 180 * 320 * 3)
        return list(zip(data[::3], data[1::3], data[2::3]))

    def peak(self, path, at):
        data = subprocess.check_output([
            "ffmpeg", "-nostdin", "-v", "error", "-ss", str(at), "-i", str(path),
            "-t", "0.2", "-map", "0:a:0", "-ac", "1", "-ar", "8000", "-f", "s16le", "pipe:1",
        ], timeout=15)
        samples = array.array("h", data)
        self.assertGreater(len(samples), 100)
        return max(abs(value) for value in samples)

    def test_complete_audio_episode_then_five_second_visible_card_and_silence(self):
        with tempfile.TemporaryDirectory(prefix="promo-audio-") as tmp:
            target = Path(tmp) / "result.mp4"
            result = renderer.render(self.audio, target, None, 720, expected_duration=2,
                                     end_card_title="7 True Loves for Christmas")
            self.assertAlmostEqual(result["source_duration"], 2, delta=0.1)
            self.assertAlmostEqual(result["duration"], 7, delta=0.1)
            self.assertEqual(result["end_card_seconds"], 5)
            self.assertEqual(result["end_card_version"], "series-promo-v1")
            streams = self.probe(target)["streams"]
            self.assertTrue(any(s["codec_name"] == "aac" for s in streams))
            self.assertTrue(any(s["codec_name"] == "h264" and (s["width"], s["height"]) == (720, 1280)
                                for s in streams if s["codec_type"] == "video"))
            # The episode's last visible content remains before the card.
            episode = self.frame(target, 1.8)
            self.assertGreater(sum(r > 180 and g < 65 and b < 65 for r, g, b in episode), len(episode) * .9)
            for at in (2.2, 6.7):
                card = self.frame(target, at)
                self.assertGreater(sum(r < 35 and g < 45 and b < 60 for r, g, b in card), len(card) * .8)
                self.assertGreater(sum(r > 180 and g > 180 and b > 180 for r, g, b in card), 100)
            self.assertGreater(self.peak(target, .5), 500)
            self.assertLess(self.peak(target, 6.2), 100)
            self.assertEqual(list(Path(tmp).iterdir()), [target])

    def test_no_audio_and_untrusted_unicode_title_are_literal_and_cleanup(self):
        original_run = subprocess.run
        observed = []
        with tempfile.TemporaryDirectory(prefix="promo-literal-") as tmp:
            marker = Path(tmp) / "must-not-exist"
            title = "Café Ω 'title': [x]; %{pts} \\ \u202e\x00\n$(touch " + str(marker) + ")"
            target = Path(tmp) / "result.mp4"

            def run(command, *args, **kwargs):
                if "-filter_complex" in command:
                    directory = Path(kwargs["cwd"])
                    texts = [p.read_text(encoding="utf-8") for p in sorted(directory.glob("card-*.txt"))]
                    observed.append((command, kwargs, texts))
                return original_run(command, *args, **kwargs)

            with mock.patch.object(renderer.subprocess, "run", side_effect=run):
                result = renderer.render(self.silent, target, None, 720, expected_duration=2,
                                         end_card_title=title)
            self.assertAlmostEqual(result["duration"] - result["source_duration"], 5, delta=.1)
            self.assertFalse(any(s["codec_type"] == "audio" for s in self.probe(target)["streams"]))
            self.assertEqual(len(observed), 1)
            command, kwargs, texts = observed[0]
            self.assertNotIn(title, " ".join(command))
            self.assertNotIn("%{pts}", " ".join(command))
            self.assertFalse(kwargs.get("shell", False))
            self.assertIn("expansion=none", command[command.index("-filter_complex") + 1])
            self.assertTrue(any("%{pts}" in text for text in texts))
            self.assertTrue(any("Café" in text for text in texts))
            self.assertFalse(any("\u202e" in text or "\x00" in text for text in texts))
            self.assertFalse(marker.exists())
            self.assertEqual(list(Path(tmp).iterdir()), [target])

    def test_offset_ts_audio_finishes_before_the_card_and_keeps_initial_silence(self):
        with tempfile.TemporaryDirectory(prefix="promo-offset-") as tmp:
            source = Path(tmp) / "offset.ts"
            target = Path(tmp) / "result.mp4"
            subprocess.run([
                "ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "color=c=red:s=90x160:r=10:d=2",
                "-itsoffset", "0.5", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=2",
                "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac",
                "-f", "mpegts", str(source),
            ], check=True, capture_output=True, timeout=30)
            info = self.probe(source)
            self.assertGreater(float(info["format"]["start_time"]), 1)
            source_duration = float(info["format"]["duration"])
            self.assertGreater(source_duration, 2.3)
            result = renderer.render(source, target, None, 720, expected_duration=source_duration,
                                     end_card_title="Offset synthetic episode")
            # Short MPEG-TS duration estimates have packet-level rounding.
            self.assertAlmostEqual(result["duration"], source_duration + 5, delta=.25)
            # Video has ended at 2s, but original audio still plays until ~2.5s.
            # Keep its final frame, rather than placing the card over that audio.
            before_card = self.frame(target, 2.25)
            self.assertGreater(sum(r > 180 and g < 65 and b < 65 for r, g, b in before_card), len(before_card) * .9)
            card = self.frame(target, 2.8)
            self.assertGreater(sum(r < 35 and g < 45 and b < 60 for r, g, b in card), len(card) * .8)
            pcm = array.array("h", subprocess.check_output([
                "ffmpeg", "-nostdin", "-v", "error", "-i", str(target), "-map", "0:a:0",
                "-ac", "1", "-ar", "8000", "-f", "s16le", "pipe:1",
            ], timeout=15))
            self.assertLess(max(abs(v) for v in pcm[:2000]), 100)
            self.assertGreater(max(abs(v) for v in pcm[18000:18400]), 500)
            self.assertLess(max(abs(v) for v in pcm[24000:]), 100)

    def test_without_end_card_preserves_existing_duration_and_metadata_contract(self):
        with tempfile.TemporaryDirectory(prefix="promo-compat-") as tmp:
            result = renderer.render(self.silent, Path(tmp) / "result.mp4", None, 720, expected_duration=2)
            self.assertEqual(set(result), {"duration", "width", "height", "format"})
            self.assertAlmostEqual(result["duration"], 2, delta=.1)

    def test_end_card_cannot_hide_an_incomplete_source(self):
        with tempfile.TemporaryDirectory(prefix="promo-incomplete-") as tmp:
            with self.assertRaisesRegex(ValueError, "source is incomplete"):
                renderer.render(self.silent, Path(tmp) / "result.mp4", None, 720,
                                expected_duration=65, end_card_title="Synthetic title")
            self.assertEqual(list(Path(tmp).iterdir()), [])

    def test_end_card_does_not_raise_the_source_duration_limit(self):
        with tempfile.TemporaryDirectory(prefix="promo-limit-") as tmp:
            with mock.patch.object(renderer.subprocess, "check_output", return_value=b'{"format":{"duration":"901"},"streams":[]}'):
                with self.assertRaisesRegex(ValueError, "exceeds export bounds"):
                    renderer.render(self.silent, Path(tmp) / "result.mp4", None, 720,
                                    end_card_title="Synthetic title")
            self.assertEqual(list(Path(tmp).iterdir()), [])

    def test_render_failure_removes_card_text_and_partial_video(self):
        original_run = subprocess.run
        with tempfile.TemporaryDirectory(prefix="promo-cleanup-") as tmp:
            target = Path(tmp) / "result.mp4"

            def fail_encode(command, *args, **kwargs):
                if "-filter_complex" in command:
                    Path(command[-1]).write_bytes(b"partial")
                    raise subprocess.CalledProcessError(1, command)
                return original_run(command, *args, **kwargs)

            with mock.patch.object(renderer.subprocess, "run", side_effect=fail_encode):
                with self.assertRaises(subprocess.CalledProcessError):
                    renderer.render(self.silent, target, None, 720, end_card_title="Synthetic title")
            self.assertEqual(list(Path(tmp).iterdir()), [])

    def test_end_card_rejects_preview_exports_and_empty_titles(self):
        with tempfile.TemporaryDirectory(prefix="promo-invalid-") as tmp:
            target = Path(tmp) / "result.mp4"
            with self.assertRaisesRegex(ValueError, "complete episode"):
                renderer.render(self.silent, target, 60, 720, end_card_title="Synthetic title")
            for title in ("", "\n\t", "\u202e\x00", 12):
                with self.subTest(title_type=type(title).__name__), self.assertRaisesRegex(ValueError, "Invalid end card title"):
                    renderer.render(self.silent, target, None, 720, end_card_title=title)
            self.assertEqual(list(Path(tmp).iterdir()), [])


if __name__ == "__main__":
    unittest.main()
