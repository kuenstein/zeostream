# ZeoStream automation worker — staging

The worker retrieves an authorized episode, renders a vertical MP4, and serves a temporary signed download. Recurring publishing is opt-in and restricted to Railway staging. The worker schedules exports and grants one-use publishing claims to the connected Zapier workflow; Zapier uploads to the fixed Zeo Facebook Page and records the receipt. The worker itself never calls Facebook. The legacy POST /published route remains disabled.

Deploy only feature/facebook-auto-publisher to Railway staging. Keep one Gunicorn process and one replica because the queue is in-process and job reservations use SQLite. Mount /data, writable by UID 10001. The container initializes permissions before dropping privileges. Leave access logs containing signed clip paths disabled.

## Configuration

| Variable | Purpose |
| --- | --- |
| AUTOMATION_DATA_DIR | Persistent root, /data in the container. |
| VIDEO_PROCESSOR_API_KEY | Worker API bearer credential, at least 32 characters. |
| VIDEO_PUBLIC_BASE_URL | This worker's public HTTPS origin. |
| ZEOSTREAM_MEDIA_ORIGIN | The feature branch Vercel Preview HTTPS origin, without path/query. |
| ZEOSTREAM_MEDIA_SERVICE_KEY | Separate random credential, identical on Railway and Vercel Preview. |
| ZEOSTREAM_MEDIA_BACKUP_ORIGIN | Optional owned Railway web-app origin: https://zeostream-production.up.railway.app. |
| ZEOSTREAM_MEDIA_BACKUP_SERVICE_KEY | Separate credential matching ZEOSTREAM_MEDIA_SERVICE_KEY on the backup web app. Required together with the backup origin. |
| VERCEL_AUTOMATION_BYPASS_SECRET | Configured Protection Bypass for Automation token for protected Preview. |
| AUTOMATION_APPROVED_CATALOG | Approved catalog JSON, also configured on Vercel Preview. |
| AUTOMATION_CATALOG_MODE | approved by default; automatic enables authenticated provider catalog discovery on both staging and branch Preview. |
| AUTOMATION_PUBLISHER_ENABLED | true enables the recurring scheduler and claims; defaults false. |
| AUTOMATION_PUBLISHER_START_AT | Explicit activation time as a UTC Unix timestamp. |
| AUTOMATION_PUBLISHER_POLICY | first_episode selects one full first episode per series. Legacy sequential remains available for existing installations. |
| AUTOMATION_PUBLISHER_INTERVAL_SECONDS | 3600 for first_episode: one promotion per hour. Legacy sequential requires 1800. |
| AUTOMATION_PUBLISHER_WEBHOOK_URL | Fixed HTTPS Zapier Catch Hook; never print it in logs. |
| AUTOMATION_PUBLISHER_CAPABILITY_SECRET | Dedicated random signing secret of at least 32 characters; kept on Railway. |

An approved entry includes approved: true, drama_id, integer episode, title, and watch_url; description is optional. A /data/approved.json file overrides the environment catalog. Both worker and source API require that exact episode to be approved. A file entry can instead name an authorized local file under /data/approved.

An optional source_drama_id in the server-managed approved catalog maps an existing reservation to a verified canonical media identifier. Use it only after verifying the same approved title and episode against the live catalog. It does not create a new job, change the stored reservation, or accept a source override from the client request. Configure the identical mapping on Preview and staging.

Vercel environment changes require a fresh Preview deployment; branch-specific values can override general Preview values. Never store credentials in Git. The media bearer credential is sent only to the configured origin's automation-source and automation-catalog APIs. The Vercel bypass header accompanies source, catalog and signed proxy requests to that origin. Redirects are rejected.

The optional Vercel automation gateway stays separately controlled by AUTOMATION_ENABLED=false. Staging verification calls the worker directly and does not require enabling the gateway or a publishing Zap.

## Railway source backup

The separate ZeoStream web service runs the feature branch with `npm run build`, `npm start`, Node 24, `PORT=8080`, and healthcheck `/api/dramas/status`. Set `NODE_ENV=production`, `AUTOMATION_CATALOG_MODE=automatic`, a dedicated `ZEOSTREAM_MEDIA_SERVICE_KEY`, and a separate random `PROXY_SECRET` on that service. Its media-service key is shared only with the worker's `ZEOSTREAM_MEDIA_BACKUP_SERVICE_KEY`; it does not replace the primary key. Configure its secrets before exposing the public domain. The source service has no publisher or job database.

The worker tries Vercel first, then the configured Railway source once after a network error, timeout, HTTP 429, or HTTP 5xx. Authentication/approval errors, redirects, invalid responses, unsupported media, and size/duration limits do not trigger fallback. A known application denial remains a denial even if an intermediary uses a 5xx status. Both origins still use the same upstream drama provider, so a provider outage can affect both.

Catalog and media requests use independent credentials and a fresh opener per origin. The Vercel bypass header never reaches Railway. A media fallback discards partial bytes and primary manifest metadata, resolves the same source ID and episode again, and obtains new proxy references signed by the backup. It cannot combine media from two origins. Retrieval stays bounded to two attempts; full episodes allow at most 300 seconds per origin, and preflight allows 45 seconds per origin with a shared 25 MiB budget.

Both sources feed the existing persistent worker queue. They do not run two schedulers, create a second Zap, change the configured schedule, advance a series without a receipt, or repeat a completed episode. The persistent volume retains publishing history independently of the source backup.

## Retrieval, rendering, and cleanup

Inputs: MP4 and unencrypted HLS with MPEG-TS segments. HLS resolves a supported master variant under strict path, depth, byte, segment, and elapsed-time limits. Encryption/key tags, fMP4 maps, byte ranges, separate media renditions, discontinuities, and partial segments fail closed. External media references cannot escape the signed ZeoStream proxy.

Manual preview exports support 15–90 seconds at 720p or 1080p. The recurring publisher exports full episodes at 720p with no time cutoff. Both produce H.264 video, AAC when audio exists, fitted/padded to 9:16. Full episodes require a complete HLS ENDLIST when applicable, at most 900 seconds and 100 MiB of source/output. Oversized, incomplete or unsupported episodes pause the series; they are never silently shortened. FFprobe checks dimensions/codec/duration, and FFmpeg decodes the result before completion. Temporary retrieval/render files are removed on success and failure. Signed outputs expire after one hour; periodic cleanup removes expired files while preserving job reservations.

First-episode promotions append a five-second card after the entire source episode. The card shows the series title, an invitation to continue with Episode 2, zeoz.me, and directions to the description. The source remains limited to 900 seconds; the validated output must match the complete source plus five seconds (within one second), with a 100 MiB output limit. Titles are rendered as literal text using bundled fonts. This needs no generative AI or external editing service.

## Hourly first-episode promotions

Set `AUTOMATION_PUBLISHER_POLICY=first_episode` and `AUTOMATION_PUBLISHER_INTERVAL_SECONDS=3600`. Only Episode 1 of each eligible series is exported. A source must have at least two episodes, and an authenticated Episode 2 media preflight must pass before export. The worker builds the continuation URL from the validated canonical source ID, under the fixed public origin: `https://www.zeoz.me/watch/<source-id>?season=1&episode=2`. Provider-supplied URLs and browser-local title slugs do not choose the destination.

The caption includes that exact URL on its own line. The text drawn into a video is not an interactive link; the caption carries the destination. Existing production watch routes support these URLs without changes to main.

Only a recorded Facebook receipt completes the series promotion. The real series episode count remains in metadata. Source/title identities and Episode 1 reservations prevent repeats, including full first episodes published by the earlier sequential workflow. The old 60-second test preview is not a full first episode.

Policy migration expires old unclaimed deliveries, preserves all receipts and uncertain upload reservations, and permits a different eligible series after a failed or held one. A claimed upload is never automatically repeated. The hourly cursor is persistent; missed slots do not generate a catch-up burst. Keep one worker process and replica. All other Zaps are independent and remain in their existing state.

The updated Zapier workflow additionally rejects claims that lack the first-episode policy, canonical series ID, exact continuation URL, five-second card version, or matching caption. Publishing remains a claim, one Facebook video action, and a receipt action. At 24 successful posts per day, three charged actions per post would be approximately 2,160 tasks over 30 days, excluding retries and other automation usage.

## Authenticated endpoints

The legacy control endpoints below require Authorization: Bearer <VIDEO_PROCESSOR_API_KEY> and a JSON object. The separate recurring claim/receipt endpoints use narrowly scoped capabilities. Do not put control credentials in query strings or logs.

| Endpoint | Behavior |
| --- | --- |
| /next-drama | Empty object; next approved, unreserved drama. |
| /export | drama_id, episode, optional duration/resolution; reserves and queues one job. |
| /jobs | job_id; state, safe errors, retry counters, temporary clip URL after completion. |
| /preflight | job_id, episode, optional duration; source auth plus actual media checks without using a retry. HLS includes a segment. |
| /retry | job_id, episode, optional export settings; failed job with remaining budget only, maximum three ordinary retries. |
| /refresh | Exact staging test job only; recreates an expired, previously completed 720p episode-1 clip once when the native refresh-export mode is explicitly enabled. Preserves retry/recovery counters and rejects any publication reservation. |
| /recover | Exact existing test job only, exhausted retries, successful preflight, confirm: recover_test_job; one recovery allowance. |
| /published | Always rejects publishing. |

Recovery preserves the original job and drama reservation. An atomic guarded update permits only one recovery allowance. Inspect retries_used, retries_remaining, and recovery_used together; recovery_used records the extra allowance.

Failures contain a fixed error_code and safe diagnostics: request hop, numeric HTTP status, response category, recognized application error, redirect category, and configuration presence/format booleans. Raw bodies, credentials, signed URLs, arbitrary headers, and redirect destinations are excluded. Fixed X-ZeoStream-Automation source-v1/proxy-v1 markers distinguish application responses from deployment protection.

## Legacy sequential full-episode publishing

The scheduler keeps one active series. It posts Episode 1, then Episode 2 at the next 30-minute slot, and selects a new series only after every episode in the authoritative count has a publication receipt. The earlier supervised 60-second Reel remains a preview and does not count as a full Episode 1. Source/title aliases reserve a series permanently; `(series, episode)` reservations prevent repeats.

The authenticated catalog returns only approved metadata and known episode counts. Source retrieval rechecks the requested episode's authorization, availability, lock and DRM status. A failed export, unavailable episode, changed count, expired claim or uncertain upload pauses the current series. It never advances to a later episode or another series. Missed scheduling slots are skipped instead of creating a catch-up burst.

`GET /publisher/health` returns nonsecret schedule, series and receipt status. `POST /publisher/claim` accepts only a delivery ID and its short-lived capability, atomically reserves that upload, and returns the fixed Page, trusted caption, signed MP4 and a separate receipt capability. A duplicate claim cannot retrieve that upload payload. `POST /publisher/complete` records the actual numeric Facebook video ID. Repeated identical receipts are safe; conflicting receipts fail.

The workflow source is `zapier/workflow.ts`. A single durable step performs the server claim and Facebook video action; SDK network retries and creation-step retries are disabled. A stable Facebook action idempotency key adds another duplicate guard. Only receipt recording retries. No worker API key or media-service key is shared with Zapier. A transport timeout leaves the episode reserved for reconciliation.

Disable new work by setting `AUTOMATION_PUBLISHER_ENABLED=false` in staging. Already-issued receipt capabilities can still record completed uploads. Keep the signing secret stable while deliveries exist. Do not delete reservations or reset an uncertain claim to retry an upload.

## Railway-native export verification

staging_verify.py starts beside the web process but is disabled by default. It uses the existing worker key over loopback; no credential is relayed through an external testing service. It requires the exact existing Railway staging environment and these settings:

| Variable | Value |
| --- | --- |
| AUTOMATION_STAGING_VERIFY_MODE | preflight, explicitly recover-export, explicitly refresh-export, backup-preflight, or promotion-export. |
| AUTOMATION_STAGING_VERIFY_RUN_ID | Fresh bounded identifier for the authorized run. |
| AUTOMATION_STAGING_VERIFY_JOB_ID | Existing test job edeff7bd27151a611bc44fa9314ccf93. |

preflight reads job status and checks media without changing counters. recover-export requires passing preflight, then uses the existing HTTP recovery/retry guards at most once, polls the same job, and validates the MP4 and signed public download. The runner never imports the web service or writes job rows directly.

Persistent one-shot records and a per-job lock prevent restarts or overlapping processes from replaying mutations. A changed run ID is an explicit new operation. Only sanitized results reach logs and verification reports. Clear the mode after verification; do not leave an export test armed for later deployments.

Verification failure is recorded in the structured report; the background verifier does not stop the API server. Assess the report status separately from Railway deployment health.

`promotion-export` is restricted to run ID `hourly-series-promo-v2`, the existing staging/test-job guards, `AUTOMATION_PUBLISHER_POLICY=first_episode`, and `AUTOMATION_PUBLISHER_ENABLED=false`. It fetches the known approved series with the worker's existing machine credentials, checks Episode 2, retrieves the full first episode, renders the end card, validates the complete MP4, and removes all temporary files. It never imports the web service, creates jobs, reads or resets publication reservations, sends a webhook, or calls Facebook. Inspect its one-shot report before enabling the hourly workflow, then clear the mode. The earlier v1 report remains preserved; v2 adds the established sanitized media-error categories to source failures.

`backup-preflight` is a separate read-only path, scoped to the existing staging environment and test-job identifier, with fixed run ID `railway-backup-source-v1`. It runs before constructing the legacy worker client: it does not read/mutate job rows, export a video, recover a job, or publish. It checks that the backup's anonymous catalog/source requests return 401 with application markers, then authenticates directly from Railway to the backup catalog and validates the known series plus an actual media sample. Full HLS preflight validates the complete manifest and one transport-stream segment. It explicitly selects only the backup; a working Vercel source cannot mask a failed backup. The report's `publishing_attempted=false` and `publish_allowed=false` describe the verifier itself, independently of the already-authorized recurring scheduler. Disable the verification mode after inspecting its one-shot report.

`refresh-export` handles a verified clip that expired before its first authorized upload. After preflight it can request one regeneration of the same expired job, then validates the new MP4 and public download. The separate `refreshes` counter never resets retry or recovery history. Failed refreshes do not receive another allowance. The first Facebook handoff requires the successful `facebook-export-refresh-v1` verification report; keep the handoff unset until that report exists, and disable the verifier before preparing it.

## Supervised Facebook handoff

`AUTOMATION_FACEBOOK_HANDOFF` is an optional JSON control applied by the worker at startup. It is disabled when absent. It is restricted to the existing staging environment, the verified test job, and the selected Zeo Page. This is independent of the export verifier; leave `AUTOMATION_STAGING_VERIFY_MODE=disabled`.

`prepare` requires `job_id`, `page_id`, a fresh `attempt_id`, the SHA-256 hash of a fresh random media token (`token_sha256`), and an absolute Unix `expires`. The grant lasts no more than 30 minutes and cannot outlive the original clip. It requires the successful export verification report and the existing completed file. It cannot render, recover, or retry any job. The database permanently reserves one publication attempt for this job, including when an external upload result is uncertain. Reapplying identical preparation after a restart does not create another attempt.

Give the connected Facebook Pages video action only `https://<worker>/facebook-handoff/<attempt_id>/<media-token>.mp4`. This URL allows repeated GET, HEAD, and Range reads of the one MP4 until its deadline. It grants no worker control access. Keep the raw token out of configuration, source control, diagnostics, and access logs. Do not send the worker API key through Zapier.

Invoke the Facebook video action once for the reserved Page, then inspect the Page to confirm the returned video. Record that actual receipt using `action: record` with the same job, Page, and attempt plus `video_id` and optional `post_id`. Identical receipts are idempotent; conflicting receipts are rejected. A timeout or ambiguous upload response must be reconciled against Facebook before any further action; never automatically upload again. `cancel` revokes the media grant while preserving its reservation. Recording a successful post preserves the original drama reservation and does not activate any recurring workflow.

## Release checks

Build: docker build -t zeostream-worker workers/automation

The Docker build runs python -m unittest -v after installing dependencies and fails before release on a regression. Tests use synthetic credentials/media and cover real FFmpeg HLS-to-MP4 rendering, auth, retry/recovery guards, redaction, and cleanup. Build success is distinct from a successful approved-drama export: inspect the Railway-native runtime result too.

