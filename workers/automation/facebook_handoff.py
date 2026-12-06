"""One explicitly configured Facebook upload handoff, with no network calls.

Only a hash of a short-lived media capability is configured here. Worker API
credentials never leave the worker, and publication receipts enter through
Railway configuration rather than a public write endpoint.
"""

from contextlib import closing
import hashlib
import hmac
import json
import math
import pathlib
import re
import sqlite3
import time


STAGING_ENVIRONMENT = "3302121d-3fdc-4a59-87c7-69daf1e3bc35"
JOB_ID = "edeff7bd27151a611bc44fa9314ccf93"
PAGE_ID = "1438745002661985"
VERIFICATION_RUN = "approved-export-dc04a76-v1"
ATTEMPT = re.compile(r"[A-Za-z0-9_-]{16,64}")
TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")
TOKEN_HASH = re.compile(r"[0-9a-f]{64}")
VIDEO_ID = re.compile(r"[1-9][0-9]{0,31}")
POST_ID = re.compile(r"[1-9][0-9]{0,31}(?:_[1-9][0-9]{0,31})?")
MAX_TTL = 1800
MAX_CLIP_BYTES = 100 * 1024**2
FIELDS = ("job_id", "page_id", "attempt_id", "state", "token_sha256",
          "expires", "file_sha256", "file_bytes", "video_id", "post_id",
          "created_at", "recorded_at")


class HandoffError(Exception):
    def __init__(self, code):
        # Call sites use fixed internal codes, never caller input or exceptions.
        super().__init__(code)
        self.code = code


def init_schema(connection):
    connection.execute("""CREATE TABLE IF NOT EXISTS facebook_publications (
      job_id TEXT PRIMARY KEY, page_id TEXT NOT NULL,
      attempt_id TEXT UNIQUE NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('reserved','published','cancelled')),
      token_sha256 TEXT NOT NULL, expires INTEGER NOT NULL,
      file_sha256 TEXT NOT NULL, file_bytes INTEGER NOT NULL,
      video_id TEXT, post_id TEXT, created_at INTEGER NOT NULL,
      recorded_at INTEGER)""")


def _row(connection, field, value):
    # The field is always one of these literals, never an input identifier.
    if field not in ("job_id", "attempt_id"):
        raise HandoffError("handoff_internal_error")
    row = connection.execute(
        "SELECT " + ",".join(FIELDS) + " FROM facebook_publications WHERE " + field + "=?",
        (value,),
    ).fetchone()
    return dict(zip(FIELDS, row)) if row is not None else None


def _report(row, action, idempotent=False):
    report = {"event": "facebook_handoff", "action": action,
              "status": {"reserved": "prepared", "published": "published",
                         "cancelled": "cancelled"}[row["state"]],
              "job_id": row["job_id"], "page_id": row["page_id"],
              "attempt_id": row["attempt_id"], "expires": row["expires"],
              "file_bytes": row["file_bytes"], "idempotent": idempotent}
    for field in ("video_id", "post_id"):
        if row[field] is not None:
            report[field] = row[field]
    return report


def _clip_info(output_dir):
    output = pathlib.Path(output_dir).resolve(strict=True)
    path = output / (JOB_ID + ".mp4")
    if path.is_symlink() or path.resolve(strict=True).parent != output or not path.is_file():
        raise HandoffError("handoff_clip_invalid")
    before = path.stat()
    if not 0 < before.st_size <= MAX_CLIP_BYTES:
        raise HandoffError("handoff_clip_invalid")
    digest = hashlib.sha256()
    size = 0
    with path.open("rb") as stream:
        while chunk := stream.read(65536):
            size += len(chunk)
            if size > MAX_CLIP_BYTES:
                raise HandoffError("handoff_clip_invalid")
            digest.update(chunk)
    after = path.stat()
    if (before.st_ino, before.st_size, before.st_mtime_ns) != (after.st_ino, after.st_size, after.st_mtime_ns) or size != after.st_size:
        raise HandoffError("handoff_clip_changed")
    return path, size, digest.hexdigest(), after.st_mtime


def _verified(output_dir, size, modified_at, now):
    report_path = pathlib.Path(output_dir).parent / "verification" / (VERIFICATION_RUN + ".json")
    if report_path.is_symlink() or report_path.stat().st_size > 16384:
        raise HandoffError("handoff_verification_invalid")
    report = json.loads(report_path.read_text())
    if not isinstance(report, dict):
        raise HandoffError("handoff_verification_invalid")
    finished = report.get("finished_at")
    duration = report.get("duration_seconds")
    if (report.get("run_id") != VERIFICATION_RUN or report.get("status") != "passed" or
            report.get("verification") != "export_passed" or report.get("job_status") != "completed" or
            any(report.get(flag) is not True for flag in
                ("public_download_passed", "decode_passed", "temporary_file_cleanup")) or
            report.get("width") != 720 or report.get("height") != 1280 or
            report.get("video_codec") != "h264" or report.get("file_bytes") != size or
            type(duration) not in (int, float) or not math.isfinite(duration) or not 0 < duration <= 61 or
            type(finished) is not int or not 0 < finished <= now or modified_at > finished + 1):
        raise HandoffError("handoff_verification_invalid")


def _control(environ):
    raw = environ.get("AUTOMATION_FACEBOOK_HANDOFF")
    if raw is None or raw == "":
        return None
    if environ.get("RAILWAY_ENVIRONMENT_ID") != STAGING_ENVIRONMENT:
        raise HandoffError("handoff_environment_invalid")
    if not isinstance(raw, str) or len(raw) > 8192:
        raise HandoffError("handoff_control_invalid")
    try:
        value = json.loads(raw)
    except (ValueError, TypeError):
        raise HandoffError("handoff_control_invalid") from None
    allowed = {"action", "job_id", "page_id", "attempt_id", "token_sha256",
               "expires", "video_id", "post_id"}
    if (not isinstance(value, dict) or set(value) - allowed or
            value.get("action") not in ("prepare", "record", "cancel") or
            value.get("job_id") != JOB_ID or value.get("page_id") != PAGE_ID or
            not isinstance(value.get("attempt_id"), str) or not ATTEMPT.fullmatch(value["attempt_id"])):
        raise HandoffError("handoff_control_invalid")
    return value


def apply_control(db_factory, output_dir, environ):
    """Apply one exact, persistent native grant/receipt; return only safe fields."""
    control = _control(environ)
    if control is None:
        return None
    now = int(time.time())
    try:
        with closing(db_factory()) as connection, connection:
            init_schema(connection)
            connection.execute("BEGIN IMMEDIATE")
            row = _row(connection, "job_id", JOB_ID)
            action = control["action"]
            if action == "prepare":
                digest, expires = control.get("token_sha256"), control.get("expires")
                if (not isinstance(digest, str) or not TOKEN_HASH.fullmatch(digest) or
                        type(expires) is not int or control.get("video_id") is not None or control.get("post_id") is not None):
                    raise HandoffError("handoff_control_invalid")
                if row is not None:
                    if (row["attempt_id"] != control["attempt_id"] or row["page_id"] != PAGE_ID or
                            row["token_sha256"] != digest or row["expires"] != expires):
                        raise HandoffError("handoff_already_reserved")
                    return _report(row, action, idempotent=True)
                if not 0 < expires - now <= MAX_TTL:
                    raise HandoffError("handoff_expiry_invalid")
                job = connection.execute("SELECT state,expires FROM jobs WHERE id=?", (JOB_ID,)).fetchone()
                if job is None or job[0] != "completed" or type(job[1]) is not int or expires > job[1]:
                    raise HandoffError("handoff_job_not_ready")
                _, size, file_digest, modified = _clip_info(output_dir)
                _verified(output_dir, size, modified, now)
                connection.execute("""INSERT INTO facebook_publications
                    (job_id,page_id,attempt_id,state,token_sha256,expires,file_sha256,file_bytes,created_at)
                    VALUES (?,?,?,'reserved',?,?,?,?,?)""",
                    (JOB_ID, PAGE_ID, control["attempt_id"], digest, expires, file_digest, size, now))
                return _report(_row(connection, "job_id", JOB_ID), action)
            if row is None or row["attempt_id"] != control["attempt_id"] or row["page_id"] != PAGE_ID:
                raise HandoffError("handoff_reservation_missing")
            if any(field in control and control[field] != row[field] for field in ("token_sha256", "expires")):
                raise HandoffError("handoff_reservation_mismatch")
            if action == "cancel":
                if control.get("video_id") is not None or control.get("post_id") is not None:
                    raise HandoffError("handoff_control_invalid")
                if row["state"] == "published":
                    raise HandoffError("handoff_already_published")
                if row["state"] == "cancelled":
                    return _report(row, action, idempotent=True)
                connection.execute("UPDATE facebook_publications SET state='cancelled' WHERE job_id=? AND state='reserved'", (JOB_ID,))
                return _report(_row(connection, "job_id", JOB_ID), action)
            video_id, post_id = control.get("video_id"), control.get("post_id")
            if (not isinstance(video_id, str) or not VIDEO_ID.fullmatch(video_id) or
                    (post_id is not None and (not isinstance(post_id, str) or not POST_ID.fullmatch(post_id) or
                     ("_" in post_id and post_id.split("_", 1)[0] != PAGE_ID)))):
                raise HandoffError("handoff_receipt_invalid")
            if row["state"] == "published":
                if row["video_id"] != video_id or row["post_id"] != post_id:
                    raise HandoffError("handoff_receipt_conflict")
                return _report(row, action, idempotent=True)
            if row["state"] != "reserved":
                raise HandoffError("handoff_cancelled")
            job = connection.execute("SELECT state FROM jobs WHERE id=?", (JOB_ID,)).fetchone()
            if job is None or job[0] not in ("completed", "expired"):
                raise HandoffError("handoff_job_not_ready")
            connection.execute("""UPDATE facebook_publications
                SET state='published',video_id=?,post_id=?,recorded_at=? WHERE job_id=? AND state='reserved'""",
                (video_id, post_id, now, JOB_ID))
            connection.execute("UPDATE jobs SET state='published',post=? WHERE id=?", (post_id or video_id, JOB_ID))
            return _report(_row(connection, "job_id", JOB_ID), action)
    except HandoffError:
        raise
    except sqlite3.IntegrityError:
        raise HandoffError("handoff_already_reserved") from None
    except sqlite3.Error:
        raise HandoffError("handoff_storage_failed") from None
    except (OSError, ValueError, TypeError):
        raise HandoffError("handoff_artifact_invalid") from None


def resolve_media(db_factory, output_dir, attempt, token, now=None):
    """Return the exact unchanged MP4 for a live read-only capability, else None."""
    if (not isinstance(attempt, str) or not ATTEMPT.fullmatch(attempt) or
            not isinstance(token, str) or not TOKEN.fullmatch(token)):
        return None
    current = time.time() if now is None else now
    if type(current) not in (int, float) or not math.isfinite(current):
        return None
    try:
        with closing(db_factory()) as connection:
            row = _row(connection, "attempt_id", attempt)
            job = connection.execute("SELECT state,expires FROM jobs WHERE id=?", (JOB_ID,)).fetchone()
        if (row is None or row["job_id"] != JOB_ID or row["page_id"] != PAGE_ID or
                row["state"] not in ("reserved", "published") or row["expires"] <= current or
                job is None or job[0] not in ("completed", "published") or
                type(job[1]) is not int or job[1] <= current or
                not hmac.compare_digest(row["token_sha256"], hashlib.sha256(token.encode("ascii")).hexdigest())):
            return None
        path, size, digest, _ = _clip_info(output_dir)
        if size != row["file_bytes"] or not hmac.compare_digest(digest, row["file_sha256"]):
            return None
        return path
    except (HandoffError, sqlite3.Error, OSError, ValueError, TypeError):
        return None
