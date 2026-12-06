"""Catalog trust boundaries, using synthetic responses only."""
import io
import json
import os
import unittest
from http.client import IncompleteRead
from unittest import mock
from urllib.error import HTTPError, URLError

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
            "ZEOSTREAM_MEDIA_BACKUP_ORIGIN": "", "ZEOSTREAM_MEDIA_BACKUP_SERVICE_KEY": "",
        })
        self.env.start()
        self.addCleanup(self.env.stop)

    def body(self, **values):
        return {"mode": "automatic", "items": [ENTRY], "page": 1, "next_page": 2, "has_more": True, **values}

    def backup_environment(self):
        return mock.patch.dict(os.environ, {
            "ZEOSTREAM_MEDIA_BACKUP_ORIGIN": catalog.BACKUP_ORIGIN,
            "ZEOSTREAM_MEDIA_BACKUP_SERVICE_KEY": "b" * 64,
        })

    def opener(self, outcome=None):
        opener = mock.Mock()
        if isinstance(outcome, BaseException):
            opener.open.side_effect = outcome
        else:
            opener.open.return_value = Response(json.dumps(self.body()).encode() if outcome is None else outcome)
        return opener

    def http_error(self, status, body=b"private", headers=None):
        return HTTPError(ORIGIN + "/?private=credential", status, "private", headers or {}, io.BytesIO(body))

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
        self.assertEqual(item["watch_url"], "https://www.zeoz.me/watch/" + item["drama_id"] + "?season=1&episode=1")
        request = opener.open.call_args.args[0]
        self.assertTrue(request.full_url.startswith(ORIGIN + "/api/dramas/automation-catalog?"))
        self.assertEqual(request.get_header("Authorization"), "Bearer " + "s" * 64)
        self.assertEqual(request.get_header("X-vercel-protection-bypass"), "synthetic-bypass")

    def test_active_series_request_uses_only_validated_source_id(self):
        result, opener = self.fetch(self.body(next_page=None, has_more=False), source_id="zs_synthetic")
        self.assertEqual(result["items"][0]["episode_count"], 73)
        self.assertEqual(opener.open.call_args.args[0].full_url, ORIGIN + "/api/dramas/automation-catalog?id=zs_synthetic")

    def test_mode_mismatch_and_malformed_pagination_fail_closed(self):
        for body in (self.body(mode="approved"), self.body(next_page=99), self.body(has_more=False), self.body(page=2), self.body(page=True)):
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

    def test_only_transient_failures_use_one_backup_attempt(self):
        failures = [URLError("private"), TimeoutError("private"), URLError(TimeoutError("private")),
                    ConnectionResetError("private"), IncompleteRead(b"private", 100),
                    self.http_error(429), self.http_error(500), self.http_error(502), self.http_error(503)]
        for failure in failures:
            with self.subTest(failure=type(failure).__name__, status=getattr(failure, "code", None)):
                primary, backup = self.opener(failure), self.opener()
                with self.backup_environment(), mock.patch.object(catalog, "build_opener", side_effect=[primary, backup]) as factory:
                    result = catalog.fetch_catalog()
                self.assertEqual(result["items"][0]["drama_id"], "zs_synthetic")
                self.assertEqual(factory.call_count, 2)
                primary.open.assert_called_once()
                backup.open.assert_called_once()

    def test_source_requests_isolate_credentials_and_disable_proxy_and_redirects(self):
        primary, backup = self.opener(self.http_error(503)), self.opener()
        with self.backup_environment(), mock.patch.object(catalog, "build_opener", side_effect=[primary, backup]) as factory:
            catalog.fetch_catalog()
        for opener, origin, key, bypass in ((primary, ORIGIN, "s" * 64, "synthetic-bypass"),
                                           (backup, catalog.BACKUP_ORIGIN, "b" * 64, None)):
            request = opener.open.call_args.args[0]
            self.assertEqual(request.full_url, origin + "/api/dramas/automation-catalog?page=1&limit=12")
            self.assertEqual(request.get_header("Authorization"), "Bearer " + key)
            self.assertEqual(request.get_header("X-vercel-protection-bypass"), bypass)
            self.assertEqual(opener.open.call_args.kwargs, {"timeout": 45})
        for call in factory.call_args_list:
            self.assertIsInstance(call.args[0], catalog.ProxyHandler)
            self.assertEqual(call.args[0].proxies, {})
            self.assertIsInstance(call.args[1], catalog.NoRedirect)

    def test_primary_success_does_not_query_backup(self):
        primary = self.opener()
        with self.backup_environment(), mock.patch.object(catalog, "build_opener", return_value=primary) as factory:
            catalog.fetch_catalog()
        factory.assert_called_once()
        primary.open.assert_called_once()

    def test_forced_backup_uses_only_its_credential_and_id_request(self):
        with self.backup_environment():
            result, opener = self.fetch(self.body(next_page=None, has_more=False), source_role="backup", source_id="zs_synthetic")
        request = opener.open.call_args.args[0]
        self.assertEqual(request.full_url, catalog.BACKUP_ORIGIN + "/api/dramas/automation-catalog?id=zs_synthetic")
        self.assertEqual(request.get_header("Authorization"), "Bearer " + "b" * 64)
        self.assertIsNone(request.get_header("X-vercel-protection-bypass"))
        self.assertEqual(result["items"][0]["episode_count"], 73)
        opener.open.assert_called_once()

    def test_forced_primary_or_backup_does_not_failover(self):
        for role, origin in (("primary", ORIGIN), ("backup", catalog.BACKUP_ORIGIN)):
            with self.subTest(role=role):
                opener = self.opener(URLError("private"))
                with self.backup_environment(), mock.patch.object(catalog, "build_opener", return_value=opener) as factory:
                    with self.assertRaises(catalog.MediaError) as caught:
                        catalog.fetch_catalog(source_role=role)
                factory.assert_called_once()
                self.assertEqual(caught.exception.code, "network")
                self.assertEqual(caught.exception.diagnostics["source_role"], role)
                self.assertTrue(opener.open.call_args.args[0].full_url.startswith(origin + "/"))

    def test_invalid_backup_configuration_or_role_rejects_before_network(self):
        for values, args in (({}, {"source_role": "backup"}), ({}, {"source_role": "untrusted"}),
                             ({"ZEOSTREAM_MEDIA_BACKUP_ORIGIN": "https://wrong.invalid", "ZEOSTREAM_MEDIA_BACKUP_SERVICE_KEY": "b" * 64}, {}),
                             ({"ZEOSTREAM_MEDIA_BACKUP_ORIGIN": catalog.BACKUP_ORIGIN, "ZEOSTREAM_MEDIA_BACKUP_SERVICE_KEY": ""}, {})):
            with self.subTest(values=values, args=args), mock.patch.dict(os.environ, values):
                with mock.patch.object(catalog, "build_opener") as factory:
                    with self.assertRaises(catalog.MediaError):
                        catalog.fetch_catalog(**args)
                    factory.assert_not_called()

    def test_redirects_and_http_denials_never_use_backup(self):
        for status in (301, 302, 307, 400, 401, 403, 404, 409, 422):
            with self.subTest(status=status):
                primary = self.opener(self.http_error(status, headers={"Location": "https://wrong.invalid/?secret=private"}))
                with self.backup_environment(), mock.patch.object(catalog, "build_opener", return_value=primary) as factory:
                    with self.assertRaises(catalog.MediaError) as caught:
                        catalog.fetch_catalog()
                factory.assert_called_once()
                self.assertEqual(caught.exception.code, "http_" + str(status))
                self.assertNotIn("private", json.dumps(caught.exception.diagnostics))

    def test_application_denial_disguised_as_transient_http_never_uses_backup(self):
        for denial in ("unauthorized", "not_approved", "not_playable", "supported_stream_required",
                       "media_service_not_configured", "invalid_catalog", "method_not_allowed"):
            with self.subTest(denial=denial):
                primary = self.opener(self.http_error(503, json.dumps({"error": denial, "secret": "private"}).encode(), {"Content-Type": "text/html"}))
                with self.backup_environment(), mock.patch.object(catalog, "build_opener", return_value=primary) as factory:
                    with self.assertRaises(catalog.MediaError) as caught:
                        catalog.fetch_catalog()
                factory.assert_called_once()
                self.assertEqual(caught.exception.diagnostics.get("app_error"), denial)
                self.assertNotIn("private", json.dumps(caught.exception.diagnostics))

    def test_invalid_catalog_payloads_do_not_trigger_fallback(self):
        payloads = [b"private malformed JSON", b"x" * (catalog.MAX_BYTES + 1),
                    json.dumps(self.body(mode="approved")).encode(),
                    json.dumps(self.body(page=True)).encode(),
                    json.dumps(self.body(next_page=10)).encode(),
                    json.dumps(self.body(items=[{**ENTRY, "approved": False}])).encode()]
        for payload in payloads:
            with self.subTest(length=len(payload)):
                primary = self.opener(payload)
                with self.backup_environment(), mock.patch.object(catalog, "build_opener", return_value=primary) as factory:
                    with self.assertRaises(catalog.CatalogError):
                        catalog.fetch_catalog()
                factory.assert_called_once()

    def test_both_sources_failing_returns_sanitized_backup_error_without_replay(self):
        primary, backup = self.opener(URLError("private primary")), self.opener(URLError("private backup"))
        with self.backup_environment(), mock.patch.object(catalog, "build_opener", side_effect=[primary, backup]) as factory:
            with self.assertRaises(catalog.MediaError) as caught:
                catalog.fetch_catalog()
        self.assertEqual(factory.call_count, 2)
        primary.open.assert_called_once()
        backup.open.assert_called_once()
        self.assertEqual(caught.exception.code, "network")
        self.assertEqual(caught.exception.diagnostics["source_role"], "backup")
        self.assertNotIn("private", json.dumps(caught.exception.diagnostics))

    def test_backup_never_receives_bypass_even_if_profile_contains_it(self):
        profile = (catalog.BACKUP_ORIGIN, "b" * 64, "synthetic-bypass", {"source_role": "backup"})
        opener = self.opener()
        with mock.patch.object(catalog, "configurations", return_value=[profile]), mock.patch.object(catalog, "build_opener", return_value=opener):
            catalog.fetch_catalog(source_role="backup")
        self.assertIsNone(opener.open.call_args.args[0].get_header("X-vercel-protection-bypass"))


if __name__ == "__main__":
    unittest.main()
