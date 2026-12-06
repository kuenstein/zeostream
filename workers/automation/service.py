import os, json, sqlite3, secrets, hmac, pathlib, time, tempfile, shutil, threading
import subprocess
from concurrent.futures import ThreadPoolExecutor
from flask import Flask, request, jsonify, send_from_directory
from render import render
from media import MediaError, retrieve
import facebook_handoff
import recurring_publisher
from remote_catalog import CatalogError, fetch_catalog
from promotion import POLICY as PROMOTION_POLICY, prepare_promotion, valid_promotion_metadata

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 16384
root = pathlib.Path(os.environ["AUTOMATION_DATA_DIR"]).resolve()
root.mkdir(parents=True, exist_ok=True)
media = root / "approved"
output = root / "clips"
media.mkdir(exist_ok=True)
output.mkdir(exist_ok=True)
key = os.environ["VIDEO_PROCESSOR_API_KEY"]
base = os.environ["VIDEO_PUBLIC_BASE_URL"].rstrip("/")
if len(key) < 32 or not base.startswith("https://"):
    raise RuntimeError("Invalid worker configuration")
pool = ThreadPoolExecutor(max_workers=1)

def db():
    c = sqlite3.connect(root / "jobs.sqlite", timeout=15)
    c.row_factory = sqlite3.Row
    return c

with db() as c:
    c.execute("""CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, drama TEXT UNIQUE NOT NULL, state TEXT NOT NULL,
      metadata TEXT NOT NULL, token TEXT, expires INTEGER, post TEXT)""")
    if "retries" not in {r[1] for r in c.execute("PRAGMA table_info(jobs)")}:
        c.execute("ALTER TABLE jobs ADD COLUMN retries INTEGER NOT NULL DEFAULT 0")
    if "recovered" not in {r[1] for r in c.execute("PRAGMA table_info(jobs)")}:
        c.execute("ALTER TABLE jobs ADD COLUMN recovered INTEGER NOT NULL DEFAULT 0")
    if "refreshes" not in {r[1] for r in c.execute("PRAGMA table_info(jobs)")}:
        c.execute("ALTER TABLE jobs ADD COLUMN refreshes INTEGER NOT NULL DEFAULT 0")
    if "entry_json" not in {r[1] for r in c.execute("PRAGMA table_info(jobs)")}:
        c.execute("ALTER TABLE jobs ADD COLUMN entry_json TEXT NOT NULL DEFAULT '{}'")
    c.execute("UPDATE jobs SET state='failed' WHERE state IN ('queued','processing')")
    facebook_handoff.init_schema(c)
    recurring_publisher.init_schema(c)
    c.execute("CREATE TABLE IF NOT EXISTS publisher_catalog_cursor (id INTEGER PRIMARY KEY CHECK(id=1), page INTEGER NOT NULL)")
    c.execute("INSERT OR IGNORE INTO publisher_catalog_cursor(id,page) VALUES(1,1)")

# A policy transition must also invalidate unclaimed old deliveries while the
# publisher is paused. Permanent receipts and uncertain claims are retained.
try:
    migration_report = recurring_publisher.migrate_policy(db, recurring_publisher.load_config(os.environ))
    if migration_report.get("applied"):
        print(json.dumps({"event": "publisher_policy_migration", **migration_report}, sort_keys=True), flush=True)
except recurring_publisher.PublisherError as exc:
    print(json.dumps({"event": "publisher_policy_migration", "status": "failed", "error_code": exc.code}), flush=True)

# This narrowly scoped, operator-configured handoff never performs a Facebook
# request or exposes a control credential. Repeated startup cannot reserve a
# second publishing attempt for the same job.
try:
    handoff_report = facebook_handoff.apply_control(db, output, os.environ)
    if handoff_report and handoff_report.get("status") != "disabled":
        print(json.dumps({"event": "facebook_handoff", **handoff_report}, sort_keys=True), flush=True)
except facebook_handoff.HandoffError as exc:
    print(json.dumps({"event": "facebook_handoff", "status": "failed", "error_code": exc.code}), flush=True)
except Exception:
    # Configuration and request details can contain media capabilities.
    print(json.dumps({"event": "facebook_handoff", "status": "failed", "error_code": "handoff_internal_error"}), flush=True)

def catalog():
    path = root / "approved.json"
    entries = json.loads(path.read_text()) if path.exists() else json.loads(os.getenv("AUTOMATION_APPROVED_CATALOG", "[]"))
    return [e for e in entries if e.get("approved") is True]


def recurring_catalog(active_source_id=None):
    # A persistent rotating page gives later titles a chance while each slot
    # performs only one bounded catalog request. The source API revalidates
    # approval and playback before every retrieval.
    with db() as c:
        page = c.execute("SELECT page FROM publisher_catalog_cursor WHERE id=1").fetchone()[0]
    try:
        response = fetch_catalog(1 if active_source_id else page, source_id=active_source_id)
    except CatalogError as exc:
        app.logger.warning("publisher diagnostic=%s", exc.code)
        raise
    except MediaError as exc:
        app.logger.warning("publisher diagnostic=%s", json.dumps(failure_payload("catalog", exc), sort_keys=True))
        raise
    if not active_source_id:
        with db() as c:
            c.execute("UPDATE publisher_catalog_cursor SET page=? WHERE id=1", (response["next_page"] or 1,))
    return response["items"]


def entry_for_job(row, episode):
    # A live feed is mutable. Preserve the approved selection for retries;
    # possession of this snapshot never overrides source-side approval.
    try:
        entry = json.loads(row["entry_json"])
        if isinstance(entry, dict) and entry.get("approved") is True and entry.get("episode") == episode:
            return entry
    except (TypeError, ValueError):
        pass
    return next((e for e in catalog() if e["drama_id"] == row["drama"] and e["episode"] == episode), None)

def cleanup():
    with db() as c:
        rows = c.execute("SELECT id FROM jobs WHERE expires IS NOT NULL AND expires <= ?", (int(time.time()),)).fetchall()
        for row in rows:
            (output / (row["id"] + ".mp4")).unlink(missing_ok=True)
        c.execute("UPDATE jobs SET state='expired',token=NULL WHERE state='completed' AND expires <= ?", (int(time.time()),))
        c.execute("UPDATE jobs SET token=NULL WHERE expires <= ?", (int(time.time()),))

def cleanup_loop():
    while True:
        try:
            cleanup()
        except Exception:
            app.logger.exception("Clip cleanup failed")
        time.sleep(60)

threading.Thread(target=cleanup_loop, daemon=True).start()

def failure_payload(stage, exc):
    # Only the media module's fixed codes and bounded classifications are
    # returned or logged; exception messages may contain signed source URLs.
    if isinstance(exc, MediaError):
        return {"error_code": stage + "_" + exc.code, "diagnostics": exc.diagnostics}
    if isinstance(exc, subprocess.TimeoutExpired):
        return {"error_code": stage + "_timeout"}
    return {"error_code": stage + "_failed"}


def failure_code(stage, exc):
    return failure_payload(stage, exc)["error_code"]


def retry_state(row):
    return {
        "retries_used": row["retries"],
        "retries_remaining": max(0, 3 - row["retries"]),
        "recovery_used": bool(row["recovered"]),
        "refreshes": row["refreshes"],
        "publish_allowed": False,
    }


def process(job, entry, duration, width):
    stage = 'prepare'
    try:
        is_promotion = entry.get("publication_policy") == PROMOTION_POLICY
        if is_promotion:
            if duration is not None or width != 720:
                raise ValueError("Invalid promotion settings")
            entry = prepare_promotion(entry)
        with db() as c:
            c.execute("UPDATE jobs SET state='processing',entry_json=? WHERE id=?", (json.dumps(entry), job))
        cleanup()
        if shutil.disk_usage(root).free < 250 * 1024**2:
            raise ValueError("Insufficient disk space")
        with tempfile.TemporaryDirectory(dir=root) as tmp:
            manifest_info = {}
            if is_promotion:
                stage = 'preflight'
                continuation = {**entry, "episode": 2}
                retrieve(continuation, None, None, preflight=True)
                entry = {**entry, "continuation_preflight_passed": True}
            if entry.get("file"):
                source = (media / entry["file"]).resolve(strict=True)
                if not source.is_relative_to(media) or not source.is_file():
                    raise ValueError("Invalid approved source")
            else:
                source = pathlib.Path(tmp) / "source.media"
                stage = 'retrieve'
                source = retrieve(entry, source, duration, manifest_info=manifest_info) if entry.get("full_episode") is True else retrieve(entry, source, duration)
            stage = 'render'
            if entry.get("full_episode") is True:
                options = {"expected_duration": manifest_info.get("duration")}
                if is_promotion:
                    options["end_card_title"] = entry["title"]
                result = render(source, output / (job + ".mp4"), duration, width, **options)
            else:
                result = render(source, output / (job + ".mp4"), duration, width)
        metadata = {k: entry[k] for k in ("drama_id","source_drama_id","title","episode","episode_count","full_episode","watch_url","description","publication_policy","continuation_url","continuation_preflight_passed") if k in entry}
        metadata.update(result)
        if is_promotion and not valid_promotion_metadata(metadata):
            raise ValueError("Invalid promotion output")
        with db() as c:
            c.execute("UPDATE jobs SET state='completed', metadata=?, token=?, expires=? WHERE id=?",
                      (json.dumps(metadata), secrets.token_urlsafe(32), int(time.time())+3600, job))
    except Exception as exc:
        failure = failure_payload(stage, exc)
        app.logger.warning("job=%s diagnostic=%s", job, json.dumps(failure, sort_keys=True))
        (output / (job + ".mp4")).unlink(missing_ok=True)
        with db() as c:
            c.execute("UPDATE jobs SET state='failed',metadata=? WHERE id=?", (json.dumps(failure),job))


def publisher_loop():
    last_report = None
    while True:
        try:
            config = recurring_publisher.load_config(os.environ)
            report = recurring_publisher.tick(
                db, recurring_catalog,
                lambda job, entry: pool.submit(process, job, entry, None if entry.get("full_episode") is True else 60, 720),
                output, base, config,
            )
            if report != last_report:
                print(json.dumps({"event": "recurring_publisher", **report}, sort_keys=True), flush=True)
                last_report = report
        except recurring_publisher.PublisherError as exc:
            report = {"status": "configuration_failed", "error_code": exc.code}
            if report != last_report:
                print(json.dumps({"event": "recurring_publisher", **report}, sort_keys=True), flush=True)
                last_report = report
        except Exception:
            # Never include exception repr: it may contain a signed URL.
            print(json.dumps({"event": "recurring_publisher", "status": "failed", "error_code": "publisher_internal_error"}), flush=True)
        time.sleep(15)


threading.Thread(target=publisher_loop, daemon=True).start()


@app.get("/publisher/health")
def publisher_health():
    try:
        config = recurring_publisher.load_config(os.environ)
        result = recurring_publisher.status(db, config)
    except recurring_publisher.PublisherError:
        return jsonify(status="configuration_failed", enabled=False), 503
    response = jsonify(result)
    response.headers["Cache-Control"] = "private, no-store"
    return response


@app.post("/publisher/<action>")
def publisher_action(action):
    try:
        config = recurring_publisher.load_config(os.environ)
        body = request.get_json(silent=True)
        if action == "claim":
            result, status = recurring_publisher.claim(db, output, base, config, body)
        elif action == "complete":
            result, status = recurring_publisher.complete(db, config, body)
        else:
            return jsonify(error="not_found"), 404
    except recurring_publisher.PublisherError:
        return jsonify(error="publisher_unavailable"), 503
    response = jsonify(result)
    response.headers["Cache-Control"] = "private, no-store"
    return response, status

@app.post("/<action>")
def api(action):
    if not hmac.compare_digest(request.headers.get("Authorization", "").encode("utf-8"), ("Bearer " + key).encode("utf-8")):
        return jsonify(error="unauthorized"), 401
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify(error="invalid_body"), 400
    if action == "next-drama":
        with db() as c:
            used = {r[0] for r in c.execute("SELECT drama FROM jobs")}
        for e in catalog():
            if e["drama_id"] not in used:
                return jsonify(data={k:e[k] for k in ("drama_id","title","episode","watch_url","description") if k in e})
        return jsonify(error="no_eligible_drama"), 404
    if action == "export":
        entry = next((e for e in catalog() if e["drama_id"] == body.get("drama_id") and e["episode"] == body.get("episode")), None)
        duration = body.get("duration",60)
        width = {"720p":720,"1080p":1080}.get(str(body.get("resolution","720p")))
        if not entry or type(duration) is not int or not 15 <= duration <= 90 or not width:
            return jsonify(error="invalid_export"), 400
        job = secrets.token_hex(16)
        try:
            with db() as c:
                c.execute("INSERT INTO jobs(id,drama,state,metadata,entry_json) VALUES(?,?,?,?,?)",
                          (job,entry["drama_id"],"queued","{}",json.dumps(entry)))
        except sqlite3.IntegrityError:
            return jsonify(error="already_reserved"), 409
        pool.submit(process,job,entry,duration,width)
        return jsonify(job_id=job, status="queued", retries_used=0, retries_remaining=3, recovery_used=False, publish_allowed=False), 202
    with db() as c:
        row = c.execute("SELECT * FROM jobs WHERE id=?", (body.get("job_id"),)).fetchone()
        if not row:
            return jsonify(error="not_found"), 404
        counters = retry_state(row)
        if action == "refresh":
            # A completed export can expire before its first authorized upload.
            # Recreate that same approved clip once, without resetting failures,
            # recovery allowances, or the permanent drama reservation.
            entry = next((e for e in catalog() if e["drama_id"] == row["drama"] and e["episode"] == 1), None)
            metadata = json.loads(row["metadata"])
            duration = body.get("duration", 60)
            if (os.getenv("RAILWAY_ENVIRONMENT_ID") != facebook_handoff.STAGING_ENVIRONMENT or
                    os.getenv("AUTOMATION_STAGING_VERIFY_MODE") != "refresh-export" or
                    os.getenv("AUTOMATION_STAGING_VERIFY_RUN_ID") != facebook_handoff.VERIFICATION_RUN or
                    os.getenv("AUTOMATION_STAGING_VERIFY_JOB_ID") != facebook_handoff.JOB_ID or
                    row["id"] != facebook_handoff.JOB_ID or
                    body.get("confirm") != "refresh_expired_clip" or
                    not entry or entry.get("file") or type(body.get("episode")) is not int or body["episode"] != 1 or
                    type(duration) is not int or duration != 60 or body.get("resolution", "720p") != "720p" or
                    metadata.get("format") != "mp4" or metadata.get("width") != 720 or
                    metadata.get("height") != 1280 or metadata.get("episode") != 1):
                return jsonify(error="refresh_not_allowed", **counters), 409
            changed = c.execute("""UPDATE jobs SET state='queued',token=NULL,expires=NULL,refreshes=1
                WHERE id=? AND state IN ('completed','expired') AND expires<=? AND refreshes=0 AND post IS NULL
                AND NOT EXISTS (SELECT 1 FROM facebook_publications WHERE job_id=jobs.id)""",
                (row["id"], int(time.time())),).rowcount
            if not changed:
                return jsonify(error="refresh_not_allowed", **counters), 409
            current = c.execute("SELECT * FROM jobs WHERE id=?", (row["id"],)).fetchone()
            c.commit()
            pool.submit(process, row["id"], entry, 60, 720)
            return jsonify(job_id=row["id"], status="queued", **retry_state(current)), 202
        if action in ("preflight", "recover"):
            entry = entry_for_job(row, body.get("episode"))
            duration = body.get("duration", 60)
            if not entry or entry.get("file") or type(duration) is not int or not 15 <= duration <= 90:
                return jsonify(error="invalid_preflight", **counters), 400
            if action == "recover" and (row["id"] != "edeff7bd27151a611bc44fa9314ccf93" or row["state"] != "failed" or row["retries"] < 3 or row["recovered"] or body.get("confirm") != "recover_test_job"):
                return jsonify(error="recovery_not_allowed", **counters), 409
            try:
                fmt = retrieve(entry, None, duration, preflight=True)
            except Exception as exc:
                failure = failure_payload("preflight", exc)
                app.logger.warning("job=%s action=%s diagnostic=%s", row["id"], action, json.dumps(failure, sort_keys=True))
                return jsonify(status="failed", **failure, **counters), 200
            if action == "preflight":
                return jsonify(status="passed", format=fmt, **counters)
            changed = c.execute("UPDATE jobs SET retries=2,recovered=1 WHERE id=? AND state='failed' AND retries>=3 AND recovered=0", (row["id"],)).rowcount
            current = c.execute("SELECT * FROM jobs WHERE id=?", (row["id"],)).fetchone()
            if not changed:
                return jsonify(error="recovery_not_allowed", **retry_state(current)), 409
            return jsonify(status="recovered", format=fmt, **retry_state(current)), 200
        if action == "retry":
            entry = entry_for_job(row, body.get("episode"))
            full_episode = bool(entry and entry.get("full_episode") is True)
            duration = None if full_episode else body.get("duration",60)
            width = 720 if full_episode else {"720p":720,"1080p":1080}.get(str(body.get("resolution","720p")))
            if not entry or (not full_episode and (type(duration) is not int or not 15 <= duration <= 90)) or not width:
                return jsonify(error="invalid_retry", **counters), 400
            changed = c.execute("UPDATE jobs SET state='queued',metadata='{}',token=NULL,expires=NULL,retries=retries+1 WHERE id=? AND state='failed' AND retries<3",(row["id"],)).rowcount
            if not changed:
                return jsonify(error="retry_not_allowed", **counters), 409
            current = c.execute("SELECT * FROM jobs WHERE id=?", (row["id"],)).fetchone()
            c.commit()
            pool.submit(process,row["id"],entry,duration,width)
            return jsonify(job_id=row["id"], status="queued", **retry_state(current)), 202
        if action == "jobs":
            data = json.loads(row["metadata"])
            status = row["state"]
            if status == "completed":
                if row["expires"] <= time.time():
                    status = "expired"
                else:
                    data.update(video_url=f"{base}/clips/{row['id']}/{row['token']}",publish_allowed=False)
            publication = c.execute(
                "SELECT page_id,attempt_id,state,video_id,post_id,expires "
                "FROM facebook_publications WHERE job_id=?", (row["id"],),
            ).fetchone()
            if publication:
                data["facebook_publication"] = dict(publication)
            return jsonify(job_id=row["id"], status=status, data=data, **counters)
        if action == "published":
            return jsonify(error="publishing_disabled"), 403
        if action == "failed":
            # Preserve reservation; manual reconciliation is required before retry.
            c.execute("UPDATE jobs SET state='publish_failed' WHERE id=? AND state='completed'",(row["id"],))
            return jsonify(status="recorded")
    return jsonify(error="not_found"),404

@app.get("/clips/<job>/<token>")
def clip(job,token):
    with db() as c:
        row = c.execute("SELECT token,expires FROM jobs WHERE id=?",(job,)).fetchone()
    if not row or not row["token"] or row["expires"] <= time.time() or not hmac.compare_digest(row["token"],token):
        return jsonify(error="not_found"),404
    return send_from_directory(output,job+".mp4",mimetype="video/mp4",conditional=True)


@app.get("/facebook-handoff/<attempt>/<token>.mp4")
def facebook_clip(attempt, token):
    path = facebook_handoff.resolve_media(db, output, attempt, token)
    if path is None:
        return jsonify(error="not_found"), 404
    response = send_from_directory(output, path.name, mimetype="video/mp4", conditional=True)
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response

