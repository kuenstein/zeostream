"""Persistent, staging-only export scheduling and one-claim Zapier delivery.

This module never calls Facebook. Claim and receipt capabilities have separate
purposes; no API credential, webhook URL, capability, or media URL is logged.
"""
from contextlib import closing
from dataclasses import dataclass, field
import base64
import hashlib
import hmac
import json
import math
import pathlib
import re
import secrets
import sqlite3
import time
import unicodedata
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from promotion import END_CARD_SECONDS, END_CARD_VERSION, POLICY, prepare_promotion, valid_promotion_metadata


STAGING_ENVIRONMENT = "3302121d-3fdc-4a59-87c7-69daf1e3bc35"
PAGE_ID = "1438745002661985"
PUBLIC_ORIGIN = "https://video-worker-staging-2705e2ce.up.railway.app"
CATALOG_URL = "https://www.zeoz.me/?category=AI+Dramas"
INTERVAL_SECONDS = 1800
PROMOTION_INTERVAL_SECONDS = 3600
MAX_CLIP_BYTES = 100 * 1024**2
MIN_CLIP_TTL = 600
MAX_DELIVERY_ATTEMPTS = 3
IDENTIFIER = re.compile(r"[0-9a-f]{32}")
TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")
VIDEO_ID = re.compile(r"[1-9][0-9]{0,31}")
SOURCE_ID = re.compile(r"[A-Za-z0-9_-]{1,512}")
LEGACY_PREVIEW_JOB_ID = "edeff7bd27151a611bc44fa9314ccf93"
SLOT_STATES = frozenset({"exporting", "ready", "claimed", "published", "failed", "skipped", "expired"})
DELIVERY_STATES = frozenset({"ready", "claimed", "published", "failed", "expired"})


class PublisherError(Exception):
    def __init__(self, code):
        # All callers pass literal internal error identifiers, never exceptions.
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class Config:
    enabled: bool = False
    staging: bool = False
    start_at: int = 0
    interval_seconds: int = INTERVAL_SECONDS
    webhook_url: str = field(default="", repr=False)
    capability_secret: str = field(default="", repr=False)
    policy: str = "sequential"


def load_config(environ):
    staging = environ.get("RAILWAY_ENVIRONMENT_ID") == STAGING_ENVIRONMENT
    policy = environ.get("AUTOMATION_PUBLISHER_POLICY", "sequential")
    if policy not in ("sequential", POLICY):
        raise PublisherError("publisher_policy_invalid")
    interval = PROMOTION_INTERVAL_SECONDS if policy == POLICY else INTERVAL_SECONDS
    if environ.get("AUTOMATION_PUBLISHER_INTERVAL_SECONDS", str(interval)) != str(interval):
        raise PublisherError("publisher_schedule_invalid")
    if environ.get("AUTOMATION_PUBLISHER_ENABLED", "false") != "true":
        return Config(staging=staging, interval_seconds=interval, policy=policy)
    if not staging:
        raise PublisherError("publisher_environment_invalid")
    try:
        start = int(environ.get("AUTOMATION_PUBLISHER_START_AT", ""))
    except (TypeError, ValueError):
        raise PublisherError("publisher_schedule_invalid") from None
    if start <= 0 or environ.get("AUTOMATION_PUBLISHER_INTERVAL_SECONDS") != str(interval):
        raise PublisherError("publisher_schedule_invalid")
    hook = environ.get("AUTOMATION_PUBLISHER_WEBHOOK_URL", "")
    try:
        parsed = urlsplit(hook)
        valid_hook = (isinstance(hook, str) and len(hook) <= 512 and
                      all(33 <= ord(char) <= 126 for char in hook) and
                      parsed.scheme == "https" and parsed.netloc == "hooks.zapier.com" and
                      not (parsed.username or parsed.password or parsed.query or parsed.fragment) and
                      re.fullmatch(r"/hooks/catch/[0-9]+/[A-Za-z0-9_-]+/?", parsed.path))
    except (TypeError, ValueError):
        valid_hook = False
    if not valid_hook:
        raise PublisherError("publisher_webhook_invalid")
    secret = environ.get("AUTOMATION_PUBLISHER_CAPABILITY_SECRET", "")
    if (not isinstance(secret, str) or not 32 <= len(secret) <= 4096 or
            not all(33 <= ord(char) <= 126 for char in secret)):
        raise PublisherError("publisher_secret_invalid")
    return Config(True, True, start, interval, hook, secret, policy)


def init_schema(connection):
    connection.execute("""CREATE TABLE IF NOT EXISTS publisher_series (
        series_id TEXT PRIMARY KEY, source_id TEXT NOT NULL, title TEXT NOT NULL,
        entry_json TEXT NOT NULL, episode_count INTEGER,
        next_episode INTEGER NOT NULL DEFAULT 1,
        state TEXT NOT NULL CHECK(state IN ('waiting','active','paused','completed')),
        pause_reason TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)""")
    connection.execute("CREATE UNIQUE INDEX IF NOT EXISTS publisher_one_active_series ON publisher_series((1)) WHERE state IN ('active','paused')")
    connection.execute("""CREATE TABLE IF NOT EXISTS publisher_episodes (
        series_id TEXT NOT NULL, episode INTEGER NOT NULL,
        job_id TEXT UNIQUE NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('exporting','ready','claimed','published','failed','expired')),
        video_id TEXT, created_at INTEGER NOT NULL, completed_at INTEGER,
        PRIMARY KEY(series_id,episode))""")
    connection.execute("""CREATE TABLE IF NOT EXISTS publisher_slots (
        slot_key TEXT PRIMARY KEY, scheduled_at INTEGER NOT NULL,
        job_id TEXT UNIQUE, state TEXT NOT NULL CHECK(state IN
        ('exporting','ready','claimed','published','failed','skipped','expired')),
        error_code TEXT, created_at INTEGER NOT NULL,
        series_id TEXT, episode INTEGER)""")
    connection.execute("""CREATE TABLE IF NOT EXISTS publisher_deliveries (
        delivery_id TEXT PRIMARY KEY, slot_key TEXT UNIQUE NOT NULL,
        job_id TEXT UNIQUE NOT NULL, page_id TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('ready','claimed','published','failed','expired')),
        nonce TEXT NOT NULL, claim_sha256 TEXT NOT NULL, receipt_sha256 TEXT NOT NULL,
        claim_expires INTEGER NOT NULL, receipt_expires INTEGER NOT NULL,
        delivery_attempts INTEGER NOT NULL DEFAULT 0 CHECK(delivery_attempts BETWEEN 0 AND 3),
        next_attempt INTEGER NOT NULL, send_lease_until INTEGER NOT NULL DEFAULT 0,
        file_sha256 TEXT NOT NULL, file_bytes INTEGER NOT NULL,
        claimed_at INTEGER, video_id TEXT, completed_at INTEGER,
        last_result TEXT, created_at INTEGER NOT NULL,
        series_id TEXT NOT NULL, episode INTEGER NOT NULL,
        UNIQUE(page_id, video_id))""")
    connection.execute("""CREATE TABLE IF NOT EXISTS publisher_identities (
        kind TEXT NOT NULL CHECK(kind IN ('source','title')), identity_sha256 TEXT NOT NULL,
        series_id TEXT NOT NULL, reserved_at INTEGER NOT NULL,
        PRIMARY KEY(kind,identity_sha256))""")
    connection.execute("""CREATE TABLE IF NOT EXISTS publisher_schedules (
        schedule_key TEXT PRIMARY KEY, policy TEXT NOT NULL,
        interval_seconds INTEGER NOT NULL, start_at INTEGER NOT NULL,
        next_due_at INTEGER NOT NULL)""")
    connection.execute("""CREATE TABLE IF NOT EXISTS publisher_policy_migrations (
        policy TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)""")
    _backfill(connection, int(time.time()))


def _now(value):
    value = time.time() if value is None else value
    if type(value) not in (int, float) or not math.isfinite(value) or value <= 0:
        raise PublisherError("publisher_time_invalid")
    return int(value)


def current_slot(config, now):
    if not config.enabled or not config.staging or now < config.start_at:
        return None
    expected = PROMOTION_INTERVAL_SECONDS if config.policy == POLICY else INTERVAL_SECONDS
    if config.policy not in ("sequential", POLICY) or config.interval_seconds != expected:
        raise PublisherError("publisher_schedule_invalid")
    index = (now - config.start_at) // config.interval_seconds
    return _schedule_key(config) + ":" + str(index), config.start_at + index * config.interval_seconds


def _schedule_key(config):
    # Preserve existing sequential slot IDs. The explicit promotion policy uses
    # its own namespace, so an old 30-minute slot can never become a new claim.
    prefix = "policy:" + config.policy + ":" if config.policy == POLICY else ""
    return hashlib.sha256((prefix + "interval:" + str(config.interval_seconds) + ":" + str(config.start_at)).encode()).hexdigest()[:16]


def _schedule_waiting(connection, config, now):
    if config.policy != POLICY:
        return False
    row = connection.execute("SELECT next_due_at FROM publisher_schedules WHERE schedule_key=?", (_schedule_key(config),)).fetchone()
    return bool(row and row[0] > now)


def _consume_schedule(connection, config, now):
    if config.policy == POLICY:
        connection.execute("""INSERT INTO publisher_schedules VALUES(?,?,?,?,?)
            ON CONFLICT(schedule_key) DO UPDATE SET next_due_at=MAX(next_due_at,excluded.next_due_at)""",
            (_schedule_key(config), config.policy, config.interval_seconds, config.start_at, now + config.interval_seconds))


def _dict(value):
    try:
        parsed = json.loads(value) if isinstance(value, str) else value
        return parsed if isinstance(parsed, dict) else {}
    except (ValueError, TypeError):
        return {}


def _identity(kind, value):
    if not isinstance(value, str) or not value or len(value) > 1024:
        return None
    normalized = value.strip()
    if kind == "title":
        normalized = "".join(char for char in unicodedata.normalize("NFKC", value).casefold() if char.isalnum())
    if not normalized:
        return None
    return kind, hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def _identities(entry):
    values = {_identity("source", entry.get("drama_id")),
              _identity("source", entry.get("source_drama_id")),
              _identity("title", entry.get("title"))}
    values.discard(None)
    return values


def _find_series(connection, entry):
    for identity in _identities(entry):
        row = connection.execute("SELECT series_id FROM publisher_identities WHERE kind=? AND identity_sha256=?", identity).fetchone()
        if row:
            return row[0]
    return None


def _ensure_series(connection, entry, now):
    source = entry.get("source_drama_id") or entry.get("drama_id")
    title = entry.get("title", "")
    if not isinstance(source, str) or not SOURCE_ID.fullmatch(source):
        return None
    series_id = _find_series(connection, entry)
    if series_id is None:
        series_id = hashlib.sha256(("series:" + source).encode()).hexdigest()[:32]
        count = entry.get("episode_count")
        count = count if type(count) is int and 1 <= count <= 1000 else None
        connection.execute("INSERT OR IGNORE INTO publisher_series VALUES(?,?,?,?,?,1,'waiting',NULL,?,?)",
                           (series_id, source, title if isinstance(title, str) else "", json.dumps(entry), count, now, now))
    for kind, digest in _identities(entry):
        connection.execute("INSERT OR IGNORE INTO publisher_identities VALUES(?,?,?,?)", (kind, digest, series_id, now))
    return series_id


def _backfill(connection, now):
    # entry_json survives export failures that replace jobs.metadata with errors.
    columns = {row[1] for row in connection.execute("PRAGMA table_info(jobs)")}
    entry_column = "entry_json" if "entry_json" in columns else "'{}'"
    seed = None
    for job_id, drama, metadata, original, state, post in connection.execute(
            "SELECT id,drama,metadata," + entry_column + ",state,post FROM jobs").fetchall():
        entry = {**_dict(original), **_dict(metadata)}
        if not entry.get("drama_id") and isinstance(drama, str) and SOURCE_ID.fullmatch(drama):
            entry["drama_id"] = drama
        series_id = _ensure_series(connection, entry, now)
        if not series_id:
            continue
        if job_id == LEGACY_PREVIEW_JOB_ID and entry.get("full_episode") is not True:
            seed = series_id
        episode = entry.get("episode")
        if entry.get("full_episode") is True and type(episode) is int and episode >= 1:
            episode_state = "published" if state == "published" and post else (
                "exporting" if state in ("queued", "processing") else "failed")
            connection.execute("""INSERT OR IGNORE INTO publisher_episodes
                (series_id,episode,job_id,state,video_id,created_at,completed_at) VALUES(?,?,?,?,?,?,?)""",
                (series_id, episode, job_id, episode_state, str(post) if post else None, now,
                 now if episode_state == "published" else None))
    # The historic first Reel was a 60-second preview, never a full Episode 1.
    for series_id, count, cursor in connection.execute("SELECT series_id,episode_count,next_episode FROM publisher_series").fetchall():
        published = {row[0] for row in connection.execute("SELECT episode FROM publisher_episodes WHERE series_id=? AND state='published'", (series_id,))}
        recovered_cursor = 1
        while recovered_cursor in published:
            recovered_cursor += 1
        if recovered_cursor > cursor:
            connection.execute("UPDATE publisher_series SET next_episode=?,updated_at=? WHERE series_id=?", (recovered_cursor, now, series_id))
        if count is not None and recovered_cursor > count:
            connection.execute("UPDATE publisher_series SET state='completed',pause_reason=NULL,updated_at=? WHERE series_id=?", (now, series_id))
    if seed and not connection.execute("SELECT 1 FROM publisher_series WHERE state IN ('active','paused')").fetchone():
        connection.execute("UPDATE publisher_series SET state='active',updated_at=? WHERE series_id=? AND state='waiting'", (now, seed))


def migrate_policy(db_factory, config, now=None):
    """Retire unclaimed legacy work; keep receipts and uncertain claims reserved.

    Paused promotion series are holds, not an invitation to retry their episode.
    Their source/title identities and episode rows remain reserved permanently.
    Other series may proceed, while only one series may be actively exported.
    """
    if not config.staging or config.policy != POLICY:
        return {"policy": config.policy, "applied": False}
    if config.interval_seconds != PROMOTION_INTERVAL_SECONDS:
        raise PublisherError("publisher_schedule_invalid")
    current = _now(now)
    report = {"policy": POLICY, "applied": True, "retired_slots": 0,
              "retired_deliveries": 0, "completed_series": 0}
    with closing(db_factory()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        if not connection.execute("SELECT 1 FROM publisher_policy_migrations WHERE policy=?", (POLICY,)).fetchone():
            connection.execute("DROP INDEX IF EXISTS publisher_one_active_series")
            connection.execute("CREATE UNIQUE INDEX publisher_one_active_series ON publisher_series((1)) WHERE state='active'")
            connection.execute("INSERT INTO publisher_policy_migrations VALUES(?,?)", (POLICY, current))
        rows = connection.execute("""SELECT s.slot_key,s.job_id,j.entry_json,s.episode
            FROM publisher_slots s JOIN jobs j ON j.id=s.job_id
            WHERE s.state IN ('exporting','ready') OR EXISTS
                (SELECT 1 FROM publisher_deliveries d WHERE d.slot_key=s.slot_key AND d.state='ready')""").fetchall()
        for slot_key, job_id, original, episode in rows:
            if _dict(original).get("publication_policy") == POLICY and episode == 1:
                continue
            # A claim is the irreversible boundary: neither migration nor a
            # timeout may clear it or schedule a replacement upload.
            if connection.execute("SELECT 1 FROM publisher_deliveries WHERE job_id=? AND state IN ('claimed','published')", (job_id,)).fetchone():
                continue
            if connection.execute("SELECT 1 FROM publisher_episodes WHERE job_id=? AND state IN ('claimed','published')", (job_id,)).fetchone():
                continue
            report["retired_deliveries"] += connection.execute("""UPDATE publisher_deliveries
                SET state='expired',last_result='publisher_policy_changed',send_lease_until=0
                WHERE job_id=? AND state='ready'""", (job_id,)).rowcount
            report["retired_slots"] += connection.execute("""UPDATE publisher_slots
                SET state='expired',error_code='publisher_policy_changed'
                WHERE slot_key=? AND state IN ('exporting','ready')""", (slot_key,)).rowcount
            connection.execute("UPDATE publisher_episodes SET state='expired' WHERE job_id=? AND state IN ('exporting','ready')", (job_id,))
        for series_id, state, pause_reason, original in connection.execute(
                "SELECT series_id,state,pause_reason,entry_json FROM publisher_series").fetchall():
            uncertain = (pause_reason == "publisher_awaiting_receipt" or
                         connection.execute("SELECT 1 FROM publisher_deliveries WHERE series_id=? AND state='claimed'", (series_id,)).fetchone() or
                         connection.execute("SELECT 1 FROM publisher_episodes WHERE series_id=? AND state='claimed'", (series_id,)).fetchone())
            if uncertain:
                if state != "paused" or pause_reason != "publisher_awaiting_receipt":
                    connection.execute("UPDATE publisher_series SET state='paused',pause_reason='publisher_awaiting_receipt',updated_at=? WHERE series_id=?", (current, series_id))
                continue
            published_first = connection.execute("SELECT 1 FROM publisher_episodes WHERE series_id=? AND episode=1 AND state='published'", (series_id,)).fetchone()
            if published_first:
                if state != "completed":
                    connection.execute("UPDATE publisher_series SET state='completed',pause_reason=NULL,next_episode=MAX(next_episode,2),updated_at=? WHERE series_id=?", (current, series_id))
                    report["completed_series"] += 1
                continue
            if _dict(original).get("publication_policy") == POLICY or state == "completed":
                continue
            reserved = connection.execute("SELECT 1 FROM publisher_episodes WHERE series_id=? LIMIT 1", (series_id,)).fetchone()
            if reserved:
                connection.execute("UPDATE publisher_series SET state='paused',pause_reason='publisher_policy_reserved',updated_at=? WHERE series_id=?", (current, series_id))
            elif state in ("active", "paused"):
                # A historic 60-second preview has no full-episode reservation.
                connection.execute("UPDATE publisher_series SET state='waiting',pause_reason=NULL,next_episode=1,updated_at=? WHERE series_id=?", (current, series_id))
    return report


def _approved_entries(raw, policy="sequential"):
    if not isinstance(raw, list) or len(raw) > 500:
        raise PublisherError("publisher_catalog_invalid")
    result = []
    for entry in raw:
        if not isinstance(entry, dict) or entry.get("approved") is not True:
            continue
        drama, source, title, episode = (entry.get("drama_id"), entry.get("source_drama_id"),
                                         entry.get("title"), entry.get("episode"))
        if (not isinstance(drama, str) or not SOURCE_ID.fullmatch(drama) or
                (source is not None and (not isinstance(source, str) or not SOURCE_ID.fullmatch(source))) or
                not isinstance(title, str) or not title.strip() or len(title) > 200 or
                type(episode) is not int or not 1 <= episode <= 1000 or entry.get("file") or
                type(entry.get("episode_count")) is not int or not 1 <= entry["episode_count"] <= 1000):
            continue
        value = {key: entry[key] for key in ("approved", "drama_id", "source_drama_id", "title", "episode", "episode_count", "watch_url", "description", "lang") if key in entry}
        if policy == POLICY:
            try:
                value = prepare_promotion(value)
            except (TypeError, ValueError):
                continue
        if len(json.dumps(value).encode()) <= 8192:
            result.append(value)
    return result


def _row(connection, delivery_id):
    cursor = connection.execute("SELECT * FROM publisher_deliveries WHERE delivery_id=?", (delivery_id,))
    row = cursor.fetchone()
    return dict(zip([column[0] for column in cursor.description], row)) if row is not None else None


def _capability(config, row, purpose):
    if purpose not in ("claim", "receipt"):
        raise PublisherError("publisher_internal_error")
    message = "\0".join(("zeostream-publisher-v1", purpose, row["delivery_id"], row["job_id"],
                          PAGE_ID, row["nonce"], str(row[purpose + "_expires"])))
    digest = hmac.new(config.capability_secret.encode(), message.encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")


def _hash(value):
    return hashlib.sha256(value.encode("ascii")).hexdigest()


def _authenticated(row, capability, purpose, now):
    return bool(row and row["page_id"] == PAGE_ID and isinstance(capability, str) and
                TOKEN.fullmatch(capability) and row[purpose + "_expires"] > now and
                hmac.compare_digest(row[purpose + "_sha256"], _hash(capability)))


def _clip_info(output_dir, job_id, metadata, config, entry):
    if not IDENTIFIER.fullmatch(job_id):
        raise PublisherError("publisher_clip_invalid")
    duration = metadata.get("duration")
    if (metadata.get("format") != "mp4" or metadata.get("width") != 720 or
            metadata.get("height") != 1280 or type(duration) not in (int, float) or
            not math.isfinite(duration) or not 0 < duration <= (906 if config.policy == POLICY else 901) or metadata.get("full_episode") is not True or
            not isinstance(metadata.get("title"), str) or not metadata["title"].strip() or
            len(metadata["title"]) > 200 or type(metadata.get("episode")) is not int or
            type(metadata.get("episode_count")) is not int or not 1 <= metadata["episode"] <= metadata["episode_count"] <= 1000):
        raise PublisherError("publisher_clip_invalid")
    if config.policy == POLICY:
        try:
            expected = prepare_promotion(entry)
        except (TypeError, ValueError):
            raise PublisherError("publisher_policy_mismatch") from None
        if (not valid_promotion_metadata(metadata) or
                metadata.get("continuation_preflight_passed") is not True or
                entry.get("publication_policy") != POLICY or
                (metadata.get("source_drama_id") or metadata.get("drama_id")) !=
                (expected.get("source_drama_id") or expected.get("drama_id")) or
                metadata.get("continuation_url") != expected["continuation_url"] or
                metadata.get("episode_count") != expected["episode_count"]):
            raise PublisherError("publisher_policy_mismatch")
    elif metadata.get("publication_policy", "sequential") != "sequential":
        raise PublisherError("publisher_policy_mismatch")
    try:
        output = pathlib.Path(output_dir).resolve(strict=True)
        path = output / (job_id + ".mp4")
        if path.is_symlink() or not path.is_file() or path.resolve(strict=True).parent != output:
            raise PublisherError("publisher_clip_invalid")
        before = path.stat()
        if not 0 < before.st_size <= MAX_CLIP_BYTES:
            raise PublisherError("publisher_clip_invalid")
        digest, size = hashlib.sha256(), 0
        with path.open("rb") as stream:
            while chunk := stream.read(65536):
                size += len(chunk)
                if size > MAX_CLIP_BYTES:
                    raise PublisherError("publisher_clip_invalid")
                digest.update(chunk)
        after = path.stat()
        if (before.st_ino, before.st_size, before.st_mtime_ns) != (after.st_ino, after.st_size, after.st_mtime_ns):
            raise PublisherError("publisher_clip_changed")
        return size, digest.hexdigest()
    except OSError:
        raise PublisherError("publisher_clip_unavailable") from None


def _reconcile(db_factory, output_dir, config, now):
    with closing(db_factory()) as connection:
        rows = connection.execute("""SELECT s.slot_key,j.id,j.state,j.metadata,j.expires,j.token,j.post,
            s.series_id,s.episode,p.episode_count,p.next_episode,j.entry_json
            FROM publisher_slots s JOIN jobs j ON j.id=s.job_id
            JOIN publisher_series p ON p.series_id=s.series_id WHERE s.state='exporting' AND p.state='active'""").fetchall()
    for slot_key, job_id, state, raw_metadata, expires, token, post, series_id, episode, count, cursor, original in rows:
        if state in ("queued", "processing"):
            continue
        failure = None
        if state != "completed" or post is not None:
            failure = "publisher_export_failed"
        elif type(expires) is not int or expires <= now + MIN_CLIP_TTL or not isinstance(token, str) or not TOKEN.fullmatch(token):
            failure = "publisher_clip_expired"
        else:
            try:
                metadata = _dict(raw_metadata)
                if metadata.get("episode") != episode or metadata.get("episode_count") != count or cursor != episode:
                    raise PublisherError("publisher_episode_mismatch")
                size, digest = _clip_info(output_dir, job_id, metadata, config, _dict(original))
            except PublisherError as error:
                failure = error.code
        with closing(db_factory()) as connection, connection:
            connection.execute("BEGIN IMMEDIATE")
            if failure:
                connection.execute("UPDATE publisher_slots SET state='failed',error_code=? WHERE slot_key=? AND state='exporting'", (failure, slot_key))
                connection.execute("UPDATE publisher_episodes SET state='failed' WHERE job_id=? AND state='exporting'", (job_id,))
                connection.execute("UPDATE publisher_series SET state='paused',pause_reason=?,updated_at=? WHERE series_id=? AND state='active'", (failure, now, series_id))
                continue
            current = connection.execute("SELECT state,expires,token,post FROM jobs WHERE id=?", (job_id,)).fetchone()
            slot = connection.execute("SELECT state FROM publisher_slots WHERE slot_key=?", (slot_key,)).fetchone()
            if (not current or current[0] != "completed" or current[1] != expires or current[2] != token or
                    current[3] is not None or not slot or slot[0] != "exporting"):
                continue
            delivery = {"delivery_id": secrets.token_hex(16), "job_id": job_id,
                        "nonce": secrets.token_urlsafe(32), "claim_expires": min(now + 1800, expires - MIN_CLIP_TTL),
                        "receipt_expires": now + 86400}
            claim_token = _capability(config, delivery, "claim")
            receipt_token = _capability(config, delivery, "receipt")
            connection.execute("""INSERT INTO publisher_deliveries
                (delivery_id,slot_key,job_id,page_id,state,nonce,claim_sha256,receipt_sha256,
                 claim_expires,receipt_expires,next_attempt,file_sha256,file_bytes,created_at,series_id,episode)
                VALUES (?,?,?,?,'ready',?,?,?,?,?,?,?,?,?,?,?)""",
                (delivery["delivery_id"], slot_key, job_id, PAGE_ID, delivery["nonce"],
                 _hash(claim_token), _hash(receipt_token), delivery["claim_expires"],
                 delivery["receipt_expires"], now, digest, size, now, series_id, episode))
            connection.execute("UPDATE publisher_slots SET state='ready' WHERE slot_key=? AND state='exporting'", (slot_key,))
            connection.execute("UPDATE publisher_episodes SET state='ready' WHERE job_id=? AND state='exporting'", (job_id,))
    with closing(db_factory()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        connection.execute("UPDATE publisher_slots SET state='expired',error_code='publisher_claim_expired' WHERE slot_key IN (SELECT slot_key FROM publisher_deliveries WHERE state='ready' AND claim_expires<=?)", (now,))
        connection.execute("UPDATE publisher_episodes SET state='expired' WHERE job_id IN (SELECT job_id FROM publisher_deliveries WHERE state='ready' AND claim_expires<=?)", (now,))
        connection.execute("UPDATE publisher_series SET state='paused',pause_reason='publisher_claim_expired',updated_at=? WHERE state='active' AND series_id IN (SELECT series_id FROM publisher_deliveries WHERE state='ready' AND claim_expires<=?)", (now, now))
        connection.execute("UPDATE publisher_deliveries SET state='expired' WHERE state='ready' AND claim_expires<=?", (now,))


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def send_webhook(url, payload):
    """Return only a fixed transport classification; never response text."""
    body = json.dumps(payload, separators=(",", ":")).encode()
    if len(body) > 2048:
        raise PublisherError("publisher_delivery_invalid")
    request = Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
    try:
        with build_opener(ProxyHandler({}), NoRedirect()).open(request, timeout=10) as response:
            code = response.code
        return "accepted" if 200 <= code < 300 else "http_rejected"
    except HTTPError as error:
        error.close()
        return "http_rejected"
    except (URLError, TimeoutError, OSError):
        return "network_unconfirmed"


def _deliver(db_factory, config, now):
    with closing(db_factory()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        selected = connection.execute("""SELECT delivery_id FROM publisher_deliveries
            WHERE state='ready' AND claim_expires>? AND next_attempt<=? AND send_lease_until<=?
              AND delivery_attempts<3 AND series_id IN (SELECT series_id FROM publisher_series WHERE state='active')
              ORDER BY created_at LIMIT 1""", (now, now, now)).fetchone()
        if not selected:
            return None
        row = _row(connection, selected[0])
        capability = _capability(config, row, "claim")
        if not hmac.compare_digest(row["claim_sha256"], _hash(capability)):
            raise PublisherError("publisher_secret_changed")
        attempt = row["delivery_attempts"] + 1
        connection.execute("""UPDATE publisher_deliveries SET delivery_attempts=?,send_lease_until=?,next_attempt=?
            WHERE delivery_id=? AND state='ready'""", (attempt, now + 30, now + (60, 180, 600)[attempt - 1], row["delivery_id"]))
    # A claim/receipt may arrive before this request returns. Never overwrite it.
    outcome = send_webhook(config.webhook_url, {"delivery_id": row["delivery_id"], "capability": capability})
    with closing(db_factory()) as connection, connection:
        connection.execute("UPDATE publisher_deliveries SET send_lease_until=0,last_result=? WHERE delivery_id=? AND state='ready' AND delivery_attempts=?", (outcome, row["delivery_id"], attempt))
    return {"delivery_id": row["delivery_id"], "delivery_attempt": attempt, "delivery_result": outcome}


def tick(db_factory, catalog_fn, submit_export, output_dir, public_base, config, now=None):
    current = _now(now)
    if config.staging and config.policy == POLICY:
        migrate_policy(db_factory, config, current)
    if not config.enabled or not config.staging:
        return {"enabled": False, "policy": config.policy, "action": "disabled"}
    if public_base.rstrip("/") != PUBLIC_ORIGIN:
        raise PublisherError("publisher_origin_invalid")
    _reconcile(db_factory, output_dir, config, current)
    delivered = _deliver(db_factory, config, current)
    due = current_slot(config, current)
    report = {"enabled": True, "policy": config.policy, "action": "idle", **(delivered or {})}
    if due is None:
        return report
    slot_key, scheduled = due
    active_states = "state='active'" if config.policy == POLICY else "state IN ('active','paused')"
    with closing(db_factory()) as connection:
        if (_schedule_waiting(connection, config, current) or
                connection.execute("SELECT 1 FROM publisher_slots WHERE slot_key=?", (slot_key,)).fetchone()):
            return report
        busy = bool(connection.execute("SELECT 1 FROM jobs WHERE state IN ('queued','processing') LIMIT 1").fetchone())
        cursor = connection.execute("SELECT * FROM publisher_series WHERE " + active_states + " LIMIT 1")
        value = cursor.fetchone()
        series = dict(zip([column[0] for column in cursor.description], value)) if value else None
        pending = bool(series and connection.execute("SELECT 1 FROM publisher_episodes WHERE series_id=? AND episode=?", (series["series_id"], series["next_episode"])).fetchone())
    if series and series["state"] == "paused":
        return {**report, "action": "paused", "series_id": series["series_id"], "next_episode": series["next_episode"]}
    entries = []
    if not busy and not pending:
        try:
            entries = _approved_entries(catalog_fn(series["source_id"]) if series else catalog_fn(), config.policy)
        except Exception:
            if series:
                with closing(db_factory()) as connection, connection:
                    connection.execute("UPDATE publisher_series SET state='paused',pause_reason='publisher_catalog_unavailable',updated_at=? WHERE series_id=? AND state='active'", (current, series["series_id"]))
                return {**report, "action": "paused", "error_code": "publisher_catalog_unavailable", "series_id": series["series_id"]}
            if config.policy == POLICY:
                # A catalog outage consumes this hour just like an empty page;
                # process restarts must not turn discovery into a retry loop.
                with closing(db_factory()) as connection, connection:
                    connection.execute("BEGIN IMMEDIATE")
                    if (_schedule_waiting(connection, config, current) or
                            connection.execute("SELECT 1 FROM publisher_slots WHERE slot_key=?", (slot_key,)).fetchone()):
                        return report
                    connection.execute("INSERT INTO publisher_slots(slot_key,scheduled_at,state,error_code,created_at) VALUES(?,?,'failed','publisher_catalog_unavailable',?)", (slot_key, scheduled, current))
                    _consume_schedule(connection, config, current)
                return {**report, "action": "failed", "error_code": "publisher_catalog_unavailable", "slot_key": slot_key}
            raise PublisherError("publisher_catalog_unavailable") from None
    selected_entry, job_id = None, None
    with closing(db_factory()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        if (_schedule_waiting(connection, config, current) or
                connection.execute("SELECT 1 FROM publisher_slots WHERE slot_key=?", (slot_key,)).fetchone()):
            return report
        busy = bool(connection.execute("SELECT 1 FROM jobs WHERE state IN ('queued','processing') LIMIT 1").fetchone())
        if busy or pending:
            reason = "publisher_export_busy" if busy else "publisher_episode_pending"
            connection.execute("INSERT INTO publisher_slots(slot_key,scheduled_at,state,error_code,created_at) VALUES(?,?,'skipped',?,?)", (slot_key, scheduled, reason, current))
            _consume_schedule(connection, config, current)
            return {**report, "action": "skipped", "reason": reason, "slot_key": slot_key}
        active = connection.execute("SELECT series_id,state,next_episode,episode_count,source_id FROM publisher_series WHERE " + active_states).fetchone()
        if series:
            if not active or active[0] != series["series_id"] or active[1] != "active" or active[2] != series["next_episode"]:
                return {**report, "action": "idle"}
            entry = next((value for value in entries if _identity("source", active[4]) in _identities(value)), None)
            if (entry is None or (active[3] is not None and entry["episode_count"] != active[3]) or
                    active[2] > (entry["episode_count"] if entry else 0)):
                reason = "publisher_series_unavailable" if entry is None else "publisher_episode_count_changed"
                connection.execute("UPDATE publisher_series SET state='paused',pause_reason=?,updated_at=? WHERE series_id=? AND state='active'", (reason, current, active[0]))
                connection.execute("INSERT INTO publisher_slots(slot_key,scheduled_at,state,error_code,created_at,series_id) VALUES(?,?,'failed',?,?,?)", (slot_key, scheduled, reason, current, active[0]))
                _consume_schedule(connection, config, current)
                return {**report, "action": "paused", "error_code": reason, "series_id": active[0]}
            series_id, episode = active[0], active[2]
            selected_entry = {**entry, "drama_id": active[4], "source_drama_id": active[4], "episode": episode, "full_episode": True}
            if config.policy == POLICY:
                selected_entry = prepare_promotion(selected_entry)
            connection.execute("UPDATE publisher_series SET episode_count=?,entry_json=?,title=?,updated_at=? WHERE series_id=?", (entry["episode_count"], json.dumps(selected_entry), entry["title"], current, series_id))
        else:
            if active:
                return report
            for entry in entries:
                existing = _find_series(connection, entry)
                if existing and connection.execute("SELECT state FROM publisher_series WHERE series_id=?", (existing,)).fetchone()[0] != "waiting":
                    continue
                series_id = _ensure_series(connection, entry, current)
                stored = connection.execute("SELECT source_id,next_episode FROM publisher_series WHERE series_id=?", (series_id,)).fetchone()
                episode = 1 if config.policy == POLICY else stored[1]
                if episode > entry["episode_count"]:
                    continue
                if config.policy == POLICY and connection.execute("SELECT 1 FROM publisher_episodes WHERE series_id=? AND episode=1", (series_id,)).fetchone():
                    continue
                selected_entry = {**entry, "drama_id": stored[0], "source_drama_id": stored[0], "episode": episode, "full_episode": True}
                if config.policy == POLICY:
                    selected_entry = prepare_promotion(selected_entry)
                connection.execute("UPDATE publisher_series SET state='active',next_episode=?,episode_count=?,entry_json=?,title=?,updated_at=? WHERE series_id=? AND state='waiting'", (episode, entry["episode_count"], json.dumps(selected_entry), entry["title"], current, series_id))
                break
        if selected_entry is None:
            reason = "publisher_no_eligible_drama"
            connection.execute("INSERT INTO publisher_slots(slot_key,scheduled_at,state,error_code,created_at) VALUES(?,?,'skipped',?,?)", (slot_key, scheduled, reason, current))
            _consume_schedule(connection, config, current)
            return {**report, "action": "skipped", "reason": reason, "slot_key": slot_key}
        if connection.execute("SELECT 1 FROM publisher_episodes WHERE series_id=? AND episode=?", (series_id, episode)).fetchone():
            return {**report, "action": "idle"}
        job_id = secrets.token_hex(16)
        reservation = "publisher:" + series_id + ":" + str(episode)
        connection.execute("INSERT INTO jobs(id,drama,state,metadata,entry_json) VALUES(?,?,'queued','{}',?)", (job_id, reservation, json.dumps(selected_entry)))
        connection.execute("INSERT INTO publisher_slots(slot_key,scheduled_at,job_id,state,created_at,series_id,episode) VALUES(?,?,?,'exporting',?,?,?)", (slot_key, scheduled, job_id, current, series_id, episode))
        connection.execute("INSERT INTO publisher_episodes(series_id,episode,job_id,state,created_at) VALUES(?,?,?,'exporting',?)", (series_id, episode, job_id, current))
        _consume_schedule(connection, config, current)
    try:
        submit_export(job_id, selected_entry)
    except Exception:
        with closing(db_factory()) as connection, connection:
            connection.execute("UPDATE jobs SET state='failed',metadata=? WHERE id=? AND state='queued'", ('{"error_code":"publisher_export_submit_failed"}', job_id))
            connection.execute("UPDATE publisher_slots SET state='failed',error_code='publisher_export_submit_failed' WHERE slot_key=? AND state='exporting'", (slot_key,))
            connection.execute("UPDATE publisher_episodes SET state='failed' WHERE job_id=? AND state='exporting'", (job_id,))
            connection.execute("UPDATE publisher_series SET state='paused',pause_reason='publisher_export_submit_failed',updated_at=? WHERE series_id=? AND state='active'", (current, series_id))
        return {**report, "action": "failed", "error_code": "publisher_export_submit_failed", "slot_key": slot_key, "job_id": job_id}
    return {**report, "action": "export_queued", "slot_key": slot_key, "job_id": job_id}


def _body(body, receipt=False):
    expected = {"delivery_id", "capability", "video_id"} if receipt else {"delivery_id", "capability"}
    if (not isinstance(body, dict) or set(body) != expected or
            not isinstance(body.get("delivery_id"), str) or not IDENTIFIER.fullmatch(body["delivery_id"]) or
            not isinstance(body.get("capability"), str) or not TOKEN.fullmatch(body["capability"])):
        return False
    return not receipt or (isinstance(body.get("video_id"), str) and VIDEO_ID.fullmatch(body["video_id"]))


def claim(db_factory, output_dir, public_base, config, body, now=None):
    current = _now(now)
    if not config.enabled or not config.staging:
        return {"error": "publisher_disabled"}, 403
    if not _body(body):
        return {"error": "invalid_body"}, 400
    if public_base.rstrip("/") != PUBLIC_ORIGIN:
        return {"error": "publisher_origin_invalid"}, 503
    if config.policy == POLICY:
        migrate_policy(db_factory, config, current)
    with closing(db_factory()) as connection:
        row = _row(connection, body["delivery_id"])
        if not _authenticated(row, body["capability"], "claim", current):
            return {"error": "not_found"}, 404
        if row["state"] != "ready":
            return {"error": "already_claimed"}, 409
        series = connection.execute("SELECT state,next_episode FROM publisher_series WHERE series_id=?", (row["series_id"],)).fetchone()
        if not series or series[0] != "active" or series[1] != row["episode"]:
            return {"error": "series_paused"}, 409
        job = connection.execute("SELECT state,metadata,expires,token,post,entry_json FROM jobs WHERE id=?", (row["job_id"],)).fetchone()
    if (job is None or job[0] != "completed" or type(job[2]) is not int or
            job[2] < current + MIN_CLIP_TTL or job[4] is not None or
            not isinstance(job[3], str) or not TOKEN.fullmatch(job[3])):
        return {"error": "clip_not_ready"}, 409
    metadata = _dict(job[1])
    try:
        size, digest = _clip_info(output_dir, row["job_id"], metadata, config, _dict(job[5]))
    except PublisherError:
        return {"error": "clip_not_ready"}, 409
    if size != row["file_bytes"] or not hmac.compare_digest(digest, row["file_sha256"]):
        return {"error": "clip_changed"}, 409
    receipt_capability = _capability(config, row, "receipt")
    if not hmac.compare_digest(_hash(receipt_capability), row["receipt_sha256"]):
        return {"error": "publisher_secret_changed"}, 503
    with closing(db_factory()) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        changed = connection.execute("""UPDATE publisher_deliveries SET state='claimed',claimed_at=?,send_lease_until=0
            WHERE delivery_id=? AND state='ready' AND claim_expires>?
              AND EXISTS (SELECT 1 FROM jobs WHERE id=publisher_deliveries.job_id AND state='completed'
                AND expires>=? AND token=? AND metadata=? AND post IS NULL)
              AND EXISTS (SELECT 1 FROM publisher_series WHERE series_id=publisher_deliveries.series_id
                AND state='active' AND next_episode=publisher_deliveries.episode)
              AND EXISTS (SELECT 1 FROM publisher_episodes WHERE job_id=publisher_deliveries.job_id AND state='ready')""",
            (current, row["delivery_id"], current, current + MIN_CLIP_TTL, job[3], job[1])).rowcount
        if not changed:
            return {"error": "already_claimed"}, 409
        connection.execute("UPDATE publisher_slots SET state='claimed' WHERE slot_key=? AND state='ready'", (row["slot_key"],))
        connection.execute("UPDATE publisher_episodes SET state='claimed' WHERE job_id=? AND state='ready'", (row["job_id"],))
        connection.execute("UPDATE publisher_series SET state='paused',pause_reason='publisher_awaiting_receipt',updated_at=? WHERE series_id=? AND state='active'", (current, row["series_id"]))
    suffix = " | Episode " + str(row["episode"])
    title = " ".join(metadata["title"].split())[:180 - len(suffix)] + suffix
    promotion = {}
    description = title + "\n\nWatch more dramas on ZeoStream:\n" + CATALOG_URL + "\n\n#ZeoStream #ShortDrama"
    if config.policy == POLICY:
        promotion = {"publication_policy": POLICY, "episode": 1,
                     "source_drama_id": metadata.get("source_drama_id") or metadata["drama_id"],
                     "continuation_url": metadata["continuation_url"],
                     "end_card_version": END_CARD_VERSION, "end_card_seconds": END_CARD_SECONDS}
        description = title + "\n\nContinue watching this series on ZeoStream:\n" + metadata["continuation_url"] + "\n\n#ZeoStream #ShortDrama"
    return {"delivery_id": row["delivery_id"], "job_id": row["job_id"], "page_id": PAGE_ID,
            "title": title, "description": description, **promotion,
            "video_url": PUBLIC_ORIGIN + "/clips/" + row["job_id"] + "/" + job[3],
            "expires": job[2], "receipt_capability": receipt_capability, "publish_allowed": True}, 200


def complete(db_factory, config, body, now=None):
    current = _now(now)
    # Pausing publishing must not discard receipts for an already issued claim.
    if not config.staging:
        return {"error": "publisher_disabled"}, 403
    if not _body(body, receipt=True):
        return {"error": "invalid_body"}, 400
    try:
        with closing(db_factory()) as connection, connection:
            connection.execute("BEGIN IMMEDIATE")
            row = _row(connection, body["delivery_id"])
            if not _authenticated(row, body["capability"], "receipt", current):
                return {"error": "not_found"}, 404
            if row["state"] == "published":
                if row["video_id"] != body["video_id"]:
                    return {"error": "receipt_conflict"}, 409
                return {"status": "published", "video_id": row["video_id"], "idempotent": True}, 200
            if row["state"] != "claimed":
                return {"error": "not_claimed"}, 409
            series = connection.execute("SELECT state,pause_reason,next_episode,episode_count FROM publisher_series WHERE series_id=?", (row["series_id"],)).fetchone()
            episode = connection.execute("SELECT state FROM publisher_episodes WHERE series_id=? AND episode=? AND job_id=?", (row["series_id"], row["episode"], row["job_id"])).fetchone()
            job = connection.execute("SELECT state,post,entry_json FROM jobs WHERE id=?", (row["job_id"],)).fetchone()
            if (not series or series[0] != "paused" or series[1] != "publisher_awaiting_receipt" or
                    series[2] != row["episode"] or type(series[3]) is not int or row["episode"] > series[3] or
                    not episode or episode[0] != "claimed" or not job or job[0] not in ("completed", "expired") or job[1] is not None):
                return {"error": "sequence_conflict"}, 409
            connection.execute("UPDATE publisher_deliveries SET state='published',video_id=?,completed_at=? WHERE delivery_id=? AND state='claimed'", (body["video_id"], current, row["delivery_id"]))
            connection.execute("UPDATE publisher_slots SET state='published' WHERE slot_key=? AND state='claimed'", (row["slot_key"],))
            connection.execute("UPDATE publisher_episodes SET state='published',video_id=?,completed_at=? WHERE job_id=? AND state='claimed'", (body["video_id"], current, row["job_id"]))
            connection.execute("UPDATE jobs SET state='published',post=? WHERE id=? AND state IN ('completed','expired') AND post IS NULL", (body["video_id"], row["job_id"]))
            next_episode = row["episode"] + 1
            first_only = (config.policy == POLICY or _dict(job[2]).get("publication_policy") == POLICY or
                          connection.execute("SELECT 1 FROM publisher_policy_migrations WHERE policy=?", (POLICY,)).fetchone())
            connection.execute("UPDATE publisher_series SET next_episode=?,state=?,pause_reason=NULL,updated_at=? WHERE series_id=?", (next_episode, "completed" if first_only or next_episode > series[3] else "active", current, row["series_id"]))
            return {"status": "published", "video_id": body["video_id"], "idempotent": False}, 200
    except sqlite3.IntegrityError:
        return {"error": "receipt_conflict"}, 409


def status(db_factory, config, now=None):
    current = _now(now)
    summary = {"enabled": config.enabled and config.staging, "valid_config": config.staging,
               "page_id": PAGE_ID, "policy": config.policy, "interval_seconds": config.interval_seconds,
               "end_card_version": END_CARD_VERSION if config.policy == POLICY else None,
               "end_card_seconds": END_CARD_SECONDS if config.policy == POLICY else 0, "next_due_at": None}
    with closing(db_factory()) as connection:
        summary["slots"] = {state: count for state, count in connection.execute("SELECT state,COUNT(*) FROM publisher_slots GROUP BY state") if state in SLOT_STATES}
        summary["deliveries"] = {state: count for state, count in connection.execute("SELECT state,COUNT(*) FROM publisher_deliveries GROUP BY state") if state in DELIVERY_STATES}
        summary["held_series"] = connection.execute("SELECT COUNT(*) FROM publisher_series WHERE state='paused'").fetchone()[0]
        active_states = "state='active'" if config.policy == POLICY else "state IN ('active','paused')"
        series = connection.execute("SELECT series_id,state,next_episode,episode_count,pause_reason FROM publisher_series WHERE " + active_states + " LIMIT 1").fetchone()
        if series:
            summary["series"] = {"series_id": series[0], "state": series[1], "next_episode": series[2], "episode_count": series[3], "pause_reason": series[4]}
        row = connection.execute("SELECT slot_key,job_id,state,scheduled_at,error_code FROM publisher_slots ORDER BY scheduled_at DESC LIMIT 1").fetchone()
        if row:
            summary["last_slot"] = {"slot_key": row[0], "job_id": row[1], "state": row[2], "scheduled_at": row[3]}
        delivery = connection.execute("SELECT delivery_id,job_id,state,delivery_attempts,video_id FROM publisher_deliveries ORDER BY created_at DESC LIMIT 1").fetchone()
        if delivery:
            summary["last_delivery"] = {"delivery_id": delivery[0], "job_id": delivery[1], "state": delivery[2], "delivery_attempts": delivery[3], "video_id": delivery[4]}
        if config.enabled and config.staging:
            due = current_slot(config, current)
            if due is None:
                summary["next_due_at"] = config.start_at
            else:
                saved = connection.execute("SELECT next_due_at FROM publisher_schedules WHERE schedule_key=?", (_schedule_key(config),)).fetchone() if config.policy == POLICY else None
                summary["next_due_at"] = saved[0] if saved else due[1] + (config.interval_seconds if connection.execute("SELECT 1 FROM publisher_slots WHERE slot_key=?", (due[0],)).fetchone() else 0)
    return summary
