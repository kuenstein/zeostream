# ZeoStream automation worker — staging

The worker retrieves an explicitly approved episode, renders a vertical MP4, and serves a temporary signed download. **Unattended Facebook publishing remains disabled:** POST /published returns publishing_disabled, and job responses report publish_allowed: false. A separately authorized, single-job media handoff can support one supervised Facebook upload through the connected Facebook Pages action. The worker itself never calls Facebook.

Deploy only feature/facebook-auto-publisher to Railway staging. Keep one Gunicorn process and one replica because the queue is in-process and job reservations use SQLite. Mount /data, writable by UID 10001. The container initializes permissions before dropping privileges. Leave access logs containing signed clip paths disabled.

## Configuration

| Variable | Purpose |
| --- | --- |
| AUTOMATION_DATA_DIR | Persistent root, /data in the container. |
| VIDEO_PROCESSOR_API_KEY | Worker API bearer credential, at least 32 characters. |
| VIDEO_PUBLIC_BASE_URL | This worker's public HTTPS origin. |
| ZEOSTREAM_MEDIA_ORIGIN | The feature branch Vercel Preview HTTPS origin, without path/query. |
| ZEOSTREAM_MEDIA_SERVICE_KEY | Separate random credential, identical on Railway and Vercel Preview. |
| VERCEL_AUTOMATION_BYPASS_SECRET | Configured Protection Bypass for Automation token for protected Preview. |
| AUTOMATION_APPROVED_CATALOG | Approved catalog JSON, also configured on Vercel Preview. |

An approved entry includes approved: true, drama_id, integer episode, title, and watch_url; description is optional. A /data/approved.json file overrides the environment catalog. Both worker and source API require that exact episode to be approved. A file entry can instead name an authorized local file under /data/approved.

An optional source_drama_id in the server-managed approved catalog maps an existing reservation to a verified canonical media identifier. Use it only after verifying the same approved title and episode against the live catalog. It does not create a new job, change the stored reservation, or accept a source override from the client request. Configure the identical mapping on Preview and staging.

Vercel environment changes require a fresh Preview deployment; branch-specific values can override general Preview values. Never store credentials in Git. The media bearer credential is sent only to the configured origin's automation-source API. The Vercel bypass header accompanies source and signed proxy requests to that origin. Redirects are rejected.

The optional Vercel automation gateway stays separately controlled by AUTOMATION_ENABLED=false. Staging verification calls the worker directly and does not require enabling the gateway or a publishing Zap.

## Retrieval, rendering, and cleanup

Inputs: MP4 and unencrypted HLS with MPEG-TS segments. HLS resolves a supported master variant under strict path, depth, byte, segment, and elapsed-time limits. Encryption/key tags, fMP4 maps, byte ranges, separate media renditions, discontinuities, and partial segments fail closed. External media references cannot escape the signed ZeoStream proxy.

Exports support 15–90 seconds at 720p or 1080p: H.264 video, AAC when audio exists, fitted/padded to 9:16. FFprobe checks dimensions/codec/duration, and FFmpeg decodes the result before completion. Temporary retrieval/render files are removed on success and failure. Signed outputs expire after one hour; periodic cleanup removes expired files while preserving job reservations.

## Authenticated endpoints

All POST requests require Authorization: Bearer <VIDEO_PROCESSOR_API_KEY> and a JSON object. Do not put credentials in query strings or logs.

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

## Railway-native verification

staging_verify.py starts beside the web process but is disabled by default. It uses the existing worker key over loopback; no credential is relayed through an external testing service. It requires the exact existing Railway staging environment and these settings:

| Variable | Value |
| --- | --- |
| AUTOMATION_STAGING_VERIFY_MODE | preflight, explicitly recover-export, or explicitly refresh-export. |
| AUTOMATION_STAGING_VERIFY_RUN_ID | Fresh bounded identifier for the authorized run. |
| AUTOMATION_STAGING_VERIFY_JOB_ID | Existing test job edeff7bd27151a611bc44fa9314ccf93. |

preflight reads job status and checks media without changing counters. recover-export requires passing preflight, then uses the existing HTTP recovery/retry guards at most once, polls the same job, and validates the MP4 and signed public download. The runner never imports the web service or writes job rows directly.

Persistent one-shot records and a per-job lock prevent restarts or overlapping processes from replaying mutations. A changed run ID is an explicit new operation. Only sanitized results reach logs and verification reports. Clear the mode after verification; do not leave an export test armed for later deployments.

Verification failure is recorded in the structured report; the background verifier does not stop the API server. Assess the report status separately from Railway deployment health.

`refresh-export` handles a verified clip that expired before its first authorized upload. After preflight it can request one regeneration of the same expired job, then validates the new MP4 and public download. The separate `refreshes` counter never resets retry or recovery history. Failed refreshes do not receive another allowance. The first Facebook handoff requires the successful `facebook-export-refresh-v1` verification report; keep the handoff unset until that report exists, and disable the verifier before preparing it.

## Supervised Facebook handoff

`AUTOMATION_FACEBOOK_HANDOFF` is an optional JSON control applied by the worker at startup. It is disabled when absent. It is restricted to the existing staging environment, the verified test job, and the selected Zeo Page. This is independent of the export verifier; leave `AUTOMATION_STAGING_VERIFY_MODE=disabled`.

`prepare` requires `job_id`, `page_id`, a fresh `attempt_id`, the SHA-256 hash of a fresh random media token (`token_sha256`), and an absolute Unix `expires`. The grant lasts no more than 30 minutes and cannot outlive the original clip. It requires the successful export verification report and the existing completed file. It cannot render, recover, or retry any job. The database permanently reserves one publication attempt for this job, including when an external upload result is uncertain. Reapplying identical preparation after a restart does not create another attempt.

Give the connected Facebook Pages video action only `https://<worker>/facebook-handoff/<attempt_id>/<media-token>.mp4`. This URL allows repeated GET, HEAD, and Range reads of the one MP4 until its deadline. It grants no worker control access. Keep the raw token out of configuration, source control, diagnostics, and access logs. Do not send the worker API key through Zapier.

Invoke the Facebook video action once for the reserved Page, then inspect the Page to confirm the returned video. Record that actual receipt using `action: record` with the same job, Page, and attempt plus `video_id` and optional `post_id`. Identical receipts are idempotent; conflicting receipts are rejected. A timeout or ambiguous upload response must be reconciled against Facebook before any further action; never automatically upload again. `cancel` revokes the media grant while preserving its reservation. Recording a successful post preserves the original drama reservation and does not activate any recurring workflow.

## Release checks

Build: docker build -t zeostream-worker workers/automation

The Docker build runs python -m unittest -v after installing dependencies and fails before release on a regression. Tests use synthetic credentials/media and cover real FFmpeg HLS-to-MP4 rendering, auth, retry/recovery guards, redaction, and cleanup. Build success is distinct from a successful approved-drama export: inspect the Railway-native runtime result too.

