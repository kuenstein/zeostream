# ZeoStream automation worker (development)
Not production-ready. Run one process and one replica with a persistent volume at /data (writable by UID 10001). Terminate HTTPS at a trusted reverse proxy. Disable access logging of clip tokens.
Build: docker build -t zeostream-worker workers/automation
Required worker environment: VIDEO_PROCESSOR_API_KEY (random secret of at least 32 characters), VIDEO_PUBLIC_BASE_URL (public HTTPS worker origin), AUTOMATION_DATA_DIR=/data.
Place authorized local source files under /data/approved. Create /data/approved.json with entries such as:
```json
[{"approved":true,"drama_id":"test","episode":1,"title":"Authorized test","description":"Test clip","watch_url":"https://www.zeoz.me/","file":"test.mp4"}]
```
Gateway environment: ZEOSTREAM_AUTOMATION_API_KEY (separate random secret), VIDEO_PROCESSOR_URL (worker HTTPS origin), VIDEO_PROCESSOR_API_KEY (same as worker), AUTOMATION_ENABLED=false.
Once deployed to a test environment, enable the gateway there only. Authenticate all gateway requests with Bearer ZEOSTREAM_AUTOMATION_API_KEY.
GET /api/automation/status; POST /api/automation/next-drama with {}; POST /api/automation/export with drama_id, episode, duration, resolution; POST /api/automation/jobs with job_id. Test completed clip retrieval before configuring Facebook. POST /api/automation/published with job_id and facebook_post_id only after confirmed upload.
Limitations: local approved sources only; no automatic catalog ingestion, cleanup, retry recovery, or distributed queue. Failed reservations require manual reconciliation. Do not run multiple replicas. Do not enable production publishing before testing.
