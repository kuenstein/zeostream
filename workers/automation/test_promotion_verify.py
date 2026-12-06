"""The staging promo export cannot publish or leave downloaded media behind."""

import pathlib
import tempfile
import unittest
from unittest import mock

import promotion_verify as verify
import staging_verify


ENTRY = {"approved": True, "drama_id": verify.SOURCE_ID, "title": "Synthetic Drama",
         "episode": 1, "episode_count": 73}


class PromotionVerificationTests(unittest.TestCase):
    def test_staging_gate_requires_paused_publisher_and_exact_policy(self):
        env = {"RAILWAY_ENVIRONMENT_ID": staging_verify.STAGING_ENVIRONMENT,
               "AUTOMATION_STAGING_VERIFY_JOB_ID": staging_verify.TEST_JOB,
               "AUTOMATION_STAGING_VERIFY_MODE": "promotion-export",
               "AUTOMATION_STAGING_VERIFY_RUN_ID": staging_verify.PROMOTION_RUN_ID,
               "AUTOMATION_PUBLISHER_ENABLED": "false", "AUTOMATION_PUBLISHER_POLICY": "first_episode"}
        self.assertEqual(staging_verify.enabled_config(env), ("promotion-export", staging_verify.PROMOTION_RUN_ID))
        for change in ({"RAILWAY_ENVIRONMENT_ID": "production"},
                       {"AUTOMATION_PUBLISHER_ENABLED": "true"},
                       {"AUTOMATION_PUBLISHER_POLICY": "sequential"},
                       {"AUTOMATION_STAGING_VERIFY_RUN_ID": "another"}):
            self.assertIsNone(staging_verify.enabled_config({**env, **change}))

    def test_live_export_uses_exact_episodes_and_cleans_every_media_file(self):
        calls = []
        def retrieve(entry, destination, duration, **options):
            calls.append((entry, destination, duration, options))
            self.assertIsNone(duration)
            if options.get("preflight"):
                self.assertEqual(entry["episode"], 2)
                self.assertIsNone(destination)
                return "hls"
            self.assertEqual(entry["episode"], 1)
            options["manifest_info"]["duration"] = 30
            pathlib.Path(destination).write_bytes(b"synthetic source")
            return destination
        def render(source, destination, duration, width, **options):
            self.assertEqual(options, {"expected_duration": 30, "end_card_title": ENTRY["title"]})
            pathlib.Path(destination).write_bytes(b"synthetic rendered source plus card")
            return {"source_duration": 30, "duration": 35, "end_card_seconds": 5,
                    "end_card_version": "series-promo-v1", "width": 720, "height": 1280, "format": "mp4"}
        with tempfile.TemporaryDirectory() as folder, \
                mock.patch.object(verify.remote_catalog, "fetch_catalog", return_value={"items": [ENTRY]}), \
                mock.patch.object(verify.media, "retrieve", side_effect=retrieve), \
                mock.patch.object(verify, "render", side_effect=render):
            result = verify.execute(folder)
            self.assertEqual(list(pathlib.Path(folder).iterdir()), [])
        self.assertEqual(len(calls), 2)
        self.assertTrue(result["temporary_file_cleanup"])
        self.assertFalse(result["publish_allowed"])
        self.assertFalse(result["publishing_attempted"])

    def test_retrieval_failure_cleans_partial_source_and_hides_exception(self):
        def retrieve(entry, destination, duration, **options):
            if options.get("preflight"):
                return "hls"
            pathlib.Path(destination).write_bytes(b"partial")
            raise ValueError("https://private.invalid/?token=secret")
        with tempfile.TemporaryDirectory() as folder, \
                mock.patch.object(verify.remote_catalog, "fetch_catalog", return_value={"items": [ENTRY]}), \
                mock.patch.object(verify.media, "retrieve", side_effect=retrieve), \
                mock.patch.object(verify, "render") as render:
            with self.assertRaises(verify.PromotionVerificationError) as caught:
                verify.execute(folder)
            self.assertEqual(list(pathlib.Path(folder).iterdir()), [])
            render.assert_not_called()
        self.assertEqual(str(caught.exception), "promotion_retrieve_failed")

    def test_continuation_failure_does_not_download_first_episode(self):
        with tempfile.TemporaryDirectory() as folder, \
                mock.patch.object(verify.remote_catalog, "fetch_catalog", return_value={"items": [ENTRY]}), \
                mock.patch.object(verify.media, "retrieve", side_effect=ValueError("private")) as retrieve, \
                mock.patch.object(verify, "render") as render:
            with self.assertRaises(verify.PromotionVerificationError) as caught:
                verify.execute(folder)
            self.assertEqual(str(caught.exception), "promotion_continuation_failed")
            self.assertEqual(retrieve.call_count, 1)
            render.assert_not_called()

    def test_media_failure_reports_only_sanitized_categories(self):
        error = verify.media.MediaError("http_404", hop="source", diagnostics={
            "http_status": 404, "source_role": "primary", "app_error": "not_playable",
            "url": "https://private.invalid/?token=secret", "authorization": "private-key"})
        with tempfile.TemporaryDirectory() as folder, \
                mock.patch.object(verify.remote_catalog, "fetch_catalog", return_value={"items": [ENTRY]}), \
                mock.patch.object(verify.media, "retrieve", side_effect=error):
            with self.assertRaises(verify.PromotionVerificationError) as caught:
                verify.execute(folder)
        self.assertEqual(caught.exception.details, {"error_code": "http_404", "diagnostics": {
            "http_status": 404, "source_role": "primary", "app_error": "not_playable", "hop": "source"}})
        self.assertNotIn("private", str(caught.exception.details))


if __name__ == "__main__":
    unittest.main()
