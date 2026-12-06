import contextlib
import io
import json
import os
import pathlib
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import staging_verify as verify


def job(state="failed", used=3, recovered=False, refreshes=None):
    payload = {"job_id": verify.TEST_JOB, "status": state, "retries_used": used,
            "retries_remaining": 3-used, "recovery_used": recovered,
            "publish_allowed": False, "data": {"publish_allowed": False,
            "video_url": verify.PUBLIC_ORIGIN + "/clips/" + verify.TEST_JOB + "/" + "x"*43}}
    if refreshes is not None:
        payload["refreshes"] = refreshes
    return payload


class FakeClient:
    def __init__(self, jobs, responses):
        self.jobs = iter(jobs)
        self.responses = iter(responses)
        self.actions = []
        self.calls = []

    def job(self):
        return next(self.jobs)

    def request(self, action, **body):
        self.actions.append(action)
        self.calls.append((action, body))
        expected, response = next(self.responses)
        assert action == expected
        if isinstance(response, Exception):
            raise response
        return response


class StagingVerificationTests(unittest.TestCase):
    def test_backup_mode_requires_fixed_run_id_and_original_environment_guards(self):
        valid = {"RAILWAY_ENVIRONMENT_ID": verify.STAGING_ENVIRONMENT,
                 "AUTOMATION_STAGING_VERIFY_MODE": "backup-preflight",
                 "AUTOMATION_STAGING_VERIFY_RUN_ID": verify.BACKUP_RUN_ID,
                 "AUTOMATION_STAGING_VERIFY_JOB_ID": verify.TEST_JOB}
        self.assertEqual(verify.enabled_config(valid), ("backup-preflight", verify.BACKUP_RUN_ID))
        for name, value in (("RAILWAY_ENVIRONMENT_ID", "production"),
                            ("AUTOMATION_STAGING_VERIFY_JOB_ID", "another-job"),
                            ("AUTOMATION_STAGING_VERIFY_RUN_ID", "different-run")):
            with self.subTest(name=name):
                self.assertIsNone(verify.enabled_config({**valid, name: value}))

    def test_backup_main_never_constructs_worker_client_and_runs_only_once(self):
        environ = {"RAILWAY_ENVIRONMENT_ID": verify.STAGING_ENVIRONMENT,
                   "AUTOMATION_STAGING_VERIFY_MODE": "backup-preflight",
                   "AUTOMATION_STAGING_VERIFY_RUN_ID": verify.BACKUP_RUN_ID,
                   "AUTOMATION_STAGING_VERIFY_JOB_ID": verify.TEST_JOB}
        result = {"verification": "backup_preflight_passed", "source_role": "backup",
                  "source_format": "hls", "publish_allowed": False, "publishing_attempted": False}
        with tempfile.TemporaryDirectory() as name, patch.dict(os.environ, environ, clear=True), patch.object(
                verify, "VERIFICATION_DIRECTORY", pathlib.Path(name)), patch.object(
                verify, "WorkerClient", side_effect=AssertionError("No worker client")) as client, patch.object(
                verify, "execute", side_effect=AssertionError("No worker job access")) as old_execute, patch.object(
                verify.backup_verify, "execute", return_value=result) as backup_execute, contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(verify.main(), 0)
            report = json.loads((pathlib.Path(name) / (verify.BACKUP_RUN_ID + ".json")).read_text())
            self.assertEqual(report["status"], "passed")
            self.assertEqual(report["verification"], "backup_preflight_passed")
            self.assertIs(report["publish_allowed"], False)
            self.assertEqual(verify.main(), 0)
            backup_execute.assert_called_once_with()
            client.assert_not_called()
            old_execute.assert_not_called()

    def test_backup_failure_is_recorded_safely_and_cannot_run_again(self):
        environ = {"RAILWAY_ENVIRONMENT_ID": verify.STAGING_ENVIRONMENT,
                   "AUTOMATION_STAGING_VERIFY_MODE": "backup-preflight",
                   "AUTOMATION_STAGING_VERIFY_RUN_ID": verify.BACKUP_RUN_ID,
                   "AUTOMATION_STAGING_VERIFY_JOB_ID": verify.TEST_JOB}
        secret = "secret-DO-NOT-LOG"
        error = verify.backup_verify.BackupVerificationError("backup_media_failed", {
            "http_status": 503, "error_code": "http_503", "media_url": secret,
        })
        logs = io.StringIO()
        with tempfile.TemporaryDirectory() as name, patch.dict(os.environ, environ, clear=True), patch.object(
                verify, "VERIFICATION_DIRECTORY", pathlib.Path(name)), patch.object(
                verify, "WorkerClient") as client, patch.object(
                verify.backup_verify, "execute", side_effect=error) as backup_execute, contextlib.redirect_stdout(logs):
            self.assertEqual(verify.main(), 1)
            report = json.loads((pathlib.Path(name) / (verify.BACKUP_RUN_ID + ".json")).read_text())
            self.assertEqual(report["status"], "failed")
            self.assertEqual(report["verification_error"], "backup_media_failed")
            self.assertEqual(verify.main(), 0)
            self.assertNotIn(secret, json.dumps(report) + logs.getvalue())
            backup_execute.assert_called_once_with()
            client.assert_not_called()

    def test_backup_mode_cannot_fall_through_into_old_export_execution(self):
        with patch.object(verify, "wait_ready") as wait_ready, self.assertRaises(verify.VerificationError) as caught:
            verify.execute(None, "backup-preflight", None, verify.BACKUP_RUN_ID)
        self.assertEqual(caught.exception.code, "invalid_mode")
        wait_ready.assert_not_called()

    def test_existing_worker_client_still_rejects_published_test_job(self):
        client = verify.WorkerClient("x" * 32)
        with patch.object(client, "request", return_value=(200, job("published"))), self.assertRaises(
                verify.VerificationError) as caught:
            client.job()
        self.assertEqual(caught.exception.code, "worker_response_invalid")

    def test_all_explicit_guards_are_required(self):
        valid = {"RAILWAY_ENVIRONMENT_ID": verify.STAGING_ENVIRONMENT,
                 "AUTOMATION_STAGING_VERIFY_MODE": "preflight",
                 "AUTOMATION_STAGING_VERIFY_RUN_ID": "auth-preflight-v1",
                 "AUTOMATION_STAGING_VERIFY_JOB_ID": verify.TEST_JOB}
        self.assertEqual(verify.enabled_config(valid), ("preflight", "auth-preflight-v1"))
        self.assertEqual(verify.enabled_config({**valid, "AUTOMATION_STAGING_VERIFY_MODE": "refresh-export"}),
                         ("refresh-export", "auth-preflight-v1"))
        for key in valid:
            with self.subTest(key=key):
                self.assertIsNone(verify.enabled_config({k:v for k,v in valid.items() if k != key}))
        for name, value in (("RAILWAY_ENVIRONMENT_ID", "production"),
                            ("AUTOMATION_STAGING_VERIFY_MODE", "publish"),
                            ("AUTOMATION_STAGING_VERIFY_JOB_ID", "another-job"),
                            ("AUTOMATION_STAGING_VERIFY_RUN_ID", "../path"),
                            ("AUTOMATION_STAGING_VERIFY_RUN_ID", "x"*65)):
            self.assertIsNone(verify.enabled_config({**valid, name:value}))

    def test_marker_is_one_shot_and_result_replacement_keeps_it_claimed(self):
        with tempfile.TemporaryDirectory() as name:
            directory = pathlib.Path(name)
            marker = verify.claim_run(directory, "run1")
            self.assertIsNotNone(marker)
            self.assertIsNone(verify.claim_run(directory, "run1"))
            verify.finish_run(marker, {"status": "passed", "publish_allowed": False})
            self.assertEqual(json.loads(marker.read_text())["status"], "passed")
            self.assertIsNone(verify.claim_run(directory, "run1"))

    def test_unknown_response_fields_and_values_never_become_logs(self):
        secret = "sensitive-token-DO-NOT-LOG"
        payload = {"status": "failed", "video_url": "https://example/"+secret,
                   "Authorization": secret, "error_code": "preflight_"+secret,
                   "retries_used": 3, "publish_allowed": False,
                   "diagnostics": {"hop": "source", "response_source": "zeostream_source",
                                   "app_error": "unauthorized", "http_status": 401,
                                   "Location": secret, "message": secret,
                                   "media_key_configured": True, "response_kind": secret}}
        result = verify.safe_payload(payload)
        self.assertNotIn(secret, json.dumps(result))
        self.assertEqual(result["diagnostics"]["app_error"], "unauthorized")
        self.assertNotIn("error_code", result)
        self.assertEqual(verify.safe_payload({"status": {}, "format": []}), {})

    def test_preflight_failure_never_recovers_or_retries(self):
        client = FakeClient([job()], [("preflight", (200, {
            "status": "failed", "error_code": "preflight_http_401", "publish_allowed": False,
            "diagnostics": {"hop": "source", "app_error": "unauthorized"}}))])
        with contextlib.redirect_stdout(io.StringIO()), self.assertRaises(verify.VerificationError) as caught:
            verify.execute(client, "recover-export", None, "test1")
        self.assertEqual(caught.exception.code, "preflight_failed")
        self.assertEqual(client.actions, ["preflight"])

    def test_preflight_only_never_mutates(self):
        client = FakeClient([job()], [("preflight", (200, {
            "status": "passed", "format": "hls", "publish_allowed": False}))])
        with contextlib.redirect_stdout(io.StringIO()):
            result = verify.execute(client, "preflight", None, "test2")
        self.assertEqual(result["verification"], "preflight_passed")
        self.assertEqual(client.actions, ["preflight"])

    def test_lost_mutation_responses_are_reconciled_without_resending(self):
        recovered = job(used=2, recovered=True)
        client = FakeClient([job(), job(), recovered, recovered,
                             job("queued", recovered=True), job("completed", recovered=True)], [
            ("preflight", (200, {"status": "passed", "publish_allowed": False})),
            ("recover", verify.VerificationError("worker_request_unconfirmed")),
            ("retry", verify.VerificationError("worker_request_unconfirmed")),
        ])
        with contextlib.redirect_stdout(io.StringIO()), patch.object(verify, "verify_clip", return_value={"decode_passed": True}):
            result = verify.execute(client, "recover-export", None, "test3")
        self.assertEqual(client.actions, ["preflight", "recover", "retry"])
        self.assertEqual(result["verification"], "export_passed")

    def test_exhausted_recovery_cannot_be_reset(self):
        client = FakeClient([job(recovered=True), job(recovered=True)], [
            ("preflight", (200, {"status": "passed", "publish_allowed": False}))])
        with contextlib.redirect_stdout(io.StringIO()), self.assertRaises(verify.VerificationError) as caught:
            verify.execute(client, "recover-export", None, "test4")
        self.assertEqual(caught.exception.code, "retry_exhausted")
        self.assertEqual(client.actions, ["preflight"])

    def test_refresh_counter_is_validated_and_only_safe_values_are_logged(self):
        client = verify.WorkerClient("x"*32)
        for value in (0, 1):
            payload = job("expired", refreshes=value)
            with patch.object(client, "request", return_value=(200, payload)):
                self.assertEqual(client.job()["refreshes"], value)
            self.assertEqual(verify.safe_payload(payload)["refreshes"], value)
        with patch.object(client, "request", return_value=(200, job())):
            self.assertNotIn("refreshes", client.job())
        for value in (-1, 2, True, False, "1", None):
            with self.subTest(value=value):
                payload = {**job(), "refreshes": value}
                with patch.object(client, "request", return_value=(200, payload)):
                    with self.assertRaises(verify.VerificationError) as caught:
                        client.job()
                self.assertEqual(caught.exception.code, "job_guard_invalid")
                self.assertNotIn("refreshes", verify.safe_payload(payload))

    def test_expired_clip_refresh_is_requested_once_with_fixed_settings(self):
        expired = job("expired", recovered=True, refreshes=0)
        queued = job("queued", recovered=True, refreshes=1)
        client = FakeClient([expired, expired, job("completed", recovered=True, refreshes=1)], [
            ("preflight", (200, {"status": "passed", "publish_allowed": False})),
            ("refresh", (202, queued)),
        ])
        with contextlib.redirect_stdout(io.StringIO()), patch.object(
                verify, "verify_clip", return_value={"decode_passed": True}):
            result = verify.execute(client, "refresh-export", None, "fresh1")
        self.assertEqual(client.actions, ["preflight", "refresh"])
        self.assertEqual(client.calls[-1], ("refresh", {
            "episode": 1, "duration": 60, "resolution": "720p", "confirm": "refresh_expired_clip",
        }))
        self.assertEqual(result["verification"], "export_passed")
        self.assertEqual(result["refreshes"], 1)
        self.assertEqual(result["retries_used"], 3)
        self.assertEqual(result["retries_remaining"], 0)

    def test_ambiguous_refresh_reply_is_reconciled_without_resending(self):
        expired = job("expired", recovered=True, refreshes=0)
        for response in (verify.VerificationError("worker_request_unconfirmed"),
                         (202, {"job_id": verify.TEST_JOB, "status": "queued"}),
                         (409, {"error": "refresh_not_allowed"})):
            with self.subTest(response_type=type(response).__name__):
                client = FakeClient([expired, expired,
                    job("processing", recovered=True, refreshes=1),
                    job("completed", recovered=True, refreshes=1)], [
                    ("preflight", (200, {"status": "passed", "publish_allowed": False})),
                    ("refresh", response),
                ])
                with contextlib.redirect_stdout(io.StringIO()), patch.object(
                        verify, "verify_clip", return_value={"decode_passed": True}):
                    result = verify.execute(client, "refresh-export", None, "fresh2")
                self.assertEqual(client.actions, ["preflight", "refresh"])
                self.assertEqual(result["verification"], "export_passed")

    def test_unconfirmed_refresh_requires_claimed_counter_and_active_or_completed_job(self):
        expired = job("expired", recovered=True, refreshes=0)
        for unconfirmed in (expired, job("processing", refreshes=0),
                            job("failed", refreshes=1), job("expired", refreshes=1)):
            with self.subTest(state=unconfirmed["status"], refreshes=unconfirmed["refreshes"]):
                client = FakeClient([expired, expired, unconfirmed], [
                    ("preflight", (200, {"status": "passed", "publish_allowed": False})),
                    ("refresh", verify.VerificationError("worker_request_unconfirmed")),
                ])
                with contextlib.redirect_stdout(io.StringIO()), self.assertRaises(verify.VerificationError) as caught:
                    verify.execute(client, "refresh-export", None, "fresh3")
                self.assertEqual(caught.exception.code, "refresh_unconfirmed")
                self.assertEqual(client.actions, ["preflight", "refresh"])

    def test_refresh_mode_never_recovers_failed_jobs_or_spends_another_allowance(self):
        for blocked, code in (
            (job("failed", used=2, refreshes=0), "refresh_not_allowed"),
            (job("publish_failed", refreshes=0), "refresh_not_allowed"),
            (job("expired", refreshes=1), "refresh_exhausted"),
            (job("expired"), "refresh_guard_invalid"),
            (job("queued", refreshes=0), "refresh_guard_invalid"),
            (job("processing", refreshes=0), "refresh_guard_invalid"),
        ):
            with self.subTest(state=blocked["status"], expected=code):
                client = FakeClient([blocked, blocked], [
                    ("preflight", (200, {"status": "passed", "publish_allowed": False})),
                ])
                with contextlib.redirect_stdout(io.StringIO()), self.assertRaises(verify.VerificationError) as caught:
                    verify.execute(client, "refresh-export", None, "fresh4")
                self.assertEqual(caught.exception.code, code)
                self.assertEqual(client.actions, ["preflight"])

    def test_completed_clip_is_verified_without_refresh_and_claimed_work_can_resume(self):
        for initial in (job("completed", refreshes=0), job("queued", refreshes=1),
                        job("processing", refreshes=1)):
            with self.subTest(state=initial["status"]):
                completed = job("completed", refreshes=initial["refreshes"])
                client = FakeClient([initial, initial, completed], [
                    ("preflight", (200, {"status": "passed", "publish_allowed": False})),
                ])
                with contextlib.redirect_stdout(io.StringIO()), patch.object(
                        verify, "verify_clip", return_value={"decode_passed": True}) as validate:
                    result = verify.execute(client, "refresh-export", None, "fresh5")
                self.assertEqual(client.actions, ["preflight"])
                self.assertEqual(result["verification"], "export_passed")
                validate.assert_called_once_with(completed, None)

    def test_failed_refreshed_export_is_not_retried(self):
        expired = job("expired", used=2, refreshes=0)
        client = FakeClient([expired, expired, job("failed", used=2, refreshes=1)], [
            ("preflight", (200, {"status": "passed", "publish_allowed": False})),
            ("refresh", (202, job("queued", used=2, refreshes=1))),
        ])
        with contextlib.redirect_stdout(io.StringIO()), self.assertRaises(verify.VerificationError) as caught:
            verify.execute(client, "refresh-export", None, "fresh6")
        self.assertEqual(caught.exception.code, "export_failed")
        self.assertEqual(client.actions, ["preflight", "refresh"])

    def test_refresh_requires_successful_preflight(self):
        client = FakeClient([job("expired", refreshes=0)], [
            ("preflight", (200, {"status": "failed", "publish_allowed": False})),
        ])
        with contextlib.redirect_stdout(io.StringIO()), self.assertRaises(verify.VerificationError) as caught:
            verify.execute(client, "refresh-export", None, "fresh7")
        self.assertEqual(caught.exception.code, "preflight_failed")
        self.assertEqual(client.actions, ["preflight"])

    def test_client_cannot_call_export_or_publishing_routes(self):
        client = verify.WorkerClient("x"*32)
        with patch.object(client.opener, "open") as opener:
            for action in ("export", "published", "failed", "https://other.example"):
                with self.assertRaises(verify.VerificationError):
                    client.request(action)
            opener.assert_not_called()

    def test_clip_origin_job_and_capability_path_are_restricted(self):
        valid = job("completed")["data"]["video_url"]
        self.assertEqual(verify.clip_url(valid), valid)
        for invalid in (valid.replace("https:", "http:"), valid+"?token=x", valid+"#x",
                        valid.replace(verify.TEST_JOB, "other"),
                        valid.replace("https://", "https://user:pass@"),
                        valid.replace(".up.railway.app", ".evil.example"), valid+"\n"):
            with self.subTest(value=invalid), self.assertRaises(verify.VerificationError):
                verify.clip_url(invalid)

    def test_failed_probe_removes_download_and_never_sends_worker_key(self):
        class Headers:
            def get_content_type(self):
                return "video/mp4"
        class Response(io.BytesIO):
            code = 200
            headers = Headers()
        class Opener:
            request = None
            def open(self, request, timeout):
                self.request = request
                return Response(b"fake-mp4")
        opener = Opener()
        with tempfile.TemporaryDirectory() as name:
            directory = pathlib.Path(name)
            with patch.object(verify, "build_opener", return_value=opener), patch.object(
                    verify.subprocess, "run", side_effect=subprocess.CalledProcessError(1, "ffprobe")):
                with self.assertRaises(verify.VerificationError) as caught:
                    verify.verify_clip(job("completed"), directory)
            self.assertEqual(caught.exception.code, "clip_validation_failed")
            self.assertEqual(list(directory.iterdir()), [])
            self.assertFalse(opener.request.has_header("Authorization"))


if __name__ == "__main__":
    unittest.main()
