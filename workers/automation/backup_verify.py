"""Read-only, backup-only authentication/catalog/media preflight.

The caller supplies no URL, source ID, credential, episode or operation. The
native staging runner is the only entrypoint; this module never imports the
worker service, opens its database, creates media files, or publishes anything.
"""

import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import ProxyHandler, Request, build_opener

import media
import remote_catalog
from media_sources import SourceConfigError, configurations


SOURCE_ID = "zs_MTo2YWVlNGUxZWQwZTYzYmNjNzgwNmQ2Yzc"
AUTH_TIMEOUT_SECONDS = 10
ERRORS = frozenset({
    "backup_configuration_invalid", "backup_not_configured",
    "backup_auth_not_enforced", "backup_auth_response_invalid",
    "backup_auth_request_failed", "backup_catalog_failed",
    "backup_catalog_mismatch", "backup_media_failed",
    "backup_format_invalid", "backup_verification_internal_error",
})
BOOL_FIELDS = frozenset({
    "catalog_auth_required", "source_auth_required", "catalog_match",
    "manifest_validation_passed", "segment_validation_passed",
    "media_sample_validation_passed", "publishing_attempted", "publish_allowed",
})


def _safe_fields(fields):
    """Reject unknown values before they reach either a report or an exception."""
    result = {}
    if not isinstance(fields, dict):
        return result
    for name, value in fields.items():
        if name in ("publishing_attempted", "publish_allowed"):
            if value is False:
                result[name] = value
        elif name in BOOL_FIELDS and type(value) is bool:
            result[name] = value
        elif name == "source_role" and value == "backup":
            result[name] = value
        elif name == "auth_endpoint" and value in ("catalog", "source"):
            result[name] = value
        elif name == "source_format" and value in ("hls", "mp4"):
            result[name] = value
        elif name == "episode" and type(value) is int and value == 1:
            result[name] = value
        elif name == "episode_count" and type(value) is int and 1 <= value <= 1000:
            result[name] = value
        elif name == "http_status" and type(value) is int and 100 <= value <= 599:
            result[name] = value
        elif name == "error_code" and isinstance(value, str) and (
                value in media.ERROR_CODES or re.fullmatch(r"http_[1-5][0-9]{2}", value)):
            result[name] = value
        elif name == "diagnostics" and isinstance(value, dict):
            safe = media.MediaError("failed", hop="source", diagnostics=value).diagnostics
            # Preserve a valid original hop; the constructor otherwise fixes it.
            if isinstance(value.get("hop"), str) and value["hop"] in media.DIAGNOSTIC_ENUMS["hop"]:
                safe["hop"] = value["hop"]
            result[name] = safe
    return result


class BackupVerificationError(Exception):
    def __init__(self, code, details=None):
        self.code = code if isinstance(code, str) and code in ERRORS else "backup_verification_internal_error"
        super().__init__(self.code)
        self.details = _safe_fields(details)


def _require_auth(opener, origin, endpoint, marker):
    query = {"id": SOURCE_ID}
    if endpoint == "source":
        query["ep"] = 1
    request = Request(origin + "/api/dramas/automation-" + endpoint + "?" + urlencode(query),
                      headers={"Accept": "application/json"}, method="GET")
    try:
        try:
            response = opener.open(request, timeout=AUTH_TIMEOUT_SECONDS)
        except HTTPError as error:
            response = error
        with response:
            status = response.code
            headers = response.headers
            # The status and marker suffice. Never read or retain an error body.
            if status != 401:
                raise BackupVerificationError("backup_auth_not_enforced", {
                    "auth_endpoint": endpoint, "http_status": status,
                })
            if (headers.get("X-ZeoStream-Automation") != marker or
                    headers.get("Content-Type", "").split(";", 1)[0].strip().lower() != "application/json"):
                raise BackupVerificationError("backup_auth_response_invalid", {
                    "auth_endpoint": endpoint, "http_status": status,
                })
    except BackupVerificationError:
        raise
    except (URLError, TimeoutError, OSError):
        raise BackupVerificationError("backup_auth_request_failed", {"auth_endpoint": endpoint}) from None


def execute():
    """Check the configured backup without trying or altering the primary."""
    progress = {"source_role": "backup", "episode": 1,
                "publishing_attempted": False, "publish_allowed": False}
    try:
        try:
            profiles = configurations()
        except SourceConfigError as error:
            raise BackupVerificationError("backup_configuration_invalid", {
                "diagnostics": {**error.diagnostics, "hop": "configuration"},
            }) from None
        # The shared configuration helper validates the two fixed owned origins
        # and their separate credentials. There is no arbitrary override here.
        if len(profiles) != 2:
            raise BackupVerificationError("backup_not_configured")
        origin, _key, bypass, _flags = profiles[1]
        if bypass or origin == profiles[0][0]:
            raise BackupVerificationError("backup_configuration_invalid")
        opener = build_opener(ProxyHandler({}), media.NoRedirect())
        _require_auth(opener, origin, "catalog", "catalog-v1")
        progress["catalog_auth_required"] = True
        _require_auth(opener, origin, "source", "source-v1")
        progress["source_auth_required"] = True

        try:
            catalog = remote_catalog.fetch_catalog(1, source_id=SOURCE_ID, source_role="backup")
        except media.MediaError as error:
            raise BackupVerificationError("backup_catalog_failed", {
                "error_code": error.code, "diagnostics": error.diagnostics,
            }) from None
        except (remote_catalog.CatalogError, SourceConfigError):
            raise BackupVerificationError("backup_catalog_failed") from None
        items = catalog.get("items") if isinstance(catalog, dict) else None
        if not isinstance(items, list) or len(items) != 1:
            raise BackupVerificationError("backup_catalog_mismatch")
        try:
            entry = remote_catalog.normalize_item(items[0])
        except remote_catalog.CatalogError:
            raise BackupVerificationError("backup_catalog_mismatch") from None
        if (entry.get("source_drama_id", entry["drama_id"]) != SOURCE_ID or entry["episode"] != 1 or
                type(entry.get("episode_count")) is not int or not 1 <= entry["episode_count"] <= 1000):
            raise BackupVerificationError("backup_catalog_mismatch")
        progress.update(catalog_match=True, episode_count=entry["episode_count"])
        # Full-episode mode validates ENDLIST and every advertised segment, but
        # preflight fetches only one bounded sample and creates no local file.
        entry = {**entry, "episode": 1, "full_episode": True}
        try:
            source_format = media.retrieve(entry, None, None, preflight=True, source_role="backup")
        except media.MediaError as error:
            raise BackupVerificationError("backup_media_failed", {
                "error_code": error.code, "diagnostics": error.diagnostics,
            }) from None
        except SourceConfigError:
            raise BackupVerificationError("backup_media_failed") from None
        if source_format not in ("hls", "mp4"):
            raise BackupVerificationError("backup_format_invalid")
        progress.update(source_format=source_format,
                        manifest_validation_passed=source_format == "hls",
                        segment_validation_passed=source_format == "hls",
                        media_sample_validation_passed=True)
        return {"verification": "backup_preflight_passed", **_safe_fields(progress)}
    except BackupVerificationError as error:
        raise BackupVerificationError(error.code, {**progress, **error.details}) from None
    except Exception:
        raise BackupVerificationError("backup_verification_internal_error", progress) from None
