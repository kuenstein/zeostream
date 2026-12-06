import io
import json
import os
import sqlite3
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlsplit

import backup_verify as verify
import media_sources


PRIMARY = "https://zeoz-git-feature-facebook-auto-publisher-kuensteins-projects.vercel.app"
BACKUP = "https://owned-backup.up.railway.app"
PRIMARY_SECRET = "primary-secret-that-must-not-leave-the-process"
BACKUP_SECRET = "backup-secret-that-must-not-be-logged"
BYPASS = "vercel-bypass-that-must-never-reach-the-backup"


def profiles():
    return [(PRIMARY, PRIMARY_SECRET, BYPASS, {}), (BACKUP, BACKUP_SECRET, "", {})]


def catalog():
    return {"mode": "automatic", "page": 1, "next_page": None, "has_more": False,
            "items": [{"approved": True, "drama_id": verify.SOURCE_ID,
                       "title": "7 True Loves for Christmas", "episode": 1,
                       "episode_count": 73, "watch_url": "https://www.zeoz.me/?category=AI+Dramas"}]}


class Response(io.BytesIO):
    def __init__(self, status=401, marker="catalog-v1", content_type="application/json"):
        super().__init__(b"sensitive-response-body-must-not-be-read")
        self.code = status
        self.headers = {"X-ZeoStream-Automation": marker, "Content-Type": content_type}

    def read(self, *args):
        raise AssertionError("Authentication probe must never consume a response body")


class Opener:
    def __init__(self, responses=None):
        self.responses = iter(responses or [Response(marker="catalog-v1"), Response(marker="source-v1")])
        self.requests = []

    def open(self, request, timeout):
        self.requests.append((request, timeout))
        response = next(self.responses)
        if isinstance(response, Exception):
            raise response
        return response


class BackupVerificationTests(unittest.TestCase):
    def run_check(self, *, opener=None, catalog_value=None, media_value="hls",
                  catalog_error=None, media_error=None):
        opener = opener or Opener()
        with patch.object(verify, "configurations", return_value=profiles()), patch.object(
                verify, "build_opener", return_value=opener), patch.object(
                verify.remote_catalog, "fetch_catalog", return_value=catalog() if catalog_value is None else catalog_value,
                side_effect=catalog_error) as fetch_catalog, patch.object(
                verify.media, "retrieve", return_value=media_value, side_effect=media_error) as retrieve, patch.object(
                sqlite3, "connect", side_effect=AssertionError("No database calls")) as database:
            result = verify.execute()
            database.assert_not_called()
        return result, opener, fetch_catalog, retrieve

    def test_hls_preflight_uses_only_backup_fixed_episode_and_no_media_file(self):
        result, opener, fetch_catalog, retrieve = self.run_check()
        self.assertEqual(result["verification"], "backup_preflight_passed")
        self.assertEqual(result["source_role"], "backup")
        self.assertEqual(result["episode_count"], 73)
        for name in ("catalog_auth_required", "source_auth_required", "catalog_match",
                     "manifest_validation_passed", "segment_validation_passed", "media_sample_validation_passed"):
            self.assertIs(result[name], True)
        self.assertIs(result["publish_allowed"], False)
        self.assertIs(result["publishing_attempted"], False)
        fetch_catalog.assert_called_once_with(1, source_id=verify.SOURCE_ID, source_role="backup")
        entry, target, duration = retrieve.call_args.args
        self.assertEqual(entry["drama_id"], verify.SOURCE_ID)
        self.assertEqual(entry["episode"], 1)
        self.assertIs(entry["full_episode"], True)
        self.assertIsNone(target)
        self.assertIsNone(duration)
        self.assertEqual(retrieve.call_args.kwargs, {"preflight": True, "source_role": "backup"})
        self.assertEqual(len(opener.requests), 2)

    def test_actual_catalog_and_media_helpers_remain_backup_only(self):
        """Exercise real helper integration, replacing only network transport."""
        backup = media_sources.BACKUP_ORIGIN
        requests = []
        manifest_path = "/api/dramas/proxy?t=fixture_manifest"
        segment_path = "/api/dramas/proxy?t=fixture_segment"
        manifest = ("#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\n" +
                    segment_path + "\n#EXT-X-ENDLIST\n").encode()
        segment = (b"\x47" + b"\0" * 187) * 3

        class Payload(io.BytesIO):
            code = status = 200

            def __init__(self, body, content_type, marker=""):
                super().__init__(body)
                self.headers = {"Content-Type": content_type, "X-ZeoStream-Automation": marker}

        class Transport:
            def __init__(self, phase):
                self.phase = phase

            def open(self, request, timeout):
                requests.append((self.phase, request, timeout))
                self_origin = urlsplit(request.full_url)
                if self_origin.scheme + "://" + self_origin.netloc != backup:
                    raise AssertionError("A forced backup check contacted the primary")
                if self.phase == "auth":
                    marker = "catalog-v1" if self_origin.path.endswith("automation-catalog") else "source-v1"
                    return Response(marker=marker)
                if self_origin.path.endswith("automation-catalog"):
                    return Payload(json.dumps(catalog()).encode(), "application/json", "catalog-v1")
                if self_origin.path.endswith("automation-source"):
                    return Payload(json.dumps({"format": "hls", "proxy_path": manifest_path}).encode(),
                                   "application/json", "source-v1")
                path = self_origin.path + "?" + self_origin.query
                if path == manifest_path:
                    return Payload(manifest, "application/vnd.apple.mpegurl", "proxy-v1")
                if path == segment_path:
                    return Payload(segment, "video/mp2t", "proxy-v1")
                raise AssertionError("Unexpected request path")

        environ = {"ZEOSTREAM_MEDIA_ORIGIN": PRIMARY, "ZEOSTREAM_MEDIA_SERVICE_KEY": PRIMARY_SECRET,
                   "VERCEL_AUTOMATION_BYPASS_SECRET": BYPASS, "ZEOSTREAM_MEDIA_BACKUP_ORIGIN": backup,
                   "ZEOSTREAM_MEDIA_BACKUP_SERVICE_KEY": BACKUP_SECRET, "AUTOMATION_CATALOG_MODE": "automatic"}
        with patch.dict(os.environ, environ, clear=True), patch.object(
                verify, "build_opener", return_value=Transport("auth")), patch.object(
                verify.remote_catalog, "build_opener", return_value=Transport("catalog")), patch.object(
                verify.media, "build_opener", return_value=Transport("media")), patch.object(
                sqlite3, "connect", side_effect=AssertionError("No database calls")) as database:
            result = verify.execute()
            database.assert_not_called()
        self.assertEqual(result["verification"], "backup_preflight_passed")
        self.assertTrue(result["manifest_validation_passed"])
        self.assertTrue(result["segment_validation_passed"])
        self.assertEqual(len(requests), 6)
        for phase, request, timeout in requests:
            self.assertGreater(timeout, 0)
            self.assertLessEqual(timeout, 45)
            headers = {key.lower(): value for key, value in request.header_items()}
            self.assertNotIn("x-vercel-protection-bypass", headers)
            if phase != "auth" and "/automation-" in request.full_url:
                self.assertEqual(headers.get("authorization"), "Bearer " + BACKUP_SECRET)
            else:
                self.assertNotIn("authorization", headers)
            self.assertNotIn(PRIMARY_SECRET, json.dumps(headers))
            self.assertNotIn(BYPASS, json.dumps(headers))

    def test_unauthenticated_probes_have_no_credentials_no_redirects_and_bounded_timeout(self):
        with patch.object(verify, "build_opener", wraps=verify.build_opener) as builder:
            builder(verify.ProxyHandler({}), verify.media.NoRedirect())
        self.assertFalse(next(x for x in builder.call_args.args if isinstance(x, verify.ProxyHandler)).proxies)
        self.assertIsNone(verify.media.NoRedirect().redirect_request(None, None, None, None, None, None))
        _result, opener, _fetch, _retrieve = self.run_check()
        for index, (request, timeout) in enumerate(opener.requests):
            url = urlsplit(request.full_url)
            self.assertEqual(url.scheme + "://" + url.netloc, BACKUP)
            self.assertEqual(request.get_method(), "GET")
            self.assertIsNone(request.data)
            headers = {key.lower(): value for key, value in request.header_items()}
            self.assertEqual(headers, {"accept": "application/json"})
            query = parse_qs(url.query)
            self.assertEqual(query["id"], [verify.SOURCE_ID])
            self.assertEqual(query.get("ep"), ["1"] if index else None)
            self.assertEqual(timeout, 10)
            serialized = request.full_url + json.dumps(headers)
            for secret in (PRIMARY_SECRET, BACKUP_SECRET, BYPASS):
                self.assertNotIn(secret, serialized)

    def test_missing_backup_never_probes_primary(self):
        with patch.object(verify, "configurations", return_value=profiles()[:1]), patch.object(
                verify, "build_opener") as opener, self.assertRaises(verify.BackupVerificationError) as caught:
            verify.execute()
        self.assertEqual(caught.exception.code, "backup_not_configured")
        opener.assert_not_called()

    def test_configuration_error_retains_only_safe_presence_diagnostics(self):
        secret = "configuration-secret-DO-NOT-LOG"
        error = verify.SourceConfigError("backup_key_missing", {
            "origin_valid": True, "media_key_configured": False, "secret": secret,
        })
        with patch.object(verify, "configurations", side_effect=error), patch.object(
                verify, "build_opener") as opener, self.assertRaises(verify.BackupVerificationError) as caught:
            verify.execute()
        self.assertEqual(caught.exception.code, "backup_configuration_invalid")
        self.assertIs(caught.exception.details["diagnostics"]["media_key_configured"], False)
        self.assertEqual(caught.exception.details["diagnostics"]["hop"], "configuration")
        self.assertNotIn(secret, str(caught.exception) + json.dumps(caught.exception.details))
        opener.assert_not_called()

    def test_backup_cannot_inherit_bypass_or_be_the_primary_origin(self):
        for bad in ((BACKUP, BACKUP_SECRET, BYPASS, {}), (PRIMARY, BACKUP_SECRET, "", {})):
            with self.subTest(bad_profile=bad[0]):
                with patch.object(verify, "configurations", return_value=[profiles()[0], bad]), patch.object(
                        verify, "build_opener") as opener, self.assertRaises(verify.BackupVerificationError) as caught:
                    verify.execute()
                self.assertEqual(caught.exception.code, "backup_configuration_invalid")
                opener.assert_not_called()

    def test_auth_probe_requires_401_and_never_continues_after_failure(self):
        for status in (200, 302, 403, 404, 429, 500):
            opener = Opener([Response(status=status)])
            with self.subTest(status=status), patch.object(
                    verify.remote_catalog, "fetch_catalog") as fetch_catalog, self.assertRaises(
                    verify.BackupVerificationError) as caught:
                with patch.object(verify, "configurations", return_value=profiles()), patch.object(
                        verify, "build_opener", return_value=opener):
                    verify.execute()
            self.assertEqual(caught.exception.code, "backup_auth_not_enforced")
            self.assertEqual(caught.exception.details["http_status"], status)
            self.assertEqual(len(opener.requests), 1)
            fetch_catalog.assert_not_called()

    def test_unrelated_401_page_is_not_application_authentication(self):
        for response in (Response(marker="wrong"), Response(content_type="text/html")):
            with self.subTest(marker=response.headers), self.assertRaises(verify.BackupVerificationError) as caught:
                self.run_check(opener=Opener([response]))
            self.assertEqual(caught.exception.code, "backup_auth_response_invalid")

    def test_http_error_401_is_closed_without_reading_the_body(self):
        catalog_response = Response(marker="catalog-v1")
        source_response = Response(marker="source-v1")
        errors = [HTTPError(BACKUP + "/private", 401, "Unauthorized", response.headers, response)
                  for response in (catalog_response, source_response)]
        result, _opener, _catalog, _retrieve = self.run_check(opener=Opener(errors))
        self.assertEqual(result["source_format"], "hls")
        self.assertTrue(catalog_response.closed)
        self.assertTrue(source_response.closed)

    def test_network_error_is_sanitized_and_not_retried(self):
        secret = "sensitive-signed-url-DO-NOT-LOG"
        opener = Opener([URLError("https://untrusted.invalid/?key=" + secret)])
        with self.assertRaises(verify.BackupVerificationError) as caught:
            self.run_check(opener=opener)
        self.assertEqual(caught.exception.code, "backup_auth_request_failed")
        self.assertEqual(len(opener.requests), 1)
        self.assertNotIn(secret, str(caught.exception) + json.dumps(caught.exception.details))

    def test_catalog_must_identify_exact_first_episode_and_valid_count(self):
        examples = [{**catalog(), "items": []}, {**catalog(), "items": catalog()["items"] * 2}]
        for name, value in (("drama_id", "zs_other"), ("episode", 2), ("episode_count", True),
                            ("episode_count", 0), ("episode_count", 1001), ("approved", False)):
            item = {**catalog()["items"][0], name: value}
            examples.append({**catalog(), "items": [item]})
        for value in examples:
            with self.subTest(items=value["items"]), patch.object(verify.media, "retrieve") as retrieve:
                with patch.object(verify, "configurations", return_value=profiles()), patch.object(
                        verify, "build_opener", return_value=Opener()), patch.object(
                        verify.remote_catalog, "fetch_catalog", return_value=value), self.assertRaises(
                        verify.BackupVerificationError) as caught:
                    verify.execute()
                self.assertEqual(caught.exception.code, "backup_catalog_mismatch")
                retrieve.assert_not_called()

    def test_failed_media_never_retries_or_reports_success_from_primary(self):
        secret = "secret-that-must-not-appear"
        error = verify.media.MediaError("http_503", hop="segment", diagnostics={
            "http_status": 503, "source_role": "backup", "Authorization": secret, "Location": secret,
        })
        with self.assertRaises(verify.BackupVerificationError) as caught:
            self.run_check(media_error=error)
        self.assertEqual(caught.exception.code, "backup_media_failed")
        self.assertEqual(caught.exception.details["error_code"], "http_503")
        self.assertEqual(caught.exception.details["diagnostics"]["hop"], "segment")
        self.assertIs(caught.exception.details["catalog_match"], True)
        self.assertIs(caught.exception.details["publish_allowed"], False)
        self.assertNotIn(secret, str(caught.exception) + json.dumps(caught.exception.details))

    def test_mp4_sample_does_not_claim_hls_manifest_or_segment_validation(self):
        result, _opener, _catalog, _retrieve = self.run_check(media_value="mp4")
        self.assertEqual(result["source_format"], "mp4")
        self.assertIs(result["manifest_validation_passed"], False)
        self.assertIs(result["segment_validation_passed"], False)
        self.assertIs(result["media_sample_validation_passed"], True)

    def test_unknown_errors_and_diagnostic_values_are_removed(self):
        secret = "private-signed-url-DO-NOT-LOG"
        with self.assertRaises(verify.BackupVerificationError) as caught:
            self.run_check(catalog_error=RuntimeError(secret))
        self.assertEqual(caught.exception.code, "backup_verification_internal_error")
        error = verify.BackupVerificationError(secret, {
            "status": "passed", "verification": secret, "error_code": secret,
            "media_url": secret, "diagnostics": {"hop": [], "message": secret},
        })
        self.assertEqual(error.code, "backup_verification_internal_error")
        self.assertNotIn(secret, str(error) + json.dumps(error.details))
        self.assertNotIn("status", error.details)


if __name__ == "__main__":
    unittest.main()
