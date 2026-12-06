"""Validated, ordered source profiles; credentials never come from a response.

The Railway backup is an explicitly owned origin, not a wildcard host. Each
profile has its own media key. Vercel's protection header stays on the primary.
"""

import os
from urllib.parse import urlsplit


# User-owned ZeoStream web service in the giving-forgiveness Railway project.
BACKUP_ORIGIN = "https://zeostream-production.up.railway.app"
ERRORS = frozenset({
    "media_origin_missing", "media_origin_invalid", "media_key_missing",
    "media_key_invalid", "bypass_invalid", "backup_origin_missing",
    "backup_origin_invalid", "backup_key_missing", "backup_key_invalid",
})
FLAGS = frozenset({
    "origin_configured", "origin_valid", "media_key_configured", "media_key_valid",
    "bypass_configured", "bypass_valid",
})


class SourceConfigError(Exception):
    def __init__(self, code, diagnostics=None):
        self.code = code if code in ERRORS else "media_origin_invalid"
        super().__init__(self.code)
        self.diagnostics = {
            name: value for name, value in (diagnostics or {}).items()
            if (name in FLAGS and type(value) is bool) or
            (name == "source_role" and value in ("primary", "backup"))
        }


def _secret_valid(value, minimum=32):
    return (isinstance(value, str) and minimum <= len(value) <= 4096 and
            all(33 <= ord(char) <= 126 for char in value))


def _origin(value):
    if not isinstance(value, str):
        return None
    value = value.rstrip("/")
    if not value or len(value) > 2048 or any(not 33 <= ord(char) <= 126 for char in value):
        return None
    try:
        parts = urlsplit(value)
        if (parts.scheme != "https" or not parts.hostname or parts.username is not None or
                parts.password is not None or parts.path or parts.query or parts.fragment):
            return None
        if parts.port is not None and not 1 <= parts.port <= 65535:
            return None
    except ValueError:
        return None
    return value


def _profile(raw_origin, key, bypass, role):
    origin = _origin(raw_origin)
    flags = {"source_role": role, "origin_configured": bool(raw_origin),
             "origin_valid": origin is not None, "media_key_configured": bool(key),
             "media_key_valid": _secret_valid(key), "bypass_configured": bool(bypass),
             "bypass_valid": bypass == "" or _secret_valid(bypass, 1)}
    origin_prefix, key_prefix = ("media_origin", "media_key") if role == "primary" else ("backup_origin", "backup_key")
    if not raw_origin:
        raise SourceConfigError(origin_prefix + "_missing", flags)
    if origin is None or (role == "backup" and origin != BACKUP_ORIGIN):
        flags["origin_valid"] = False
        raise SourceConfigError(origin_prefix + "_invalid", flags)
    if not key:
        raise SourceConfigError(key_prefix + "_missing", flags)
    if not flags["media_key_valid"]:
        raise SourceConfigError(key_prefix + "_invalid", flags)
    if not flags["bypass_valid"]:
        raise SourceConfigError("bypass_invalid", flags)
    return origin, key, bypass, flags


def configurations(environ=None):
    """Return primary then optional backup; a partial backup fails closed."""
    env = os.environ if environ is None else environ
    profiles = [_profile(env.get("ZEOSTREAM_MEDIA_ORIGIN", ""),
                         env.get("ZEOSTREAM_MEDIA_SERVICE_KEY", ""),
                         env.get("VERCEL_AUTOMATION_BYPASS_SECRET", ""), "primary")]
    backup_origin = env.get("ZEOSTREAM_MEDIA_BACKUP_ORIGIN", "")
    backup_key = env.get("ZEOSTREAM_MEDIA_BACKUP_SERVICE_KEY", "")
    if backup_origin or backup_key:
        backup = _profile(backup_origin, backup_key, "", "backup")
        if backup[0] == profiles[0][0]:
            raise SourceConfigError("backup_origin_invalid", backup[3])
        profiles.append(backup)
    return profiles
