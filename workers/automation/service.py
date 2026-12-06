import os, json, sqlite3, secrets, hmac, pathlib, time, tempfile, shutil, threading
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.parse import urlencode, urlsplit, urljoin
from urllib.error import HTTPError, URLError
import re, subprocess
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
    if "retries" not in {r[1] for r in c.execute("PRAGMA table_info(jobs)")}:
        c.execute("ALTER TABLE jobs ADD COLUMN retries INTEGER NOT NULL DEFAULT 0")
    if "recovered" not in {r[1] for r in c.execute("PRAGMA table_info(jobs)")}:
        c.execute("ALTER TABLE jobs ADD COLUMN recovered INTEGER NOT NULL DEFAULT 0")
    c.execute("UPDATE jobs SET state='failed' WHERE state IN ('queued','processing')")

def catalog():
    path = root / "approved.json"
    entries = json.loads(path.read_text()) if path.exists() else json.loads(os.getenv("AUTOMATION_APPROVED_CATALOG", "[]"))
    return [e for e in entries if e.get("approved") is True]

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def retrieve(entry, target, duration, preflight=False):
    origin = os.environ["ZEOSTREAM_MEDIA_ORIGIN"].rstrip("/")
    parsed = urlsplit(origin)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment:
        raise ValueError("Invalid media origin")
    bypass = os.getenv("VERCEL_AUTOMATION_BYPASS_SECRET", "")
    preview_headers = {"x-vercel-protection-bypass": bypass} if bypass else {}
    query = urlencode({"id": entry["drama_id"], "ep": entry["episode"]})
    req = Request(origin + "/api/dramas/automation-source?" + query,
                  headers={**preview_headers, "Authorization": "Bearer " + os.environ["ZEOSTREAM_MEDIA_SERVICE_KEY"]})
    with build_opener(NoRedirect()).open(req, timeout=15) as response:
        source_info = json.loads(response.read(16384))
        path = source_info["proxy_path"]
    if not isinstance(path, str) or not path.startswith("/api/dramas/proxy?t="):
        raise ValueError("Invalid proxy path")
    if preflight:
        if not re.fullmatch(r"/api/dramas/proxy\?t=[A-Za-z0-9_.%~-]+", path):
            raise ValueError("invalid_proxy_reference")
        fmt = source_info.get("format")
        if fmt not in ("mp4", "hls"):
            raise ValueError("unsupported_format")
        with build_opener(NoRedirect()).open(Request(origin + path, headers={**preview_headers, "Range":"bytes=0-1023"}), timeout=10) as response:
            sample = response.read(1024)
        if not sample or (fmt == "hls" and not sample.lstrip(b"\xef\xbb\xbf").startswith(b"#EXTM3U")) or (fmt == "mp4" and b"ftyp" not in sample[:64]):
            raise ValueError("invalid_media_sample")
        return fmt
    deadline = time.monotonic() + 120
    total = 0
    opener = build_opener(NoRedirect())
    def fetch(path, limit, dest=None):
        nonlocal total
        if not re.fullmatch(r"/api/dramas/proxy\?t=[A-Za-z0-9_.%~-]+", path):
            raise ValueError("invalid_proxy_reference")
        data = bytearray()
        size = 0
        with opener.open(Request(origin + path, headers=preview_headers), timeout=15) as response:
            while True:
                chunk = response.read(65536)
                if not chunk:
                    break
                size += len(chunk)
                total += len(chunk)
                if size > limit or total > 100 * 1024**2 or time.monotonic() > deadline:
                    raise ValueError("source_limit")
                if dest is None:
                    data.extend(chunk)
                else:
                    dest.write(chunk)
        if not size:
            raise ValueError("empty_source")
        return bytes(data)
    if source_info.get("format") != "hls":
        with target.open("wb") as dest:
            fetch(path, 100 * 1024**2, dest)
        return target
    for depth in range(4):
        lines = [x.strip() for x in fetch(path, 512 * 1024).decode("utf-8-sig").splitlines() if x.strip()]
        if not lines or lines[0] != "#EXTM3U":
            raise ValueError("invalid_manifest")
        if any(x.startswith(("#EXT-X-KEY", "#EXT-X-SESSION-KEY", "#EXT-X-MAP", "#EXT-X-BYTERANGE", "#EXT-X-MEDIA:", "#EXT-X-DISCONTINUITY", "#EXT-X-PART")) for x in lines):
            raise ValueError("unsupported_hls_features")
        variants = [(i,x) for i,x in enumerate(lines) if x.startswith("#EXT-X-STREAM-INF:")]
        if not variants:
            break
        i,_ = min(variants, key=lambda v: int((re.search(r"(?:[:,])BANDWIDTH=(\d+)",v[1]) or [0,999999999])[1]))
        path = lines[i+1]
    else:
        raise ValueError("manifest_depth")
    elapsed = 0.0
    count = 0
    pending = None
    with target.open("wb") as dest:
        for line in lines:
            if line.startswith("#EXTINF:"):
                pending = float(line.split(":",1)[1].split(",",1)[0])
                if not 0 < pending <= 120:
                    raise ValueError("invalid_segment_duration")
            elif not line.startswith("#"):
                if pending is None or count >= 120:
                    raise ValueError("invalid_segment")
                segment = fetch(line, 20 * 1024**2)
                if len(segment) < 188 or segment[0] != 0x47:
                    raise ValueError("unsupported_segment_format")
                dest.write(segment)
                elapsed += pending
                count += 1
                pending = None
                if elapsed >= duration:
                    break
    if not count:
        raise ValueError("empty_playlist")
    return target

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

def failure_code(stage, exc):
    code = stage + "_failed"
    if isinstance(exc, HTTPError):
        code = stage + "_http_" + str(exc.code)
        if 300 <= exc.code < 400:
            try:
                location = exc.headers.get("Location", "")
                target = urlsplit(urljoin(exc.geturl(), location))
                original = urlsplit(os.environ.get("ZEOSTREAM_MEDIA_ORIGIN", ""))
                if not location:
                    kind = "missing_location"
                elif target.hostname in ("vercel.com", "auth.vercel.com"):
                    kind = "vercel_domain"
                elif (target.scheme, target.netloc) == (original.scheme, original.netloc):
                    kind = "same_origin"
                else:
                    kind = "other_origin"
            except ValueError:
                kind = "invalid_location"
            code += "_" + kind
            code += "_bypass_configured" if os.getenv("VERCEL_AUTOMATION_BYPASS_SECRET") else "_bypass_missing"
    elif isinstance(exc, URLError):
        code = stage + "_network"
    elif isinstance(exc, subprocess.TimeoutExpired):
        code = stage + "_timeout"
    elif isinstance(exc, ValueError) and str(exc) in {"unsupported_hls_features","invalid_manifest","invalid_proxy_reference","source_limit","empty_source","unsupported_segment_format","manifest_depth","invalid_segment","invalid_segment_duration","empty_playlist"}:
        code = str(exc)
    return code

def process(job, entry, duration, width):
    stage = 'prepare'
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
                stage = 'retrieve'
                source = retrieve(entry, source, duration)
            stage = 'render'
            result = render(source, output / (job + ".mp4"), duration, width)
        metadata = {k: entry[k] for k in ("drama_id","title","episode","watch_url","description") if k in entry}
        metadata.update(result)
        with db() as c:
            c.execute("UPDATE jobs SET state='completed', metadata=?, token=?, expires=? WHERE id=?",
                      (json.dumps(metadata), secrets.token_urlsafe(32), int(time.time())+3600, job))
    except Exception as exc:
        code = failure_code(stage, exc)
        app.logger.warning("job=%s failure=%s", job, code)
        (output / (job + ".mp4")).unlink(missing_ok=True)
        with db() as c:
            c.execute("UPDATE jobs SET state='failed',metadata=? WHERE id=?", (json.dumps({"error_code":code}),job))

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
        if action in ("preflight", "recover"):
            entry = next((e for e in catalog() if e["drama_id"] == row["drama"] and e["episode"] == body.get("episode")), None)
            if not entry or entry.get("file"):
                return jsonify(error="invalid_preflight"),400
            if action == "recover" and (row["id"] != "edeff7bd27151a611bc44fa9314ccf93" or row["state"] != "failed" or row["retries"] < 3 or row["recovered"] or body.get("confirm") != "recover_test_job"):
                return jsonify(error="recovery_not_allowed"),409
            try:
                fmt = retrieve(entry,None,0,preflight=True)
            except Exception as exc:
                return jsonify(status="failed",error_code=failure_code("preflight",exc)),200
            if action == "preflight":
                return jsonify(status="passed",format=fmt,retries_used=row["retries"],retries_remaining=max(0,3-row["retries"]),publish_allowed=False)
            changed = c.execute("UPDATE jobs SET retries=2,recovered=1 WHERE id=? AND state='failed' AND retries>=3 AND recovered=0",(row["id"],)).rowcount
            return (jsonify(status="recovered",retries_remaining=1),200) if changed else (jsonify(error="recovery_not_allowed"),409)
        if action == "retry":
            entry = next((e for e in catalog() if e["drama_id"] == row["drama"] and e["episode"] == body.get("episode")), None)
            duration = body.get("duration",60)
            width = {"720p":720,"1080p":1080}.get(str(body.get("resolution","720p")))
            if not entry or type(duration) is not int or not 15 <= duration <= 90 or not width:
                return jsonify(error="invalid_retry"),400
            changed = c.execute("UPDATE jobs SET state='queued',metadata='{}',token=NULL,expires=NULL,retries=retries+1 WHERE id=? AND state='failed' AND retries<3",(row["id"],)).rowcount
            if not changed:
                return jsonify(error="retry_not_allowed"),409
            c.commit()
            pool.submit(process,row["id"],entry,duration,width)
            return jsonify(job_id=row["id"],status="queued"),202
        if action == "jobs":
            data = json.loads(row["metadata"])
            status = row["state"]
            if status == "completed":
                if row["expires"] <= time.time():
                    status = "expired"
                else:
                    data.update(video_url=f"{base}/clips/{row['id']}/{row['token']}",publish_allowed=False)
            return jsonify(job_id=row["id"],status=status,data=data,retries_used=row["retries"],retries_remaining=max(0,3-row["retries"]),recovery_used=bool(row["recovered"]))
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
