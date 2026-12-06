import contextlib
import io
import json
import pathlib
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import staging_verify as verify


def job(state="failed", used=3, recovered=False):
    return {"job_id": verify.TEST_JOB, "status": state, "retries_used": used,
            "retries_remaining": 3-used, "recovery_used": recovered,
            "publish_allowed": False, "data": {"publish_allowed": False,
            "video_url": verify.PUBLIC_ORIGIN + "/clips/" + verify.TEST_JOB + "/" + "x"*43}}


class FakeClient:
    def __init__(self, jobs, responses):
        self.jobs = iter(jobs)
        self.responses = iter(responses)
        self.actions = []

    def job(self):
        return next(self.jobs)

    def request(self, action, **body):
        self.actions.append(action)
        expected, response = next(self.responses)
        assert action == expected
        if isinstance(response, Exception):
            raise response
        return response


class StagingVerificationTests(unittest.TestCase):
    def test_all_explicit_guards_are_required(self):
        valid = {"RAILWAY_ENVIRONMENT_ID": verify.STAGING_ENVIRONMENT,
                 "AUTOMATION_STAGING_VERIFY_MODE": "preflight",
                 "AUTOMATION_STAGING_VERIFY_RUN_ID": "auth-preflight-v1",
                 "AUTOMATION_STAGING_VERIFY_JOB_ID": verify.TEST_JOB}
        self.assertEqual(verify.enabled_config(valid), ("preflight", "auth-preflight-v1"))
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
