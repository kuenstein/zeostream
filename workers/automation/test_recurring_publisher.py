"""Serial and hourly first-episode publishing tests without external effects."""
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
        if entry.get("publication_policy") == publisher.POLICY:
            metadata.update(duration=125.0, source_duration=120.0,
                            end_card_seconds=publisher.END_CARD_SECONDS,
                            end_card_version=publisher.END_CARD_VERSION,
                            continuation_preflight_passed=True)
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

    def promotions(self, *, enabled=True, start=NOW):
        self.config = publisher.load_config({
            "RAILWAY_ENVIRONMENT_ID": publisher.STAGING_ENVIRONMENT,
            "AUTOMATION_PUBLISHER_ENABLED": "true" if enabled else "false",
            "AUTOMATION_PUBLISHER_POLICY": publisher.POLICY,
            "AUTOMATION_PUBLISHER_START_AT": str(start),
            "AUTOMATION_PUBLISHER_INTERVAL_SECONDS": "3600",
            "AUTOMATION_PUBLISHER_WEBHOOK_URL": self.config.webhook_url,
            "AUTOMATION_PUBLISHER_CAPABILITY_SECRET": self.config.capability_secret,
        })
        self.catalog_entries = [ENTRY_A, {**ENTRY_B, "episode_count": 12}]
        return self.config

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

    def test_promotion_configuration_is_explicit_hourly_even_while_disabled(self):
        sequential_key = publisher.current_slot(self.config, NOW)[0]
        self.promotions()
        self.assertEqual(self.config.policy, "first_episode")
        self.assertEqual(self.config.interval_seconds, 3600)
        self.assertNotEqual(publisher.current_slot(self.config, NOW)[0], sequential_key)
        paused = self.promotions(enabled=False)
        health = publisher.status(self.db, paused, now=NOW)
        self.assertFalse(health["enabled"])
        self.assertEqual(health["policy"], "first_episode")
        self.assertEqual(health["interval_seconds"], 3600)
        self.assertEqual(health["end_card_version"], "series-promo-v1")
        self.assertEqual(health["end_card_seconds"], 5)
        for env in ({"AUTOMATION_PUBLISHER_POLICY": "all"},
                    {"AUTOMATION_PUBLISHER_POLICY": "first_episode", "AUTOMATION_PUBLISHER_INTERVAL_SECONDS": "1800"},
                    {"AUTOMATION_PUBLISHER_POLICY": "sequential", "AUTOMATION_PUBLISHER_INTERVAL_SECONDS": "3600"}):
            with self.subTest(env=env), self.assertRaises(publisher.PublisherError):
                publisher.load_config(env)

    def test_promotion_receipt_completes_series_after_one_full_episode_and_keeps_real_count(self):
        self.promotions()
        self.catalog_entries[0] = {**ENTRY_A, "episode_count": 73}
        job, delivery = self.make_ready()
        entry = self.submitted[-1][1]
        self.assertEqual(entry["episode"], 1)
        self.assertTrue(entry["full_episode"])
        self.assertEqual(entry["publication_policy"], publisher.POLICY)
        claimed, code = self.claim(delivery)
        self.assertEqual(code, 200)
        expected = "https://www.zeoz.me/watch/" + ENTRY_A["source_drama_id"] + "?season=1&episode=2"
        self.assertEqual(claimed["continuation_url"], expected)
        self.assertIn(expected, claimed["description"].splitlines())
        self.assertEqual(claimed["source_drama_id"], ENTRY_A["source_drama_id"])
        self.assertEqual(claimed["episode"], 1)
        self.assertEqual(claimed["publication_policy"], publisher.POLICY)
        self.assertEqual(claimed["end_card_seconds"], 5)
        self.assertEqual(claimed["end_card_version"], "series-promo-v1")
        self.assertEqual(self.complete(claimed)[1], 200)
        series = self.row("SELECT * FROM publisher_series WHERE source_id=?", (ENTRY_A["source_drama_id"],))
        self.assertEqual(series["state"], "completed")
        self.assertEqual(series["episode_count"], 73)
        self.assertEqual(series["next_episode"], 2)
        self.assertEqual(self.row("SELECT state FROM publisher_episodes WHERE job_id=?", (job,))["state"], "published")
        self.tick(NOW + 1800)
        self.assertEqual(len(self.submitted), 1)
        self.tick(NOW + 3600)
        self.assertEqual(len(self.submitted), 2)
        self.assertEqual(self.submitted[-1][1]["source_drama_id"], ENTRY_B["source_drama_id"])
        self.assertEqual(self.submitted[-1][1]["episode"], 1)

    def test_hourly_cursor_survives_restart_and_late_ticks_without_catchup_burst(self):
        self.promotions()
        _, delivery = self.make_ready(NOW + 1200)
        claimed, code = self.claim(delivery, now=NOW + 1202)
        self.assertEqual(code, 200)
        self.assertEqual(self.complete(claimed, now=NOW + 1203)[1], 200)
        with self.db() as connection:
            publisher.init_schema(connection)
        self.tick(NOW + 3600)
        self.assertEqual(len(self.submitted), 1)
        self.assertEqual(publisher.status(self.db, self.config, now=NOW + 3600)["next_due_at"], NOW + 4800)
        self.tick(NOW + 3600 * 9 + 100)
        self.assertEqual(len(self.submitted), 2)
        with self.db() as connection:
            slots = connection.execute("SELECT scheduled_at FROM publisher_slots ORDER BY scheduled_at").fetchall()
        self.assertEqual([row[0] for row in slots], [NOW, NOW + 3600 * 9])
        self.assertEqual(publisher.status(self.db, self.config, now=NOW + 3600 * 9 + 100)["next_due_at"], NOW + 3600 * 10 + 100)

    def test_promotion_claim_requires_complete_verified_source_and_matching_end_card(self):
        self.promotions()
        job, delivery = self.make_ready()
        original = json.loads(self.row("SELECT metadata FROM jobs WHERE id=?", (job,))["metadata"])
        for invalid in ({"source_duration": None}, {"source_duration": 901}, {"source_duration": True},
                        {"duration": 906.1}, {"duration": 120}, {"full_episode": False},
                        {"end_card_version": "old"}, {"end_card_seconds": 4},
                        {"continuation_preflight_passed": False}, {"publication_policy": "sequential"},
                        {"continuation_url": "https://wrong.invalid/"}, {"watch_url": publisher.CATALOG_URL},
                        {"episode": 2}, {"source_drama_id": ENTRY_B["source_drama_id"]}):
            with self.subTest(invalid=invalid):
                with self.db() as connection:
                    connection.execute("UPDATE jobs SET metadata=? WHERE id=?", (json.dumps({**original, **invalid}), job))
                body, code = self.claim(delivery)
                self.assertEqual(code, 409)
                self.assertNotIn("video_url", body)
                self.assertEqual(self.row("SELECT state FROM publisher_deliveries")["state"], "ready")
        with self.db() as connection:
            connection.execute("UPDATE jobs SET metadata=? WHERE id=?", (json.dumps(original), job))
        self.assertEqual(self.claim(delivery)[1], 200)

    def test_invalid_promotion_export_never_enters_outbox_and_other_series_can_continue(self):
        self.promotions()
        queued = self.tick()
        self.finish_export(queued["job_id"])
        metadata = json.loads(self.row("SELECT metadata FROM jobs WHERE id=?", (queued["job_id"],))["metadata"])
        metadata.pop("end_card_version")
        with self.db() as connection:
            connection.execute("UPDATE jobs SET metadata=? WHERE id=?", (json.dumps(metadata), queued["job_id"]))
        self.tick(NOW + 1)
        self.assertEqual(self.deliveries, [])
        self.assertEqual(self.row("SELECT state FROM publisher_series WHERE source_id=?", (ENTRY_A["source_drama_id"],))["state"], "paused")
        self.tick(NOW + 3600)
        self.assertEqual(self.submitted[-1][1]["source_drama_id"], ENTRY_B["source_drama_id"])
        self.assertEqual(publisher.status(self.db, self.config, now=NOW + 3600)["held_series"], 1)

    def test_promotion_skips_one_episode_series_and_deduplicates_completed_title_alias(self):
        self.promotions()
        self.catalog_entries.insert(0, {**ENTRY_B, "source_drama_id": "zs_single", "drama_id": "zs_single", "title": "One episode only"})
        _, delivery = self.make_ready()
        self.assertEqual(self.submitted[-1][1]["source_drama_id"], ENTRY_A["source_drama_id"])
        claimed, _ = self.claim(delivery)
        self.complete(claimed)
        self.catalog_entries.insert(0, {**ENTRY_A, "drama_id": "zs_alias", "source_drama_id": "zs_alias", "title": "7 TRUE LOVES FOR CHRISTMAS!"})
        self.tick(NOW + 3600)
        self.assertEqual(self.submitted[-1][1]["source_drama_id"], ENTRY_B["source_drama_id"])
        self.assertEqual(len(self.submitted), 2)

    def test_migration_retires_unclaimed_old_episode_two_and_preserves_published_first(self):
        first, delivery1 = self.make_ready()
        claimed, _ = self.claim(delivery1)
        self.complete(claimed)
        second, delivery2 = self.make_ready(NOW + 1800)
        # A stale ready outbox row must be retired even if its slot expired first.
        with self.db() as connection:
            connection.execute("UPDATE publisher_slots SET state='expired' WHERE job_id=?", (second,))
        self.promotions()
        result = publisher.migrate_policy(self.db, replace(self.config, enabled=False), now=NOW + 2000)
        self.assertEqual(result["retired_deliveries"], 1)
        self.assertEqual(result["completed_series"], 1)
        self.assertEqual(self.claim(delivery2, now=NOW + 2001)[1], 409)
        self.assertEqual(self.row("SELECT state FROM publisher_deliveries WHERE job_id=?", (second,))["state"], "expired")
        self.assertEqual(self.row("SELECT state FROM publisher_episodes WHERE job_id=?", (second,))["state"], "expired")
        self.assertEqual(self.row("SELECT state FROM jobs WHERE id=?", (first,))["state"], "published")
        series = self.row("SELECT * FROM publisher_series WHERE source_id=?", (ENTRY_A["source_drama_id"],))
        self.assertEqual(series["state"], "completed")
        self.assertEqual(series["episode_count"], ENTRY_A["episode_count"])
        self.tick(NOW + 3600)
        self.assertEqual(self.submitted[-1][1]["source_drama_id"], ENTRY_B["source_drama_id"])
        self.assertEqual(self.submitted[-1][1]["episode"], 1)

    def test_migration_holds_old_claim_and_accepts_late_receipt_without_blocking_other_series(self):
        self.catalog_entries[0] = {**ENTRY_A, "episode_count": 73}
        _, delivery1 = self.make_ready()
        claimed1, _ = self.claim(delivery1)
        self.complete(claimed1)
        old_job, delivery2 = self.make_ready(NOW + 1800)
        old_claim, code = self.claim(delivery2, now=NOW + 1802)
        self.assertEqual(code, 200)
        self.promotions()
        self.tick(NOW + 3600)
        self.assertEqual(self.row("SELECT state FROM publisher_deliveries WHERE job_id=?", (old_job,))["state"], "claimed")
        old_series = self.row("SELECT * FROM publisher_series WHERE source_id=?", (ENTRY_A["source_drama_id"],))
        self.assertEqual(old_series["state"], "paused")
        self.assertEqual(old_series["pause_reason"], "publisher_awaiting_receipt")
        self.assertEqual(old_series["next_episode"], 2)
        self.assertEqual(self.submitted[-1][1]["source_drama_id"], ENTRY_B["source_drama_id"])
        self.assertEqual(self.complete(old_claim, video_id="999124", now=NOW + 3601)[1], 200)
        old_series = self.row("SELECT * FROM publisher_series WHERE source_id=?", (ENTRY_A["source_drama_id"],))
        self.assertEqual(old_series["state"], "completed")
        self.assertEqual(old_series["episode_count"], 73)
        self.assertEqual(old_series["next_episode"], 3)
        self.assertEqual(self.row("SELECT state FROM publisher_series WHERE source_id=?", (ENTRY_B["source_drama_id"],))["state"], "active")

    def test_old_first_episode_claim_is_blocked_without_explicit_startup_migration(self):
        job, delivery = self.make_ready()
        self.promotions()
        result, code = self.claim(delivery)
        self.assertEqual(code, 409)
        self.assertNotIn("video_url", result)
        self.assertEqual(self.row("SELECT state FROM publisher_deliveries WHERE job_id=?", (job,))["state"], "expired")
        self.assertEqual(self.row("SELECT state FROM publisher_episodes WHERE job_id=?", (job,))["state"], "expired")
        self.tick(NOW + 3600)
        self.assertEqual(self.submitted[-1][1]["source_drama_id"], ENTRY_B["source_drama_id"])

    def test_parallel_promotion_ticks_and_migration_never_reserve_two_jobs(self):
        self.promotions()
        with ThreadPoolExecutor(max_workers=2) as threads:
            results = list(threads.map(lambda _: self.tick(), range(2)))
        self.assertEqual(sum(result["action"] == "export_queued" for result in results), 1)
        self.assertEqual(len(self.submitted), 1)
        with self.db() as connection:
            publisher.init_schema(connection)
        publisher.migrate_policy(self.db, self.config, now=NOW + 1)
        self.tick(NOW + 1)
        self.assertEqual(len(self.submitted), 1)

    def test_hourly_catalog_failure_is_persistent_without_rapid_retry(self):
        self.promotions()
        catalog = Mock(side_effect=RuntimeError("synthetic private provider failure"))
        result = self.tick(catalog=catalog)
        self.assertEqual(result["error_code"], "publisher_catalog_unavailable")
        self.assertNotIn("private", json.dumps(result))
        with self.db() as connection:
            publisher.init_schema(connection)
        self.tick(NOW + 15, catalog=catalog)
        self.tick(NOW + 3599, catalog=catalog)
        catalog.assert_called_once()
        self.assertEqual(self.submitted, [])
        self.assertEqual(publisher.status(self.db, self.config, now=NOW + 15)["next_due_at"], NOW + 3600)
        self.tick(NOW + 3600)
        self.assertEqual(len(self.submitted), 1)


if __name__ == "__main__":
    unittest.main()
