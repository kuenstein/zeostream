import os, json, sqlite3, secrets, hmac, pathlib, time, tempfile, shutil, threading
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.parse import urlencode
from concurrent.futures import ThreadPoolExecutor
from flask import Flask, request, jsonify, send_from_directory
from render import render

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
    c.execute("UPDATE jobs SET state='failed' WHERE state IN ('queued','processing')")

def catalog():
    path = root / "approved.json"
    entries = json.loads(path.read_text()) if path.exists() else json.loads(os.getenv("AUTOMATION_APPROVED_CATALOG", "[]"))
    return [e for e in entries if e.get("approved") is True]

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def retrieve(entry, target):
    # Use the existing owner-authenticated download route; never accept arbitrary URLs.
    token = os.environ["ZEOSTREAM_OWNER_ID_TOKEN"]
    query = urlencode({"id": entry["drama_id"], "ep": entry["episode"], "lang": "en"})
    req = Request("https://www.zeoz.me/api/dramas/download?" + query,
                  headers={"Authorization": "Bearer " + token})
    deadline = time.monotonic() + 120
    total = 0
    with build_opener(NoRedirect()).open(req, timeout=15) as response, target.open("wb") as dest:
        if response.headers.get_content_type() not in ("video/mp2t", "video/mp4", "application/octet-stream"):
            raise ValueError("Unexpected media type")
        while True:
            chunk = response.read(65536)
            if not chunk:
                break
            total += len(chunk)
            if total > 100 * 1024**2 or time.monotonic() > deadline:
                raise ValueError("Source limit exceeded")
            dest.write(chunk)
    if not total:
        raise ValueError("Empty source")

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

def process(job, entry, duration, width):
    try:
        with db() as c:
            c.execute("UPDATE jobs SET state='processing' WHERE id=?", (job,))
        cleanup()
        if shutil.disk_usage(root).free < 250 * 1024**2:
            raise ValueError("Insufficient disk space")
        with tempfile.TemporaryDirectory(dir=root) as tmp:
            if entry.get("file"):
                source = (media / entry["file"]).resolve(strict=True)
                if not source.is_relative_to(media) or not source.is_file():
                    raise ValueError("Invalid approved source")
            else:
                source = pathlib.Path(tmp) / "source.media"
                retrieve(entry, source)
            result = render(source, output / (job + ".mp4"), duration, width)
        metadata = {k: entry[k] for k in ("drama_id","title","episode","watch_url","description") if k in entry}
        metadata.update(result)
        with db() as c:
            c.execute("UPDATE jobs SET state='completed', metadata=?, token=?, expires=? WHERE id=?",
                      (json.dumps(metadata), secrets.token_urlsafe(32), int(time.time())+3600, job))
    except Exception:
        (output / (job + ".mp4")).unlink(missing_ok=True)
        with db() as c:
            c.execute("UPDATE jobs SET state='failed' WHERE id=?", (job,))

@app.post("/<action>")
def api(action):
    if not hmac.compare_digest(request.headers.get("Authorization",""), "Bearer "+key):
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
                c.execute("INSERT INTO jobs(id,drama,state,metadata) VALUES(?,?,?,?)",
                          (job,entry["drama_id"],"queued","{}"))
        except sqlite3.IntegrityError:
            return jsonify(error="already_reserved"), 409
        pool.submit(process,job,entry,duration,width)
        return jsonify(job_id=job,status="queued"), 202
    with db() as c:
        row = c.execute("SELECT * FROM jobs WHERE id=?", (body.get("job_id"),)).fetchone()
        if not row:
            return jsonify(error="not_found"), 404
        if action == "jobs":
            data = json.loads(row["metadata"])
            status = row["state"]
            if status == "completed":
                if row["expires"] <= time.time():
                    status = "expired"
                else:
                    data.update(video_url=f"{base}/clips/{row['id']}/{row['token']}",publish_allowed=False)
            return jsonify(job_id=row["id"],status=status,data=data)
        if action == "published":
            return jsonify(error="publishing_disabled"), 403
            post = body.get("facebook_post_id")
            if not isinstance(post,str) or not post or len(post)>256:
                return jsonify(error="invalid_post"),400
            if row["state"] == "published" and row["post"] == post:
                return jsonify(status="published")
            changed = c.execute("UPDATE jobs SET state='published',post=? WHERE id=? AND state='completed'",(post,row["id"])).rowcount
            return (jsonify(status="published"),200) if changed else (jsonify(error="invalid_state"),409)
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
