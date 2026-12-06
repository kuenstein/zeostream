"""Bounded, authenticated metadata discovery from the configured ZeoStream API.

The media-service credential stays on the worker. Catalog responses cannot
introduce a different origin, raw media URL, file path, or publishing target.
"""

import json
import os
import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import ProxyHandler, Request, build_opener

from media import MediaError, NoRedirect, configuration, http_diagnostics


MAX_BYTES = 96 * 1024
MAX_PAGE = 10
CATALOG_URL = "https://www.zeoz.me/?category=AI+Dramas"
ORIGINS = frozenset({
    "https://zeoz-git-feature-facebook-auto-publisher-kuensteins-projects.vercel.app",
    "https://www.zeoz.me",
})
SOURCE_ID = re.compile(r"zs_(?!ref_)[A-Za-z0-9_-]{1,120}")


class CatalogError(Exception):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


def normalize_item(raw):
    if not isinstance(raw, dict) or raw.get("approved") is not True:
        raise CatalogError("invalid_catalog_entry")
    drama = raw.get("drama_id")
    source = raw.get("source_drama_id", drama)
    episode, title, count = raw.get("episode"), raw.get("title"), raw.get("episode_count")
    if (not isinstance(drama, str) or not SOURCE_ID.fullmatch(drama) or
            not isinstance(source, str) or not SOURCE_ID.fullmatch(source) or
            type(episode) is not int or not 1 <= episode <= 10000 or
            not isinstance(title, str) or not 1 <= len(title.strip()) <= 240 or
            any(ord(char) < 32 for char in title) or
            type(count) is not int or not 1 <= count <= 1000 or episode > count):
        raise CatalogError("invalid_catalog_entry")
    # Never forward provider streams, firstVideo, arbitrary URLs, local paths,
    # or caller-controlled caption instructions into the publishing pipeline.
    item = {"approved": True, "drama_id": drama, "title": title.strip(),
            "episode": episode, "episode_count": count, "watch_url": CATALOG_URL}
    if source != drama:
        item["source_drama_id"] = source
    return item


def fetch_catalog(page=1, *, limit=12, source_id=None):
    if type(page) is not int or not 1 <= page <= MAX_PAGE or type(limit) is not int or not 1 <= limit <= 12:
        raise CatalogError("invalid_catalog_request")
    mode = os.getenv("AUTOMATION_CATALOG_MODE", "approved")
    if mode not in ("approved", "automatic"):
        raise CatalogError("invalid_catalog_mode")
    if source_id is not None and (not isinstance(source_id, str) or not SOURCE_ID.fullmatch(source_id)):
        raise CatalogError("invalid_catalog_request")
    origin, secret, bypass, flags = configuration()
    if origin not in ORIGINS:
        raise CatalogError("catalog_origin_not_allowed")
    headers = {"Authorization": "Bearer " + secret, "Accept": "application/json"}
    if bypass:
        headers["x-vercel-protection-bypass"] = bypass
    query = {"id": source_id} if source_id else {"page": page, "limit": limit}
    request = Request(origin + "/api/dramas/automation-catalog?" + urlencode(query), headers=headers)
    try:
        with build_opener(ProxyHandler({}), NoRedirect()).open(request, timeout=45) as response:
            if (response.status != 200 or response.headers.get("X-ZeoStream-Automation") != "catalog-v1" or
                    response.headers.get("Content-Type", "").split(";", 1)[0].strip() != "application/json"):
                raise CatalogError("invalid_catalog_response")
            data = response.read(MAX_BYTES + 1)
            if len(data) > MAX_BYTES:
                raise CatalogError("catalog_response_limit")
    except HTTPError as exc:
        try:
            diagnostic = http_diagnostics(exc, origin, "source", flags)
        finally:
            exc.close()
        raise MediaError("http_" + str(exc.code), hop="source", diagnostics=diagnostic) from None
    except (TimeoutError, URLError):
        raise CatalogError("catalog_unavailable") from None
    try:
        body = json.loads(data)
    except (ValueError, UnicodeError):
        raise CatalogError("invalid_catalog_response") from None
    if (not isinstance(body, dict) or body.get("mode") != mode or
            body.get("page") != page or not isinstance(body.get("items"), list) or
            len(body["items"]) > limit or type(body.get("has_more")) is not bool):
        raise CatalogError("invalid_catalog_response")
    next_page = body.get("next_page")
    if next_page is not None and (type(next_page) is not int or next_page != page + 1 or next_page > MAX_PAGE):
        raise CatalogError("invalid_catalog_response")
    if body["has_more"] != (next_page is not None):
        raise CatalogError("invalid_catalog_response")
    return {"mode": mode, "items": [normalize_item(item) for item in body["items"]],
            "page": page, "next_page": next_page, "has_more": body["has_more"]}
