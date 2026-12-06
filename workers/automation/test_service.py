"""Regression checks for the authenticated, publishing-disabled staging worker.

All credentials and media in these tests are synthetic. Network calls are replaced
at the transport boundary; no request reaches a live deployment.
"""
import importlib
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import tempfile
import threading
import time
import unittest
from unittest import mock


TEST_JOB = "edeff7bd27151a611bc44fa9314ccf93"
TEST_KEY = "synthetic-worker-test-key-" + "x" * 32
ENTRY = {
    "approved": True,
    "drama_id": "zs_synthetic-approved-drama",
    "title": "Synthetic test drama",
    "episode": 1,
    "watch_url": "https://example.test/watch/synthetic",
}


def setUpModule():
    global service, data_dir, environment
    data_dir = tempfile.TemporaryDirectory(prefix="automation-tests-")
    environment = mock.patch.dict(os.environ, {
        "AUTOMATION_DATA_DIR": data_dir.name,
        "VIDEO_PROCESSOR_API_KEY": TEST_KEY,
        "VIDEO_PUBLIC_BASE_URL": "https://worker.example.test",
        "ZEOSTREAM_MEDIA_ORIGIN": "https://preview.example.test",
        "ZEOSTREAM_MEDIA_SERVICE_KEY": "synthetic-media-key-" + "y" * 32,
        "VERCEL_AUTOMATION_BYPASS_SECRET": "synthetic-bypass-token",
        "AUTOMATION_APPROVED_CATALOG": json.dumps([ENTRY]),
    })
    environment.start()
    # Exercise cleanup deterministically below instead of starting its daemon.
    with mock.patch("threading.Thread.start"):
        service = importlib.import_module("service")
    service.app.config.update(TESTING=True)


def tearDownModule():
    service.pool.shutdown(wait=True)
    environment.stop()
    data_dir.cleanup()


class WorkerApiTests(unittest.TestCase):
    def setUp(self):
        self.client = service.app.test_client()
        self.headers = {"Authorization": "Bearer " + TEST_KEY}
        with service.db() as connection:
            connection.execute("DELETE FROM facebook_publications")
            connection.execute("DELETE FROM jobs")
        for path in service.output.glob("*.mp4"):
            path.unlink()
        (service.root / "approved.json").unlink(missing_ok=True)

    def post(self, action, body=None):
        return self.client.post("/" + action, json=body or {
            "job_id": TEST_JOB, "episode": 1,
        }, headers=self.headers)

    def seed(self, *, job=TEST_JOB, state="failed", retries=3,
             recovered=0, expires=None, token=None):
        with service.db() as connection:
            connection.execute(
                "INSERT INTO jobs(id,drama,state,metadata,retries,recovered,expires,token) "
                "VALUES(?,?,?,?,?,?,?,?)",
                (job, ENTRY["drama_id"], state, '{"error_code":"prior_failure"}',
                 retries, recovered, expires, token),
            )

    def row(self, job=TEST_JOB):
        with service.db() as connection:
            return dict(connection.execute(
                "SELECT * FROM jobs WHERE id=?", (job,),
            ).fetchone())

    def test_authentication_rejects_missing_and_wrong_credentials(self):
        for headers in ({}, {"Authorization": "Bearer wrong"}, {"Authorization": "Bearer invalid-é"}):
            with self.subTest(headers_present=bool(headers)):
                response = self.client.post("/next-drama", json={}, headers=headers)
                self.assertEqual(response.status_code, 401)
                self.assertEqual(response.json, {"error": "unauthorized"})
        self.assertEqual(self.post("next-drama", {}).status_code, 200)

    def test_preflight_success_preserves_exhausted_retry_state(self):
        self.seed()
        before = self.row()
        with mock.patch.object(service, "retrieve", return_value="hls") as retrieve:
            response = self.post("preflight")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["status"], "passed")
        self.assertEqual(response.json["retries_used"], 3)
        self.assertEqual(response.json["retries_remaining"], 0)
        self.assertFalse(response.json["publish_allowed"])
        self.assertEqual(self.row(), before)
        retrieve.assert_called_once_with(ENTRY, None, 60, preflight=True)

    def test_preflight_failure_preserves_retry_state_and_reports_counters(self):
        self.seed()
        before = self.row()
        with mock.patch.object(service, "retrieve", side_effect=ValueError("invalid_manifest")):
            response = self.post("preflight")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["status"], "failed")
        self.assertEqual(response.json["retries_used"], 3)
        self.assertEqual(response.json["retries_remaining"], 0)
        self.assertFalse(response.json["publish_allowed"])
        self.assertEqual(self.row(), before)

    def test_exhausted_retry_does_not_queue_work(self):
        self.seed()
        before = self.row()
        with mock.patch.object(service.pool, "submit") as submit:
            response = self.post("retry")
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json["error"], "retry_not_allowed")
        self.assertEqual(self.row(), before)
        submit.assert_not_called()

    def test_recovery_requires_valid_preflight_and_preserves_reservation(self):
        self.seed()
        before = self.row()
        body = {"job_id": TEST_JOB, "episode": 1, "confirm": "recover_test_job"}
        with mock.patch.object(service, "retrieve", side_effect=ValueError("invalid_manifest")):
            response = self.post("recover", body)
        self.assertEqual(response.json["status"], "failed")
        self.assertEqual(self.row(), before)
        self.assertEqual(self.post("next-drama", {}).status_code, 404)

    def test_recovery_grants_one_retry_once_for_original_job(self):
        self.seed()
        body = {"job_id": TEST_JOB, "episode": 1, "confirm": "recover_test_job"}
        with mock.patch.object(service, "retrieve", return_value="hls") as retrieve:
            response = self.post("recover", body)
            second = self.post("recover", body)
        self.assertEqual(response.json["status"], "recovered")
        self.assertEqual(response.json["retries_remaining"], 1)
        self.assertEqual(second.status_code, 409)
        self.assertEqual(self.row()["retries"], 2)
        self.assertEqual(self.row()["recovered"], 1)
        self.assertEqual(self.row()["drama"], ENTRY["drama_id"])
        retrieve.assert_called_once()
        with mock.patch.object(service.pool, "submit") as submit:
            queued = self.post("retry")
            duplicate = self.post("retry")
        self.assertEqual(queued.status_code, 202)
        self.assertEqual(queued.json["job_id"], TEST_JOB)
        self.assertEqual(duplicate.status_code, 409)
        self.assertEqual(self.row()["retries"], 3)
        self.assertEqual(self.row()["state"], "queued")
        submit.assert_called_once()

    def test_recovery_rejects_missing_confirmation_and_other_jobs(self):
        self.seed()
        with mock.patch.object(service, "retrieve") as retrieve:
            self.assertEqual(self.post("recover").status_code, 409)
            with service.db() as connection:
                connection.execute("UPDATE jobs SET id='another-test-job' WHERE id=?", (TEST_JOB,))
            response = self.post("recover", {
                "job_id": "another-test-job", "episode": 1,
                "confirm": "recover_test_job",
            })
        self.assertEqual(response.status_code, 409)
        retrieve.assert_not_called()

    def test_concurrent_recovery_can_grant_only_one_retry(self):
        self.seed()
        both_preflighted = threading.Barrier(2)
        def preflight(*args, **kwargs):
            both_preflighted.wait(timeout=5)
            return "hls"
        def recover():
            with service.app.test_client() as client:
                response = client.post("/recover", json={
                    "job_id": TEST_JOB, "episode": 1,
                    "confirm": "recover_test_job",
                }, headers=self.headers)
                return response.status_code
        with mock.patch.object(service, "retrieve", side_effect=preflight):
            with ThreadPoolExecutor(max_workers=2) as threads:
                results = list(threads.map(lambda _: recover(), range(2)))
        self.assertEqual(sorted(results), [200, 409])
        self.assertEqual(self.row()["retries"], 2)
        self.assertEqual(self.row()["recovered"], 1)

    def test_job_status_exposes_retry_and_recovery_usage(self):
        self.seed(retries=2, recovered=1)
        response = self.post("jobs")
        self.assertEqual(response.json["retries_used"], 2)
        self.assertEqual(response.json["retries_remaining"], 1)
        self.assertTrue(response.json["recovery_used"])

    def test_repeated_export_cannot_duplicate_existing_reservation(self):
        self.seed()
        with mock.patch.object(service.pool, "submit") as submit:
            response = self.post("export", {"drama_id": ENTRY["drama_id"], "episode": 1})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json["error"], "already_reserved")
        submit.assert_not_called()

    def test_publishing_is_disabled_even_for_completed_jobs(self):
        self.seed(state="completed", expires=int(time.time()) + 600, token="synthetic-clip-token")
        before = self.row()
        response = self.post("published", {"job_id": TEST_JOB, "post_id": "123"})
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json["error"], "publishing_disabled")
        self.assertEqual(self.row(), before)
        self.assertFalse(self.post("jobs").json["data"]["publish_allowed"])

    def test_recurring_capability_routes_default_disabled_and_health_is_nonsecret(self):
        with mock.patch.dict(os.environ, {"AUTOMATION_PUBLISHER_ENABLED": "false"}):
            self.assertEqual(self.client.post("/publisher/claim", json={}).status_code, 403)
            health = self.client.get("/publisher/health")
        self.assertEqual(health.status_code, 200)
        self.assertFalse(health.json["enabled"])
        self.assertNotIn(TEST_KEY, health.get_data(as_text=True))

    def test_full_episode_retry_preserves_snapshot_and_cannot_become_a_preview(self):
        self.seed(retries=0)
        entry = {**ENTRY, "episode": 2, "episode_count": 73, "full_episode": True}
        with service.db() as connection:
            connection.execute("UPDATE jobs SET drama=?,entry_json=? WHERE id=?", (
                "publisher:synthetic-series:2", json.dumps(entry), TEST_JOB))
        with mock.patch.object(service.pool, "submit") as submit:
            response = self.post("retry", {"job_id": TEST_JOB, "episode": 2, "duration": 60, "resolution": "1080p"})
        self.assertEqual(response.status_code, 202)
        submit.assert_called_once_with(service.process, TEST_JOB, entry, None, 720)
        self.assertEqual(json.loads(self.row()["entry_json"]), entry)

    def test_expiration_deletes_clip_and_token_but_keeps_reservation(self):
        self.seed(state="completed", expires=int(time.time()) - 1, token="synthetic-clip-token")
        clip = service.output / (TEST_JOB + ".mp4")
        clip.write_bytes(b"expired synthetic clip")
        untouched = service.output / "unrelated.mp4"
        untouched.write_bytes(b"unrelated")
        service.cleanup()
        self.assertFalse(clip.exists())
        self.assertTrue(untouched.exists())
        row = self.row()
        self.assertEqual(row["state"], "expired")
        self.assertIsNone(row["token"])
        self.assertEqual(row["drama"], ENTRY["drama_id"])
        self.assertEqual(self.post("next-drama", {}).status_code, 404)
        self.assertEqual(self.client.get(f"/clips/{TEST_JOB}/synthetic-clip-token").status_code, 404)

    def test_processing_failure_removes_temporary_and_partial_output(self):
        self.seed(retries=0)
        clip = service.output / (TEST_JOB + ".mp4")
        clip.write_bytes(b"partial output")
        before = {path.name for path in service.root.iterdir()}
        def fail_after_partial_download(entry, target, duration):
            Path(target).write_bytes(b"partial source")
            raise ValueError("invalid_manifest")
        with mock.patch.object(service, "retrieve", side_effect=fail_after_partial_download):
            service.process(TEST_JOB, ENTRY, 60, 720)
        self.assertEqual(self.row()["state"], "failed")
        self.assertFalse(clip.exists())
        self.assertEqual({path.name for path in service.root.iterdir()}, before)

    def test_promotion_process_checks_continuation_and_preserves_card_proof(self):
        self.seed(retries=0)
        entry = service.prepare_promotion({**ENTRY, "episode_count": 73})
        def retrieve(item, target, duration, **options):
            self.assertIsNone(duration)
            if options.get("preflight"):
                self.assertEqual(item["episode"], 2)
                self.assertIsNone(target)
                return "hls"
            self.assertEqual(item["episode"], 1)
            options["manifest_info"]["duration"] = 30
            Path(target).write_bytes(b"source")
            return target
        result = {"format": "mp4", "width": 720, "height": 1280, "duration": 35,
                  "source_duration": 30, "end_card_seconds": 5, "end_card_version": "series-promo-v1"}
        with mock.patch.object(service, "retrieve", side_effect=retrieve) as download, \
                mock.patch.object(service, "render", return_value=result) as render:
            service.process(TEST_JOB, entry, None, 720)
        row = self.row()
        self.assertEqual(row["state"], "completed")
        metadata = json.loads(row["metadata"])
        self.assertTrue(service.valid_promotion_metadata(metadata))
        self.assertEqual(download.call_count, 2)
        self.assertEqual(render.call_args.kwargs, {"expected_duration": 30, "end_card_title": ENTRY["title"]})

    def test_promotion_never_releases_video_without_playable_continuation(self):
        entry = service.prepare_promotion({**ENTRY, "episode_count": 73})
        self.seed(retries=0)
        with mock.patch.object(service, "retrieve", side_effect=ValueError("private signed URL")), \
                mock.patch.object(service, "render") as render:
            service.process(TEST_JOB, entry, None, 720)
        self.assertEqual(self.row()["state"], "failed")
        self.assertEqual(json.loads(self.row()["metadata"]), {"error_code": "preflight_failed"})
        render.assert_not_called()

    def test_handoff_media_supports_public_head_get_and_range(self):
        clip = service.output / (TEST_JOB + ".mp4")
        clip.write_bytes(b"synthetic-video-bytes")
        route = "/facebook-handoff/synthetic-attempt/" + "x" * 43 + ".mp4"
        with mock.patch.object(service.facebook_handoff, "resolve_media", return_value=clip):
            for method, headers, status, body in (
                ("GET", {}, 200, b"synthetic-video-bytes"),
                ("HEAD", {}, 200, b""),
                ("GET", {"Range": "bytes=0-3"}, 206, b"synt"),
            ):
                with self.subTest(method=method, range=bool(headers)):
                    response = self.client.open(route, method=method, headers=headers)
                    self.assertEqual(response.status_code, status)
                    self.assertEqual(response.data, body)
                    self.assertEqual(response.mimetype, "video/mp4")
                    self.assertEqual(response.headers["Cache-Control"], "private, no-store")
                    self.assertEqual(response.headers["Referrer-Policy"], "no-referrer")
            self.assertEqual(self.client.post(route, json={}).status_code, 405)

    def test_handoff_route_rejects_invalid_grant(self):
        with mock.patch.object(service.facebook_handoff, "resolve_media", return_value=None):
            response = self.client.get("/facebook-handoff/invalid/invalid.mp4")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json, {"error": "not_found"})

    def refresh_scope(self):
        return mock.patch.dict(os.environ, {
            "RAILWAY_ENVIRONMENT_ID": service.facebook_handoff.STAGING_ENVIRONMENT,
            "AUTOMATION_STAGING_VERIFY_MODE": "refresh-export",
            "AUTOMATION_STAGING_VERIFY_JOB_ID": TEST_JOB,
            "AUTOMATION_STAGING_VERIFY_RUN_ID": service.facebook_handoff.VERIFICATION_RUN,
        })

    def prior_clip(self, state="expired", expires=None):
        self.seed(state=state, retries=3, recovered=1,
                  expires=int(time.time()) - 10 if expires is None else expires)
        with service.db() as connection:
            connection.execute("UPDATE jobs SET metadata=? WHERE id=?", (json.dumps({
                "format": "mp4", "width": 720, "height": 1280, "episode": 1,
            }), TEST_JOB))

    def refresh_body(self):
        return {"job_id": TEST_JOB, "episode": 1, "duration": 60,
                "resolution": "720p", "confirm": "refresh_expired_clip"}

    def test_expired_refresh_preserves_failure_history_and_reservation(self):
        # /jobs can report expired just before the cleanup daemon updates state.
        self.prior_clip(state="completed")
        with self.refresh_scope(), mock.patch.object(service.pool, "submit") as submit:
            response = self.post("refresh", self.refresh_body())
            repeated = self.post("refresh", self.refresh_body())
        self.assertEqual(response.status_code, 202)
        self.assertEqual(repeated.status_code, 409)
        row = self.row()
        self.assertEqual((row["refreshes"], row["retries"], row["recovered"]), (1, 3, 1))
        self.assertEqual(row["drama"], ENTRY["drama_id"])
        self.assertEqual(response.json["refreshes"], 1)
        self.assertEqual(response.json["retries_remaining"], 0)
        submit.assert_called_once_with(service.process, TEST_JOB, ENTRY, 60, 720)
        self.assertEqual(self.post("next-drama", {}).status_code, 404)

    def test_refresh_rejects_scope_changes_active_clips_and_exhausted_refresh(self):
        self.prior_clip()
        with mock.patch.object(service.pool, "submit") as submit:
            self.assertEqual(self.post("refresh", self.refresh_body()).status_code, 409)
            with self.refresh_scope():
                for changes in ({"confirm": "wrong"}, {"episode": 2}, {"duration": 90}, {"resolution": "1080p"}):
                    response = self.post("refresh", {**self.refresh_body(), **changes})
                    self.assertEqual(response.status_code, 409)
                with service.db() as connection:
                    connection.execute("UPDATE jobs SET state='completed',expires=?", (int(time.time())+300,))
                self.assertEqual(self.post("refresh", self.refresh_body()).status_code, 409)
                with service.db() as connection:
                    connection.execute("UPDATE jobs SET state='expired',expires=?,refreshes=1", (int(time.time())-10,))
                self.assertEqual(self.post("refresh", self.refresh_body()).status_code, 409)
        submit.assert_not_called()

    def test_refresh_rejects_all_existing_publication_reservations(self):
        self.prior_clip()
        with service.db() as connection:
            connection.execute("""INSERT INTO facebook_publications
                (job_id,page_id,attempt_id,state,token_sha256,expires,file_sha256,file_bytes,created_at)
                VALUES (?,?,?,'reserved',?,?,?,?,?)""",
                (TEST_JOB, service.facebook_handoff.PAGE_ID, "synthetic-attempt-123", "a"*64,
                 int(time.time())-10, "b"*64, 100, int(time.time())-20))
        with self.refresh_scope(), mock.patch.object(service.pool, "submit") as submit:
            for state in ("reserved", "cancelled", "published"):
                with service.db() as connection:
                    connection.execute("UPDATE facebook_publications SET state=?", (state,))
                self.assertEqual(self.post("refresh", self.refresh_body()).status_code, 409)
        self.assertEqual(self.row()["refreshes"], 0)
        submit.assert_not_called()

    def test_concurrent_refresh_claims_only_one_attempt(self):
        self.prior_clip()
        def refresh():
            with service.app.test_client() as client:
                return client.post("/refresh", json=self.refresh_body(), headers=self.headers).status_code
        with self.refresh_scope(), mock.patch.object(service.pool, "submit") as submit:
            with ThreadPoolExecutor(max_workers=2) as threads:
                results = list(threads.map(lambda _: refresh(), range(2)))
        self.assertEqual(sorted(results), [202, 409])
        self.assertEqual(self.row()["refreshes"], 1)
        submit.assert_called_once()


if __name__ == "__main__":
    unittest.main()
