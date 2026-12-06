"""Bounded retrieval from ZeoStream's authenticated, signed media proxy.

Only fixed diagnostic categories cross this module's boundary. Request URLs,
credentials, response bodies and arbitrary upstream headers are never retained
in an exception or returned diagnostic.
"""

import json
import math
import os
import re
import time
from http.client import IncompleteRead
from ssl import SSLError
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener
from media_sources import SourceConfigError, configurations


PROXY_REFERENCE = re.compile(r"/api/dramas/proxy\?t=[A-Za-z0-9_.%~-]+")
APP_ERRORS = frozenset({
    "unauthorized", "method_not_allowed", "not_approved", "not_playable",
    "supported_stream_required", "source_unavailable", "source_timeout",
    "media_service_not_configured", "invalid_catalog",
})
ERROR_CODES = frozenset({
    "media_origin_missing", "media_origin_invalid", "media_key_missing",
    "media_key_invalid", "bypass_invalid", "invalid_proxy_reference",
    "invalid_manifest", "unsupported_hls_features", "invalid_segment",
    "invalid_segment_duration", "empty_playlist", "unsupported_segment_format",
    "source_limit", "empty_source", "timeout", "network", "invalid_source_response",
    "unsupported_format", "invalid_media_sample", "manifest_depth", "failed",
    "invalid_source_identifier",
    "incomplete_full_episode", "full_episode_limit",
    "backup_origin_missing", "backup_origin_invalid", "backup_key_missing", "backup_key_invalid",
    "partial_cleanup_failed",
    "source_role_invalid",
})
DIAGNOSTIC_ENUMS = {
    "hop": frozenset({"configuration", "source", "media_sample", "manifest", "segment"}),
    "response_kind": frozenset({"json", "html", "text", "binary", "unknown"}),
    "response_source": frozenset({"zeostream_source", "zeostream_proxy", "vercel_protection", "unknown"}),
    "source_role": frozenset({"primary", "backup"}),
    "app_error": APP_ERRORS,
    "redirect_kind": frozenset({"same_origin", "vercel_domain", "other_origin", "missing_location", "invalid_location"}),
}
DIAGNOSTIC_FLAGS = frozenset({
    "origin_configured", "origin_valid", "media_key_configured", "media_key_valid",
    "bypass_configured", "bypass_valid",
})
UNSUPPORTED_HLS_TAGS = (
    "#EXT-X-KEY", "#EXT-X-SESSION-KEY", "#EXT-X-MAP", "#EXT-X-BYTERANGE",
    "#EXT-X-MEDIA:", "#EXT-X-DISCONTINUITY", "#EXT-X-PART",
)


class MediaError(Exception):
    """An internal failure with a fixed code and safe, structured diagnostics."""

    def __init__(self, code, *, hop, diagnostics=None):
        safe_code = code if isinstance(code, str) and (
            code in ERROR_CODES or re.fullmatch(r"http_[1-5][0-9]{2}", code)
        ) else "failed"
        super().__init__(safe_code)
        self.code = safe_code
        self.diagnostics = {}
        for name, value in {**(diagnostics or {}), "hop": hop}.items():
            if name in DIAGNOSTIC_ENUMS and isinstance(value, str) and value in DIAGNOSTIC_ENUMS[name]:
                self.diagnostics[name] = value
            elif name in DIAGNOSTIC_FLAGS and type(value) is bool:
                self.diagnostics[name] = value
            elif name == "http_status" and type(value) is int and 100 <= value <= 599:
                self.diagnostics[name] = value


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def valid_header_secret(value, minimum=1):
    # Report formatting errors rather than silently changing either credential.
    return minimum <= len(value) <= 4096 and all(33 <= ord(c) <= 126 for c in value)


def configuration():
    try:
        return configurations()[0]
    except SourceConfigError as exc:
        raise MediaError(exc.code, hop="configuration", diagnostics=exc.diagnostics) from None


def can_retry_with_backup(error):
    """Transient transport failures only; application denials always win."""
    if not isinstance(error, MediaError):
        return False
    if error.diagnostics.get("app_error") in {
        "unauthorized", "not_approved", "not_playable", "supported_stream_required",
        "media_service_not_configured", "invalid_catalog", "method_not_allowed",
    }:
        return False
    return (error.code in ("network", "timeout", "http_429") or
            bool(re.fullmatch(r"http_5[0-9]{2}", error.code)))


def response_kind(headers):
    content_type = headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
    if content_type == "application/json" or content_type.endswith("+json"):
        return "json"
    if content_type in ("text/html", "application/xhtml+xml"):
        return "html"
    if content_type.startswith("text/"):
        return "text"
    if content_type:
        return "binary"
    return "unknown"


def http_diagnostics(exc, origin, hop, flags):
    """Read only a small response sample and emit allowlisted classifications."""
    headers = exc.headers or {}
    diagnostic = {
        **flags, "http_status": int(exc.code), "response_kind": response_kind(headers),
        "response_source": "unknown",
    }
    marker = headers.get("X-ZeoStream-Automation", "")
    if marker == "source-v1":
        diagnostic["response_source"] = "zeostream_source"
    elif marker == "proxy-v1":
        diagnostic["response_source"] = "zeostream_proxy"
    sample = b""
    try:
        # Never attach this body to an exception or a returned diagnostic.
        sample = exc.read(4096)
    except Exception:
        pass
    # A known application denial must not become a transient fallback merely
    # because an intermediary mislabeled its Content-Type.
    try:
        body = json.loads(sample)
        error = body.get("error") if isinstance(body, dict) else None
        if isinstance(error, str) and error in APP_ERRORS:
            diagnostic["app_error"] = error
    except (ValueError, UnicodeError):
        pass
    if diagnostic["response_kind"] == "html" and exc.code in (401, 403):
        low = sample.lower()
        if marker not in ("source-v1", "proxy-v1") and b"vercel" in low and (
            b"authentication required" in low or b"vercel authentication" in low
        ):
            diagnostic["response_source"] = "vercel_protection"
    if 300 <= exc.code < 400:
        try:
            location = headers.get("Location", "")
            target = urlsplit(urljoin(exc.geturl(), location))
            original = urlsplit(origin)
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
        diagnostic["redirect_kind"] = kind
    return diagnostic


def validate_proxy_reference(path, hop):
    if not isinstance(path, str) or len(path) > 16384 or not PROXY_REFERENCE.fullmatch(path):
        raise MediaError("invalid_proxy_reference", hop=hop)
    return path


def parse_manifest(data, duration):
    """Return a selected child manifest or the bounded clip's segment list."""
    try:
        lines = [line.strip() for line in data.decode("utf-8-sig").splitlines() if line.strip()]
    except UnicodeError:
        raise MediaError("invalid_manifest", hop="manifest") from None
    if not lines or lines[0] != "#EXTM3U":
        raise MediaError("invalid_manifest", hop="manifest")
    if any(line.startswith(UNSUPPORTED_HLS_TAGS) for line in lines):
        raise MediaError("unsupported_hls_features", hop="manifest")
    variants = []
    for i, line in enumerate(lines):
        if line.startswith("#EXT-X-STREAM-INF:"):
            if i + 1 >= len(lines) or lines[i + 1].startswith("#"):
                raise MediaError("invalid_manifest", hop="manifest")
            bandwidth = re.search(r"(?:[:,])BANDWIDTH=(\d{1,12})(?:,|$)", line)
            variants.append((int(bandwidth[1]) if bandwidth else 10**12,
                             validate_proxy_reference(lines[i + 1], "manifest")))
    if variants:
        if any(line.startswith("#EXTINF:") for line in lines):
            raise MediaError("invalid_manifest", hop="manifest")
        return min(variants, key=lambda item: item[0])[1], []
    full_episode = duration is None
    if full_episode and "#EXT-X-ENDLIST" not in lines:
        raise MediaError("incomplete_full_episode", hop="manifest")
    elapsed = 0.0
    pending = None
    segments = []
    for line in lines:
        if line.startswith("#EXTINF:"):
            if pending is not None:
                raise MediaError("invalid_segment", hop="manifest")
            try:
                pending = float(line.split(":", 1)[1].split(",", 1)[0])
            except ValueError:
                raise MediaError("invalid_segment_duration", hop="manifest") from None
            if not math.isfinite(pending) or not 0 < pending <= 120:
                raise MediaError("invalid_segment_duration", hop="manifest")
        elif not line.startswith("#"):
            if pending is None or len(segments) >= (600 if full_episode else 120):
                raise MediaError("invalid_segment", hop="manifest")
            segments.append(validate_proxy_reference(line, "segment"))
            elapsed += pending
            if full_episode and elapsed > 900:
                raise MediaError("full_episode_limit", hop="manifest")
            pending = None
            if not full_episode and elapsed >= duration:
                break
    if pending is not None:
        raise MediaError("invalid_segment", hop="manifest")
    if not segments:
        raise MediaError("empty_playlist", hop="manifest")
    return None, segments


def validate_ts(data):
    # Multiple TS packet boundaries distinguish a transport stream from an HTML
    # error page or an arbitrary file whose first byte happens to be 0x47.
    if len(data) < 188 or len(data) % 188 or any(
        data[offset] != 0x47 for offset in range(0, min(len(data), 188 * 16), 188)
    ):
        raise MediaError("unsupported_segment_format", hop="segment")


def retrieve(entry, target, duration, preflight=False, *, manifest_info=None, source_role=None):
    # The worker's approved server-side catalog may explicitly map a stable job
    # reservation to the canonical upstream identifier. Request bodies never
    # supply this mapping, and the original drama_id is never rewritten.
    source_id = entry.get("source_drama_id", entry.get("drama_id"))
    if not isinstance(source_id, str) or not re.fullmatch(r"zs_[A-Za-z0-9_-]{1,120}", source_id):
        raise MediaError("invalid_source_identifier", hop="source")
    if source_role not in (None, "primary", "backup"):
        raise MediaError("source_role_invalid", hop="configuration")
    try:
        sources = configurations()
    except SourceConfigError as exc:
        raise MediaError(exc.code, hop="configuration", diagnostics=exc.diagnostics) from None
    if source_role is not None:
        # Internal verification can select one explicitly configured source.
        # This option is never accepted from a worker HTTP request body.
        sources = [source for source in sources if source[3].get("source_role") == source_role]
        if not sources:
            raise MediaError("backup_origin_missing" if source_role == "backup" else "media_origin_missing",
                             hop="configuration", diagnostics={"source_role": source_role, "origin_configured": False})
    # A promoted backup may accidentally remain configured twice. Never repeat
    # a logical retrieval against the same origin, even under a different role.
    distinct_sources = []
    seen_origins = set()
    for source in sources:
        if source[0] not in seen_origins:
            distinct_sources.append(source)
            seen_origins.add(source[0])
    sources = distinct_sources[:2]
    if manifest_info is not None:
        manifest_info.pop("duration", None)
    full_episode = entry.get("full_episode") is True
    attempt_seconds = 45 if preflight else (300 if full_episode else 120)
    budget = {"deadline": time.monotonic() + attempt_seconds * len(sources), "bytes": 0}
    for index, source in enumerate(sources):
        attempt_info = {} if manifest_info is not None else None
        try:
            result = _retrieve_from_source(entry, target, duration, preflight, source_id,
                                           source, budget, manifest_info=attempt_info)
        except MediaError as exc:
            flags = {**source[3], **exc.diagnostics}
            safe = MediaError(exc.code, hop=flags.get("hop", "source"), diagnostics=flags)
            if index + 1 < len(sources) and can_retry_with_backup(safe):
                # The backup owns an independent proxy-signing key. Discard all
                # primary bytes/manifest metadata before requesting a new source.
                if target is not None and not preflight:
                    try:
                        target.unlink(missing_ok=True)
                    except OSError:
                        raise MediaError("partial_cleanup_failed", hop="configuration",
                                         diagnostics=source[3]) from None
                continue
            # Once fallback has started, do not leave its partial file behind.
            if index and target is not None and not preflight:
                try:
                    target.unlink(missing_ok=True)
                except OSError:
                    raise MediaError("partial_cleanup_failed", hop="configuration",
                                     diagnostics=source[3]) from None
            raise safe from None
        if manifest_info is not None:
            manifest_info.update(attempt_info)
        return result
    raise MediaError("failed", hop="configuration")


def _retrieve_from_source(entry, target, duration, preflight, source_id, source,
                          budget, *, manifest_info=None):
    """One complete attempt; no request or signed reference crosses origins."""
    origin, secret, bypass, flags = source
    full_episode = entry.get("full_episode") is True
    deadline = min(budget["deadline"], time.monotonic() + (45 if preflight else (300 if full_episode else 120)))
    total_limit = (24 if preflight else 100) * 1024**2
    total = 0
    opener = build_opener(ProxyHandler({}), NoRedirect())
    preview_headers = {"x-vercel-protection-bypass": bypass} if bypass and flags.get("source_role") != "backup" else {}

    def fetch(path, limit, hop, dest=None, *, source=False, sample=False):
        nonlocal total
        if not source:
            validate_proxy_reference(path, hop)
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise MediaError("source_limit", hop=hop, diagnostics=flags)
        headers = dict(preview_headers)
        if source:
            headers["Authorization"] = "Bearer " + secret
        if sample:
            headers["Range"] = "bytes=0-1023"
        request = Request(origin + path, headers=headers)
        data = bytearray()
        size = 0
        try:
            with opener.open(request, timeout=min(30 if source else 15, remaining)) as response:
                reader = getattr(response, "read1", response.read)
                while True:
                    if time.monotonic() >= deadline:
                        raise MediaError("source_limit", hop=hop, diagnostics=flags)
                    # The extra byte detects a truncated/oversized response.
                    read_size = min(65536, limit - size + (0 if sample else 1))
                    if read_size <= 0:
                        break
                    chunk = reader(read_size)
                    if not chunk:
                        break
                    size += len(chunk)
                    total += len(chunk)
                    budget["bytes"] += len(chunk)
                    if (size > limit or total > total_limit or time.monotonic() >= deadline or
                            (preflight and budget["bytes"] > 25 * 1024**2)):
                        raise MediaError("source_limit", hop=hop, diagnostics=flags)
                    if dest is None:
                        data.extend(chunk)
                    else:
                        dest.write(chunk)
        except HTTPError as exc:
            try:
                diagnostic = http_diagnostics(exc, origin, hop, flags)
            finally:
                exc.close()
            raise MediaError("http_" + str(exc.code), hop=hop, diagnostics=diagnostic) from None
        except (TimeoutError, URLError, ConnectionError, IncompleteRead, SSLError) as exc:
            timeout = isinstance(exc, TimeoutError) or isinstance(getattr(exc, "reason", None), TimeoutError)
            raise MediaError("timeout" if timeout else "network", hop=hop, diagnostics=flags) from None
        if not size:
            raise MediaError("empty_source", hop=hop, diagnostics=flags)
        return bytes(data)

    query = urlencode({"id": source_id, "ep": entry["episode"]})
    raw_source = fetch("/api/dramas/automation-source?" + query, 16384, "source", source=True)
    try:
        info = json.loads(raw_source)
        path = info["proxy_path"]
        fmt = info["format"]
    except (ValueError, UnicodeError, KeyError, TypeError):
        raise MediaError("invalid_source_response", hop="source", diagnostics=flags) from None
    validate_proxy_reference(path, "source")
    if fmt not in ("mp4", "hls"):
        raise MediaError("unsupported_format", hop="source", diagnostics=flags)
    if fmt == "mp4":
        if preflight:
            sample = fetch(path, 1024, "media_sample", sample=True)
            if b"ftyp" not in sample[:64]:
                raise MediaError("invalid_media_sample", hop="media_sample", diagnostics=flags)
            return fmt
        with target.open("wb") as dest:
            fetch(path, 100 * 1024**2, "media_sample", dest)
        return target
    clip_duration = None if full_episode else (duration if type(duration) is int and 15 <= duration <= 90 else 60)
    for _ in range(4):
        manifest = fetch(path, 512 * 1024, "manifest")
        child, segments = parse_manifest(manifest, clip_duration)
        if child is None:
            if full_episode and manifest_info is not None:
                # parse_manifest already validated every segment and ENDLIST.
                # Carry the advertised whole-episode duration to the renderer,
                # so a shortened but decodable TS response cannot pass as full.
                manifest_info["duration"] = sum(float(raw.strip().split(":", 1)[1].split(",", 1)[0])
                    for raw in manifest.decode("utf-8-sig").splitlines()
                    if raw.strip().startswith("#EXTINF:"))
            break
        path = child
    else:
        raise MediaError("manifest_depth", hop="manifest", diagnostics=flags)
    if preflight:
        # Exercise the exact supported media path before granting recovery.
        validate_ts(fetch(segments[0], 20 * 1024**2, "segment"))
        return fmt
    with target.open("wb") as dest:
        for segment_path in segments:
            segment = fetch(segment_path, 20 * 1024**2, "segment")
            validate_ts(segment)
            dest.write(segment)
    return target
