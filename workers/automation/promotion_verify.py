"""One complete authenticated episode export, with no job or publishing action.

Runs only through the opt-in staging verifier while publication is disabled.
Uses a known approved series, validates continuation playback, renders the real
first episode and its end card, then removes every temporary media file.
"""

import pathlib
import shutil
import tempfile

import media
import remote_catalog
from promotion import END_CARD_SECONDS, END_CARD_VERSION, prepare_promotion, valid_promotion_metadata
from render import render


SOURCE_ID = "zs_MTo2YWVlNGUxZWQwZTYzYmNjNzgwNmQ2Yzc"


class PromotionVerificationError(Exception):
    def __init__(self, code, media_error=None):
        self.code = code
        self.details = {}
        if isinstance(media_error, media.MediaError):
            # Re-sanitize even a MediaError: keep only the established bounded
            # code/diagnostic vocabulary, never raw exception messages or URLs.
            safe = media.MediaError(media_error.code,
                                    hop=media_error.diagnostics.get("hop", "source"),
                                    diagnostics=media_error.diagnostics)
            self.details = {"error_code": safe.code, "diagnostics": safe.diagnostics}
        super().__init__(code)


def execute(directory):
    directory = pathlib.Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    if shutil.disk_usage(directory).free < 250 * 1024**2:
        raise PromotionVerificationError("promotion_storage_unavailable")
    try:
        catalog = remote_catalog.fetch_catalog(1, source_id=SOURCE_ID)
        items = catalog.get("items") if isinstance(catalog, dict) else None
        if (not isinstance(items, list) or len(items) != 1 or
                (items[0].get("source_drama_id") or items[0].get("drama_id")) != SOURCE_ID):
            raise PromotionVerificationError("promotion_catalog_mismatch")
        entry = prepare_promotion(items[0])
    except PromotionVerificationError:
        raise
    except media.MediaError as error:
        raise PromotionVerificationError("promotion_catalog_failed", error) from None
    except Exception:
        raise PromotionVerificationError("promotion_catalog_failed") from None
    try:
        media.retrieve({**entry, "episode": 2}, None, None, preflight=True)
    except media.MediaError as error:
        raise PromotionVerificationError("promotion_continuation_failed", error) from None
    except Exception:
        raise PromotionVerificationError("promotion_continuation_failed") from None
    entry["continuation_preflight_passed"] = True
    with tempfile.TemporaryDirectory(prefix="promotion-check-", dir=directory) as name:
        temporary = pathlib.Path(name)
        try:
            info = {}
            source = media.retrieve(entry, temporary / "source.media", None, manifest_info=info)
        except media.MediaError as error:
            raise PromotionVerificationError("promotion_retrieve_failed", error) from None
        except Exception:
            raise PromotionVerificationError("promotion_retrieve_failed") from None
        try:
            result = render(source, temporary / "promotion.mp4", None, 720,
                            expected_duration=info.get("duration"), end_card_title=entry["title"])
            metadata = {**entry, **result}
            if not valid_promotion_metadata(metadata):
                raise PromotionVerificationError("promotion_metadata_invalid")
            size = (temporary / "promotion.mp4").stat().st_size
        except PromotionVerificationError:
            raise
        except Exception:
            raise PromotionVerificationError("promotion_render_failed") from None
        # render() has already decoded the complete output with -xerror.
        report = {"verification": "promotion_export_passed", "publishing_attempted": False,
                  "publish_allowed": False, "episode": 1, "continuation_episode": 2,
                  "continuation_preflight_passed": True, "full_episode": True,
                  "end_card_seconds": END_CARD_SECONDS, "end_card_version": END_CARD_VERSION,
                  "source_duration_seconds": round(result["source_duration"], 3),
                  "duration_seconds": round(result["duration"], 3), "file_bytes": size,
                  "width": result["width"], "height": result["height"], "decode_passed": True}
    if temporary.exists():
        raise PromotionVerificationError("promotion_cleanup_failed")
    return {**report, "temporary_file_cleanup": True}
