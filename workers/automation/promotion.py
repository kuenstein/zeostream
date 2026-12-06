"""Fixed-destination metadata for one complete first episode per series.

Catalog-provided URLs never choose a destination. The public watch page accepts
the durable source ID and an explicit episode without a browser-local slug cache.
"""

import math
import re


POLICY = "first_episode"
END_CARD_VERSION = "series-promo-v1"
END_CARD_SECONDS = 5
PUBLIC_SITE = "https://www.zeoz.me"
SOURCE_ID = re.compile(r"zs_(?!ref_)[A-Za-z0-9_-]{1,120}")


def watch_url(source_id, episode):
    if (not isinstance(source_id, str) or not SOURCE_ID.fullmatch(source_id) or
            type(episode) is not int or not 1 <= episode <= 1000):
        raise ValueError("Invalid watch destination")
    return PUBLIC_SITE + "/watch/" + source_id + "?season=1&episode=" + str(episode)


def continuation_url(entry):
    if not isinstance(entry, dict):
        raise ValueError("Invalid promotion entry")
    return watch_url(entry.get("source_drama_id") or entry.get("drama_id"), 2)


def prepare_promotion(entry):
    if not isinstance(entry, dict):
        raise ValueError("Invalid promotion entry")
    title, count = entry.get("title"), entry.get("episode_count")
    if (entry.get("approved") is not True or type(entry.get("episode")) is not int or
            entry["episode"] != 1 or type(count) is not int or not 2 <= count <= 1000 or
            not isinstance(title, str) or not title.strip() or len(title) > 200 or
            any(ord(char) < 32 or ord(char) == 127 for char in title)):
        raise ValueError("Invalid promotion entry")
    url = continuation_url(entry)
    return {**entry, "title": title.strip(), "full_episode": True,
            "publication_policy": POLICY, "continuation_url": url, "watch_url": url}


def valid_promotion_metadata(metadata):
    if not isinstance(metadata, dict):
        return False
    try:
        expected = prepare_promotion({**metadata, "approved": True})
    except (ValueError, TypeError):
        return False
    source, actual = metadata.get("source_duration"), metadata.get("duration")
    return bool(
        metadata.get("publication_policy") == POLICY and
        metadata.get("full_episode") is True and
        metadata.get("continuation_preflight_passed") is True and
        metadata.get("continuation_url") == expected["continuation_url"] and
        metadata.get("watch_url") == expected["watch_url"] and
        metadata.get("end_card_version") == END_CARD_VERSION and
        type(metadata.get("end_card_seconds")) is int and
        metadata["end_card_seconds"] == END_CARD_SECONDS and
        type(source) in (int, float) and math.isfinite(source) and 0 < source <= 900 and
        type(actual) in (int, float) and math.isfinite(actual) and 0 < actual <= 906 and
        abs(actual - source - END_CARD_SECONDS) <= 1
    )
