"""Opt-in, one-shot staging export or backup-source verification.

This process never imports service.py, reads its database, exports credentials,
creates jobs, or calls a publishing endpoint. Export checks use loopback;
backup-preflight uses only the fixed backup source, without a worker client.
Only allowlisted, non-secret result fields are recorded.
"""

import fcntl
import json
import math
import os
import pathlib
import re
import subprocess
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from media import DIAGNOSTIC_ENUMS, DIAGNOSTIC_FLAGS, ERROR_CODES
import backup_verify
import promotion_verify


STAGING_ENVIRONMENT = "3302121d-3fdc-4a59-87c7-69daf1e3bc35"
TEST_JOB = "edeff7bd27151a611bc44fa9314ccf93"
PUBLIC_ORIGIN = "https://video-worker-staging-2705e2ce.up.railway.app"
LOOPBACK = "http://127.0.0.1:8080"
RUN_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
JOB_STATES = frozenset({"queued", "processing", "completed", "failed", "expired", "publish_failed"})
SAFE_STATES = JOB_STATES | {"passed", "recovered"}
MAX_JSON = 32768
MAX_CLIP_BYTES = 100 * 1024**2
BACKUP_RUN_ID = "railway-backup-source-v1"
PROMOTION_RUN_ID = "hourly-series-promo-v2"
VERIFICATION_DIRECTORY = pathlib.Path("/data/verification")


class VerificationError(Exception):
    def __init__(self, code, details=None):
        # All call sites supply a literal internal code, never exception text.
        super().__init__(code)
        self.code = code
        self.details = details or {}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def safe_payload(payload):
    """Strip URLs, headers, titles, bodies and unrecognized diagnostic values."""
    if not isinstance(payload, dict):
        return {}
    safe = {}
    if isinstance(payload.get("status"), str) and payload["status"] in SAFE_STATES:
        safe["job_status"] = payload["status"]
    for name in ("retries_used", "retries_remaining"):
        value = payload.get(name)
        if type(value) is int and 0 <= value <= 3:
            safe[name] = value
    if type(payload.get("refreshes")) is int and 0 <= payload["refreshes"] <= 1:
        safe["refreshes"] = payload["refreshes"]
    for name in ("recovery_used", "publish_allowed"):
        if type(payload.get(name)) is bool:
            safe[name] = payload[name]
    if isinstance(payload.get("format"), str) and payload["format"] in ("mp4", "hls"):
        safe["source_format"] = payload["format"]
    failure = payload.get("data") if isinstance(payload.get("data"), dict) else payload
    code = failure.get("error_code")
    if isinstance(code, str):
        for prefix in ("preflight_", "prepare_", "retrieve_", "render_"):
            if code.startswith(prefix):
                suffix = code[len(prefix):]
                if suffix in ERROR_CODES or re.fullmatch(r"http_[1-5][0-9]{2}", suffix):
                    safe["error_code"] = code
                break
    diagnostics = failure.get("diagnostics")
    if isinstance(diagnostics, dict):
        cleaned = {}
        for name, value in diagnostics.items():
            if name in DIAGNOSTIC_ENUMS and isinstance(value, str) and value in DIAGNOSTIC_ENUMS[name]:
                cleaned[name] = value
            elif name in DIAGNOSTIC_FLAGS and type(value) is bool:
                cleaned[name] = value
            elif name == "http_status" and type(value) is int and 100 <= value <= 599:
                cleaned[name] = value
        if cleaned:
            safe["diagnostics"] = cleaned
    return safe


def enabled_config(environ):
    mode = environ.get("AUTOMATION_STAGING_VERIFY_MODE")
    run_id = environ.get("AUTOMATION_STAGING_VERIFY_RUN_ID", "")
    if (environ.get("RAILWAY_ENVIRONMENT_ID") != STAGING_ENVIRONMENT or
            environ.get("AUTOMATION_STAGING_VERIFY_JOB_ID") != TEST_JOB or
            mode not in ("preflight", "recover-export", "refresh-export", "backup-preflight", "promotion-export") or not RUN_ID.fullmatch(run_id)):
        return None
    if mode == "backup-preflight" and run_id != BACKUP_RUN_ID:
        return None
    if mode == "promotion-export" and (run_id != PROMOTION_RUN_ID or
            environ.get("AUTOMATION_PUBLISHER_ENABLED", "false") != "false" or
            environ.get("AUTOMATION_PUBLISHER_POLICY") != "first_episode"):
        return None
    return mode, run_id


def emit(run_id, event, **fields):
    print(json.dumps({"event": "staging_verification", "run_id": run_id,
                      "phase": event, **fields}, sort_keys=True), flush=True)


def claim_run(directory, run_id):
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    marker = directory / (run_id + ".json")
    try:
        descriptor = os.open(marker, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        return None
    with os.fdopen(descriptor, "w") as stream:
        json.dump({"run_id": run_id, "status": "claimed", "started_at": int(time.time())}, stream)
        stream.flush()
        os.fsync(stream.fileno())
    return marker


def finish_run(marker, report):
    # Replace the claimed marker atomically, preserving its no-rerun semantics.
    descriptor, name = tempfile.mkstemp(prefix=".result-", dir=marker.parent)
    temporary = pathlib.Path(name)
    try:
        with os.fdopen(descriptor, "w") as stream:
            json.dump(report, stream, sort_keys=True)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, marker)
    finally:
        temporary.unlink(missing_ok=True)


class WorkerClient:
    def __init__(self, key):
        if not 32 <= len(key) <= 4096 or not all(33 <= ord(c) <= 126 for c in key):
            raise VerificationError("worker_key_invalid")
        self._key = key
        # Do not let HTTP_PROXY move the loopback Authorization header elsewhere.
        self.opener = build_opener(ProxyHandler({}), NoRedirect())

    def request(self, action, **body):
        if action not in ("jobs", "preflight", "recover", "retry", "refresh"):
            raise VerificationError("invalid_action")
        request = Request(LOOPBACK + "/" + action,
                          data=json.dumps({"job_id": TEST_JOB, **body}).encode(),
                          headers={"Authorization": "Bearer " + self._key,
                                   "Content-Type": "application/json"}, method="POST")
        try:
            try:
                response = self.opener.open(request, timeout=75 if action in ("preflight", "recover") else 10)
            except HTTPError as error:
                response = error
            with response:
                status = response.code
                content = response.read(MAX_JSON + 1)
            if len(content) > MAX_JSON:
                raise VerificationError("worker_response_invalid")
            payload = json.loads(content)
            if not isinstance(payload, dict):
                raise VerificationError("worker_response_invalid")
            return status, payload
        except VerificationError:
            raise
        except (TimeoutError, URLError, OSError):
            raise VerificationError("worker_request_unconfirmed") from None
        except (ValueError, UnicodeError):
            raise VerificationError("worker_response_invalid") from None

    def job(self):
        status, payload = self.request("jobs")
        if status != 200:
            raise VerificationError("job_unavailable", {"http_status": status})
        if (payload.get("job_id") != TEST_JOB or not isinstance(payload.get("status"), str) or
                payload["status"] not in JOB_STATES):
            raise VerificationError("worker_response_invalid")
        used, remaining = payload.get("retries_used"), payload.get("retries_remaining")
        if (type(used) is not int or not 0 <= used <= 3 or type(remaining) is not int or
                remaining != 3 - used or type(payload.get("recovery_used")) is not bool or
                payload.get("publish_allowed") is not False):
            raise VerificationError("job_guard_invalid")
        if "refreshes" in payload and (type(payload["refreshes"]) is not int or
                                        not 0 <= payload["refreshes"] <= 1):
            raise VerificationError("job_guard_invalid")
        return payload


def wait_ready(client, seconds=120):
    deadline = time.monotonic() + seconds
    while True:
        try:
            return client.job()
        except VerificationError as error:
            if error.code not in ("worker_request_unconfirmed", "job_unavailable") or time.monotonic() >= deadline:
                raise
            time.sleep(2)


def clip_url(value):
    if not isinstance(value, str) or len(value) > 512 or not all(33 <= ord(c) <= 126 for c in value):
        raise VerificationError("clip_url_invalid")
    try:
        parsed = urlsplit(value)
        expected = urlsplit(PUBLIC_ORIGIN)
        if (parsed.scheme != "https" or parsed.netloc != expected.netloc or
                parsed.username or parsed.password or parsed.query or parsed.fragment or
                not re.fullmatch(r"/clips/" + TEST_JOB + r"/[A-Za-z0-9_-]{32,128}", parsed.path)):
            raise VerificationError("clip_url_invalid")
    except ValueError:
        raise VerificationError("clip_url_invalid") from None
    return value


def verify_clip(payload, directory):
    data = payload.get("data")
    if not isinstance(data, dict) or data.get("publish_allowed") is not False:
        raise VerificationError("clip_guard_invalid")
    url = clip_url(data.get("video_url"))
    opener = build_opener(ProxyHandler({}), NoRedirect())
    size = 0
    try:
        with tempfile.TemporaryDirectory(prefix="export-check-", dir=directory) as name:
            path = pathlib.Path(name) / "export.mp4"
            deadline = time.monotonic() + 120
            # The clip route uses its signed path; never send the worker API key.
            with opener.open(Request(url), timeout=15) as response, path.open("wb") as dest:
                if response.code != 200 or response.headers.get_content_type() != "video/mp4":
                    raise VerificationError("clip_response_invalid")
                reader = getattr(response, "read1", response.read)
                while True:
                    chunk = reader(min(65536, MAX_CLIP_BYTES - size + 1))
                    if not chunk:
                        break
                    size += len(chunk)
                    if size > MAX_CLIP_BYTES or time.monotonic() >= deadline:
                        raise VerificationError("clip_download_limit")
                    dest.write(chunk)
            if not size:
                raise VerificationError("clip_empty")
            probe = subprocess.run([
                "ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe", "-show_entries",
                "stream=codec_type,codec_name,width,height,pix_fmt:format=duration",
                "-of", "json", str(path),
            ], check=True, capture_output=True, timeout=30)
            info = json.loads(probe.stdout)
            streams = info.get("streams", [])
            videos = [stream for stream in streams if stream.get("codec_type") == "video"]
            audios = [stream for stream in streams if stream.get("codec_type") == "audio"]
            duration = float(info.get("format", {}).get("duration", 0))
            if (len(videos) != 1 or videos[0].get("codec_name") != "h264" or
                    videos[0].get("width") != 720 or videos[0].get("height") != 1280 or
                    videos[0].get("pix_fmt") != "yuv420p" or not math.isfinite(duration) or
                    not 0 < duration <= 61 or any(audio.get("codec_name") != "aac" for audio in audios)):
                raise VerificationError("clip_probe_invalid")
            subprocess.run([
                "ffmpeg", "-v", "error", "-xerror", "-nostdin", "-protocol_whitelist", "file,pipe",
                "-i", str(path), "-f", "null", "-",
            ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=180)
        return {"public_download_passed": True, "decode_passed": True,
                "temporary_file_cleanup": True, "width": 720, "height": 1280,
                "duration_seconds": round(duration, 3), "file_bytes": size,
                "video_codec": "h264", "audio_present": bool(audios),
                "publish_allowed": False}
    except VerificationError:
        raise
    except (HTTPError, URLError, TimeoutError):
        raise VerificationError("clip_download_failed") from None
    except subprocess.TimeoutExpired:
        raise VerificationError("clip_validation_timeout") from None
    except (subprocess.CalledProcessError, ValueError, TypeError, KeyError, AttributeError):
        raise VerificationError("clip_validation_failed") from None
    except OSError:
        raise VerificationError("clip_io_failed") from None


def execute(client, mode, directory, run_id):
    if mode not in ("preflight", "recover-export", "refresh-export"):
        raise VerificationError("invalid_mode")
    job = wait_ready(client)
    emit(run_id, "job", **safe_payload(job))
    status, preflight = client.request("preflight", episode=1, duration=60)
    if status != 200 or preflight.get("status") != "passed" or preflight.get("publish_allowed") is not False:
        raise VerificationError("preflight_failed", safe_payload(preflight))
    emit(run_id, "preflight_passed", **safe_payload(preflight))
    if mode == "preflight":
        return {"verification": "preflight_passed", **safe_payload(preflight)}
    job = client.job()
    refresh_claimed = False
    if mode == "refresh-export":
        if job["status"] == "expired":
            if type(job.get("refreshes")) is not int:
                raise VerificationError("refresh_guard_invalid", safe_payload(job))
            if job["refreshes"] != 0:
                raise VerificationError("refresh_exhausted", safe_payload(job))
            # The refresh endpoint reserves its independent allowance atomically.
            # A lost response must never lead to a second mutation attempt.
            try:
                status, refreshed = client.request("refresh", episode=1, duration=60,
                                                    resolution="720p", confirm="refresh_expired_clip")
            except VerificationError as error:
                if error.code != "worker_request_unconfirmed":
                    raise
                status, refreshed = 0, {}
            if (status != 202 or refreshed.get("job_id") != TEST_JOB or
                    refreshed.get("status") != "queued" or
                    type(refreshed.get("refreshes")) is not int or refreshed["refreshes"] != 1):
                job = client.job()
                if (type(job.get("refreshes")) is not int or job["refreshes"] != 1 or
                        job["status"] not in ("queued", "processing", "completed")):
                    raise VerificationError("refresh_unconfirmed", safe_payload(job))
            refresh_claimed = True
            emit(run_id, "refresh_submitted", **safe_payload(refreshed))
        elif job["status"] in ("queued", "processing"):
            if type(job.get("refreshes")) is not int or job["refreshes"] != 1:
                raise VerificationError("refresh_guard_invalid", safe_payload(job))
            refresh_claimed = True
        elif job["status"] != "completed":
            raise VerificationError("refresh_not_allowed", safe_payload(job))
    elif job["status"] == "failed":
        if job["retries_remaining"] == 0:
            if job["recovery_used"]:
                raise VerificationError("retry_exhausted", safe_payload(job))
            # Exactly one attempt. A lost response is reconciled through /jobs.
            try:
                status, recovery = client.request("recover", episode=1, duration=60,
                                                  confirm="recover_test_job")
            except VerificationError as error:
                if error.code != "worker_request_unconfirmed":
                    raise
                status, recovery = 0, {}
            if status != 200 or recovery.get("status") != "recovered":
                job = client.job()
                if not job["recovery_used"] or job["retries_remaining"] != 1 or job["status"] != "failed":
                    raise VerificationError("recovery_unconfirmed", safe_payload(recovery) or safe_payload(job))
            emit(run_id, "recovery_confirmed", **safe_payload(client.job()))
        try:
            status, retried = client.request("retry", episode=1, duration=60, resolution="720p")
        except VerificationError as error:
            if error.code != "worker_request_unconfirmed":
                raise
            status, retried = 0, {}
        if status != 202 or retried.get("job_id") != TEST_JOB or retried.get("status") != "queued":
            job = client.job()
            if job["status"] not in ("queued", "processing", "completed"):
                raise VerificationError("retry_unconfirmed", safe_payload(job))
        emit(run_id, "retry_submitted", **safe_payload(retried))
    deadline = time.monotonic() + 900
    last_state = None
    while True:
        job = client.job()
        if refresh_claimed and (type(job.get("refreshes")) is not int or job["refreshes"] != 1):
            raise VerificationError("refresh_guard_invalid", safe_payload(job))
        if job["status"] != last_state:
            emit(run_id, "export", **safe_payload(job))
            last_state = job["status"]
        if job["status"] == "completed":
            return {"verification": "export_passed", **safe_payload(job), **verify_clip(job, directory)}
        if job["status"] not in ("queued", "processing"):
            raise VerificationError("export_failed", safe_payload(job))
        if time.monotonic() >= deadline:
            raise VerificationError("export_poll_timeout", safe_payload(job))
        time.sleep(5)


def main():
    config = enabled_config(os.environ)
    if config is None:
        return 0
    mode, run_id = config
    directory = VERIFICATION_DIRECTORY
    try:
        marker = claim_run(directory, run_id)
    except OSError:
        emit(run_id, "finished", status="failed", verification_error="verification_storage_unavailable",
             publish_allowed=False)
        return 1
    if marker is None:
        emit(run_id, "already_claimed")
        return 0
    report = {"run_id": run_id, "mode": mode, "publish_allowed": False}
    try:
        with (directory / (TEST_JOB + ".lock")).open("a") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise VerificationError("verification_already_running") from None
            if mode == "promotion-export":
                report.update(status="passed", **promotion_verify.execute(directory))
            elif mode == "backup-preflight":
                # TEST_JOB is an environment guard only in this read-only mode.
                # Do not construct WorkerClient or inspect the published job.
                report.update(status="passed", **backup_verify.execute())
            else:
                client = WorkerClient(os.environ.get("VIDEO_PROCESSOR_API_KEY", ""))
                report.update(status="passed", **execute(client, mode, directory, run_id))
    except backup_verify.BackupVerificationError as error:
        report.update(status="failed", verification_error=error.code, **error.details)
    except promotion_verify.PromotionVerificationError as error:
        report.update(status="failed", verification_error=error.code, **error.details)
    except VerificationError as error:
        report.update(status="failed", verification_error=error.code, **error.details)
    except Exception:
        # No traceback: it could contain a Request or a signed download URL.
        report.update(status="failed", verification_error="verification_internal_error")
    report["finished_at"] = int(time.time())
    try:
        finish_run(marker, report)
    except OSError:
        # The claimed marker remains present, so a restart cannot repeat work.
        report.update(status="failed", verification_error="verification_report_write_failed")
    emit(run_id, "finished", **{key: value for key, value in report.items() if key != "run_id"})
    return 0 if report["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
