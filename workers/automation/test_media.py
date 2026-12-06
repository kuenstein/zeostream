"""Exercise real media parsing/rendering with synthetic transport responses."""
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest import mock
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

import media
from render import render


ORIGIN = "https://preview.example.test"
KEY = "synthetic-private-media-key-" + "k" * 32
BYPASS = "synthetic-private-bypass-token"
ENTRY = {"drama_id": "zs_synthetic", "episode": 1}
MASTER = "/api/dramas/proxy?t=synthetic-master"
PLAYLIST = "/api/dramas/proxy?t=synthetic-playlist"
SEGMENT = "/api/dramas/proxy?t=synthetic-segment"
TS_SAMPLE = b"\x47" + b"\0" * 187


class Response(io.BytesIO):
    def __init__(self, body, *, headers=None, status=200):
        super().__init__(body)
        self.headers = headers or {}
        self.status = status


class FixtureOpener:
    def __init__(self, responses):
        self.responses = responses
        self.requests = []

    def open(self, request, timeout):
        self.requests.append(request)
        parts = urlsplit(request.full_url)
        if parts.path == "/api/dramas/automation-source":
            route = "source"
        else:
            route = parts.path + "?" + parts.query
        result = self.responses[route]
        if isinstance(result, Exception):
            raise result
        return Response(result)


def hls_responses(segment=TS_SAMPLE):
    return {
        "source": json.dumps({"proxy_path": MASTER, "format": "hls"}).encode(),
        MASTER: f"#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=200000\n{PLAYLIST}\n".encode(),
        PLAYLIST: f"#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2.0,\n{SEGMENT}\n#EXT-X-ENDLIST\n".encode(),
        SEGMENT: segment,
    }


class MediaRetrievalTests(unittest.TestCase):
    def setUp(self):
        self.environment = mock.patch.dict(os.environ, {
            "ZEOSTREAM_MEDIA_ORIGIN": ORIGIN,
            "ZEOSTREAM_MEDIA_SERVICE_KEY": KEY,
            "VERCEL_AUTOMATION_BYPASS_SECRET": BYPASS,
        })
        self.environment.start()
        self.addCleanup(self.environment.stop)

    def retrieve_with(self, responses, target=None, *, preflight=True):
        opener = FixtureOpener(responses)
        with mock.patch.object(media, "build_opener", return_value=opener):
            result = media.retrieve(ENTRY, target, 15, preflight=preflight)
        return result, opener

    def test_hls_preflight_reads_variant_and_a_segment_with_scoped_headers(self):
        result, opener = self.retrieve_with(hls_responses())
        self.assertEqual(result, "hls")
        self.assertEqual(len(opener.requests), 4)
        for index, request in enumerate(opener.requests):
            headers = {key.lower(): value for key, value in request.header_items()}
            self.assertEqual(headers["x-vercel-protection-bypass"], BYPASS)
            self.assertEqual(urlsplit(request.full_url).netloc, "preview.example.test")
            if index == 0:
                self.assertEqual(headers["authorization"], "Bearer " + KEY)
            else:
                self.assertNotIn("authorization", headers)

    def test_full_episode_requires_endlist_and_collects_every_segment(self):
        playlist = "#EXTM3U\n" + "".join(f"#EXTINF:60,\n{SEGMENT}-{i}\n" for i in range(3))
        with self.assertRaises(media.MediaError) as caught:
            media.parse_manifest(playlist.encode(), None)
        self.assertEqual(caught.exception.code, "incomplete_full_episode")
        child, segments = media.parse_manifest((playlist + "#EXT-X-ENDLIST\n").encode(), None)
        self.assertIsNone(child)
        self.assertEqual(len(segments), 3)
        preview = media.parse_manifest(playlist.encode(), 60)[1]
        self.assertEqual(len(preview), 1)

    def test_full_episode_limit_rejects_instead_of_truncating(self):
        playlist = "#EXTM3U\n" + "".join(f"#EXTINF:120,\n{SEGMENT}-{i}\n" for i in range(8)) + "#EXT-X-ENDLIST\n"
        with self.assertRaises(media.MediaError) as caught:
            media.parse_manifest(playlist.encode(), None)
        self.assertEqual(caught.exception.code, "full_episode_limit")

    def test_full_retrieval_downloads_all_advertised_segments(self):
        fixtures = hls_responses()
        fixtures[PLAYLIST] = f"#EXTM3U\n#EXTINF:60,\n{SEGMENT}\n#EXTINF:60,\n{SEGMENT}-second\n#EXT-X-ENDLIST\n".encode()
        fixtures[SEGMENT + "-second"] = TS_SAMPLE
        opener = FixtureOpener(fixtures)
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "full.ts"
            with mock.patch.object(media, "build_opener", return_value=opener):
                media.retrieve({**ENTRY, "full_episode": True}, target, None)
            self.assertEqual(target.read_bytes(), TS_SAMPLE * 2)

    def test_approved_source_mapping_preserves_original_drama_reservation(self):
        entry = {**ENTRY, "source_drama_id": "zs_canonical-approved-source"}
        before = dict(entry)
        opener = FixtureOpener(hls_responses())
        with mock.patch.object(media, "build_opener", return_value=opener):
            result = media.retrieve(entry, None, 15, preflight=True)
        self.assertEqual(result, "hls")
        query = parse_qs(urlsplit(opener.requests[0].full_url).query)
        self.assertEqual(query["id"], ["zs_canonical-approved-source"])
        self.assertEqual(entry, before)
        self.assertEqual(entry["drama_id"], ENTRY["drama_id"])

    def test_invalid_source_mapping_fails_before_network(self):
        invalid_ids = (None, True, 123, "", "not-a-zeostream-id",
                       "https://attacker.example.test/source", "zs_good&ep=2",
                       "zs_good\nsecret", "zs_" + "x" * 121)
        for invalid in invalid_ids:
            with self.subTest(value_type=type(invalid).__name__):
                entry = {**ENTRY, "source_drama_id": invalid}
                before = dict(entry)
                with mock.patch.object(media, "build_opener") as opener:
                    with self.assertRaises(media.MediaError) as caught:
                        media.retrieve(entry, None, 15, preflight=True)
                self.assertEqual(caught.exception.code, "invalid_source_identifier")
                opener.assert_not_called()
                self.assertEqual(entry, before)

    def test_without_source_mapping_uses_original_approved_id(self):
        _, opener = self.retrieve_with(hls_responses())
        query = parse_qs(urlsplit(opener.requests[0].full_url).query)
        self.assertEqual(query["id"], [ENTRY["drama_id"]])

    def test_hls_preflight_rejects_unsupported_playlist_before_recovery(self):
        fixtures = hls_responses()
        fixtures[PLAYLIST] = (
            f'#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="https://keys.example.test/private"\n'
            f"#EXTINF:2,\n{SEGMENT}\n"
        ).encode()
        opener = FixtureOpener(fixtures)
        with mock.patch.object(media, "build_opener", return_value=opener):
            with self.assertRaises(media.MediaError) as caught:
                media.retrieve(ENTRY, None, 0, preflight=True)
        self.assertIn("unsupported_hls_features", caught.exception.code)
        self.assertEqual(len(opener.requests), 3)

    def test_hls_preflight_rejects_invalid_segment(self):
        with self.assertRaises(media.MediaError) as caught:
            self.retrieve_with(hls_responses(b"<html>not transport stream</html>"))
        self.assertIn("unsupported_segment_format", caught.exception.code)

    def test_signed_proxy_reference_cannot_escape_configured_origin(self):
        fixtures = hls_responses()
        fixtures[PLAYLIST] = b"#EXTM3U\n#EXTINF:2,\nhttps://attacker.example.test/steal\n"
        opener = FixtureOpener(fixtures)
        with mock.patch.object(media, "build_opener", return_value=opener):
            with self.assertRaises(media.MediaError) as caught:
                media.retrieve(ENTRY, None, 0, preflight=True)
        self.assertIn("invalid_proxy_reference", caught.exception.code)
        self.assertTrue(all(urlsplit(request.full_url).netloc == "preview.example.test"
                            for request in opener.requests))

    def test_source_auth_diagnostic_is_identifiable_and_redacted(self):
        private_url = ORIGIN + "/api/dramas/automation-source?id=private-title-token"
        error = HTTPError(private_url, 401, "secret exception reason " + KEY,
                          {"Content-Type": "application/json", "X-ZeoStream-Automation": "source-v1"},
                          io.BytesIO(json.dumps({"error": "unauthorized", "secret": KEY}).encode()))
        with self.assertRaises(media.MediaError) as caught:
            self.retrieve_with({"source": error})
        failure = caught.exception
        text = json.dumps({"code": failure.code, "diagnostics": failure.diagnostics})
        self.assertEqual(failure.diagnostics["hop"], "source")
        self.assertEqual(failure.diagnostics["http_status"], 401)
        self.assertEqual(failure.diagnostics["app_error"], "unauthorized")
        for secret in (KEY, BYPASS, private_url, "private-title-token", "secret exception reason"):
            self.assertNotIn(secret, text)

    def test_proxy_401_is_distinct_from_source_auth_failure(self):
        fixtures = hls_responses()
        fixtures[MASTER] = HTTPError(
            ORIGIN + MASTER, 401, "upstream private reason",
            {"Content-Type": "text/plain", "X-ZeoStream-Automation": "proxy-v1"},
            io.BytesIO(b"private media URL and upstream token"),
        )
        with self.assertRaises(media.MediaError) as caught:
            self.retrieve_with(fixtures)
        self.assertNotEqual(caught.exception.diagnostics["hop"], "source")
        self.assertEqual(caught.exception.diagnostics["http_status"], 401)
        self.assertNotIn("private media URL", json.dumps(caught.exception.diagnostics))

    def test_redirect_diagnostic_never_contains_target_query_or_credentials(self):
        error = HTTPError(
            ORIGIN + MASTER, 302, "redirect",
            {"Location": "https://vercel.com/login?secret=" + BYPASS,
             "Content-Type": "text/html"}, io.BytesIO(b"private redirect body"),
        )
        with self.assertRaises(media.MediaError) as caught:
            self.retrieve_with({"source": error})
        text = json.dumps({"code": caught.exception.code, "diagnostics": caught.exception.diagnostics})
        self.assertEqual(caught.exception.diagnostics["http_status"], 302)
        for private in (BYPASS, "/login", "private redirect body", ORIGIN):
            self.assertNotIn(private, text)

    def test_missing_media_key_fails_before_network(self):
        with mock.patch.dict(os.environ, {"ZEOSTREAM_MEDIA_SERVICE_KEY": ""}):
            with mock.patch.object(media, "build_opener") as opener:
                with self.assertRaises(media.MediaError):
                    media.retrieve(ENTRY, None, 0, preflight=True)
        opener.assert_not_called()

    def test_diagnostic_constructor_drops_untrusted_fields_and_values(self):
        failure = media.MediaError("https://private.example.test/?secret=" + KEY,
            hop="source", diagnostics={
                "raw_url": ORIGIN + MASTER,
                "raw_body": "private response " + KEY,
                "Authorization": "Bearer " + KEY,
                "response_source": "unexpected-private-value-" + BYPASS,
                "response_kind": "json",
                "http_status": 401,
                "media_key_configured": True,
                "bypass_configured": BYPASS,
            })
        self.assertEqual(failure.code, "failed")
        self.assertEqual(failure.diagnostics, {
            "hop": "source", "response_kind": "json", "http_status": 401,
            "media_key_configured": True,
        })
        public = json.dumps({"code": failure.code, "diagnostics": failure.diagnostics})
        self.assertNotIn(KEY, public)
        self.assertNotIn(BYPASS, public)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"),
                         "ffmpeg and ffprobe are required for render integration")
    def test_synthetic_hls_retrieval_and_mp4_export_decode_successfully(self):
        with tempfile.TemporaryDirectory(prefix="hls-export-test-") as directory:
            directory = Path(directory)
            fixture = directory / "segment.ts"
            subprocess.run([
                "ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi",
                "-i", "testsrc2=size=180x320:rate=15", "-f", "lavfi",
                "-i", "sine=frequency=440", "-t", "2", "-c:v", "libx264",
                "-c:a", "aac", "-f", "mpegts", str(fixture),
            ], check=True, timeout=30, capture_output=True)
            source = directory / "source.media"
            result, _ = self.retrieve_with(hls_responses(fixture.read_bytes()), source, preflight=False)
            self.assertEqual(Path(result), source)
            output = directory / "export.mp4"
            metadata = render(source, output, duration=15, width=720)
            self.assertEqual((metadata["width"], metadata["height"]), (720, 1280))
            self.assertGreater(metadata["duration"], 0)
            self.assertLessEqual(metadata["duration"], 3)
            streams = json.loads(subprocess.check_output([
                "ffprobe", "-v", "error", "-show_streams", "-of", "json", str(output),
            ], timeout=15))["streams"]
            self.assertTrue(any(stream["codec_type"] == "video" and stream["codec_name"] == "h264"
                                for stream in streams))
            self.assertTrue(any(stream["codec_type"] == "audio" and stream["codec_name"] == "aac"
                                for stream in streams))
            content = output.read_bytes()
            self.assertLess(content.index(b"moov"), content.index(b"mdat"))
            full_output = directory / "full-episode.mp4"
            full_result = render(source, full_output, None, 720, expected_duration=2.0)
            self.assertAlmostEqual(full_result["duration"], 2.0, delta=1)
            with self.assertRaises(ValueError):
                render(source, directory / "incomplete.mp4", None, 720, expected_duration=65.0)
            self.assertFalse((directory / "incomplete.mp4").exists())
            self.assertFalse(any(path.is_dir() for path in directory.iterdir()))


if __name__ == "__main__":
    unittest.main()
