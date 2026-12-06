"""Origin pinning and per-source credential configuration boundaries."""

import json
import unittest

import media_sources as sources


class SourceConfigurationTests(unittest.TestCase):
    def environment(self, **updates):
        return {"ZEOSTREAM_MEDIA_ORIGIN": "https://preview.example.test/",
                "ZEOSTREAM_MEDIA_SERVICE_KEY": "p" * 64,
                "VERCEL_AUTOMATION_BYPASS_SECRET": "private-vercel-bypass",
                **updates}

    def test_optional_backup_preserves_primary_profile(self):
        profiles = sources.configurations(self.environment())
        self.assertEqual(len(profiles), 1)
        self.assertEqual(profiles[0][:3], ("https://preview.example.test", "p" * 64, "private-vercel-bypass"))
        self.assertEqual(profiles[0][3]["source_role"], "primary")

    def test_backup_has_separate_key_and_never_inherits_bypass(self):
        profiles = sources.configurations(self.environment(
            ZEOSTREAM_MEDIA_BACKUP_ORIGIN=sources.BACKUP_ORIGIN + "/",
            ZEOSTREAM_MEDIA_BACKUP_SERVICE_KEY="b" * 64))
        self.assertEqual(len(profiles), 2)
        self.assertEqual(profiles[1][:3], (sources.BACKUP_ORIGIN, "b" * 64, ""))
        self.assertFalse(profiles[1][3]["bypass_configured"])

    def test_backup_is_exact_owned_origin_and_cannot_be_primary_again(self):
        for origin in ("https://other.up.railway.app", "https://attacker.invalid",
                       sources.BACKUP_ORIGIN + ".attacker.invalid", sources.BACKUP_ORIGIN + "/path"):
            with self.subTest(origin=origin), self.assertRaises(sources.SourceConfigError) as caught:
                sources.configurations(self.environment(ZEOSTREAM_MEDIA_BACKUP_ORIGIN=origin,
                                                       ZEOSTREAM_MEDIA_BACKUP_SERVICE_KEY="b" * 64))
            self.assertEqual(caught.exception.code, "backup_origin_invalid")
        with self.assertRaises(sources.SourceConfigError):
            sources.configurations(self.environment(ZEOSTREAM_MEDIA_ORIGIN=sources.BACKUP_ORIGIN,
                ZEOSTREAM_MEDIA_BACKUP_ORIGIN=sources.BACKUP_ORIGIN, ZEOSTREAM_MEDIA_BACKUP_SERVICE_KEY="b" * 64))

    def test_partial_or_invalid_backup_does_not_silently_disable_failover(self):
        for updates, code in (
            ({"ZEOSTREAM_MEDIA_BACKUP_ORIGIN": sources.BACKUP_ORIGIN}, "backup_key_missing"),
            ({"ZEOSTREAM_MEDIA_BACKUP_SERVICE_KEY": "b" * 64}, "backup_origin_missing"),
            ({"ZEOSTREAM_MEDIA_BACKUP_ORIGIN": sources.BACKUP_ORIGIN,
              "ZEOSTREAM_MEDIA_BACKUP_SERVICE_KEY": "private\nsecret"}, "backup_key_invalid"),
        ):
            with self.subTest(code=code), self.assertRaises(sources.SourceConfigError) as caught:
                sources.configurations(self.environment(**updates))
            self.assertEqual(caught.exception.code, code)
            self.assertNotIn("private", json.dumps(caught.exception.diagnostics))

    def test_primary_rejects_non_origin_urls_and_header_injection(self):
        for origin in ("http://preview.example.test", "https://user:secret@preview.example.test",
                       "https://preview.example.test/path", "https://preview.example.test?key=private",
                       "https://preview.example.test:bad", "https://preview.example.test\n"):
            with self.subTest(origin=origin), self.assertRaises(sources.SourceConfigError):
                sources.configurations(self.environment(ZEOSTREAM_MEDIA_ORIGIN=origin))
        with self.assertRaises(sources.SourceConfigError) as caught:
            sources.configurations(self.environment(VERCEL_AUTOMATION_BYPASS_SECRET="bad\nprivate"))
        self.assertEqual(caught.exception.code, "bypass_invalid")


if __name__ == "__main__":
    unittest.main()
