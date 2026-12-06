"""Serial full-episode publishing state tests, with no external side effects."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import Mock, patch

import recurring_publisher as publisher


NOW = 1800000000
ENTRY_A = {"approved": True, "drama_id": "zs_series_A_catalog", "source_drama_id": "zs_series_A_source",
           "title": "7 True Loves for Christmas", "episode": 1, "episode_count": 2,
           "watch_url": "https://www.zeoz.me/?category=AI+Dramas", "lang": "en"}
ENTRY_B = {**ENTRY_A, "drama_id": "zs_series_B_catalog", "source_drama_id": "zs_series_B_source", "title": "Another drama", "episode_count": 1}


class PublisherTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="publisher-tests-")
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name)
        self.output = self.directory / "clips"
        self.output.mkdir()
        self.path = self.directory / "jobs.sqlite"
        self.config = publisher.load_config({
            "RAILWAY_ENVIRONMENT_ID": publisher.STAGING_ENVIRONMENT,
            "AUTOMATION_PUBLISHER_ENABLED": "true",
            "AUTOMATION_PUBLISHER_START_AT": str(NOW),
            "AUTOMATION_PUBLISHER_INTERVAL_SECONDS": "1800",
            "AUTOMATION_PUBLISHER_WEBHOOK_URL": "https://hooks.zapier.com/hooks/catch/123/synthetic-secret/",
            "AUTOMATION_PUBLISHER_CAPABILITY_SECRET": "synthetic-purpose-bound-key-" + "x" * 32,
        })
        with self.db() as connection:
            connection.execute("""CREATE TABLE jobs (
                id TEXT PRIMARY KEY, drama TEXT UNIQUE NOT NULL, state TEXT NOT NULL,
                metadata TEXT NOT NULL, token TEXT, expires INTEGER, post TEXT,
                retries INTEGER DEFAULT 0, recovered INTEGER DEFAULT 0, refreshes INTEGER DEFAULT 0,
                entry_json TEXT NOT NULL DEFAULT '{}')""")
            publisher.init_schema(connection)
        self.submitted, self.deliveries, self.lookups = [], [], []
        self.catalog_entries = [ENTRY_A, ENTRY_B]
        self.transport = patch.object(publisher, "send_webhook", side_effect=self.deliver)
        self.transport.start()
        self.addCleanup(self.transport.stop)

    def db(self):
        connection = sqlite3.connect(self.path, timeout=5)
        connection.row_factory = sqlite3.Row
        return connection

    def catalog(self, active_source_id=None):
        self.lookups.append(active_source_id)
        return [entry for entry in self.catalog_entries if active_source_id is None or entry["source_drama_id"] == active_source_id]

    def submit(self, job_id, entry):
        self.submitted.append((job_id, entry))

    def deliver(self, url, payload):
        self.deliveries.append(payload)
        return "accepted"

    def tick(self, now=NOW, catalog=None):
        return publisher.tick(self.db, catalog or self.catalog, self.submit, self.output,
                              publisher.PUBLIC_ORIGIN, self.config, now=now)

    def row(self, sql, values=()):
        with self.db() as connection:
            row = connection.execute(sql, values).fetchone()
            return dict(row) if row else None

    def active(self):
        return self.row("SELECT * FROM publisher_series WHERE state IN ('active','paused')")

    def seed_legacy_preview(self):
        metadata = {**ENTRY_A, "full_episode": False, "duration": 60,
                    "format": "mp4", "width": 720, "height": 1280}
        with self.db() as connection:
            connection.execute("INSERT INTO jobs(id,drama,state,metadata,post) VALUES(?,?,'published',?,?)",
                               (publisher.LEGACY_PREVIEW_JOB_ID, ENTRY_A["drama_id"], json.dumps(metadata), "123456789"))
            publisher.init_schema(connection)

    def finish_export(self, job_id, now=NOW):
        entry = json.loads(self.row("SELECT entry_json FROM jobs WHERE id=?", (job_id,))["entry_json"])
        metadata = {**entry, "duration": 120.0, "width": 720, "height": 1280, "format": "mp4"}
        (self.output / (job_id + ".mp4")).write_bytes(b"synthetic validated MP4 " + job_id.encode())
        with self.db() as connection:
            connection.execute("UPDATE jobs SET state='completed',metadata=?,token=?,expires=? WHERE id=?",
                               (json.dumps(metadata), "t" * 43, now + 3600, job_id))

    def make_ready(self, now=NOW):
        queued = self.tick(now)
        self.assertEqual(queued["action"], "export_queued")
        job_id = queued["job_id"]
        self.finish_export(job_id, now)
        self.tick(now + 1)
        self.assertTrue(self.deliveries)
        return job_id, self.deliveries[-1]

    def claim(self, delivery, now=NOW + 2, config=None):
        return publisher.claim(self.db, self.output, publisher.PUBLIC_ORIGIN,
                               config or self.config, delivery, now=now)

    def complete(self, claimed, video_id="999123", now=NOW + 3, config=None):
        return publisher.complete(self.db, config or self.config, {
            "delivery_id": claimed["delivery_id"], "capability": claimed["receipt_capability"],
            "video_id": video_id,
        }, now=now)

    def test_configuration_defaults_disabled_and_restricts_destination(self):
        self.assertFalse(publisher.load_config({}).enabled)
        self.assertNotIn(self.config.capability_secret, repr(self.config))
        self.assertNotIn(self.config.webhook_url, repr(self.config))
        environment = {
            "RAILWAY_ENVIRONMENT_ID": publisher.STAGING_ENVIRONMENT,
            "AUTOMATION_PUBLISHER_ENABLED": "true", "AUTOMATION_PUBLISHER_START_AT": str(NOW),
            "AUTOMATION_PUBLISHER_INTERVAL_SECONDS": "1800",
            "AUTOMATION_PUBLISHER_WEBHOOK_URL": self.config.webhook_url,
            "AUTOMATION_PUBLISHER_CAPABILITY_SECRET": self.config.capability_secret,
        }
        for name, invalid in (("RAILWAY_ENVIRONMENT_ID", "production"),
                              ("AUTOMATION_PUBLISHER_INTERVAL_SECONDS", "60"),
                              ("AUTOMATION_PUBLISHER_START_AT", "bad"),
                              ("AUTOMATION_PUBLISHER_WEBHOOK_URL", "http://hooks.zapier.com/hooks/catch/123/x/"),
                              ("AUTOMATION_PUBLISHER_WEBHOOK_URL", self.config.webhook_url + "?secret=x"),
                              ("AUTOMATION_PUBLISHER_WEBHOOK_URL", "https://evil.example/hooks/catch/123/x/")):
            with self.subTest(name=name, invalid=invalid), self.assertRaises(publisher.PublisherError):
                publisher.load_config({**environment, name: invalid})
        disabled = replace(self.config, enabled=False)
        catalog = Mock()
        result = publisher.tick(self.db, catalog, self.submit, self.output, publisher.PUBLIC_ORIGIN, disabled, now=NOW)
        self.assertEqual(result["action"], "disabled")
        catalog.assert_not_called()

    def test_current_slot_has_no_catchup_or_early_activation(self):
        self.assertIsNone(publisher.current_slot(self.config, NOW - 1))
        first = publisher.current_slot(self.config, NOW)
        current = publisher.current_slot(self.config, NOW + 1800 * 7 + 10)
        self.assertTrue(first[0].endswith(":0"))
        self.assertTrue(current[0].endswith(":7"))
        self.tick(NOW + 1800 * 7 + 10)
        with self.db() as connection:
            slots = connection.execute("SELECT scheduled_at FROM publisher_slots").fetchall()
        self.assertEqual([row[0] for row in slots], [NOW + 1800 * 7])

    def test_preview_seeds_existing_series_but_full_episode_starts_at_one(self):
        self.seed_legacy_preview()
        series = self.active()
        self.assertEqual(series["source_id"], ENTRY_A["source_drama_id"])
        self.assertEqual(series["next_episode"], 1)
        result = self.tick()
        job_id, entry = self.submitted[0]
        self.assertEqual(result["action"], "export_queued")
        self.assertEqual(entry["episode"], 1)
        self.assertTrue(entry["full_episode"])
        self.assertEqual(self.lookups, [ENTRY_A["source_drama_id"]])
        self.assertEqual(self.row("SELECT drama FROM jobs WHERE id=?", (job_id,))["drama"],
                         "publisher:" + series["series_id"] + ":1")
        self.assertEqual(self.row("SELECT state FROM jobs WHERE id=?", (publisher.LEGACY_PREVIEW_JOB_ID,))["state"], "published")

    def test_atomic_slot_reservation_survives_parallel_ticks_and_restart(self):
        with ThreadPoolExecutor(max_workers=2) as threads:
            results = list(threads.map(lambda _: self.tick(), range(2)))
        self.assertEqual(sum(result["action"] == "export_queued" for result in results), 1)
        self.assertEqual(len(self.submitted), 1)
        with self.db() as connection:
            publisher.init_schema(connection)
        self.tick()
        self.assertEqual(len(self.submitted), 1)

    def test_series_advances_only_on_receipt_and_next_series_waits_for_final_episode(self):
        self.seed_legacy_preview()
        _, delivery1 = self.make_ready()
        claimed1, code = self.claim(delivery1)
        self.assertEqual(code, 200)
        self.assertEqual(claimed1["title"], ENTRY_A["title"] + " | Episode 1")
        self.assertIn(publisher.CATALOG_URL, claimed1["description"])
        self.assertEqual(self.active()["next_episode"], 1)
        self.assertEqual(self.tick(NOW + 1800)["action"], "paused")
        self.assertEqual(len(self.submitted), 1)
        self.assertEqual(self.complete(claimed1, now=NOW + 1801)[1], 200)
        self.assertEqual(self.active()["next_episode"], 2)
        _, delivery2 = self.make_ready(NOW + 1802)
        self.assertEqual(self.submitted[-1][1]["episode"], 2)
        self.assertEqual(self.submitted[-1][1]["title"], ENTRY_A["title"])
        claimed2, code = self.claim(delivery2, now=NOW + 1804)
        self.assertEqual(code, 200)
        self.assertEqual(self.complete(claimed2, video_id="999124", now=NOW + 1805)[1], 200)
        self.assertIsNone(self.active())
        self.catalog_entries.insert(0, {**ENTRY_A, "drama_id": "zs_alias", "source_drama_id": "zs_alias", "title": "7 TRUE LOVES FOR CHRISTMAS!"})
        self.tick(NOW + 3600)
        self.assertEqual(self.submitted[-1][1]["title"], ENTRY_B["title"])
        self.assertEqual(self.submitted[-1][1]["episode"], 1)

    def test_capabilities_are_purpose_bound_claim_is_once_and_receipt_is_idempotent(self):
        _, delivery = self.make_ready()
        claimed, code = self.claim(delivery)
        self.assertEqual(code, 200)
        self.assertNotEqual(delivery["capability"], claimed["receipt_capability"])
        denied, code = self.claim(delivery)
        self.assertEqual(code, 409)
        self.assertNotIn("video_url", denied)
        body = {**delivery, "video_id": "999123"}
        self.assertEqual(publisher.complete(self.db, self.config, body, now=NOW + 3)[1], 404)
        self.assertEqual(self.complete(claimed)[0]["idempotent"], False)
        self.assertEqual(self.complete(claimed)[0]["idempotent"], True)
        self.assertEqual(self.complete(claimed, video_id="999124")[1], 409)
        self.assertEqual(self.active()["next_episode"], 2)

    def test_concurrent_claims_expose_upload_metadata_to_only_one_caller(self):
        _, delivery = self.make_ready()
        with ThreadPoolExecutor(max_workers=2) as threads:
            responses = list(threads.map(lambda _: self.claim(delivery), range(2)))
        self.assertEqual(sorted(status for _, status in responses), [200, 409])
        self.assertEqual(sum("video_url" in body for body, _ in responses), 1)

    def test_pausing_blocks_new_claims_but_accepts_existing_receipts(self):
        _, delivery = self.make_ready()
        disabled = replace(self.config, enabled=False)
        self.assertEqual(self.claim(delivery, config=disabled)[1], 403)
        claimed, _ = self.claim(delivery)
        self.assertEqual(self.complete(claimed, config=disabled)[1], 200)

    def test_lost_claim_response_never_reissues_upload_or_advances_series(self):
        _, delivery = self.make_ready()
        self.claim(delivery)
        with self.db() as connection:
            publisher.init_schema(connection)
        self.tick(NOW + 1800)
        self.tick(NOW + 3600)
        self.assertEqual(self.active()["next_episode"], 1)
        self.assertEqual(self.active()["state"], "paused")
        self.assertEqual(len(self.submitted), 1)
        self.assertEqual(len(self.deliveries), 1)
        self.assertNotEqual(self.claim(delivery, now=NOW + 3601)[1], 200)

    def test_delivery_tries_are_bounded_persistent_and_reuse_capability(self):
        self.make_ready()
        for when in (NOW + 61, NOW + 241, NOW + 841, NOW + 1200):
            with self.db() as connection:
                publisher.init_schema(connection)
            self.tick(when)
        self.assertEqual(len(self.deliveries), 3)
        self.assertTrue(all(value == self.deliveries[0] for value in self.deliveries))
        row = self.row("SELECT delivery_attempts,claim_sha256,receipt_sha256 FROM publisher_deliveries")
        self.assertEqual(row["delivery_attempts"], 3)
        self.assertNotEqual(row["claim_sha256"], self.deliveries[0]["capability"])
        self.assertNotEqual(row["claim_sha256"], row["receipt_sha256"])

    def test_webhook_result_cannot_revert_synchronous_claim_and_receipt(self):
        queued = self.tick()
        self.finish_export(queued["job_id"])
        def immediate_claim(url, payload):
            claimed, code = self.claim(payload, now=NOW + 2)
            self.assertEqual(code, 200)
            self.assertEqual(self.complete(claimed, now=NOW + 3)[1], 200)
            return "network_unconfirmed"
        with patch.object(publisher, "send_webhook", side_effect=immediate_claim):
            self.tick(NOW + 1)
        self.assertEqual(self.row("SELECT state FROM publisher_deliveries")["state"], "published")
        self.assertEqual(self.active()["next_episode"], 2)

    def test_failed_export_pauses_series_instead_of_skipping_episode(self):
        queued = self.tick()
        with self.db() as connection:
            connection.execute("UPDATE jobs SET state='failed',metadata='{}' WHERE id=?", (queued["job_id"],))
        self.tick(NOW + 1)
        self.assertEqual(self.active()["state"], "paused")
        self.assertEqual(self.active()["next_episode"], 1)
        self.tick(NOW + 1800)
        self.assertEqual(len(self.submitted), 1)
        self.assertEqual(self.deliveries, [])
        with self.db() as connection:
            publisher.init_schema(connection)
        self.assertEqual(self.active()["state"], "paused")

    def test_missing_active_series_or_changed_episode_count_pauses_without_fallback(self):
        for entries in ([ENTRY_B], [{**ENTRY_A, "episode_count": 3}]):
            with self.subTest(catalog=entries):
                self.seed_legacy_preview()
                self.catalog_entries = entries
                result = self.tick()
                self.assertEqual(result["action"], "paused")
                self.assertEqual(self.submitted, [])
                self.assertEqual(self.active()["next_episode"], 1)
                with self.db() as connection:
                    connection.execute("DELETE FROM publisher_slots")
                    connection.execute("DELETE FROM publisher_identities")
                    connection.execute("DELETE FROM publisher_series")
                    connection.execute("DELETE FROM jobs")

    def test_outbox_requires_full_metadata_and_ten_minutes_of_clip_life(self):
        queued = self.tick()
        self.finish_export(queued["job_id"])
        with self.db() as connection:
            connection.execute("UPDATE jobs SET expires=? WHERE id=?", (NOW + 599, queued["job_id"]))
        self.tick(NOW + 1)
        self.assertEqual(self.deliveries, [])
        self.assertEqual(self.active()["state"], "paused")

    def test_claim_rejects_untrusted_fields_changed_file_and_wrong_capability(self):
        job_id, delivery = self.make_ready()
        self.assertEqual(self.claim({**delivery, "page_id": "other"})[1], 400)
        self.assertEqual(self.claim({**delivery, "capability": "x" * 43})[1], 404)
        (self.output / (job_id + ".mp4")).write_bytes(b"changed")
        self.assertEqual(self.claim(delivery)[1], 409)

    def test_health_and_tick_reports_exclude_sources_and_capabilities(self):
        _, delivery = self.make_ready()
        result = publisher.status(self.db, self.config, now=NOW + 1)
        text = json.dumps(result)
        self.assertEqual(result["interval_seconds"], 1800)
        self.assertEqual(result["series"]["next_episode"], 1)
        for private in (self.config.webhook_url, self.config.capability_secret, delivery["capability"], ENTRY_A["source_drama_id"]):
            self.assertNotIn(private, text)


if __name__ == "__main__":
    unittest.main()
