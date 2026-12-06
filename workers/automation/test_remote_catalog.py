"""Catalog trust boundaries, using synthetic responses only."""
import io
import json
import os
import unittest
from unittest import mock
from urllib.error import HTTPError

import remote_catalog as catalog

ORIGIN = "https://zeoz-git-feature-facebook-auto-publisher-kuensteins-projects.vercel.app"
ENTRY = {"approved": True, "drama_id": "zs_synthetic", "title": "Synthetic Drama",
         "episode": 1, "episode_count": 73, "file": "private.mp4",
         "firstVideo": "https://upstream.invalid/private", "watch_url": "https://wrong.invalid"}


class Response(io.BytesIO):
    def __init__(self, body):
        super().__init__(body)
        self.status = 200
        self.headers = {"Content-Type": "application/json; charset=utf-8", "X-ZeoStream-Automation": "catalog-v1"}


class CatalogTests(unittest.TestCase):
    def setUp(self):
        self.env = mock.patch.dict(os.environ, {
            "ZEOSTREAM_MEDIA_ORIGIN": ORIGIN, "ZEOSTREAM_MEDIA_SERVICE_KEY": "s" * 64,
            "VERCEL_AUTOMATION_BYPASS_SECRET": "synthetic-bypass", "AUTOMATION_CATALOG_MODE": "automatic",
        })
        self.env.start()
        self.addCleanup(self.env.stop)

    def body(self, **values):
        return {"mode": "automatic", "items": [ENTRY], "page": 1, "next_page": 2, "has_more": True, **values}

    def fetch(self, body, **args):
        opener = mock.Mock()
        opener.open.return_value = Response(json.dumps(body).encode())
        with mock.patch.object(catalog, "build_opener", return_value=opener):
            result = catalog.fetch_catalog(**args)
        return result, opener

    def test_metadata_projection_excludes_media_and_local_paths(self):
        result, opener = self.fetch(self.body())
        item = result["items"][0]
        self.assertEqual(set(item), {"approved", "drama_id", "title", "episode", "episode_count", "watch_url"})
        self.assertEqual(item["watch_url"], catalog.CATALOG_URL)
        request = opener.open.call_args.args[0]
        self.assertTrue(request.full_url.startswith(ORIGIN + "/api/dramas/automation-catalog?"))
        self.assertEqual(request.get_header("Authorization"), "Bearer " + "s" * 64)
        self.assertEqual(request.get_header("X-vercel-protection-bypass"), "synthetic-bypass")

    def test_active_series_request_uses_only_validated_source_id(self):
        result, opener = self.fetch(self.body(next_page=None, has_more=False), source_id="zs_synthetic")
        self.assertEqual(result["items"][0]["episode_count"], 73)
        self.assertEqual(opener.open.call_args.args[0].full_url, ORIGIN + "/api/dramas/automation-catalog?id=zs_synthetic")

    def test_mode_mismatch_and_malformed_pagination_fail_closed(self):
        for body in (self.body(mode="approved"), self.body(next_page=99), self.body(has_more=False), self.body(page=2)):
            with self.subTest(body=body):
                with self.assertRaises(catalog.CatalogError):
                    self.fetch(body)

    def test_untrusted_origin_and_ephemeral_ids_reject_before_network(self):
        with mock.patch.object(catalog, "build_opener") as opener:
            with mock.patch.dict(os.environ, {"ZEOSTREAM_MEDIA_ORIGIN": "https://attacker.invalid"}):
                with self.assertRaises(catalog.CatalogError):
                    catalog.fetch_catalog()
            for source in ("zs_ref_ephemeral", "https://attacker.invalid", "zs_good&ep=2"):
                with self.assertRaises(catalog.CatalogError):
                    catalog.fetch_catalog(source_id=source)
            opener.assert_not_called()

    def test_unknown_episode_count_or_unapproved_entry_cannot_complete_a_series(self):
        for patch in ({"episode_count": None}, {"episode_count": True}, {"episode_count": 0},
                      {"approved": False}, {"drama_id": "zs_ref_short"}, {"title": "unsafe\nvalue"}):
            with self.subTest(patch=patch):
                with self.assertRaises(catalog.CatalogError):
                    self.fetch(self.body(items=[{**ENTRY, **patch}]))

    def test_oversized_response_rejected_without_body_leak(self):
        with self.assertRaises(catalog.CatalogError) as caught:
            self.fetch(self.body(private="sensitive" * 20000))
        self.assertEqual(str(caught.exception), "catalog_response_limit")

    def test_redirect_retains_only_sanitized_diagnostic(self):
        opener = mock.Mock()
        opener.open.side_effect = HTTPError(ORIGIN, 302, "secret", {"Location": "https://wrong.invalid/?token=private"}, io.BytesIO(b"private"))
        with mock.patch.object(catalog, "build_opener", return_value=opener):
            with self.assertRaises(catalog.MediaError) as caught:
                catalog.fetch_catalog()
        self.assertEqual(caught.exception.code, "http_302")
        self.assertNotIn("private", json.dumps(caught.exception.diagnostics))


if __name__ == "__main__":
    unittest.main()
