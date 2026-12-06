import hashlib
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest import mock

import facebook_handoff as handoff


class HandoffTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.output = self.root / "clips"
        self.output.mkdir()
        self.database = self.root / "jobs.sqlite"
        self.now = int(time.time())
        clock = mock.patch.object(handoff.time, "time", return_value=self.now)
        clock.start()
        self.addCleanup(clock.stop)
        self.token = "A" * 43
        self.digest = hashlib.sha256(self.token.encode()).hexdigest()
        self.attempt = "first-facebook-test-0001"
        self.file = self.output / (handoff.JOB_ID + ".mp4")
        self.file.write_bytes(b"synthetic verified MP4 fixture")
        os.utime(self.file, (self.now - 10, self.now - 10))
        with self.db() as connection:
            connection.execute("CREATE TABLE jobs (id TEXT PRIMARY KEY, state TEXT, expires INTEGER, post TEXT)")
            connection.execute("INSERT INTO jobs VALUES (?,'completed',?,NULL)", (handoff.JOB_ID, self.now + 3600))
            handoff.init_schema(connection)
        self.report = {"run_id": handoff.VERIFICATION_RUN, "status": "passed",
                       "verification": "export_passed", "job_status": "completed",
                       "public_download_passed": True, "decode_passed": True,
                       "temporary_file_cleanup": True, "width": 720, "height": 1280,
                       "video_codec": "h264", "file_bytes": self.file.stat().st_size,
                       "duration_seconds": 60, "finished_at": self.now - 2}
        self.report_path = self.root / "verification" / (handoff.VERIFICATION_RUN + ".json")
        self.report_path.parent.mkdir()
        self.write_report()

    def db(self):
        return sqlite3.connect(self.database, timeout=10)

    def write_report(self):
        self.report_path.write_text(json.dumps(self.report))

    def control(self, action="prepare", **changes):
        value = {"action": action, "job_id": handoff.JOB_ID,
                 "page_id": handoff.PAGE_ID, "attempt_id": self.attempt}
        if action == "prepare":
            value.update(token_sha256=self.digest, expires=self.now + 1200)
        value.update(changes)
        return value

    def apply(self, action="prepare", **changes):
        return handoff.apply_control(self.db, self.output, {
            "RAILWAY_ENVIRONMENT_ID": handoff.STAGING_ENVIRONMENT,
            "AUTOMATION_FACEBOOK_HANDOFF": json.dumps(self.control(action, **changes)),
        })

    def resolve(self, **changes):
        args = {"attempt": self.attempt, "token": self.token, "now": self.now}
        args.update(changes)
        return handoff.resolve_media(self.db, self.output, **args)

    def expect_error(self, code, action="prepare", **changes):
        with self.assertRaises(handoff.HandoffError) as caught:
            self.apply(action, **changes)
        self.assertEqual(caught.exception.code, code)

    def test_default_off_and_wrong_environment(self):
        self.assertIsNone(handoff.apply_control(self.db, self.output, {}))
        self.assertIsNone(self.resolve())
        with self.assertRaisesRegex(handoff.HandoffError, "handoff_environment_invalid"):
            handoff.apply_control(self.db, self.output, {"RAILWAY_ENVIRONMENT_ID": "production",
                "AUTOMATION_FACEBOOK_HANDOFF": json.dumps(self.control())})

    def test_prepare_safe_report_and_repeated_media_reads(self):
        report = self.apply()
        self.assertEqual(report["status"], "prepared")
        self.assertEqual(report["job_id"], handoff.JOB_ID)
        self.assertEqual(report["page_id"], handoff.PAGE_ID)
        self.assertFalse(report["idempotent"])
        self.assertNotIn(self.token, json.dumps(report))
        self.assertNotIn(self.digest, json.dumps(report))
        self.assertNotIn("file_sha256", report)
        for _ in range(3):
            self.assertEqual(self.resolve(), self.file)

    def test_exact_replay_is_idempotent_without_renewal(self):
        first = self.apply()
        second = self.apply()
        self.assertTrue(second["idempotent"])
        self.assertEqual(first["expires"], second["expires"])
        with mock.patch.object(handoff.time, "time", return_value=self.now + 1300):
            self.assertTrue(self.apply()["idempotent"])
        self.assertIsNone(self.resolve(now=self.now + 1300))
        self.expect_error("handoff_already_reserved", expires=self.now + 1400)
        self.expect_error("handoff_already_reserved", attempt_id="second-facebook-test-0002")

    def test_concurrent_distinct_preparations_have_one_winner(self):
        barrier = threading.Barrier(2)
        def prepare(attempt):
            barrier.wait()
            try:
                return self.apply(attempt_id=attempt)["status"]
            except handoff.HandoffError as error:
                return error.code
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(prepare, (self.attempt, "second-facebook-test-0002")))
        self.assertEqual(sorted(outcomes), ["handoff_already_reserved", "prepared"])
        with self.db() as connection:
            self.assertEqual(connection.execute("SELECT COUNT(*) FROM facebook_publications").fetchone()[0], 1)

    def test_concurrent_same_preparation_has_one_creation(self):
        barrier = threading.Barrier(2)
        def prepare(_):
            barrier.wait()
            return self.apply()["idempotent"]
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(prepare, range(2)))
        self.assertEqual(sorted(outcomes), [False, True])

    def test_invalid_scope_and_control_rejected(self):
        for changes in ({"page_id": "123"}, {"job_id": "other-job"}, {"attempt_id": "short"},
                        {"token_sha256": "wrong"}, {"expires": True}, {"action": "retry"},
                        {"unknown": "field"}, {"token": self.token}):
            with self.subTest(changes=tuple(changes)):
                self.expect_error("handoff_control_invalid", **changes)

    def test_expiration_bounds_and_job_expiry(self):
        for expires in (self.now - 1, self.now, self.now + 1801):
            self.expect_error("handoff_expiry_invalid", expires=expires)
        with self.db() as connection:
            connection.execute("UPDATE jobs SET expires=?", (self.now + 600,))
        self.expect_error("handoff_job_not_ready")
        self.apply(expires=self.now + 600)
        self.assertIsNone(self.resolve(now=self.now + 600))

    def test_unready_and_missing_clips_rejected(self):
        with self.db() as connection:
            connection.execute("UPDATE jobs SET state='failed'")
        self.expect_error("handoff_job_not_ready")
        with self.db() as connection:
            connection.execute("UPDATE jobs SET state='completed'")
        self.file.unlink()
        self.expect_error("handoff_artifact_invalid")

    def test_verification_required_and_bound_to_file_size(self):
        for field, value in (("status", "failed"), ("decode_passed", False),
                             ("file_bytes", 999), ("run_id", "different-run")):
            original = self.report[field]
            self.report[field] = value
            self.write_report()
            self.expect_error("handoff_verification_invalid")
            self.report[field] = original
        self.write_report()
        os.utime(self.file, (self.now + 10, self.now + 10))
        self.expect_error("handoff_verification_invalid")

    def test_token_attempt_expiry_and_artifact_change_denied(self):
        self.apply()
        for token in ("", "B" * 43, "A" * 42, "A" * 44, "é" * 43, "../" * 14 + "A"):
            self.assertIsNone(self.resolve(token=token))
        self.assertIsNone(self.resolve(attempt="unknown-facebook-test-0000"))
        self.assertIsNone(self.resolve(now=self.now + 1200))
        self.assertIsNone(self.resolve(now=float("nan")))
        self.file.write_bytes(b"X" * self.file.stat().st_size)
        self.assertIsNone(self.resolve())

    def test_symlink_media_denied(self):
        target = self.root / "unrelated.mp4"
        self.file.rename(target)
        self.file.symlink_to(target)
        self.expect_error("handoff_clip_invalid")

    def test_current_job_state_or_expiry_revokes_media(self):
        self.apply()
        for state in ("failed", "processing", "publish_failed", "expired"):
            with self.db() as connection:
                connection.execute("UPDATE jobs SET state=?", (state,))
            self.assertIsNone(self.resolve())
        with self.db() as connection:
            connection.execute("UPDATE jobs SET state='completed',expires=?", (self.now,))
        self.assertIsNone(self.resolve())
        with self.db() as connection:
            connection.execute("UPDATE jobs SET expires=?", (self.now + 3600,))
        self.assertEqual(self.resolve(), self.file)
        with self.db() as connection:
            connection.execute("DELETE FROM jobs")
        self.assertIsNone(self.resolve())

    def test_record_receipt_updates_job_and_is_idempotent(self):
        self.apply()
        receipt = {"video_id": "12345678901234", "post_id": handoff.PAGE_ID + "_23456789012345"}
        report = self.apply("record", **receipt)
        self.assertEqual(report["status"], "published")
        self.assertEqual(report["video_id"], receipt["video_id"])
        self.assertTrue(self.apply("record", **receipt)["idempotent"])
        self.assertEqual(self.resolve(), self.file)
        with self.db() as connection:
            self.assertEqual(connection.execute("SELECT state,post FROM jobs").fetchone(), ("published", receipt["post_id"]))
        self.expect_error("handoff_receipt_conflict", "record", video_id="99999")
        self.expect_error("handoff_already_reserved", attempt_id="second-facebook-test-0002")

    def test_record_after_clip_expiry_keeps_actual_publication_receipt(self):
        self.apply()
        self.file.unlink()
        with self.db() as connection:
            connection.execute("UPDATE jobs SET state='expired'")
        with mock.patch.object(handoff.time, "time", return_value=self.now + 2000):
            self.assertEqual(self.apply("record", video_id="123456789")["status"], "published")
        self.assertIsNone(self.resolve())

    def test_receipt_requires_exact_reservation_and_valid_ids(self):
        self.expect_error("handoff_reservation_missing", "record", video_id="12345")
        self.apply()
        self.expect_error("handoff_reservation_missing", "record", attempt_id="different-attempt-00001", video_id="12345")
        self.expect_error("handoff_reservation_mismatch", "record", video_id="12345", expires=self.now + 1300)
        for changes in ({"video_id": True}, {"video_id": "https://example.test"},
                        {"video_id": "12345", "post_id": "666_777"}):
            self.expect_error("handoff_receipt_invalid", "record", **changes)

    def test_cancel_revokes_media_without_releasing_reservation(self):
        self.apply()
        self.assertEqual(self.apply("cancel")["status"], "cancelled")
        self.assertTrue(self.apply("cancel")["idempotent"])
        self.assertIsNone(self.resolve())
        self.assertEqual(self.apply()["status"], "cancelled")
        self.expect_error("handoff_already_reserved", attempt_id="second-facebook-test-0002")
        self.expect_error("handoff_cancelled", "record", video_id="12345")


if __name__ == "__main__":
    unittest.main()
