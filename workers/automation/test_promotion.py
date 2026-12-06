"""Promotion destinations and rendered completeness are derived, never trusted."""

import unittest

from promotion import continuation_url, prepare_promotion, valid_promotion_metadata, watch_url


ENTRY = {"approved": True, "drama_id": "zs_synthetic", "title": "A Drama",
         "episode": 1, "episode_count": 73}


class PromotionTests(unittest.TestCase):
    def test_url_uses_exact_source_id_and_ignores_upstream_url(self):
        item = prepare_promotion({**ENTRY, "source_drama_id": "zs_canonical",
                                  "watch_url": "https://attacker.test/", "continuation_url": "file:///etc/passwd"})
        self.assertEqual(item["continuation_url"], "https://www.zeoz.me/watch/zs_canonical?season=1&episode=2")
        self.assertEqual(item["watch_url"], item["continuation_url"])
        self.assertEqual(item["episode_count"], 73)
        self.assertTrue(item["full_episode"])

    def test_unsafe_ids_and_invalid_episodes_fail_closed(self):
        for source in ("zs_ref_local", "https://other.test/x", "zs_a/b", "zs_a?x=1", "zs_a#x", "zs_", None):
            with self.subTest(source=source), self.assertRaises(ValueError):
                watch_url(source, 2)
        for episode in (0, True, 1001, "2", None):
            with self.subTest(episode=episode), self.assertRaises(ValueError):
                watch_url("zs_synthetic", episode)

    def test_only_first_episode_with_continuation_is_eligible(self):
        for change in ({"approved": False}, {"episode": 2}, {"episode": True},
                       {"episode_count": 1}, {"episode_count": 1001}, {"title": "bad\nlink"}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                prepare_promotion({**ENTRY, **change})

    def test_complete_episode_plus_card_is_required(self):
        metadata = {**prepare_promotion(ENTRY), "source_duration": 128.4, "duration": 133.4,
                    "continuation_preflight_passed": True,
                    "end_card_seconds": 5, "end_card_version": "series-promo-v1"}
        self.assertTrue(valid_promotion_metadata(metadata))
        for change in ({"duration": 128.4}, {"source_duration": float("nan")},
                       {"source_duration": 901}, {"full_episode": False},
                       {"continuation_preflight_passed": False},
                       {"end_card_seconds": 0}, {"end_card_seconds": 5.0},
                       {"end_card_version": "old"}, {"publication_policy": "sequential"},
                       {"continuation_url": "https://evil.test/"}, {"watch_url": "https://www.zeoz.me/"}):
            with self.subTest(change=change):
                self.assertFalse(valid_promotion_metadata({**metadata, **change}))


if __name__ == "__main__":
    unittest.main()
